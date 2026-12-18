"""Shared regular-season rules for every competition and simulation mode."""
from collections import Counter


def weeks(state):
    return max((m["week"] for m in state.get("schedule", ())),
               default=max(1, len(state["teams"]) - 1))


def standings(state):
    """Break equal records by wins within the tied group, then by stable id."""
    teams = state["teams"]
    records = {tid: (-team["wins"], team["losses"]) for tid, team in teams.items()}
    direct = Counter()
    for match in state["schedule"]:
        a, b = match["team1"], match["team2"]
        if match["played"] and records.get(a) == records.get(b):
            direct[match["winner"]] += 1
    return sorted(teams.values(), key=lambda t: (*records[t["id"]], -direct[t["id"]], t["id"]))
