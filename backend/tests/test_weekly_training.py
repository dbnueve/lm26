import pytest

from app_state import GAME_STATE


def test_weekly_scrims_train_champions_once_and_keep_official_results_separate(fresh_game):
    expected = fresh_game.get("/api/training/program").json()
    assert not expected["configured"]
    team = GAME_STATE["teams"]["g2"]
    fixtures = sorted((m for m in GAME_STATE["schedule"] if m["week"] == 1 and "g2" in (m["team1"], m["team2"])),
                      key=lambda m: m.get("day", 1))
    opponents = {club for match in fixtures for club in (match["team1"], match["team2"]) if club != "g2"}
    body = {"season": expected["season"], "split": expected["split"], "week": 1, "repeat": True, "sessions": [
        {"activity": "scrims", "focus_lane": "mid", "picks": {"MID": "Ahri"}},
        {"activity": "scrims", "focus_lane": "top", "picks": {"TOP": "Jax"}},
        {"activity": "rest"},
    ]}
    invalid = {**body, "sessions": [{**body["sessions"][0], "picks": {"MID": "Ahri", "TOP": "Ahri"}}, *body["sessions"][1:]]}
    assert fresh_game.put("/api/training/program", json=invalid).status_code == 422
    saved = fresh_game.put("/api/training/program", json=body)
    assert saved.status_code == 200, saved.text
    plan = saved.json()
    scrim_opponents = [s["opponent_id"] for s in plan["sessions"] if s["activity"] == "scrims"]
    assert len(set(scrim_opponents)) == 2 and not opponents.intersection(scrim_opponents)
    assert not plan["reports"]
    response = fresh_game.post("/api/match/simulate", json={"match_id": fixtures[0]["id"]})
    assert response.status_code == 200, response.text
    record = fresh_game.get("/api/training/program", params={"week": 1}).json()
    scrims = [report for report in record["reports"] if report["activity"] == "scrims"]
    assert record["locked"] and len(record["reports"]) == 3
    assert [report["opponent_id"] for report in scrims] == scrim_opponents
    for report, role, champion in zip(scrims, ("MID", "TOP"), ("Ahri", "Jax")):
        pick = next(p for p in report["lineup"] if p["position"] == role)
        assert pick["focus"] and pick["champion"] == champion
    caps_id = next(pid for pid in team["roster"] if GAME_STATE["players"][pid]["position"] == "MID")
    assert GAME_STATE["players"][caps_id]["scrim_champion_games"]["MID"] == {"Ahri": 1}
    assert team["wins"] + team["losses"] == 1
    assert sum(entry["amount"] for entry in team["financial_ledger"] if entry["label"] == "Entraînement · Scrims") == -100000
    assert fresh_game.put("/api/training/program", json=body).status_code == 409
    assert fresh_game.post("/api/saves/1/load").status_code == 200
    if len(fixtures) > 1:
        response = fresh_game.post("/api/match/simulate", json={"match_id": fixtures[1]["id"]})
        assert response.status_code == 200, response.text
    assert GAME_STATE["players"][caps_id]["scrim_champion_games"]["MID"] == {"Ahri": 1}
    assert fresh_game.get("/api/training/program", params={"week": 1}).json()["reports"] == record["reports"]
    assert fresh_game.get("/api/training/program", params={"week": 2}).json()["configured"]


def test_paid_weekly_training_falls_back_to_rest_without_debit(fresh_game):
    from server import _prepare_match_training, patch_context

    team = GAME_STATE["teams"]["g2"]
    snapshot = fresh_game.get("/api/training/program").json()
    result = fresh_game.put("/api/training/program", json={
        "season": snapshot["season"], "split": snapshot["split"], "week": 1,
        "sessions": [{"activity": "scrims"}, {"activity": "off"}, {"activity": "off"}],
    })
    assert result.status_code == 200, result.text
    team["budget"] = 0
    fixture = next(m for m in GAME_STATE["schedule"] if m["week"] == 1 and team["id"] in (m["team1"], m["team2"]))
    _prepare_match_training(fixture, patch_context(GAME_STATE, week=1))
    assert team["budget"] == 0
    report = fresh_game.get("/api/training/program").json()["reports"][0]
    assert (report["status"], report["reason"], report["cost"]) == ("rest", "budget", 0)


def test_scrim_practice_bonus_is_position_specific_and_capped(fresh_game):
    from draft_ai import calculate_draft_advantage

    roster = GAME_STATE["teams"]["g2"]["roster"]
    mid = next(GAME_STATE["players"][pid] for pid in roster if GAME_STATE["players"][pid]["position"] == "MID")
    pick = {"picks": [{"position": "MID", "champion": "Ahri"}]}
    baseline = calculate_draft_advantage(pick, "g2", "kc")
    mid["scrim_champion_games"] = {"TOP": {"Ahri": 9}, "MID": {"Ahri": 1}}
    assert calculate_draft_advantage(pick, "g2", "kc") - baseline == pytest.approx(0.25)
    mid["scrim_champion_games"]["MID"]["Ahri"] = 8
    assert calculate_draft_advantage(pick, "g2", "kc") - baseline == pytest.approx(1.0)
