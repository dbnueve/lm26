from champion_season import observed_pool, patch_context, patch_number, professional_meta, riot_catalogues


def test_published_catalogue_changes_between_splits():
    spring = patch_context({"season": 2026, "current_split": 1, "current_week": 1})
    later = patch_context({"season": 2026, "current_split": 1, "current_week": 2})
    summer = patch_context({"season": 2026, "current_split": 2, "current_week": 1})
    catalogues = riot_catalogues()
    assert len(catalogues) == 24
    assert spring["patch_label"] == "26.01"
    assert later["patch_label"] == "26.02"
    assert summer["patch_label"] == "26.14"
    assert "Locke" not in catalogues["16.12.1"]
    assert catalogues["16.13.1"]["Locke"]["stats"]["hp"] > 0
    assert patch_context({}, scope="MSI")["patch"] == "16.13"
    assert patch_context({}, scope="Worlds")["patch"] == "16.20"
    assert patch_context({"season": 2027})["patch"] == "16.24"


def test_player_pool_and_league_sample_only_use_observed_matches():
    early = observed_pool("Caps", "G2 Esports", "MID", "16.01", "2026-01-18")
    late = observed_pool("Caps", "G2 Esports", "MID", "16.24", "2026-12-12")
    assert early and late and early != late
    assert "Locke" not in dict(early)
    assert all(count > 0 for _, count in late)
    assert not observed_pool("Caps", "G2 Esports", "SUPPORT", "16.01", "2026-01-18")
    meta, source = professional_meta("LEC", "16.01", "2026-01-18")
    assert source["league"] == "LEC" and source["games"] > 0
    assert sum(champion["picks"] for champion in meta["MID"]) == 2 * source["games"]
    assert len({champion["name"] for role in meta.values() for champion in role}) == 172


def test_api_keeps_historical_grid_reference_separate_from_game_patch(fresh_game):
    from app_state import GAME_STATE

    states = fresh_game.get("/api/game/state").json()
    draft = fresh_game.post("/api/draft/start").json()
    assert draft["patch"] == states["patch"] == "16.01"
    assert patch_number(draft["grid_patch"]) <= patch_number(draft["patch"])
    future = fresh_game.post("/api/draft/start", json={"patch": "16.16"})
    assert future.status_code == 422
    rejected = fresh_game.post("/api/draft/action", json={"action": "ban", "champion": "Locke"})
    assert rejected.status_code == 400
    assert "Locke" not in fresh_game.get("/api/champions/catalogue").json()["champions"]
    GAME_STATE["season"] = 2027
    historical = fresh_game.post("/api/draft/start", json={"patch": "16.16"}).json()
    assert historical["grid_patch"] == "16.16"
    assert historical["patch"] == "16.24"


def test_playing_the_week_updates_patch_and_pool_after_reload(fresh_game):
    roster = fresh_game.get("/api/teams/g2").json()["players"]
    caps = next(player for player in roster if player["name"] == "Caps")
    games_before = caps["champion_pool_games"]
    schedule = fresh_game.get("/api/schedule").json()
    matches = [match for match in schedule if match["week"] == 1 and "g2" in (match["team1"], match["team2"])]
    assert matches
    for match in sorted(matches, key=lambda match: match.get("day", 1)):
        response = fresh_game.post("/api/match/simulate", json={"match_id": match["id"]})
        assert response.status_code == 200, response.text
    assert fresh_game.get("/api/game/state").json()["patch_label"] == "26.02"
    assert fresh_game.post("/api/saves/1/load").status_code == 200
    assert fresh_game.get("/api/game/state").json()["patch_label"] == "26.02"
    refreshed = fresh_game.get(f"/api/players/{caps['id']}").json()
    assert refreshed["champion_pool_games"] != games_before


def test_player_card_replaces_pro_stats_with_current_simulated_season(fresh_game):
    from app_state import GAME_STATE
    from server import record_simulated_champion_game

    def caps():
        return next(player for player in fresh_game.get("/api/teams/g2").json()["players"] if player["name"] == "Caps")

    historical = caps()["champion_pool_year_stats"]["Ahri"]
    assert historical["games"] == 15
    assert 0 < historical["winrate"] < 100 and historical["kda"] > 0
    assert caps()["champion_signature"] == "Ahri"

    GAME_STATE["season"] = 2027
    assert caps()["champion_pool_year_stats"] == {}
    assert caps()["champion_signature"] is None
    match = next(match for match in fresh_game.get("/api/schedule").json()
                 if match["week"] == 1 and "g2" in (match["team1"], match["team2"]))
    assert fresh_game.post("/api/match/simulate", json={"match_id": match["id"]}).status_code == 200
    fixture = next(game for game in GAME_STATE["schedule"] if game["id"] == match["id"])
    side = 1 if fixture["team1"] == "g2" else 2
    row = next(stat for stat in fixture["match_details"][f"team{side}_stats"] if stat["player_name"] == "Caps")
    expected = {row["champion"]: {"games": 1, "winrate": 100 if fixture["winner"] == "g2" else 0,
                                 "kda": round((row["kills"] + row["assists"]) / max(1, row["deaths"]), 2)}}
    assert caps()["champion_pool_year_stats"] == expected
    assert caps()["champion_signature"] == row["champion"]
    assert fresh_game.post("/api/saves/1/load").status_code == 200
    assert caps()["champion_pool_year_stats"] == expected

    # A save from before signature tracking already has its aggregate totals.
    GAME_STATE.pop("simulated_champion_roles_year")
    for player in GAME_STATE["players"].values():
        if player.get("simulated_champion_season"):
            player["simulated_champion_season"].pop("games_by_position")
    assert caps()["champion_pool_year_stats"] == expected
    assert caps()["champion_signature_games"] == 1

    # Emulate an older save with recorded games but no yearly totals.
    GAME_STATE.pop("simulated_champion_stats_year")
    GAME_STATE.pop("simulated_champion_roles_year")
    for player in GAME_STATE["players"].values():
        player.pop("simulated_champion_season", None)
        player.pop("champion_pool_year_stats", None)
    assert caps()["champion_pool_year_stats"] == expected
    athlete = GAME_STATE["players"][caps()["id"]]
    other_champion = "Orianna" if row["champion"] != "Orianna" else "Ahri"
    for _ in range(3):
        record_simulated_champion_game(athlete, 2027, {**row, "position": "TOP", "champion": other_champion}, False)
    assert caps()["champion_signature"] == row["champion"]
    for _ in range(2):
        record_simulated_champion_game(athlete, 2027, {**row, "champion": other_champion}, False)
    assert caps()["champion_signature"] == other_champion
    assert caps()["champion_signature_games"] == 2
    GAME_STATE["current_split"] = 2
    GAME_STATE["schedule"] = []
    assert caps()["champion_signature"] == other_champion
    GAME_STATE["season"] = 2028
    assert caps()["champion_pool_year_stats"] == {}
    assert caps()["champion_signature"] is None
