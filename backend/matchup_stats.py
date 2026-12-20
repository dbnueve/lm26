"""Head-to-head statistics from actual lane pairings."""

import csv
from collections import Counter, defaultdict
from functools import cache
from pathlib import Path

from champion_season import POSITIONS, patch_number

ORACLE_FILE = Path(__file__).resolve().parent.parent / "data" / "2026_LoL_esports_match_data_from_OraclesElixir.csv"
PRO_LEAGUES = {"LEC", "LCK", "LPL", "LCS", "CBLOL", "MSI", "WLDS", "FST"}


def _number(value):
    try:
        return int(float(value))
    except (ValueError, TypeError, OverflowError):
        return None


@cache
def professional_lanes():
    if not ORACLE_FILE.is_file():
        return ()
    games = defaultdict(dict)
    with ORACLE_FILE.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            league = row["league"].upper()
            role = POSITIONS.get(row["position"])
            side = row["side"].casefold()
            patch = patch_number(row["patch"])
            if (league not in PRO_LEAGUES or not role or side not in {"blue", "red"}
                    or not row["gameid"] or not row["champion"] or row["result"] not in {"0", "1"}):
                continue
            lane = games[row["gameid"], role]
            if side in lane:
                # Ambiguous pairing, such as a duplicate participant row.
                lane[side] = None
                continue
            lane[side] = {
                "champion": row["champion"], "player": row["playername"] or None,
                "player_id": row["playerid"] or None, "team": row["teamname"] or None,
                "kills": _number(row["kills"]), "deaths": _number(row["deaths"]),
                "assists": _number(row["assists"]),
                "gold15": _number(row["golddiffat15"]), "cs15": _number(row["csdiffat15"]),
                "xp15": _number(row["xpdiffat15"]), "gold": _number(row["totalgold"]),
                "cs": _number(row["total cs"]), "won": row["result"] == "1",
                "league": league, "patch": f"{patch[0]}.{patch[1]:02}" if patch[0] else None,
                "date": row["date"][:10] or None, "url": row["url"] or None,
            }
    lanes = []
    for (game_id, role), sides in games.items():
        blue, red = sides.get("blue"), sides.get("red")
        if blue and red and blue["won"] != red["won"]:
            lanes.append({"id": game_id, "role": role, "blue": blue, "red": red,
                          "league": blue["league"], "patch": blue["patch"],
                          "date": blue["date"], "url": blue["url"]})
    return tuple(lanes)


def _simulated_player(stat, team_name, won):
    return {
        "champion": stat["champion"], "player": stat.get("player_name"), "player_id": stat.get("player_id"),
        "damage": stat.get("damage"), "vision_score": stat.get("vision_score"),
        "performance": stat.get("perf_score"),
        "team": team_name, "kills": stat.get("kills"), "deaths": stat.get("deaths"),
        "assists": stat.get("assists"), "gold15": None, "cs15": None, "xp15": None,
        "gold": stat.get("gold_earned", stat.get("gold")), "cs": stat.get("cs"), "won": won,
    }


def completed_simulated_games(state):
    bracket = state.get("playoffs_bracket") or {}
    games = [(match["id"], match, match.get("match_details") or {})
             for match in state.get("schedule", ()) if match.get("played")]
    games.extend((f"{match['id']}:{i}", match, game)
                 for match in bracket.get("matches", ())
                 for i, game in enumerate(match.get("games", ()), 1))
    for game_id, match, game in games:
        teams = match["team1"], match["team2"]
        winner = game.get("winner")
        if winner in (1, 2):
            winner = teams[winner - 1]
        if winner not in teams:
            winner = match.get("winner")
        if winner not in teams:
            continue
        yield game_id, teams, game, winner


def _simulated_lanes(state):
    from match_preparation import club_id, international_series

    games = list(completed_simulated_games(state))
    domestic = len(games)
    for mid, match in international_series(state):
        teams = club_id(match.get("team1")), club_id(match.get("team2"))
        games.extend((f"{mid}:{i}", teams, game, game["winner"])
                     for i, game in enumerate(match.get("games") or [], 1) if game.get("winner") in teams)
    for index, (game_id, teams, game, winner) in enumerate(games):
        competition = state.get("league") if index < domestic else (state.get("international") or {}).get("type")
        lineups = [{p["position"]: p for p in game.get(f"team{i}_stats", ()) if p.get("champion")}
                   for i in (1, 2)]
        for role in lineups[0].keys() & lineups[1].keys():
            lane = {"id": game_id, "role": role, "patch": game.get("patch"), "league": state.get("league"),
                    "competition": competition, "international": index >= domestic,
                    "duration": game.get("duration"), "date": None, "url": None}
            for side, team, lineup in zip(("blue", "red"), teams, lineups):
                club = state.get("teams", {}).get(team, {}).get("name", team)
                lane[side] = _simulated_player(lineup[role], club, winner == team)
            for side, opposing in (("blue", "red"), ("red", "blue")):
                def snapshot(player):
                    return player.get("at_15") or next(
                        (p for p in player.get("gold_timeline") or [] if p.get("minute") == 15), {})
                own_at = snapshot(lineups[0 if side == "blue" else 1][role])
                rival_at = snapshot(lineups[1 if side == "blue" else 0][role])
                for stat, field in (("gold15", "gold_earned"), ("cs15", "cs"), ("xp15", "xp")):
                    first, second = own_at.get(field), rival_at.get(field)
                    if first is not None and second is not None:
                        lane[side][stat] = first - second
            yield lane


