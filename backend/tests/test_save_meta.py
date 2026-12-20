from champion_season import save_meta


def test_meta_uses_only_played_matches_and_preserves_catalogue():
    base = {"MID": [{"name": "Ahri", "picks": 19}], "TOP": []}
    state = {"season": 2026, "total_games_played": 2, "champion_stats": {
        "Ahri": {"picks": 2, "positions": {"MID": 1, "TOP": 1}, "wins": 1, "role_wins": {"MID": 1}}}}
    assert save_meta(state, base, {})[0] is base
    state["season"] += 1
    meta, source = save_meta(state, base, {})
    assert source["simulated"] and meta["MID"][0]["winrate"] == 100
    assert meta["TOP"][0]["winrate"] == 0
    assert not base["TOP"] and base["MID"][0]["picks"] == 19
