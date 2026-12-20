from training import scrim_review


def test_series_review_uses_every_game_and_distinguishes_missing_gold():
    review = scrim_review({"series": [{"gold_diff_15": 500, "won": False},
                                      {"gold_diff_15": -300, "won": True}, {"won": True}]})
    assert review["games"] == 3 and review["mean_gap"] == 100
    assert review["ahead"] == review["lost_leads"] == 1
    assert scrim_review({})["mean_gap"] is None
