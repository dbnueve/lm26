from random import Random

from academy import record_fixture
from app_state import GAME_STATE
from server import _process_market_expiry


def test_reserve_box_score():
    sides = {s: {pos: dict(position=pos, rating=70) for pos in ("ADC", "SUPPORT", "TOP", "JUNGLE", "MID")}
             for s in ("a", "b")}
    record_fixture(sides, "a", Random(10))
    for own, enemy in (("a", "b"), ("b", "a")):
        kills = sum(p["reserve_stats"]["kills"] for p in sides[own].values())
        assert kills == sum(p["reserve_stats"]["deaths"] for p in sides[enemy].values())
        for p in sides[own].values():
            stats = p["reserve_stats"]
            assert stats["assists"] + stats["kills"] <= kills
            assert stats["wins"] == int(own == "a")


def test_retirement_on_expiry_only(fresh_game):
    team = GAME_STATE["teams"]["g2"]
    veteran, active = team["roster"][:2]
    GAME_STATE["players"][veteran].update(age=36, contract_years=0)
    GAME_STATE["players"][active].update(age=36, contract_years=1)
    GAME_STATE["history"] = [{}]
    _process_market_expiry({"g2"})
    assert veteran not in team["roster"] and veteran not in GAME_STATE["players"]
    assert active in team["roster"]
    assert GAME_STATE["history"][-1]["retirements"][0]["id"] == veteran
