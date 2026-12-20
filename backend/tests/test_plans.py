from tactics import adapt_plan


def test_ai_game_two_targets_previous_carry_and_respects_orientation():
    previous = {"team2_stats": [{"position": "TOP", "kills": 7, "deaths": 1}]}
    plan = {"strong_side": "bot"}
    answer = adapt_plan(plan, previous, 0, [], [])
    assert answer["strong_side"] == "top" and answer["jungle_pathing"] == "bot_to_top"
    assert adapt_plan(plan, previous, 1, [], [])["strong_side"] == "bot"
    assert plan == {"strong_side": "bot"}


def test_ai_uses_split_push_into_teamfight_composition():
    result = adapt_plan({}, None, 1, [{"champion": "Jax"}], [{"champion": "Ornn"}, {"champion": "Azir"}])
    assert result["ahead"] == "split" and result["dragon"] == "trade"
