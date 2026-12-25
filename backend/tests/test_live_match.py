import random

import pytest

from benchmark_matches import verify_replay
from live_match import Match, ROLES
from rift import Lane


def setup_match(seed, replay):
    teams = [[{"position": role, "player_name": role, "champion": champ}
              for role, champ in zip(ROLES, picks)]
             for picks in (("Gnar", "Vi", "Ahri", "Jinx", "Rell"),
                           ("Aatrox", "Xin Zhao", "Azir", "Jhin", "Leona"))]
    match = Match((80, 80), teams, rng=random.Random(seed), replay=replay)
    return match, teams


def run(seed, replay):
    match, teams = setup_match(seed, replay)
    return match.play(), teams


def test_baron_setup_preserves_a_call_to_accelerate():
    match, _ = setup_match(17, False)
    match.t = 1560
    match.due = {"baron": 1630}
    match.commands()
    assert match.push is None
    for plan in match.plans.values():
        plan["ahead"] = "accelerate"
    match.commands()
    assert match.push is not None


def test_herald_cannot_be_started_just_before_despawn():
    match, _ = setup_match(19, False)
    match.t = 1170
    match.objective = "herald"
    match.contest_objective()
    assert match.objective is None
    assert "herald" not in match.due
    assert not match.herald


@pytest.mark.parametrize("seed", range(12))
def test_replay_and_quick_match_resolve_the_same_game(seed):
    game, teams = run(seed, True)
    quick, short = run(seed, False)
    verify_replay(game, game["events"], game["gold_timeline"], *teams)
    assert (game["winner"], game["duration_seconds"]) == (quick["winner"], quick["duration_seconds"])
    for full, compact in zip(teams, short):
        for p, q in zip(full, compact):
            for key in ("kills", "deaths", "assists", "cs", "gold", "gold_available", "completed_items", "at_15"):
                assert p[key] == q[key]
    for sample in game["gold_timeline"]:
        assert sum(sample["gap_sources"].values()) == sample["g1"] - sample["g2"]
    taken = {}
    for event in game["events"]:
        key = event.get("structure_id")
        if not key:
            continue
        colour = key.split("-")[0]
        lane = colour + "-" + event["lane"]
        if event["type"] == "inhibitor":
            assert taken[lane + "-0"] < taken[lane + "-1"] < taken[lane + "-2"] < event["second"]
        if event["type"] in ("nexus_tower", "game_end"):
            assert 0 < event["second"] - taken[lane + "-inhibitor"] < 300
        if event["type"] == "game_end":
            assert taken[colour + "-nexus-tower-1"] < taken[colour + "-nexus-tower-2"] < event["second"]
        taken[key] = event["second"]


def test_inhibitor_closes_access_even_if_both_guards_are_down():
    lane = Lane("mid")
    lane.towers[1] = 3
    lane.inhibitor_until[1] = 1900
    assert lane.target(1, 1899, 2)[0] == "game_end"
    assert lane.target(1, 1900, 2)[0] == "inhibitor"
