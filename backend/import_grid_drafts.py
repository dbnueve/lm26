"""Refresh the local professional draft catalogue using GRID Open Access."""

import argparse
import json
import os
import time
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


LEAGUES = ("LCK", "LPL", "LEC", "LCS", "CBLOL", "Worlds", "MSI", "First Stand")
CENTRAL = "https://api-op.grid.gg/central-data/graphql"
STATE = "https://api-op.grid.gg/live-data-feed/series-state/graphql"
DRAFT_FIELDS = """finished games {
    id sequenceNumber finished titleVersion { name }
    teams { id name side }
    draftActions { type sequenceNumber drafter { id type } draftable { name type } }
}"""


class Grid:
    def __init__(self, key):
        self.key = key
        self.last_call = {}

    def query(self, url, fields):
        interval = 3.2 if url == CENTRAL else 1.0
        request = Request(url, json.dumps({"query": "{ " + fields + " }"}).encode(),
                          {"Content-Type": "application/json", "x-api-key": self.key})
        for attempt in range(3):
            time.sleep(max(0, self.last_call.get(url, 0) + interval - time.monotonic()))
            self.last_call[url] = time.monotonic()
            try:
                with urlopen(request, timeout=30) as response:
                    return json.load(response)
            except HTTPError as error:
                if error.code not in (429, 500, 502, 503, 504) or attempt == 2:
                    raise
                retry_after = error.headers.get("Retry-After", "")
                time.sleep(int(retry_after) if retry_after.isdigit() else 3 * (attempt + 1))
            except URLError:
                if attempt == 2:
                    raise
                time.sleep(2 * (attempt + 1))


def discover(grid, start, end):
    remaining = dict.fromkeys(LEAGUES)
    series = {}
    while remaining:
        leagues = list(remaining)
        queries = []
        for index, league in enumerate(leagues):
            cursor = f", after:{json.dumps(remaining[league])}" if remaining[league] else ""
            queries.append(
                f'a{index}:allSeries(first:50{cursor},filter:{{titleId:"3",'
                f'tournament:{{name:{{contains:{json.dumps(league + " -")}}}}},'
                f'startTimeScheduled:{{gte:"{start}T00:00:00Z",lte:"{end}T23:59:59Z"}}}}){{'
                'edges{node{id startTimeScheduled tournament{name}}} pageInfo{endCursor hasNextPage}}'
            )
        response = grid.query(CENTRAL, " ".join(queries))
        if response.get("errors"):
            raise RuntimeError(response["errors"][0]["message"])
        for index, league in enumerate(leagues):
            result = response["data"][f"a{index}"]
            for edge in result["edges"]:
                node = edge["node"]
                tournament = (node.get("tournament") or {}).get("name", "")
                if tournament.startswith(league + " -"):
                    series[node["id"]] = league, tournament, node["startTimeScheduled"]
            page = result["pageInfo"]
            if page["hasNextPage"]:
                remaining[league] = page["endCursor"]
            else:
                del remaining[league]
    return series


def parse_game(game, series_id, league, tournament, scheduled):
    if not game["finished"] or not game.get("titleVersion"):
        return None
    version = game["titleVersion"]["name"]
    parts = version.split(".")
    if len(parts) < 2 or not all(part.isdigit() for part in parts[:2]):
        return None
    teams = {team["side"].lower(): [team["id"], team["name"]] for team in game["teams"]}
    if teams.keys() != {"blue", "red"}:
        return None
    side_by_id = {team[0]: side for side, team in teams.items()}
    actions = []
    for action in game["draftActions"]:
        draftable, drafter = action["draftable"], action["drafter"]
        side = side_by_id.get(drafter["id"])
        kind = action["type"].lower()
        name = (draftable["name"] or "").strip()
        if (side and drafter["type"] == "team" and draftable["type"] == "character"
                and kind in ("pick", "ban") and name and name.lower() not in ("none", "no ban")):
            actions.append([int(action["sequenceNumber"]), side, kind, name])
    actions.sort()
    if (Counter(side for _, side, kind, _ in actions if kind == "pick") != {"blue": 5, "red": 5}
            or len({slot for slot, *_ in actions}) != len(actions)):
        return None
    return {
        "series_id": series_id, "game_id": game["id"], "game": game["sequenceNumber"],
        "patch": ".".join(parts[:2]), "league": league, "tournament": tournament, "scheduled": scheduled,
        "teams": teams, "actions": actions,
    }


def import_games(grid, series):
    games = {}
    ids = list(series)
    skipped = Counter()
    for start in range(0, len(ids), 5):
        batch = ids[start:start + 5]
        fields = " ".join(f'a{i}:seriesState(id:"{sid}"){{{DRAFT_FIELDS}}}' for i, sid in enumerate(batch))
        response = grid.query(STATE, fields)
        for index, sid in enumerate(batch):
            state = (response.get("data") or {}).get(f"a{index}")
            if not state or not state["finished"]:
                skipped["unavailable_or_unfinished_series"] += 1
                continue
            for game in state["games"]:
                record = parse_game(game, sid, *series[sid])
                if record:
                    games[record["game_id"]] = record
                else:
                    skipped["incomplete_games"] += 1
        if start % 100 == 0:
            print(f"{start + len(batch)}/{len(ids)} series, {len(games)} drafts", flush=True)
    return sorted(games.values(), key=lambda game: (game["scheduled"], game["series_id"], game["game"])), skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from", dest="start", required=True, type=date.fromisoformat)
    parser.add_argument("--through", required=True, type=date.fromisoformat)
    args = parser.parse_args()
    grid = Grid(os.environ["GRID_API_KEY"])
    series = discover(grid, args.start, args.through)
    print(f"{len(series)} matching series", flush=True)
    games, skipped = import_games(grid, series)
    if not games:
        raise RuntimeError("GRID returned no complete drafts")
    metadata = {"source": "GRID Open Access / Central Data + Series State",
                "from": args.start.isoformat(), "through": args.through.isoformat(),
                "series_discovered": len(series), "skipped": dict(skipped)}
    target = Path(__file__).with_name("grid_drafts.json")
    temporary = target.with_suffix(".tmp")
    entries = ",\n".join("    " + json.dumps(game, ensure_ascii=False, separators=(",", ":")) for game in games)
    temporary.write_text(
        '{\n  "metadata": ' + json.dumps(metadata) + ',\n  "games": [\n' + entries + '\n  ]\n}\n',
        encoding="utf-8",
    )
    temporary.replace(target)
    print(len(games), "drafts", Counter((game["league"], game["patch"]) for game in games), dict(skipped), flush=True)


if __name__ == "__main__":
    main()
