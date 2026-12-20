from champion_season import playable_pool


def test_new_picks_respect_season_role_and_bans():
    p = {"champion_pool": ["Azir"], "scrim_champion_games": {"MID": {"Ahri": 2, "Ryze": 1}},
         "simulated_champion_season": {"year": 2027, "games_by_position": {"MID": {"Sylas": 3}, "TOP": {"Jax": 8}}}}
    valid = {"Ahri", "Ryze", "Sylas", "Jax"}
    assert playable_pool(p, "MID", valid, 2027) == ["Sylas", "Ahri"]
    assert playable_pool(p, "MID", valid, 2028) == ["Ahri"]
    assert p["champion_pool"] == ["Azir"]
