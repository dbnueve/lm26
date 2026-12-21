import draft_ai
from transfer_market import term_salary


def test_duo_bias_excludes_future_and_unidentified_games(monkeypatch):
    rows = []
    for game in range(10):
        for role, champion in (("ADC", "Jinx"), ("SUPPORT", "Rell")):
            rows.append({"role": role, "date": "2026-03-01" if game < 5 else "2026-04-01",
                         "id": game + 1, "patch": "16.01",
                         "blue": {"champion": champion, "won": game < 5, "gold15": None},
                         "red": {"champion": role, "won": game >= 5}})
    rows.extend([{**r, "id": None} for r in rows])
    monkeypatch.setattr("matchup_stats.professional_lanes", lambda: rows)
    draft_ai._lane_history.cache_clear()
    try:
        context = {"patch_date": "2026-04-01", "patch": "16.01"}
        assert draft_ai.duo_bias(context, "Jinx", [{"champion": "Rell"}]) == 1.2
        context["patch_date"] = "2026-04-02"
        assert draft_ai.duo_bias(context, "Jinx", [{"champion": "Rell"}]) == 0
    finally:
        draft_ai._lane_history.cache_clear()


def test_salary_reflects_role_and_security():
    player = {"age": 20, "rating": 80}
    assert term_salary(player, {}, True, 3) > term_salary(player, {}, True, 2)
    player["age"] = 28
    assert term_salary(player, {}, True, 1) > term_salary(player, {}, True, 2)
    assert term_salary(player, {}, False, 2) > term_salary(player, {}, True, 2)
