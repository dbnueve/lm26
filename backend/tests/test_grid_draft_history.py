from grid_draft_history import DraftHistory, history


def test_pick_order_uses_turn_not_map_side_or_future_results(monkeypatch):
    import grid_draft_history as grid
    labels = {}
    games = []
    for i, (day, patch, opening) in enumerate([
        ("2026-01-03", "16.1", "JUNGLE"), ("2026-01-05", "16.1", "SUPPORT"),
        ("2026-01-04", "16.2", "SUPPORT"),
    ]):
        games.append({"game_id": i, "scheduled": day, "league": "LEC", "patch": patch})
        labels[i] = (day, [opening, "ADC", "SUPPORT"])
    monkeypatch.setattr(grid, "_games", lambda: games)
    monkeypatch.setattr(grid, "_role_labels", lambda: labels)
    grid._order_counts.cache_clear()
    try:
        draft = {"step": 6, "grid_as_of": "2026-01-05", "grid_patch": "16.1", "grid_league": "LEC"}
        roles = ["JUNGLE", "ADC", "SUPPORT"]
        weights = grid.pick_order(draft, roles)
        assert weights["JUNGLE"] > weights["SUPPORT"] == weights["ADC"] > 0
        assert grid.pick_order(dict(draft, user_side="red"), roles) == weights
        assert grid.pick_order(dict(draft, step=7), roles)["ADC"] > weights["ADC"]
        assert grid.pick_order(dict(draft, step=8), ["SUPPORT"]) == {"SUPPORT": 1}
        assert grid.pick_order(dict(draft, grid_as_of="2026-01-03"), roles) == {}
    finally:
        grid._order_counts.cache_clear()


def test_grid_bias_compares_the_right_patch_team_camp_and_slot():
    def game(patch, blue, red, actions):
        return {"patch": patch, "league": "LEC", "teams": {"blue": blue, "red": red}, "actions": actions}

    own = ["1", "Club A"]
    opponent = ["2", "Club B"]
    records = [
        game("16.16", own, opponent, [[1, "blue", "ban", "Ahri"], [7, "blue", "pick", "Wukong"]]),
        game("16.16", opponent, own, [[2, "red", "ban", "Wukong"], [8, "red", "pick", "Ahri"]]),
        game("16.17", own, opponent, [[1, "blue", "ban", "Sejuani"]]),
    ]
    catalogue = DraftHistory(records)
    blue = catalogue.profile("16.16", "LEC", None, "Club A", "blue")
    red = catalogue.profile("16.16", "LEC", None, "Club A", "red")
    newer = catalogue.profile("16.17", "LEC", None, "Club A", "blue")

    assert blue.evidence("Ahri", "ban") == {"count": 1, "games": 1, "scope": "équipe"}
    assert blue.bias("Wukong", "pick", 7) > blue.bias("Wukong", "pick", 9)
    assert red.bias("Ahri", "pick", 8) > red.bias("Wukong", "pick", 8)
    assert newer.evidence("Ahri", "ban") is None


def test_published_catalogue_covers_both_g2_sides_and_verified_team_aliases():
    catalogue = history()
    patch = "16.17"
    assert patch in catalogue.patches("LEC")
    blue = catalogue.profile(patch, "LEC", "g2", "G2 Esports", "blue")
    red = catalogue.profile(patch, "LEC", "g2", "G2 Esports", "red")
    assert blue.baseline.games == red.baseline.games > 0
    assert blue.team.games > 0 and red.team.games > 0
    assert any(catalogue.profile(patch, "LCS", "tl", "Team Liquid", "blue").team.games
               for patch in catalogue.patches("LCS"))
