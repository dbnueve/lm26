"""Career-only estimates, based on the matches and practice already played."""
from collections import Counter, defaultdict

DUOS = (("ADC", "SUPPORT"), ("JUNGLE", "MID"), ("JUNGLE", "SUPPORT"), ("JUNGLE", "TOP"))


def pairs(lineup):
    for left, right in DUOS:
        if lineup.get(left) and lineup.get(right):
            yield left, right, "|".join(sorted((lineup[left], lineup[right])))


def practice_together(team, lineup, focus=None):
    history = team.setdefault("duo_practice", {})
    focus_roles = {"top": {"TOP"}, "mid": {"MID"}, "bot": {"ADC", "SUPPORT"}}
    for left, right, key in pairs(lineup):
        if focus and not focus_roles[focus].intersection((left, right)):
            continue
        history[key] = min(40, history.get(key, 0) + 1)


def coordination(team, lineup):
    counts = team.get("duo_practice", {})
    return sum(counts.get(key, 0) / (counts.get(key, 0) + 12) for _, _, key in pairs(lineup)) / 2


def record_rivalry(club, opponent, won, rows, players):
    results = club.setdefault("head_to_head", {}).setdefault(opponent["id"], [])
    results[:] = (results + [won])[-8:]
    if len(results) < 4 or min(sum(results), results.count(False)) < 2:
        return
    delta = 2 if won else -1
    for row in rows:
        player = players.get(row.get("player_id"))
        if player:
            player["moral"] = min(100, max(0, player.get("moral", 75) + delta))
    return f"{sum(results)} victoires en {len(results)} manches contre {opponent['name']}. Moral des participants {delta:+d}."


def retirement_due(player):
    """Career rule for veterans at the end of their contract only."""
    age = player.get("age")
    if not age or player.get("contract_years", 0) > 0:
        return False
    form = player.get("last_split_perf")
    return age >= 36 or (age >= 33 and form is not None and form < 5.5)


def age_prospects(pool):
    for pid, player in list(pool.items()):
        if not player.get("is_newgen"):
            continue
        player["age"] += 1
        if player["age"] > 23:
            del pool[pid]
            continue
        reserve = player.get("reserve_stats") or {}
        bonus = int(reserve.get("games", 0) >= 5 and reserve["wins"] * 2 >= reserve["games"])
        gain = min(max(0, player["potential"] - player["rating"]), (3 if player["age"] <= 20 else 1) + bonus)
        player["rating"] += gain
        player["rating_seed"] = player["rating"]


def prospect_range(player, weeks):
    rating = player["rating"]
    centre = max(rating, player.get("potential") or rating)
    radius = max(2, 8 - 2 * weeks)
    return [max(rating, centre - radius), min(100, centre + radius)]


def develop(player):
    """Reassess upside after a completed year. Changes stay inside the save."""
    age = player.get("age")
    form = player.get("avg_perf")
    if age is None or form is None or len(player.get("perf_history") or []) < 5:
        return
    change = (1 if age < 23 and form >= 6.5 else -1 if age >= 29 or form < 4.5 else 0)
    player["potential"] = min(100, max(player["rating"], (player.get("potential") or player["rating"]) + change))
    if age >= 30 and form < 6:
        player["rating_seed"] = max(1, player.get("rating_seed", player["rating"]) - 1)
    growth = player.setdefault("skill_growth", {})
    attrs = (player.get("attribute_profile") or {}).get("attributes", {})
    if len(attrs) >= 5 and len(player["perf_history"]) >= 10:
        if age <= 24 and form >= 6:
            weakest = min(attrs, key=lambda k: attrs[k]["value"])
            growth[weakest] = min(8, growth.get(weakest, 0) + .75)
        elif age >= 29 and form < 6:
            growth["aggression"] = max(-8, growth.get("aggression", 0) - .75)
        elif form >= 7:
            growth["survival"] = min(8, growth.get("survival", 0) + .5)
    if age < 23 and form >= 6.5:
        focus = {"SUPPORT": "vision", "JUNGLE": "aggression", "ADC": "farm",
                 "TOP": "lane", "MID": "combat"}.get(player.get("position"), "consistency")
        growth[focus] = min(8, growth.get(focus, 0) + 1)
    elif age >= 30 and form < 6:
        growth["combat"] = max(-8, growth.get("combat", 0) - 1)
    elif age >= 25 and form >= 7:
        growth["consistency"] = min(8, growth.get("consistency", 0) + 1)


