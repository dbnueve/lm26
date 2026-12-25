from player_attributes import _pool_diversity, _rate_pools


def test_only_known_picks_count_and_rare_picks_are_weighted():
    assert _pool_diversity(["A"] * 9 + [None, " "]) is None
    assert _pool_diversity(["A", " a "] * 5) == (10, 1)
    assert _pool_diversity(["A"] * 19 + ["B"]) == (20, 1.5)
    assert _pool_diversity(["A", "B"] * 10)[1] > 1.99


def test_rate_against_same_role_only_without_changing_overall():
    keys = [(i, "MID") for i in range(3)] + [(3, "TOP")]
    profiles = {key: {"attributes": {}, "rating": 80} for key in keys}
    _rate_pools(profiles, dict(zip(keys, [(50, 5), (50, 7), (50, 9), (50, 5)])))
    scores = [p["attributes"]["versatility"]["value"] for p in profiles.values()]
    assert scores[0] < scores[1] == scores[3] == 72 < scores[2] < 100
    assert all(p["rating"] == 80 for p in profiles.values())


def test_legacy_solo_save_recomputes_profiles_and_preserves_contracts(fresh_game):
    import json
    from app_state import GAME_STATE
    from save_paths import get_save_path

    path = get_save_path(1)
    data = json.loads(path.read_text(encoding="utf-8"))
    data.pop("save_version", None)
    data["player_rating_snapshot"][0] = 5
    ids = {}
    for collection in ("players", "erl_players"):
        player = next(p for p in data[collection].values()
                      if p.get("attribute_profile", {}).get("attributes", {}).get("versatility"))
        ids[collection] = player["id"]
        player["attribute_profile"]["attributes"]["versatility"] = {"games": 30, "value": 100}
    path.write_text(json.dumps(data), encoding="utf-8")
    assert fresh_game.post("/api/saves/1/load").status_code == 200
    for collection, pid in ids.items():
        player = GAME_STATE[collection][pid]
        assert "distinct_per_ten" in player["attribute_profile"]["attributes"]["versatility"]
        assert player["rating"] == data[collection][pid]["rating"]
        assert player.get("contract_years") == data[collection][pid].get("contract_years")
    assert GAME_STATE["teams"]["g2"]["budget"] == data["teams"]["g2"]["budget"]