def _aggregate(rows):
    count = len(rows)
    result = {"games": count, "wins": sum(own["won"] for own, _, _ in rows)}
    for key in ("gold15", "cs15", "xp15", "kills", "deaths", "assists"):
        samples = [own[key] for own, _, _ in rows if own[key] is not None]
        result[key] = {"value": round(sum(samples) / len(samples), 1) if samples else None, "games": len(samples)}
    for key in ("gold", "cs"):
        differences = [own[key] - opponent[key] for own, opponent, _ in rows
                       if own[key] is not None and opponent[key] is not None]
        result[f"{key}_diff"] = {"value": round(sum(differences) / len(differences), 1) if differences else None,
                                 "games": len(differences)}
    result["blue_games"] = sum(side == "blue" for _, _, side in rows)
    result["blue_wins"] = sum(side == "blue" and own["won"] for own, _, side in rows)
    return result


def champion_details(state, name, source, role=None, as_of=None, league=None, patch=None, archive=None):
    from match_preparation import professional_games

    if source == "pro":
        lanes = professional_lanes()
    elif archive is not None:
        lanes = archive.get("analysis_lanes") or ()
    else:
        lanes = _simulated_lanes(state)
    lanes = [lane for lane in lanes if (not league or lane["league"] == league)
             and (not patch or lane["patch"] == patch)
             and (not as_of or source != "pro" or (lane["date"] and lane["date"] < as_of))]
    key_map = {key: defaultdict(list) for key in ("roles", "sides", "patches", "players", "teams", "matchups")}
    picked = []
    for lane in lanes:
        if role and lane["role"] != role:
            continue
        for side, other in (("blue", "red"), ("red", "blue")):
            own, rival = lane[side], lane[other]
            if own["champion"] != name:
                continue
            sample = (own, rival, side)
            picked.append(sample)
            for key, label in (("roles", lane["role"]), ("sides", side), ("patches", lane["patch"]),
                               ("players", (own["player"], own["player_id"] or own["team"])),
                               ("teams", own["team"]), ("matchups", (lane["role"], rival["champion"]))):
                if label and (not isinstance(label, tuple) or label[0]):
                    key_map[key][label].append(sample)
    bans = total = None
    if source == "pro":
        games = [(a, b) for _, a, b in professional_games() if a["league"] in PRO_LEAGUES and (not as_of or a["day"] < as_of)
                 and (not league or a["league"] == league) and (not patch or a["patch"] == patch_number(patch))]
        total = len(games)
        bans = sum(name in a["bans"] or name in b["bans"] for a, b in games)
    else:
        stats = archive if archive is not None else state
        totals = stats.get("champion_stats", {}).get(name, {})
        bans, total = totals.get("bans", 0), stats.get("total_games_played", 0)
    result = {"summary": _aggregate(picked), "bans": bans, "total": total}
    for key, groups in key_map.items():
        result[key] = [{"name": label[1] if key == "matchups" else label[0] if key == "players" else label,
                        "context": label[0] if key == "matchups" else rows[0][0]["team"] if key == "players" else None,
                        **_aggregate(rows)} for label, rows in groups.items()]
        result[key].sort(key=(lambda item: patch_number(item["name"])) if key == "patches"
                         else (lambda item: (-item["games"], item["name"])))
    return result


def matchup_stats(state, source, role, league, patch, champion, opponent, page):
    lanes = professional_lanes() if source == "pro" else tuple(_simulated_lanes(state))
    leagues = sorted({lane["league"] for lane in lanes if lane["league"]})
    patches = sorted({lane["patch"] for lane in lanes if lane["patch"] and (not league or lane["league"] == league)},
                     key=patch_number, reverse=True)
    options = Counter()
    opponents = defaultdict(list)
    games = []
    for lane in reversed(lanes):
        if (lane["role"] != role or (league and lane["league"] != league) or (patch and lane["patch"] != patch)):
            continue
        for side, other in (("blue", "red"), ("red", "blue")):
            own, rival = lane[side], lane[other]
            options[own["champion"]] += 1
            if own["champion"] != champion or (rival["champion"] == champion and side == "red"):
                continue
            opponents[rival["champion"]].append((own, rival, side))
            if rival["champion"] == opponent:
                games.append({**{key: lane[key] for key in ("id", "patch", "league", "date", "url")},
                              "side": side, "own": own, "opponent": rival})
    pair = opponents[opponent] if opponent in opponents else []
    player_rows = defaultdict(list)
    for own, rival, side in pair:
        for perspective, player, opposing, camp in (("own", own, rival, side),
                                                    ("opponent", rival, own, "red" if side == "blue" else "blue")):
            if player["player"]:
                identity = player["player_id"] or (player["player"], player["team"])
                player_rows[perspective, identity].append((player, opposing, camp))
    players = [{"perspective": perspective, "name": rows[0][0]["player"],
                "teams": sorted({row[0]["team"] for row in rows if row[0]["team"]}), **_aggregate(rows)}
               for (perspective, _), rows in player_rows.items()]
    games.sort(key=lambda game: game["date"] or "", reverse=True)
    return {
        "leagues": leagues, "patches": patches, "champions": sorted(options),
        "opponents": sorted(({"name": name, **_aggregate(rows)} for name, rows in opponents.items()),
                            key=lambda row: (-row["games"], row["name"])),
        "summary": _aggregate(pair),
        "players": sorted(players, key=lambda player: (-player["games"], player["name"])),
        "games": games[(page - 1) * 20:page * 20], "page_size": 20,
    }
