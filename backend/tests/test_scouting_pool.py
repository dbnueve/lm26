from scouting_pool import available_prospects, evidence, identity, public_nationality, signed_nationality


def test_scouting_rating_recalculates_2026_without_overwriting_player_data(fresh_game):
    from app_state import GAME_STATE
    from persistence import save_state
    from player_attributes import BASELINE_2026, career_profile, profile_for

    pool = GAME_STATE["erl_players"]
    prospect = next(player for player in pool.values() if player.get("attribute_profile"))
    unobserved = next(player for player in pool.values() if player.get("is_newgen"))
    day = BASELINE_2026
    profile = career_profile(profile_for(prospect, day), prospect["rating_seed"])
    assert profile["games"] >= 5 and profile["as_of"] == day
    assert prospect["rating"] == profile["rating"]

    # Emulate an older save with the original ratings and a followed prospect.
    player_id = prospect["id"]
    kept = {key: prospect[key] for key in ("nationality", "age", "potential")}
    former_season_rating = unobserved["rating"]
    prospect["rating"] = 65
    prospect.pop("attribute_profile")
    starter_ratings = {pid: p["rating"] for pid, p in GAME_STATE["players"].items()}
    GAME_STATE["teams"]["g2"]["scouting_watchlist"] = [player_id]
    save_state()

    assert fresh_game.post("/api/saves/1/load").status_code == 200
    assert fresh_game.get("/api/scouting/watchlist").json() == [player_id]
    restored = GAME_STATE["erl_players"][player_id]
    assert restored["rating"] == profile["rating"]
    assert restored["attribute_profile"] == profile
    assert {key: restored[key] for key in kept} == kept
    assert GAME_STATE["erl_players"][unobserved["id"]]["rating"] == former_season_rating
    assert {pid: p["rating"] for pid, p in GAME_STATE["players"].items()} == starter_ratings
    api_player = next(player for player in fresh_game.get("/api/scouting/all").json() if player["id"] == player_id)
    assert api_player["scouting_evidence"]["games"] == profile["games"]
    assert api_player["scouting_evidence"]["as_of"] == day
    assert "potential" not in api_player
    assert len(api_player["potential_range"]) == 2


def test_scouting_keeps_watched_identity_and_distinguishes_homonyms():
    first = {"id": "1", "name": " Player ", "nationality": "FR", "league": "EM"}
    duplicate = {"id": "2", "name": "player", "nationality": "fr", "league": "EM"}
    homonym = {"id": "3", "name": "Player", "nationality": "KR", "league": "LCKC"}
    pool = [first, duplicate, homonym]
    assert available_prospects(pool, [], ["2"]) == [duplicate, homonym]
    assert available_prospects(pool, [{**duplicate, "team_id": "g2"}]) == [homonym]


def test_scouting_evidence_does_not_infer_unknown_origins():
    assert evidence({"is_newgen": True}) == {"source": "generated"}
    assert evidence({"name": "Identité absente"}) == {"source": "unknown"}


def test_scouting_uses_sourced_nationality_without_copying_guesses_to_recruits():
    thayger = {"name": "Thayger", "current_team": "Galions", "nationality": "PL"}
    assert public_nationality(thayger)["nationality"] == "ES"
    assert public_nationality(thayger)["nationality_source"].endswith("/Thayger")
    assert public_nationality({**thayger, "current_team": "Autre club"})["nationality"] is None
    unknown = {"name": "Prospect inconnu", "nationality": "PL"}
    signed = {**unknown, **signed_nationality(unknown)}
    assert signed["nationality"] is None and identity(signed) == identity(unknown)


def test_scouting_matches_wiki_nationality_to_the_player_and_club():
    oddie = {"name": "Oddie", "current_team": "Estral Esports", "nationality": "BR"}
    assert public_nationality(oddie)["nationality"] == "PE"
    assert public_nationality(oddie)["nationality_source"].startswith("https://liquipedia.net/")
    assert public_nationality({**oddie, "current_team": "Autre club"})["nationality"] is None

    asilah = {"name": "Asilah", "current_team": "Contingent Esports"}
    assert public_nationality(asilah)["nationalities"] == ["MA", "CA"]
