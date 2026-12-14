from grid_draft_history import DraftHistory, history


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
