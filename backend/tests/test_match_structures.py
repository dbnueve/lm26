import random

from match_economy import event_second
from match_structures import STRUCTURE_EVENTS
from simulation import generate_detailed_events, generate_player_stats, simulate_match_phases


def test_each_inhibitor_requires_all_three_lane_towers_and_the_nexus_requires_both_guards():
    original_state = random.getstate()
    try:
        for seed in range(24):
            random.seed(seed)
            match = simulate_match_phases(80, 80)
            winner = match["winner"]
            duration = match["duration"]
            events, _ = generate_detailed_events(match["phases"], [], [], duration, winner, match["events"])
            taken = {}
            for event in events:
                if event["type"] not in STRUCTURE_EVENTS:
                    continue
                key = event["structure_id"]
                second = event_second(event)
                assert key not in taken
                taken[key] = second
                if event["type"] == "inhibitor":
                    lane = key.removesuffix("-inhibitor")
                    assert taken[f"{lane}-0"] < taken[f"{lane}-1"] < taken[f"{lane}-2"] < second
                if event["type"] == "nexus_tower":
                    side = key.split("-")[0]
                    assert any(name.startswith(side) and name.endswith("-inhibitor")
                               and 0 < second - time < 300 for name, time in taken.items())
            final = next(event for event in events if event["type"] == "game_end")
            side = "red" if winner == 1 else "blue"
            end = event_second(final)
            assert final["structure_id"] == f"{side}-nexus"
            assert taken[f"{side}-nexus-tower-1"] < taken[f"{side}-nexus-tower-2"] < end
            assert 0 < end - taken[f'{side}-{final["lane"]}-inhibitor'] < 300
            assert all(second < end for name, second in taken.items() if name != final["structure_id"])
    finally:
        random.setstate(original_state)


def test_repelled_siege_restarts_before_taking_nexus_towers(monkeypatch):
    original_state = random.getstate()
    try:
        random.seed(26)
        match = simulate_match_phases(80, 80)
        initial = match["duration"]
        monkeypatch.setattr("simulation.available_attackers", lambda events, team, roles, second:
                            roles[:2] if team == match["winner"] else roles)
        blue = generate_player_stats({}, {}, "blue", True, initial, 22, 14, dict)
        red = generate_player_stats({}, {}, "red", False, initial, 14, 22, dict)
        events, gold = generate_detailed_events(match["phases"], blue, red, initial, match["winner"], match["events"])
    finally:
        random.setstate(original_state)

    retreat = next(event_second(event) for event in events if event["type"] == "siege_retreat")
    regroup = next(event_second(event) for event in events
                   if event["type"] == "siege_start" and event_second(event) > retreat)
    towers = [event for event in events if event["type"] == "nexus_tower"]
    finish = events[-1]
    assert retreat + 40 < regroup < event_second(towers[0]) < event_second(towers[1]) < event_second(finish)
    assert event_second(finish) > initial * 60
    assert gold[-1]["minute"] * 60 >= event_second(finish)
    assert all(event.get("capture_positions") for event in events if event["type"] in STRUCTURE_EVENTS)
