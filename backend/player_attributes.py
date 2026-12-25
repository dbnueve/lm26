"""Dated, role-normalised ratings from professional match observations."""

import csv
from collections import Counter, defaultdict
from functools import cache, lru_cache
from itertools import groupby
from math import comb, isfinite, sqrt
from pathlib import Path
from statistics import mean, pstdev

from champion_season import POSITIONS

ROOT = Path(__file__).resolve().parent.parent
BASELINE_2026 = "2027-01-01"  # Exclusive cut-off for the historical season used to seed a career.
INTERNATIONAL = {"MSI", "WLDs", "FST", "EWC", "EM", "WLRQ", "WSCI"}
FIELDS = ("kills", "deaths", "assists", "teamkills", "damagetochampions", "totalgold",
          "total cs", "golddiffat15", "xpdiffat15", "csdiffat15", "wardsplaced", "wardskilled",
          "firstbloodkill", "firstbloodassist", "gamelength", "golddiffat10", "xpdiffat10",
          "csdiffat10", "killsat15", "assistsat15", "opp_killsat15", "opp_assistsat15", "teamdeaths")
ATTRIBUTES = {
    "combat": {"participation": .35, "damage": .45, "ka15": .20},
    "farm": {"cs": 1},
    "lane": {"gold15": .30, "xp15": .18, "cs15": .12, "gold10": .20, "xp10": .12, "cs10": .08},
    "vision": {"wards": .65, "clears": .35, "vision_score": 1},
    "aggression": {"first": .55, "kills": .45},
    "survival": {"deaths": .75, "death_share": .25},
    "consistency": {},
    "versatility": {},
}
ROLE_WEIGHTS = {
    "TOP": (30, 15, 35, 5, 0, 15, 0, 0), "JUNGLE": (38, 12, 10, 18, 0, 22, 0, 0),
    "MID": (38, 13, 27, 5, 0, 17, 0, 0), "ADC": (42, 21, 22, 2, 0, 13, 0, 0),
    "SUPPORT": (35, 0, 12, 38, 0, 15, 0, 0),
}


def number(value):
    try:
        value = float(value)
    except (ValueError, TypeError):
        return None
    return value if isfinite(value) else None


def ratio(a, b):
    return a / b if a is not None and b else None


def metrics(row, team):
    k, d, a, tk, damage, gold, cs, gd, xp, cd, wards, clears, fb, fa, length = row[:15]
    g10, x10, c10, k15, a15, ok15, oa15, td = row[15:]
    damage_share, gold_share = ratio(damage, team[4]), ratio(gold, team[5])
    return {
        "participation": ratio(k + a, tk) if k is not None and a is not None else None,
        "damage": damage_share - gold_share if damage_share is not None and gold_share is not None else None,
        "cs": ratio(cs, length), "gold15": gd, "xp15": xp, "cs15": cd,
        "gold10": g10, "xp10": x10, "cs10": c10,
        "ka15": k15 + a15 - ok15 - oa15 if None not in (k15, a15, ok15, oa15) else None,
        "death_share": -d / td if td and d is not None else None,
        "wards": ratio(wards, length), "clears": ratio(clears, length),
        "first": float(bool(fb or fa)) if fb is not None and fa is not None else None,
        "kills": ratio(k, length), "deaths": -d / length if d is not None and length else None,
    }


def opponent_strength(games):
    """Record each team's pre-game strength. All games on a day share a pre-day snapshot."""
    clubs, regions = defaultdict(float), defaultdict(float)
    home = defaultdict(Counter)
    result = {}
    for _, batch in groupby(sorted(games, key=lambda row: row[0]), key=lambda row: row[0]):
        club_changes, region_changes, domestic = Counter(), Counter(), []
        for day, gid, league, blue, red, blue_won in batch:
            a, b = blue, red
            domestic_league = league if league not in INTERNATIONAL else None
            ra, rb = (home[team].most_common(1)[0][0] if home[team] else domestic_league for team in (a, b))
            sa, sb = clubs[a] + regions[ra], clubs[b] + regions[rb]
            result[gid] = {"blue": sb, "red": sa}
            expected = 1 / (1 + 10 ** ((sb - sa) / 400))
            change = blue_won - expected
            club_changes[a] += 24 * change
            club_changes[b] -= 24 * change
            if ra and rb and ra != rb:
                region_changes[ra] += 12 * change
                region_changes[rb] -= 12 * change
            if domestic_league:
                domestic.extend(((a, domestic_league), (b, domestic_league)))
        for team, league in domestic:
            home[team][league] += 1
        for team, change in club_changes.items():
            clubs[team] += change
        for region, change in region_changes.items():
            regions[region] += change
    return result


