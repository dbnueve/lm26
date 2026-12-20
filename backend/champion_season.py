"""Published Riot patches and professional champion observations for LM26."""

import csv
import json
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import date, timedelta
from functools import cache, lru_cache
from pathlib import Path

ROOT = Path(__file__).parent
RELEASES = tuple(date(2026, month, day) for month, day in (
    (1, 8), (1, 22), (2, 4), (2, 19), (3, 4), (3, 18),
    (4, 1), (4, 15), (4, 29), (5, 13), (5, 28), (6, 10),
    (6, 24), (7, 15), (7, 29), (8, 12), (8, 26), (9, 10),
    (9, 23), (10, 7), (10, 21), (11, 4), (11, 18), (12, 9),
))
POSITIONS = {"top": "TOP", "jng": "JUNGLE", "mid": "MID", "bot": "ADC", "sup": "SUPPORT"}
LEAGUES = {"WORLDS": "WLDS", "FIRST STAND": "FST"}


def patch_number(patch):
    match = re.fullmatch(r"(\d+)\.(\d+)(?:\.\d+)?", patch or "")
    return tuple(map(int, match.groups())) if match else (0, 0)


def patch_context(state, *, week=None, scope=None):
    """Translate a save's virtual week into a dated Riot patch."""
    split = state.get("current_split", 1)
    year = state.get("season", 2026)
    scheduled_match = week is not None
    week = max(1, week or state.get("current_week", 1))
    international = state.get("international") or {}
    if scope is None and state.get("phase") == "offseason" and international and not international.get("completed"):
        scope = international.get("type")
    if year > 2026:
        day = date(2026, 12, 12)
    elif (scope or "").lower() == "msi":
        day = date(2026, 7, 12)
    elif (scope or "").lower() == "worlds":
        day = date(2026, 10, 20)
    elif split == 2 and not scheduled_match and international.get("completed"):
        day = date(2026, 12, 12)
    elif split == 1:
        day = min(date(2026, 6, 23), date(2026, 1, 18) + timedelta(days=14 * (week - 1)))
    else:
        day = min(date(2026, 10, 6), date(2026, 7, 20) + timedelta(days=8 * (week - 1)))
    active = max(i for i, released in enumerate(RELEASES, 1) if released <= day)
    return {"patch": f"16.{active:02}", "patch_label": f"26.{active:02}",
            "dd_version": f"16.{active}.1", "patch_date": day.isoformat()}


@cache
def riot_catalogues():
    changes = json.loads((ROOT / "riot_champions_2026.json").read_text(encoding="utf-8"))["patches"]
    catalogues = {}
    champions = {}
    for version, delta in changes.items():
        champions = {name: info for name, info in champions.items() if name not in delta["removed"]}
        champions.update(delta["updated"])
        catalogues[version] = champions
    return catalogues


def _key(value):
    return "".join(char for char in unicodedata.normalize("NFKC", value or "").casefold() if char.isalnum())


def record_champion_game(pool, champion, won, kills, deaths, assists):
    if not champion:
        return
    totals = pool.setdefault(champion, Counter())
    totals["games"] = totals.get("games", 0) + 1
    if won is not None:
        totals["result_games"] = totals.get("result_games", 0) + 1
        totals["wins"] = totals.get("wins", 0) + won
    if all(isinstance(value, int) for value in (kills, deaths, assists)):
        totals["kda_games"] = totals.get("kda_games", 0) + 1
        totals["kda_total"] = totals.get("kda_total", 0) + (kills + assists) / max(deaths, 1)


def champion_pool_summary(pool):
    ranked = sorted(pool.items(), key=lambda item: (-item[1]["games"], item[0]))
    return {
        name: {"games": totals["games"],
               "winrate": round(100 * totals["wins"] / totals["result_games"], 1) if totals.get("result_games") else None,
               "kda": round(totals["kda_total"] / totals["kda_games"], 2) if totals.get("kda_games") else None}
        for name, totals in ranked
    }


