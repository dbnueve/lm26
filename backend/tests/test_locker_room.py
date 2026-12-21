import pytest

from app_state import GAME_STATE
from locker_room import invite, after_game, active


@pytest.mark.parametrize("kept", [True, False])
def test_one_promise_resolves_only_on_actual_participation(fresh_game, kept):
    team = GAME_STATE["teams"]["g2"]
    player = GAME_STATE["players"][team["roster"][0]]
    player["moral"] = 65
    invite(team, player)
    msg = active(team)[0]
    url = f"/api/inbox/{msg['id']}/decision"
    assert fresh_game.post(url + "?choice=invalid").status_code == 422
    assert fresh_game.post(url + "?choice=start").status_code == 200
    assert fresh_game.post(url + "?choice=start").status_code == 409
    after_game(team, [{"player_id": player["id"]}] if kept else [], True)
    after_game(team, [], True)
    assert player["moral"] == (71 if kept else 56)
    assert msg["outcome"] and not active(team)


def test_rest_is_private_and_effect_applied_once(fresh_game):
    team = GAME_STATE["teams"]["g2"]
    player = GAME_STATE["players"][team["roster"][0]]
    player.update(fatigue=50, moral=55)
    after_game(team, [], False)
    after_game(team, [], False)
    msg = active(team)[0]
    url = f"/api/inbox/{msg['id']}/decision?choice=rest"
    msg["recipient"] = "fnc"
    assert fresh_game.post(url).status_code == 404
    msg["recipient"] = "g2"
    assert fresh_game.post(url).status_code == 200
    assert fresh_game.post(url).status_code == 409
    assert (player["fatigue"], player["moral"]) == (42, 57)
