import random
from collections import Counter

from match_economy import event_second
from simulation import generate_detailed_events


def test_neutral_objectives_respect_spawn_respawn_and_soul():
    phases = [
        {"advantage": 1, "first_drake": 1},
        {"advantage": 1, "rift_herald": 1, "drakes": {1: 5, 2: 3}},
        {"advantage": 1, "baron": 2, "elder_drake": 1},
    ]
    state = random.getstate()
    seen = set()
    try:
        for seed in range(24):
            random.seed(seed)
            events, _ = generate_detailed_events(phases, [], [], 44, 1, [])
            drakes = Counter()
            last_drake = 0
            soul = None
            for event in events:
                kind, timestamp = event["type"], event_second(event)
                seen.add(kind)
                if kind == "herald":
                    assert 15 * 60 <= timestamp <= 19 * 60 + 45
                if kind == "baron":
                    assert timestamp >= 20 * 60
                if kind == "drake":
                    assert soul is None
                    assert timestamp - last_drake >= 5 * 60
                    last_drake = timestamp
                    drakes[event["team"]] += 1
                    if drakes[event["team"]] == 4:
                        soul = timestamp
                if kind == "elder":
                    assert soul is not None
                    assert timestamp - soul >= 6 * 60
        assert {"drake", "herald", "baron", "elder"} <= seen
    finally:
        random.setstate(state)
