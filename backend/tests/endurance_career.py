"""Long release check. Run explicitly with pytest tests/endurance_career.py."""
from collections import Counter
from statistics import median

from test_career_year import _career_through_worlds


def audit_split(index, state):
    budgets, payroll, problems = [], [], []
    seen = set()
    for tid, team in state["teams"].items():
        ids = team["roster"]
        players = [state["players"][pid] for pid in ids]
        assert not seen.intersection(ids) and len(ids) == len(set(ids))
        seen.update(ids)
        assert all(p["team_id"] == tid for p in players)
        starters = Counter(p["position"] for p in players if p["is_starter"])
        if starters != Counter(["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"]):
            problems.append((tid, dict(starters)))
        budgets.append(team["budget"])
        payroll.append(sum(p["salary"] for p in players))
    print(index, "cash min/median/max", min(budgets), median(budgets), max(budgets),
          "annual payroll median", median(payroll), "lineups", problems, flush=True)
    return problems


def test_five_years_and_twenty_reloads(fresh_game):
    problems = []
    _career_through_worlds(fresh_game, 5, lambda i, state: problems.extend(audit_split(i, state)))
    assert not problems


def test_five_years_at_checkpoints(fresh_game, monkeypatch):
    """Same API journey with disk writes batched just before the 20 explicit reloads."""
    import server
    persist = server._persistence_save_state
    request = fresh_game.request

    def checkpoint(method, path, **kwargs):
        if path == "/api/saves/1/load":
            persist()
        return request(method, path, **kwargs)

    monkeypatch.setattr(server, "_persistence_save_state", lambda: None)
    monkeypatch.setattr(fresh_game, "request", checkpoint)
    problems = []
    _career_through_worlds(fresh_game, 5, lambda i, state: problems.extend(audit_split(i, state)))
    assert not problems