def split_objective(teams, team_id, previous=None):
    ranked = sorted(teams, key=lambda key: (-(teams[key].get("elo") or 1500), key))
    expected = ranked.index(team_id) + 1
    target = min(len(teams), 2 if expected <= 2 else 4 if expected <= 4 else 6)
    if previous:
        # Ask for one extra place after beating expectations twice in a row.
        recent = previous[-2:]
        if len(recent) == 2 and all(r["rank"] < r["target"] for r in recent):
            target = max(1, target - 1)
        elif len(recent) == 2 and all(r["rank"] > r["target"] for r in recent):
            target = min(len(teams), target + 1)
    return target


def honours(state, team_id):
    """Only completed splits count towards records and championship rosters."""
    titles, duels, moves = Counter(), defaultdict(Counter), []
    records = {}
    awards, international, careers, international_awards = [], {}, {}, []
    club = state["teams"][team_id]["name"]
    for split in state.get("history", []):
        label = split.get("split_label")
        for move in split.get("moves", []):
            moves.append({**move, "split": label})
        champion = split.get("champion")
        participants = set()
        scores = defaultdict(list)
        tournament_scores = defaultdict(list)
        games = set()
        for lane in split.get("analysis_lanes", []):
            for side, other in (("blue", "red"), ("red", "blue")):
                row = lane[side]
                pid = row.get("player_id")
                if pid and row.get("player"):
                    career = careers.setdefault(pid, {"name": row["player"], "games": 0, "wins": 0, "teams": []})
                    spells = career.setdefault("splits", {})
                    season = spells.setdefault(label or "—", {"games": 0, "wins": 0})
                    season["games"] += 1
                    season["wins"] += int(bool(row.get("won")))
                    career["games"] += 1
                    career["wins"] += int(bool(row.get("won")))
                    if row.get("team") and row["team"] not in career["teams"]:
                        career["teams"].append(row["team"])
                    if not lane.get("international") and row.get("performance") is not None:
                        scores[pid].append(row["performance"])
                if lane.get("international"):
                    competition = lane.get("competition") or "International"
                    if pid and row.get("player") and row.get("performance") is not None:
                        tournament_scores[competition, pid].append(row["performance"])
                    if row.get("kills") is not None and row["kills"] > international.get(competition, {}).get("kills", -1):
                        international[competition] = {"kills": row["kills"], "name": row.get("player"),
                                                      "champion": row.get("champion"), "split": label}
                if not lane.get("international") and row.get("team") == champion and row.get("player_id") and row.get("player"):
                    participants.add((row["player_id"], row["player"]))
                if row.get("team") != club:
                    continue
                opponent = lane[other].get("team")
                if opponent and lane["id"] not in games:
                    games.add(lane["id"])
                    duels[opponent]["wins" if row.get("won") else "losses"] += 1
                for metric in ("kills", "assists", "cs", "vision_score"):
                    value = row.get(metric)
                    if value is not None and value > records.get(metric, {}).get("value", -1):
                        records[metric] = {"value": value, "name": row.get("player"), "split": label,
                                           "opponent": opponent, "champion": row.get("champion")}
        for competition in sorted({key[0] for key in tournament_scores}):
            ranked = [(sum(values)/len(values), len(values), pid) for (event, pid), values
                      in tournament_scores.items() if event == competition and len(values) >= 5]
            if ranked:
                average, games_played, pid = max(ranked)
                international_awards.append({"split": label, "event": competition, "player": careers[pid]["name"],
                                             "games": games_played, "average": round(average, 2)})
        titles.update(participants)
        eligible = [(sum(values) / len(values), len(values), pid) for pid, values in scores.items() if len(values) >= 5]
        if eligible:
            average, n, pid = max(eligible)
            awards.append({"split": label, "player": careers[pid]["name"], "games": n, "average": round(average, 2)})
    rival = max(duels, key=lambda key: (min(duels[key]["wins"], duels[key]["losses"]),
                                       sum(duels[key].values()), key), default=None)
    for (pid, _), n in titles.items():
        careers[pid]["titles"] = n
    return {"records": records, "moves": moves[::-1], "awards": awards[::-1],
            "retirements": [row for split in reversed(state.get("history", [])) for row in split.get("retirements", [])],
            "international": international, "international_awards": international_awards[::-1], "careers": sorted(careers.values(), key=lambda p: -p["games"]),
            "rival": {"team": rival, **duels[rival]} if rival and sum(duels[rival].values()) >= 4 else None,
            "champions": [{"id": pid, "name": name, "titles": n}
                          for (pid, name), n in sorted(titles.items(), key=lambda pair: (-pair[1], pair[0][1]))[:10]]}