@cache
def observations():
    samples = []
    for year in (2026,):
        path = ROOT / "data" / f"{year}_LoL_esports_match_data_from_OraclesElixir.csv"
        if not path.is_file():
            continue
        games = defaultdict(dict)
        fixtures = defaultdict(dict)
        participants = {}
        with path.open(encoding="utf-8-sig", newline="") as stream:
            for row in csv.DictReader(stream):
                side = row.get("side", "").casefold()
                gid, day = row.get("gameid"), row.get("date", "")[:10]
                if not gid or not day or side not in ("blue", "red"):
                    continue
                values = tuple(number(row.get(field)) for field in FIELDS)
                if row.get("position") == "team":
                    games[gid][side] = values
                    name = row.get("teamname", "").casefold().strip()
                    if name and row.get("result") in ("0", "1"):
                        fixtures[gid][side] = (day, row["league"], row.get("teamid") or name, int(row["result"]))
                elif row.get("position") in POSITIONS and row.get("playername"):
                    role = POSITIONS[row["position"]]
                    anchor = (row["playername"].casefold(), row["teamname"].casefold(), role)
                    identity = row.get("playerid") or anchor[:2]
                    key = (gid, side, role)
                    participants[key] = (day, row["league"], row["patch"], row["champion"], anchor,
                                         identity, values) if key not in participants else None
        strengths = opponent_strength((blue[0], gid, blue[1], blue[2], red[2], blue[3])
                                      for gid, sides in fixtures.items()
                                      for blue, red in [(sides.get("blue"), sides.get("red"))]
                                      if blue and red and blue[2] != red[2] and blue[3] != red[3])
        for (gid, side, role), entry in participants.items():
            team = games.get(gid, {}).get(side)
            if entry is not None and team is not None:
                day, league, patch, champion, anchor, identity, values = entry
                observed = metrics(values, team)
                observed["_opponent_elo"] = strengths.get(gid, {}).get(side)
                observed["_own_elo"] = strengths.get(gid, {}).get("red" if side == "blue" else "blue")
                samples.append((day, league, patch, champion, anchor, identity, observed))
    return sorted(samples, key=lambda row: row[0])


def _note(z, games):
    # Keep a role's average near the game's existing player-rating scale.
    return max(1, min(100, round(72 + 16 * z * games / (games + 8))))


def _pool_diversity(champions):
    """Expected distinct champions in ten games sampled without replacement."""
    counts = Counter(c.strip().casefold() for c in champions if c and c.strip())
    n = sum(counts.values())
    if n < 10:
        return None
    draws = comb(n, 10)
    return n, sum(draws - comb(n - count, 10) for count in counts.values()) / draws


def _rate_pools(profiles, pools):
    # One observation per player and position, before team aliases are added.
    peers = defaultdict(list)
    for key in profiles:
        if key in pools:
            peers[key[1]].append(pools[key][1])
    norms = {role: (mean(values), max(.5, pstdev(values))) for role, values in peers.items()}
    for key, profile in profiles.items():
        if key not in pools:
            continue
        n, diversity = pools[key]
        center, spread = norms[key[1]]
        # A smaller spread in grades than single-game z-scores limits ceiling effects.
        score = _note(.625 * (diversity - center) / spread, n)
        profile["attributes"]["versatility"] = {
            "games": n, "value": score, "distinct_per_ten": round(diversity, 2),
            "role_average": round(center, 2), "role_size": len(peers[key[1]]),
        }


