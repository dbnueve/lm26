import finances
import server
from app_state import GAME_STATE


def test_allocation_is_annual_and_capped():
    ref = {"rating": 80, "budget": 3_000_000}
    team = {"budget": 2_900_000}
    finances.allocate_yearly_budget(team, ref, 2027)
    assert team["season_income"] == 100_000
    assert team["budget"] == ref["budget"]
    team["budget"] -= 500_000
    finances.allocate_yearly_budget(team, ref, 2027)
    assert team["budget"] == 2_500_000
    assert len(team["financial_ledger"]) == 1
    team["budget"] = 0
    finances.allocate_yearly_budget(team, ref, 2028)
    assert team["budget"] == 5 * finances.annual_salary(80)


def test_prizes_follow_elimination_not_seed_and_pay_clubs_once(monkeypatch):
    teams = {tid: {"id": tid, "budget": 0} for tid in "abcd"}
    GAME_STATE.update(teams=teams, user_team=None)
    monkeypatch.setattr(server, "ranked_teams", lambda state: list(teams.values()))
    bracket = {"champion": "c", "matches": [
        {"round": "lb_final", "team1": "a", "team2": "d", "winner": "d"},
        {"round": "grand_final", "team1": "c", "team2": "d", "winner": "c"},
    ]}
    server._distribute_split_prize_money(bracket)
    server._distribute_split_prize_money(bracket)
    for rank, tid in enumerate("cdab", 1):
        assert teams[tid]["budget"] == finances.PRIZE_MONEY[rank]
        assert len(teams[tid]["financial_ledger"]) == 1
