from career_development import record_rivalry, age_prospects, honours


def test_rivalry_and_generation():
    team, players = {}, {"p": {"moral": 80}}
    for won in (True, False, False, True):
        event = record_rivalry(team, {"id": "b", "name": "B"}, won, [{"player_id": "p"}], players)
    assert event and players["p"]["moral"] == 82
    pool = {"a": dict(is_newgen=True, age=19, rating=70, potential=72), "b": dict(is_newgen=True, age=23)}
    age_prospects(pool)
    assert pool["a"]["rating"] == 72 and "b" not in pool


def test_msi_award():
    lanes = [{"id": str(i), "international": True, "competition": "MSI",
              "blue": dict(player_id="p", player="A", performance=8), "red": {}} for i in range(5)]
    archive = honours({"teams": {"a": {"name": "A"}}, "history": [{"analysis_lanes": lanes}]}, "a")
    assert archive["international_awards"][0]["average"] == 8 and not archive["awards"]