def _profiles(observed_rows, source, as_of):
    groups = defaultdict(list)
    rows = []
    reference_opponents = []
    for league, patch, champion, anchor, identity, values in observed_rows:
        role = anchor[2]
        keys = ((role, league, patch, champion), (role, league, patch), (role, league), (role,))
        rows.append((anchor, identity, champion, keys, values))
        if values.get("_opponent_elo") is not None:
            reference_opponents.append(values["_opponent_elo"])
        for metric, value in values.items():
            if value is not None and not metric.startswith("_"):
                for key in keys:
                    groups[key, metric].append(value)
    norms = {}
    for key, values in groups.items():
        if len(values) >= 10:
            avg = sum(values) / len(values)
            deviation = sqrt(sum((value - avg) ** 2 for value in values) / len(values))
            norms[key] = avg, deviation
    anchors = defaultdict(set)
    leagues = defaultdict(Counter)
    players = defaultdict(list)
    for anchor, identity, champion, keys, values in rows:
        key = (identity, anchor[2])
        anchors[anchor].add(key)
        leagues[key][keys[0][1]] += 1
        scores = {}
        for metric, value in values.items():
            if value is None or metric.startswith("_"):
                continue
            for context in keys:
                norm = norms.get((context, metric))
                if norm and norm[1]:
                    scores[metric] = max(-3, min(3, (value - norm[0]) / norm[1]))
                    break
        if scores:
            players[key].append((champion, scores, values.get("_opponent_elo"), values.get("_own_elo")))
    profiles = {}
    pools = {}
    opposition_average = mean(reference_opponents) if reference_opponents else 0
    for key, games in players.items():
        if len(games) < 5:
            continue
        measured = defaultdict(list)
        for _, scores, _, _ in games:
            per_game = []
            for name, mix in ATTRIBUTES.items():
                present = [(scores[m], w) for m, w in mix.items() if m in scores]
                if present:
                    value = sum(v * w for v, w in present) / sum(w for _, w in present)
                    measured[name].append(value)
                    per_game.append(value)
            if len(per_game) >= 3:
                measured["consistency"].append(mean(per_game))
        pool = _pool_diversity(champion for champion, *_ in games)
        if pool:
            pools[key] = pool
        attrs = {name: {"value": _note(mean(values), len(values)), "games": len(values)}
                 for name, values in measured.items() if name != "consistency" and len(values) >= 5}
        stability = measured["consistency"]
        if len(stability) >= 10:
            attrs["consistency"] = {"games": len(stability), "value": _note((.65 - pstdev(stability)) / .3, len(stability))}
        weights = ROLE_WEIGHTS[key[1]]
        covered = [(attrs[name]["value"], w) for name, w in zip(ATTRIBUTES, weights) if name in attrs and w]
        if len(covered) >= 3:
            avg = sum(value * w for value, w in covered) / sum(w for _, w in covered)
            opponents = [elo for _, _, elo, _ in games if elo is not None]
            own = [elo for _, _, _, elo in games if elo is not None]
            # Xenesis expresses difficulty in rating units using κ=800 as a fallback.
            # Use LM26's 16-point scale, with the same small-sample shrinkage as the skill scores.
            adjustment = ((mean(opponents) - opposition_average) * 16 / 800
                          * len(opponents) / (len(opponents) + 8)) if opponents else 0
            # A team's pre-match strength is a partial proxy for help from teammates.
            # Limit its weight because the player also contributed to that Elo.
            context = max(-2, min(2, (opposition_average - mean(own)) / 160)) if own else 0
            rating = max(1, min(100, round(avg + adjustment)))
            profiles[key] = {"attributes": attrs, "rating": rating, "rating_raw": round(avg),
                             "team_context": round(context, 2),
                             "opponent_adjustment": rating - round(avg), "opponent_games": len(opponents),
                             "opponent_elo": round(1500 + mean(opponents)) if opponents else None, "games": len(games),
                             "as_of": as_of, "source": source, "position": key[1]}
    _rate_pools(profiles, pools)
    by_role = defaultdict(list)
    by_league = defaultdict(list)
    for key, profile in profiles.items():
        league = leagues[key].most_common(1)[0][0]
        profile["sample_league"] = league
        by_role[key[1]].append(profile["rating"])
        by_league[key[1], league].append(profile["rating"])
    for key, profile in profiles.items():
        for label, cohort in (("role", by_role[key[1]]), ("league", by_league[key[1], profile["sample_league"]])):
            profile[label + "_rank"] = 1 + sum(r > profile["rating"] for r in cohort)
            profile[label + "_size"] = len(cohort)
    result = {anchor: profiles[key] for anchor, keys in anchors.items() if len(keys) == 1
              for key in keys if key in profiles}
    identities = defaultdict(set)
    for (name, _, role), keys in anchors.items():
        identities[name, role].update(key[0] for key in keys)
    for (name, _, role), profile in tuple(result.items()):
        if len(identities[name, role]) == 1:
            key = name, None, role
            if key not in result or result[key]["games"] < profile["games"]:
                result[key] = profile
    return result


def career_profile(profile, reference):
    """Use match evidence to move a career rating off its established reference."""
    performance = profile["rating_raw"]
    adj = profile["opponent_adjustment"]
    games = profile["games"]
    confidence = games / (games + 25)
    change = round(max(-10, min(10, (performance - 72 + profile.get("team_context", 0)) * confidence)))
    opposition = round(max(-5, min(5, adj * confidence)))
    raw = max(1, min(100, reference + change))
    rating = max(1, min(100, raw + opposition))
    return {**profile, "rating_reference": reference, "rating_performance": performance,
            "sample_weight": round(100 * confidence),
            "performance_adjustment": raw - reference, "rating_raw": raw,
            "opponent_adjustment": rating - raw, "rating": rating}


