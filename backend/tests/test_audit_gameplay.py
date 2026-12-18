"""Regression tests for the audit, with no external API or live save."""
from copy import deepcopy
import random

import pytest

from app_state import GAME_STATE as game
from matchup_stats import _simulated_lanes
from player_attributes import simulated_profiles
from simulation import _player_performance_score, generate_player_stats
from training import _apply_training_effects, TRAINING_CONFIG


@pytest.mark.parametrize("role,cs,vision", [("TOP", 315, 60), ("JUNGLE", 270, 60), ("SUPPORT", 45, 120)])
def test_roles_share_performance_scale(role, cs, vision):
    line = dict(position=role, cs=cs, vision_score=vision, assists=10)
    assert _player_performance_score(line, True, 30) == 10
    assert _player_performance_score(line, False, 30) == 8
    assert _player_performance_score({}, False, 30) == 0


def test_skill_changes_farm_and_vision_at_fixed_seed():
    original = random.getstate()

    def simulate(level):
        random.seed(2601)
        attrs = {key: {"value": level} for key in ("farm", "lane", "vision")}
        player = {"position": "MID", "name": "test", "attribute_profile": {"attributes": attrs}}
        lines = generate_player_stats({"club": {"roster": ["p"]}}, {"p": player}, "club", True,
                                      32, 18, 12, dict)
        return next(line for line in lines if line["position"] == "MID")

    try:
        low, high = simulate(50), simulate(95)
        assert low["cs"] < high["cs"] and low["vision_score"] < high["vision_score"]
    finally:
        random.setstate(original)


def test_progress_survives_reload_without_compounding(fresh_game):
    import server
    p = next(p for p in game["players"].values() if p["team_id"] == "g2" and p["rating"] < 97)
    p["potential"] = 100
    before = p["rating"]
    for _ in range(5):
        _apply_training_effects(p, TRAINING_CONFIG["scrims"])
    assert p["training_progress"] == .3
    for _ in range(15):
        _apply_training_effects(p, TRAINING_CONFIG["scrims"])
    assert p["rating"] == before + 1
    server.save_state()
    for _ in range(2):
        assert fresh_game.post("/api/saves/1/load").status_code == 200
        loaded = game["players"][p["id"]]
        assert loaded["rating"] == loaded["attribute_profile"]["rating"] == before + 1
        assert loaded["training_progress"] == 1.8


def test_quick_profiles_and_compact_replay(fresh_game):
    assert fresh_game.post("/api/season/simulate").status_code == 200
    summary = fresh_game.get("/api/schedule?summary=true")
    assert all(row["played"] and "match_details" not in row for row in summary.json())
    assert len(summary.content) < len(fresh_game.get("/api/schedule").content) / 5
    match = fresh_game.get("/api/match/" + summary.json()[0]["id"]).json()
    assert "gold_earned" in match["match_details"]["team1_stats"][0]["at_15"]
    spring = {**game, "playoffs_bracket": None, "season": 2027}
    profiles = simulated_profiles(spring)
    supports = {name: p for (name, team, role), p in profiles.items() if team and role == "SUPPORT"}
    assert len(supports) == 10
    assert all("vision" in p["attributes"] and "lane" in p["attributes"] for p in supports.values())
    history = [{"season": 2027, "split_number": 1, "analysis_lanes": list(_simulated_lanes(spring))}]
    summer = {**spring, "current_split": 2, "history": history, "schedule": []}
    assert simulated_profiles(summer) == profiles
    assert not simulated_profiles({**summer, "season": 2028})


def test_legacy_and_slot_overwrite_protection(fresh_game):
    assert fresh_game.post("/api/game/init").status_code == 409
    assert fresh_game.post("/api/saves/1/new", json={"league": "LPL"}).status_code == 409
    assert game["user_team"] == "g2"
    assert fresh_game.post("/api/saves/1/new", json={"league": "LPL", "overwrite": True}).status_code == 200
    assert fresh_game.post("/api/saves/1/restore").status_code == 200
    assert game["user_team"] == "g2" and game["league"] == "LEC"


def test_cancelled_draft_is_not_used_for_quick_match(fresh_game):
    match = next(m for m in game["schedule"] if "g2" in (m["team1"], m["team2"]))
    game["draft_state"] = {"phase": "pick1", "user_picks": [{"champion": "Ahri", "position": "MID"}]}
    result = fresh_game.post("/api/match/simulate", json={"match_id": match["id"]}).json()["match_details"]
    assert len(result["bans"]) == 10
    assert not set(result["bans"]).intersection(p["champion"] for side in (1, 2) for p in result[f"team{side}_stats"])
    assert all(action["order"] is None for action in result["draft_actions"])


def test_scouting_summary_and_quote_match_full_profile(fresh_game):
    client = fresh_game
    summary = client.get("/api/scouting/all?summary=true")
    full = client.get("/api/scouting/all")
    assert len(summary.content) < len(full.content) / 2
    prospect = next(row for row in summary.json() if row.get("attribute_profile"))
    details, = client.get("/api/scouting/all", params={"player_id": prospect["id"]}).json()
    assert details["attribute_profile"]["attributes"]
    for field in ("budget_required", "contract_total", "asking_salary", "asking_price", "rating", "nationalities"):
        assert prospect[field] == details[field]


