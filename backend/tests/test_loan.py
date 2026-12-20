from app_state import GAME_STATE


def test_loan_is_reserved_for_substitutes_and_locks_promotion(fresh_game):
    club = GAME_STATE["teams"]["g2"]
    first = GAME_STATE["players"][club["roster"][0]]
    assert fresh_game.post("/api/roster/loan/" + first["id"]).status_code == 409
    player = {**first, "id": "academy-test", "academy": True, "is_starter": False, "promised_role": "sub"}
    GAME_STATE["players"][player["id"]] = player
    club["roster"].append(player["id"])
    url = "/api/roster/loan/academy-test"
    assert fresh_game.post(url).status_code == 200
    assert fresh_game.post(url).status_code == 409
    assert fresh_game.post("/api/roster/swap", json={"player1_id": first["id"], "player2_id": player["id"]}).status_code == 409