def _integer(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return int(number) if number.is_integer() and number >= 0 else None


@cache
def _observations():
    players = defaultdict(lambda: defaultdict(dict))
    team_games = defaultdict(Counter)
    picks = defaultdict(Counter)
    wins = defaultdict(Counter)
    bans = defaultdict(Counter)
    for year in (2025, 2026):
        path = ROOT.parent / "data" / f"{year}_LoL_esports_match_data_from_OraclesElixir.csv"
        if not path.is_file():
            continue
        seen = set()
        with path.open(encoding="utf-8-sig", newline="") as stream:
            for row in csv.DictReader(stream):
                league = row["league"].upper()
                patch = patch_number(row["patch"])
                day = row["date"][:10]
                if not day or not patch[0]:
                    continue
                position = POSITIONS.get(row["position"])
                club = _key(row["teamname"])
                group = (league, patch)
                if row["position"] == "team":
                    identity = (row["gameid"], row["side"])
                    if identity in seen:
                        continue
                    seen.add(identity)
                    team_games[group][day] += 1
                    for champion in {row[f"ban{i}"] for i in range(1, 6)} - {""}:
                        bans[group][day, champion] += 1
                elif position and row["champion"]:
                    champion = row["champion"]
                    picks[group][day, position, champion] += 1
                    if row["result"] == "1":
                        wins[group][day, position, champion] += 1
                    identity = (row["gameid"], row["playerid"])
                    if all(identity) and row["playername"] and identity not in seen:
                        seen.add(identity)
                        history = players[_key(row["playername"])][row["playerid"]]
                        won = row["result"] == "1" if row["result"] in {"0", "1"} else None
                        record_champion_game(history, (day, patch, club, position, champion), won,
                                             *(_integer(row[key]) for key in ("kills", "deaths", "assists")))
    return players, team_games, picks, wins, bans


def _resolve_player_history(histories, team, position):
    prior = [matches for matches in histories if matches]
    if len(prior) > 1:
        club = _key(team)
        matching = [matches for matches in prior if club and any(key[2] == club for key in matches)]
        prior = matching or prior
        if len(prior) > 1:
            prior = [matches for matches in prior if any(key[3] == position for key in matches)]
    return prior[0] if len(prior) == 1 else {}


@lru_cache(maxsize=16384)
def yearly_player_pool(name, team, position, year, *, at_position=False):
    identities = _observations()[0].get(_key(name), {})
    prefix = f"{year}-"
    matches = _resolve_player_history(
        ({key: count for key, count in history.items() if key[0].startswith(prefix)}
         for history in identities.values()), team, position,
    )
    totals = defaultdict(Counter)
    for (_, _, _, role, champion), stats in matches.items():
        if not at_position or role == position:
            totals[champion].update(stats)
    return champion_pool_summary(totals)


@lru_cache(maxsize=16384)
def dated_experience(name, team, position, patch, day):
    identities = _observations()[0].get(_key(name), {})
    cutoff = patch_number(patch)
    matches = _resolve_player_history(
        ({key: count for key, count in history.items() if key[0] < day and key[1] <= cutoff}
         for history in identities.values()), team, position,
    )
    if not matches:
        return {}
    available = riot_catalogues()[f"16.{cutoff[1]}.1"]
    recent = (date.fromisoformat(day) - timedelta(days=120)).isoformat()
    counts = Counter()
    totals = defaultdict(Counter)
    for (played, _, _, role, champion), stats in matches.items():
        if champion not in available or role != position:
            continue
        count = stats["games"]
        totals[champion].update(stats)
        if played >= recent:
            counts[champion] += count
    return {champ: {**summary, "recent": counts[champ]} for champ, summary in champion_pool_summary(totals).items()}


@lru_cache(maxsize=16384)
def observed_pool(name, team, position, patch, day):
    history = dated_experience(name, team, position, patch, day)
    counts = {c: s["recent"] for c, s in history.items() if s["recent"]}
    career = {c: s["games"] for c, s in history.items()}
    ranked = counts or career
    return tuple(sorted(ranked.items(), key=lambda item: (-item[1], item[0]))[:6])


def experience_for(player, position):
    context = player.get("champion_pool_context")
    if not context or player.get("is_newgen"):
        return {}
    patch, day, club = context[:3]
    return dated_experience(player.get("name"), club, position, patch, day)


def playable_pool(player, position, eligible, season):
    """Keep simulated experience separate from the archived professional pool."""
    pool = list(dict.fromkeys(c for c in player.get("champion_pool", ()) if c in eligible))
    season_data = player.get("simulated_champion_season") or {}
    if season > 2026 and season_data.get("year") == season:
        counts = season_data.get("games_by_position", {}).get(position, {})
        pool.extend(c for c in counts if c in eligible and c not in pool)
    practice = player.get("scrim_champion_games", {}).get(position, {})
    pool.extend(c for c, n in practice.items() if n >= 2 and c in eligible and c not in pool)
    return pool


def mastery(player, position, champion, *, practice=True):
    """Gameplay estimate. Never use the full-year player-card totals for draft decisions."""
    data = experience_for(player, position).get(champion, {})
    historical = data.get("games", 0)
    recent = data.get("recent", 0)
    annual = player.get("simulated_champion_season") or {}
    current = annual if annual.get("year") == player.get("champion_pool_year") else {}
    played = current.get("games_by_position", {}).get(position, {}).get(champion, 0)
    stats = current.get("results_by_position", {}).get(position, {}).get(champion, {})
    practice = player.get("scrim_champion_games", {}).get(position, {}).get(champion, 0) if practice else 0
    years = max(0, (player.get("champion_pool_year") or 2026) - 2026)
    retention = .65 ** years
    weight = (.35 * historical + .65 * recent) * retention + played
    if not weight and not practice:
        return None
    results = stats.get("result_games", 0)
    offset = ((data.get("winrate") or 0) / 100 - .5) * historical if data.get("winrate") is not None else 0
    offset = offset * retention + stats.get("wins", 0) - .5 * results
    score = 50 + 34 * weight / (weight + 7) + 18 * offset / (historical * retention + results + 12)
    return round(min(100, score + min(4, practice) * 4), 1)


def mastery_table(player):
    role = player["position"]
    names = set(experience_for(player, role))
    names.update(player.get("champion_pool_year_stats", {}))
    names.update(player.get("scrim_champion_games", {}).get(role, {}))
    return {name: score for name in sorted(names) if (score := mastery(player, role, name)) is not None}


@lru_cache(maxsize=256)
def professional_meta(league, patch, day):
    """Use the latest observable league patch, with a pre-patch role history."""
    _, team_games, picks, wins, bans = _observations()
    cutoff = patch_number(patch)
    league = LEAGUES.get(league.upper(), league.upper())
    eligible = {group: sum(n for played, n in rows.items() if played < day)
                for group, rows in team_games.items() if group[1] <= cutoff}
    eligible = {group: n for group, n in eligible.items() if n}
    available = riot_catalogues()[f"16.{cutoff[1]}.1"]
    actual = max((group[1] for group in eligible if group[0] == league), default=None)
    if (league, cutoff) in eligible:
        groups = [(league, cutoff)]
    elif any(group[1] == cutoff for group in eligible):
        groups = [group for group in eligible if group[1] == cutoff]
    elif actual:
        groups = [(league, actual)]
    else:
        actual = max((group[1] for group in eligible), default=None)
        groups = [group for group in eligible if group[1] == actual]
    games = sum(eligible[group] for group in groups) // 2
    role_counts, picked, won, banned = Counter(), Counter(), Counter(), Counter()
    for group in eligible:
        for (played, position, champion), count in picks[group].items():
            if played < day:
                role_counts[position, champion] += count
                if group in groups:
                    picked[position, champion] += count
        if group not in groups:
            continue
        for (played, position, champion), count in wins[group].items():
            if played < day:
                won[position, champion] += count
        for (played, champion), count in bans[group].items():
            if played < day:
                banned[champion] += count
    total_picks = Counter()
    for (_, champion), count in picked.items():
        total_picks[champion] += count
    source_patch = groups[0][1] if groups else None
    source = {"games": games, "league": groups[0][0] if len(groups) == 1 else None,
              "patch": f"{source_patch[0]}.{source_patch[1]:02}" if source_patch else None}
    meta = {position: [] for position in (*POSITIONS.values(), "UNASSIGNED")}
    for champion, info in available.items():
        role_games = {position: role_counts[position, champion] for position in POSITIONS.values()}
        main_role = max(role_games, key=role_games.get)
        roles = [
            position for position, games_at_role in role_games.items()
            if picked[position, champion] or (
                games_at_role and (position == main_role or games_at_role >= max(3, role_games[main_role] * 0.1))
            )
        ]
        for position in roles or ["UNASSIGNED"]:
            count = picked[position, champion]
            presence = (total_picks[champion] + banned[champion]) * 100 / games if games else 0
            meta[position].append({
                "name": champion, "riot_id": info["id"], "tags": info["tags"], "picks": count,
                "role_games": role_games.get(position, 0),
                "bans": banned[champion], "winrate": round(won[position, champion] * 100 / count, 1) if count else 0,
                "presence": round(presence, 1),
                "tier": "S" if presence >= 50 else "A" if presence >= 25 else "B" if presence >= 10 else "C",
            })
    for entries in meta.values():
        entries.sort(key=lambda entry: (-entry["picks"], -entry["presence"], entry["name"]))
    return meta, source


def save_meta(state, baseline, source):
    """Reuse the patch catalogue, with only completed games from the save."""
    if state.get("season", 2026) <= 2026:
        return baseline, source
    samples = [state]
    if state.get("total_games_played", 0) < 20:
        samples += state.get("history", [])[-1:]
    total = sum(s.get("total_games_played", 0) for s in samples)
    if not total:
        return baseline, source
    result = {role: [] for role in baseline}
    catalogue = {item["name"]: item for entries in baseline.values() for item in entries}
    for role, entries in baseline.items():
        seen = {entry["name"] for entry in entries}
        flex = {name for s in samples for name, row in s.get("champion_stats", {}).items()
                if row.get("positions", {}).get(role) and name in catalogue and name not in seen}
        for entry in [*entries, *(catalogue[name] for name in sorted(flex))]:
            rows = [s.get("champion_stats", {}).get(entry["name"], {}) for s in samples]
            count = sum(r.get("positions", {}).get(role, 0) for r in rows)
            wins = sum(r.get("role_wins", {}).get(role, 0) for r in rows)
            bans = sum(r.get("bans", 0) for r in rows)
            picks = sum(r.get("picks", 0) for r in rows)
            presence = round((picks + bans) * 100 / total, 1)
            known = all("role_wins" in r or not r.get("positions", {}).get(role) for r in rows)
            rate = wins / count if count and known else sum(r.get("wins", 0) for r in rows) / max(picks, 1)
            result[role].append(dict(entry, picks=count, role_games=count, bans=bans,
                                     winrate=round(rate * 100, 1) if count else 0, presence=presence,
                                     tier="S" if presence >= 50 else "A" if presence >= 25 else "B" if presence >= 10 else "C"))
        result[role].sort(key=lambda row: (-row["picks"], -row["presence"], row["name"]))
    return result, dict(source, games=total, simulated=True, patch=None)
