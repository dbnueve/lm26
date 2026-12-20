from career_development import honours, split_objective


def test_domestic_award_excludes_international_games():
    rows = [{"id": str(i), "blue": {"player_id": "p", "team": "A", "player": "P", "performance": 7,
                                     "won": True, "kills": i}, "red": {"team": "B"}} for i in range(6)]
    rows[-1].update(international=True, competition="msi")
    archive = honours({"teams": {"a": {"name": "A"}},
                       "history": [{"champion": "A", "analysis_lanes": rows}]}, "a")
    assert archive["careers"][0]["games"] == 6 and archive["careers"][0]["titles"] == 1
    assert archive["awards"][0]["games"] == 5
    assert archive["international"]["msi"]["kills"] == 5


def test_board_adapts_after_two_completed_splits():
    teams = {i: {"elo": 1500-i} for i in range(8)}
    assert split_objective(teams, 2) == 4
    assert split_objective(teams, 2, [{"rank": 2, "target": 4}]*2) == 3
    assert split_objective(teams, 2, [{"rank": 7, "target": 4}]*2) == 5
