from rift import Lane
from test_live_match import run


def test_freeze_stack_crash():
    lane = Lane("mid")
    lane.progress = .5
    lane.advance_wave(90, .1, {1: 1, 2: 1}, False)
    assert lane.mode == "freeze" and lane.progress < .52
    lane.advance_wave(120, .1, {1: 2, 2: 1}, True)
    assert lane.mode == "slow_push"
    lane.advance_wave(150, .6, {1: 2, 2: 1}, True)
    assert lane.mode == "crash" and lane.stack == 0


def test_shared_camps_and_cooldowns():
    game, teams = run(7, True)
    camps = {}
    for t, x, y, ready in sorted(entry for team in teams for row in team for entry in row.get("camp_log", [])):
        assert t >= camps.get((x, y), 80)
        camps[x, y] = ready
    assert camps
    used = {}
    for fight in game["engagements"]:
        for cast in fight["spells"]:
            for name, duration in (("flash", 300), ("ultimate", 60)):
                if cast[name]:
                    key = cast["side"], cast["role"], name
                    assert fight["second"] >= used.get(key, 0)
                    used[key] = fight["second"] + duration
    assert used