@lru_cache(maxsize=10)
def rating_snapshot(as_of):
    """Use strictly earlier rows for both player averages and reference groups."""
    return _profiles((row[1:] for row in observations() if row[0].startswith("2026-") and row[0] < as_of),
                     "Oracle’s Elixir · saison 2026", as_of)


def simulated_profiles(state):
    from matchup_stats import _simulated_lanes

    # Group by split as well as match ID, since playoff IDs repeat.
    games = defaultdict(list)
    for entry in state.get("history") or ():
        if entry.get("season") == state.get("season") and entry.get("split_number") != state.get("current_split"):
            for lane in entry.get("analysis_lanes") or ():
                if lane.get("duration"):
                    games[entry.get("split_number"), lane["id"]].append(lane)
    domestic = sorted(state.get("schedule") or (), key=lambda m: (m.get("week", 0), m.get("day") or 0))
    for lane in _simulated_lanes({**state, "schedule": domestic}):
        games[state.get("current_split"), lane["id"]].append(lane)
    strengths = opponent_strength(
        (i, gid, lanes[0]["league"], lanes[0]["blue"]["team"], lanes[0]["red"]["team"],
         int(lanes[0]["blue"]["won"])) for i, (gid, lanes) in enumerate(games.items()))
    rows = []
    for gid, lanes in games.items():
        for lane, side in ((lane, side) for lane in lanes for side in ("blue", "red")):
            line = lane[side]
            if not line["player"]:
                continue
            kills = sum(row[side]["kills"] or 0 for row in lanes)
            duration = number(lane["duration"])
            values = {
                "participation": ratio((line["kills"] or 0) + (line["assists"] or 0), kills),
                "vision_score": ratio(line.get("vision_score"), duration),
                "damage": ratio(line.get("damage"), duration),
                "gold": ratio(line["gold"], duration), "cs": ratio(line["cs"], duration),
                "gold15": line["gold15"], "xp15": line["xp15"], "cs15": line["cs15"],
                "kills": ratio(line["kills"], duration),
                "deaths": -line["deaths"] / duration if line["deaths"] is not None and duration else None,
                "_opponent_elo": strengths.get(gid, {}).get(side),
                "_own_elo": strengths.get(gid, {}).get("red" if side == "blue" else "blue"),
            }
            anchor = (line["player"].casefold(), (line["team"] or "").casefold(), lane["role"])
            rows.append((lane["league"], lane["patch"], line["champion"], anchor,
                         line["player_id"] or anchor[:2], values))
    return _profiles(rows, "Matchs joués dans la sauvegarde", None)


def profile_for(player, as_of):
    if not player or player.get("is_newgen"):
        return None
    snapshot = rating_snapshot(as_of)
    name = (player.get("name") or "").casefold()
    team = (player.get("source_team") or player.get("current_team") or player.get("team") or "").casefold()
    role = player.get("position")
    return snapshot.get((name, team, role)) or snapshot.get((name, None, role))


def simulated_profile_for(profiles, player, team):
    name, role = player["name"].casefold(), player["position"]
    return profiles.get((name, (team or "").casefold(), role)) or profiles.get((name, None, role))


def shortlist(players, incumbent, as_of, mode, base=None):
    base = base or profile_for(incumbent, as_of)
    if not base:
        return []
    results = []
    for player in players:
        if player.get("position") != incumbent.get("position") or player.get("id") == incumbent.get("id"):
            continue
        profile = player.get("attribute_profile") or profile_for(player, as_of)
        if not profile:
            continue
        a, b = base["attributes"], profile["attributes"]
        shared = a.keys() & b.keys()
        if len(shared) < 3:
            continue
        differences = {k: b[k]["value"] - a[k]["value"] for k in sorted(shared)}
        if mode == "gap":
            weights = {k: max(0, 78 - a[k]["value"]) for k in shared}
            total = sum(weights.values())
            score = sum(differences[k] * weights[k] for k in shared) / total if total else profile["rating"] - base["rating"]
        elif mode in ("lane", "teamfight", "vision", "flex"):
            focus = {"lane": ("lane", "farm"), "teamfight": ("combat", "survival"),
                     "vision": ("vision", "survival"), "flex": ("versatility", "consistency")}[mode]
            if not set(focus).issubset(b):
                continue
            score = mean(b[name]["value"] for name in focus)
        else:
            score = -sqrt(mean(v * v for v in differences.values()))
        results.append((score, player, profile, differences))
    return sorted(results, key=lambda row: (-row[0], -row[2]["rating"], row[1]["id"]))
