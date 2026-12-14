from collections import Counter
import random

from simulation import (
    LANE_BY_POSITION, apply_final_economy, generate_detailed_events, generate_player_stats, simulate_match_phases,
)


def test_simulated_assists_match_scoreboard_and_exclude_killers():
    result = simulate_match_phases(80, 80)
    duration = result["duration"]
    team1 = generate_player_stats({}, {}, "blue", True, duration, 22, 14, dict)
    team2 = generate_player_stats({}, {}, "red", False, duration, 14, 22, dict)
    events, _ = generate_detailed_events(
        result["phases"], team1, team2, duration, result["winner"], result["events"]
    )

    assists = Counter()
    for event in events:
        if not event.get("killer_position"):
            continue
        positions = event["assist_positions"]
        assert event["killer_position"] not in positions
        assert len(positions) == len(set(positions))
        assists.update((event["team"], position) for position in positions)

    assert assists.total() > 0
    for team, players in enumerate((team1, team2), start=1):
        assert all(assists[team, player["position"]] == player["assists"] for player in players)


def test_early_ganks_follow_the_chosen_strong_side():
    positions = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"]

    def replay(side):
        state = random.getstate()
        try:
            target_lanes = Counter()
            for seed in range(24):
                random.seed(seed)
                blue = [{"position": p, "kills": 24 if p == "JUNGLE" else 0} for p in positions]
                red = [{"position": p, "deaths": 8 if p in ("TOP", "MID", "ADC") else 0} for p in positions]
                events, _ = generate_detailed_events(
                    [{"first_blood": 1}], blue, red, 32, 1, [], strong_sides={1: side},
                )
                last_death = {}
                for event in events:
                    if "gank_lane" not in event:
                        continue
                    victim = event["victim_position"]
                    minute, second = map(int, event["time"].split(":"))
                    second += 60 * minute
                    assert second - last_death.get(victim, -10) >= 10
                    last_death[victim] = second
                    assert event["gank_lane"] == LANE_BY_POSITION[victim]
                    target_lanes[event["gank_lane"]] += 1
            return target_lanes
        finally:
            random.setstate(state)

    top = replay("top")
    bot = replay("bot")
    assert top["top"] > top["bot"]
    assert bot["bot"] > bot["top"]


def test_quick_match_balances_match_the_detailed_replay():
    result = simulate_match_phases(80, 80)
    duration = result["duration"]
    blue = generate_player_stats({}, {}, "blue", True, duration, 22, 14, dict)
    red = generate_player_stats({}, {}, "red", False, duration, 14, 22, dict)
    replay_blue, replay_red = ([p.copy() for p in team] for team in (blue, red))
    state = random.getstate()
    _, timeline = generate_detailed_events(
        result["phases"], replay_blue, replay_red, duration, result["winner"], result["events"],
    )
    random.setstate(state)
    apply_final_economy(result, blue, red)

    for side, quick, replay in (("g1", blue, replay_blue), ("g2", red, replay_red)):
        assert sum(p["gold_earned"] for p in quick) == timeline[-1][side]
        assert sum(p["gold_available"] for p in quick) == timeline[-1][f"{side}_available"]
        assert [p["gold_available"] for p in quick] == [p["gold_available"] for p in replay]
        assert all("gold_timeline" not in p for p in quick)


def test_final_siege_has_live_participants_from_both_teams_without_adding_kills():
    state = random.getstate()
    try:
        random.seed(26)
        match = simulate_match_phases(80, 80)
        duration = match["duration"]
        blue = generate_player_stats({}, {}, "blue", True, duration, 22, 14, dict)
        red = generate_player_stats({}, {}, "red", False, duration, 14, 22, dict)
        events, _ = generate_detailed_events(
            match["phases"], blue, red, duration, match["winner"], match["events"],
        )
    finally:
        random.setstate(state)

    kills = Counter(event["team"] for event in events if event.get("killer_position"))
    assert kills == {1: 22, 2: 14}
    siege = [event for event in events if event.get("location_structure_id") and event.get("killer_position")]
    assert {event["team"] for event in siege} == {1, 2}
    assert all(event.get("killer_position") and event.get("victim_position") for event in siege)
