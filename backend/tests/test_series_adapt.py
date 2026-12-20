from draft_ai import flex_assignment, series_threats


def test_flex_only_when_both_roles_legal():
    picks = [{"champion": "A", "position": "MID"}, {"champion": "B", "position": "TOP"}]
    meta = {"TOP": [{"name": "A"}], "MID": []}
    def score(role, name):
        return int(role == "TOP" and name == "A")
    flex_assignment(picks, meta, score)
    assert picks[0]["position"] == "MID"
    meta["MID"].append({"name": "B"})
    flex_assignment(picks, meta, score)
    assert [(p["champion"], p["position"]) for p in picks] == [("A", "TOP"), ("B", "MID")]


def test_fearless_targets_next_choice_of_dangerous_role():
    match = {"games": [{"team2_stats": [{"position": "MID", "kills": 7, "deaths": 1}]}]}
    assert series_threats(match, 1) == {}
    assert series_threats(match, 2) == {"MID": 6}
