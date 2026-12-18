"""Regression cases for save isolation and league-specific careers."""
import random

import pytest

from app_state import GAME_STATE as game, state
from save_paths import get_save_path
from test_career_year import _call, _finish_playoffs, _finish_international


def test_bad_slot_and_write_failure_leave_previous_game_playable(fresh_game, monkeypatch):
    client = fresh_game
    path = get_save_path(2)
    path.write_text("{", encoding="utf-8")
    assert client.get("/api/saves").json()[1]["damaged"]
    assert client.post("/api/saves/2/load").status_code == 500
    assert client.post("/api/saves/2/new").status_code == 409
    assert path.read_text() == "{"
    with monkeypatch.context() as patch:
        def fail(*args, **kwargs):
            raise OSError("disk full")
        write = type(path).write_text
        def write_slot(target, *args, **kwargs):
            if target == get_save_path(3).with_suffix(".tmp"):
                return fail()
            return write(target, *args, **kwargs)
        patch.setattr(type(path), "write_text", write_slot)
        assert client.post("/api/saves/3/new").status_code == 507
    assert state.active_slot == 1 and game["user_team"] == "g2"
    assert not get_save_path(3).exists()


def test_restore_and_cold_scouting_keep_budget_and_isolate_history(fresh_game):
    import server
    client = fresh_game
    game["teams"]["g2"]["budget"] = 1234567
    game["user_elo_log"] = [{"test": True}]
    server.save_state()
    game["initialized"] = False
    assert client.get("/api/scouting/all").status_code == 200
    assert game["teams"]["g2"]["budget"] == 1234567
    server.save_state()
    get_save_path(1).write_text("{", encoding="utf-8")
    assert client.post("/api/saves/1/restore").status_code == 200
    assert game["teams"]["g2"]["budget"] == 1234567
    assert client.post("/api/saves/2/new", json={"league": "LPL"}).status_code == 200
    assert not game.get("user_elo_log") and not game.get("international")
    assert client.get("/api/game/state").json()["league"] == "LPL"


@pytest.mark.parametrize("league", ["LEC", "LCK", "LPL", "LCS", "CBLOL"])
@pytest.mark.parametrize("quick", [True, False])
def test_two_splits_by_league(client, league, quick):
    initial = random.getstate()
    random.seed(2601)
    try:
        _call(client, "POST", "/saves/1/new", json={"league": league})
        club = next(iter(game["teams"]))
        _call(client, "POST", "/teams/select/" + club)
        for split in (1, 2):
            _call(client, "POST", "/season/start")
            schedule = game["schedule"]
            weeks = len(game["teams"]) - 1
            assert len(schedule) == weeks * (weeks + 1)
            assert _call(client, "GET", "/training/program", params={"week": weeks})["weeks"] == weeks
            assert client.get("/api/training/program", params={"week": weeks + 1}).status_code == 422
            team = game["teams"][club]
            annual = sum(game["players"][pid]["salary"] for pid in team["roster"])
            if quick:
                _call(client, "POST", "/season/simulate")
            else:
                for m in schedule:
                    if club in (m["team1"], m["team2"]):
                        _call(client, "POST", "/match/simulate", json={"match_id": m["id"]})
            assert game["phase"] == "playoffs"
            assert all(m["played"] for m in schedule)
            wages = [-e["amount"] for e in team["financial_ledger"] if e["label"] == "Salaires joueurs"]
            assert sum(wages[-weeks:]) == annual * split // 2 - annual * (split - 1) // 2
            qualified = game["playoffs_bracket"]["qualified_teams"]
            assert [t["id"] for t in _call(client, "GET", "/standings") if t["qualified"]] == qualified
            if split == 1:
                _finish_playoffs(client, club)
                _finish_international(client, "msi", "16.13")
                _call(client, "POST", "/split/next?change_team=true")
                assert not game["user_team"] and len(game["history"]) == 1
                assert not any(m["played"] for m in game["schedule"])
                club = next(t for t in game["teams"] if t != club)
                _call(client, "POST", "/teams/select/" + club)
                _call(client, "POST", "/saves/1/load")
                assert game["user_team"] == club and game["current_split"] == 2
    finally:
        random.setstate(initial)