def test_session_disk_failure_keeps_state_for_retry(client, monkeypatch):
    from pathlib import Path
    import sessions

    session, _ = sessions.create_session("LEC", "host", lambda league: {"league": league})
    with monkeypatch.context() as patch:
        def fail(*args, **kwargs):
            raise OSError("disk full")
        patch.setattr(Path, "write_text", fail)
        assert sessions.save_all_dirty() == 0
        assert session.save_failed and session._dirty
    assert sessions.save_all_dirty() == 1
    assert not session.save_failed and not session._dirty


def test_mirrored_partial_bans():
    from server import _draft_bans
    draft = {"bans": ["Ahri"], "enemy_bans": ["Orianna", "Azir"]}
    assert _draft_bans(draft, False)["bans_by_side"] == {"red": ["Ahri"], "blue": ["Orianna", "Azir"]}
    assert _draft_bans(draft, True)["bans"] == ["Ahri", "Orianna", "Azir"]


def test_three_players_restart_and_failed_split_vote(fresh_game, monkeypatch):
    import sessions
    import server
    from test_mp2_draft_e2e import _bootstrap_pvp_session
    client = fresh_game
    solo = deepcopy(game["teams"])
    info = _bootstrap_pvp_session(client)
    sid = info["sid"]
    session = sessions.get_session(sid)
    a, b = info["tok_a"], info["tok_b"]
    c = client.post("/api/mp2/join", json={"code": session.code, "username": "cam"}).json()["token"]
    team = next(t for t in session.state["teams"] if t not in session.players.values())
    assert client.post(f"/api/mp2/{sid}/team", json={"token": c, "team_id": team}).status_code == 200

    def vote(token, action="split/next"):
        return client.post(f"/api/mp2/{sid}/ready", json={"action": action, "token": token})

    action = "match:" + info["match_id"]
    assert not vote(c, action).json()["fired"]
    assert not vote(a, action).json()["fired"]
    assert vote(b, action).json()["fired"]
    sessions.save_all_dirty()
    assert not vote(a).json()["fired"]
    assert sessions.save_all_dirty() == 1
    sessions._reset_for_tests()
    sessions.load_all()
    session = sessions.get_session(sid)
    assert session.ready["split/next"] == {a}
    assert not vote(b).json()["fired"]
    budget = session.state["teams"][team]["budget"]

    async def fail():
        game["teams"][team]["budget"] = -1
        raise server.HTTPException(409, "test")

    with monkeypatch.context() as patch:
        patch.setattr(server, "advance_to_next_split", fail)
        assert vote(c).status_code == 409
    assert session.state["teams"][team]["budget"] == budget
    assert "split/next" not in session.ready
    session.state["phase"] = "offseason"
    assert not vote(a).json()["fired"] and not vote(c).json()["fired"]
    assert vote(b).json()["fired"]
    assert session.state["current_split"] == 2 and len(session.state["history"]) == 1
    assert game["teams"] == solo and game["user_team"] == "g2"


def test_playoff_pvp_both_drafts_and_next_fearless_game(client):
    import sessions
    from test_mp2_draft_e2e import _bootstrap_pvp_session, _pick_champion_for
    info = _bootstrap_pvp_session(client)
    sid, a, b = info["sid"], info["tok_a"], info["tok_b"]
    session = sessions.get_session(sid)
    match = dict(id="test-bo5", team1=info["team_a"], team2=info["team_b"], round="ub1",
                 best_of=5, team1_wins=0, team2_wins=0, completed=False, games=[])
    session.state.update(phase="playoffs", playoffs_bracket={"matches": [match], "active_rounds": ["ub1"]})
    path = f"/api/mp2/{sid}/draft"
    params = {"session_id": sid, "mp_token": a}
    body = {"match_id": match["id"]}
    assert client.post("/api/playoffs/play", params=params, json=body).status_code == 409
    draft = client.post(path + "/start", json={**body, "token": a}).json()
    for kind, side in draft["sequence"]:
        champion = _pick_champion_for(session, side)
        response = client.post(path + "/action", json={"token": a if side == 1 else b,
                                                      "action": kind, "champion": champion})
        assert response.status_code == 200, response.text
    final = response.json()
    response = client.post("/api/playoffs/play", params=params, json=body)
    assert response.status_code == 200, response.text
    result = response.json()["game"]
    assert result["bans_by_side"] == {"blue": final["bans"]["1"], "red": final["bans"]["2"]}
    assert [act["order"] for act in result["draft_actions"]] == list(range(1, 21))
    assert client.post("/api/playoffs/play", params=params, json=body).status_code == 409
    second = client.post(path + "/start", json={**body, "token": b}).json()
    assert second["step"] == 0 and second["game_number"] == 2
    assert set(second["fearless_excluded"]) == {p["champion"] for side in ("1", "2") for p in final["picks"][side]}
