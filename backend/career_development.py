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
    if age < 23 and form >= 6.5:
        focus = {"SUPPORT": "vision", "JUNGLE": "aggression", "ADC": "farm",
                 "TOP": "lane", "MID": "combat"}.get(player.get("position"), "consistency")
        growth[focus] = min(8, growth.get(focus, 0) + 1)
    elif age >= 30 and form < 6:
        growth["combat"] = max(-8, growth.get("combat", 0) - 1)
    elif age >= 25 and form >= 7:
        growth["consistency"] = min(8, growth.get("consistency", 0) + 1)


def split_objective(teams, team_id):
    ranked = sorted(teams, key=lambda key: (-(teams[key].get("elo") or 1500), key))
    expected = ranked.index(team_id) + 1
    return min(len(teams), 2 if expected <= 2 else 4 if expected <= 4 else 6)


def honours(state, team_id):
    """Only completed splits count towards records and championship rosters."""
    titles, duels, moves = Counter(), defaultdict(Counter), []
    records = {}
    club = state["teams"][team_id]["name"]
    for split in state.get("history", []):
        label = split.get("split_label")
        for move in split.get("moves", []):
            moves.append({**move, "split": label})
        champion = split.get("champion")
        participants = set()
        games = set()
        for lane in split.get("analysis_lanes", []):
            for side, other in (("blue", "red"), ("red", "blue")):
                row = lane[side]
                if row.get("team") == champion and row.get("player_id") and row.get("player"):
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
        titles.update(participants)
    rival = max(duels, key=lambda key: (min(duels[key]["wins"], duels[key]["losses"]),
                                       sum(duels[key].values()), key), default=None)
    return {"records": records, "moves": moves[::-1],
            "rival": {"team": rival, **duels[rival]} if rival and sum(duels[rival].values()) >= 4 else None,
            "champions": [{"id": pid, "name": name, "titles": n}
                          for (pid, name), n in sorted(titles.items(), key=lambda pair: (-pair[1], pair[0][1]))[:10]]}
