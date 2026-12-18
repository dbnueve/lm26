from match_economy import team_gold_timeline
from match_items import MATCH_INCOME_WEIGHTS, _allocate_player_gold


def test_quick_game_keeps_only_eligible_assists_and_recalculates_performance():
    import random
    from simulation import apply_final_economy, simulate_match_phases, _player_performance_score

    state = random.getstate()
    try:
        random.seed(2626)
        game = simulate_match_phases(80, 80)
        blue, red = [[{"position": role, "assists": 10, "kills": 0, "deaths": 0}
                      for role in ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")] for _ in range(2)]
        apply_final_economy(game, blue, red)
        for side, players in enumerate((blue, red), 1):
            for player in players:
                assert player["assists"] == 0
                assert player["perf_score"] == _player_performance_score(player, game["winner"] == side, game["duration"])
    finally:
        random.setstate(state)


def test_gold_sources_reconcile_at_each_checkpoint():
    events = [{"type": "first_blood", "team": 1, "time": "10:00", "killer_position": "ADC"},
              {"type": "tower", "team": 2, "time": "10:01"},
              {"type": "baron", "team": 1, "time": "22:01"}]
    timeline = team_gold_timeline([], events, 29, [{"cs": 100}], [{"cs": 120}])
    assert timeline[10]["gap_sources"]["kills"] == 400
    assert timeline[10]["gap_sources"]["towers"] == 0
    assert timeline[15]["gap_sources"]["towers"] == -500
    assert timeline[25]["gap_sources"]["monsters"] == 850
    for minute in (10, 15, 20, 25, 29):
        point = timeline[minute]
        assert sum(point["gap_sources"].values()) == point["g1"] - point["g2"]


def test_top_income_adjustment_conserves_team_gold_and_support_share():
    players = [{"position": role, "cs": 100} for role in ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")]
    team_gold = [{"minute": 0, "g1": 2500}, {"minute": 25, "g1": 50000}]
    baseline = _allocate_player_gold(players, team_gold, "g1", [], players)
    calibrated = _allocate_player_gold(players, team_gold, "g1", [], players, role_weights=MATCH_INCOME_WEIGHTS)
    assert calibrated[0][-1]["gold"] > baseline[0][-1]["gold"]
    assert calibrated[-1][-1]["gold"] == baseline[-1][-1]["gold"]
    assert sum(player[-1]["gold"] for player in calibrated) == 50000


def test_turret_gold_belongs_to_the_team_and_players_who_take_it():
    players = [{"position": role} for role in ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")]
    tower = {"type": "first_tower", "structure_id": "red-top-0", "team": 1, "time": "12:02",
             "capture_positions": ["TOP", "JUNGLE"]}
    baseline = team_gold_timeline([], [], 30, players, players)
    timeline = team_gold_timeline([], [tower], 30, players, players)
    assert timeline[12] == baseline[12]
    assert timeline[13]["g1"] - baseline[13]["g1"] == 1050
    assert timeline[13]["g2"] == baseline[13]["g2"]
    before = _allocate_player_gold(players, baseline, "g1", [])
    after = _allocate_player_gold(players, timeline, "g1", [tower])
    assert [new[13]["gold"] - old[13]["gold"] for new, old in zip(after, before)] == [450, 450, 50, 50, 50]
    assert sum(player[-1]["gold"] for player in after) == timeline[-1]["g1"]


def test_ten_extra_kills_are_reflected_even_with_an_adverse_farm_phase():
    phases = [{"advantage": 2, "gold_diff": 20000}] * 3
    events = [{"type": "kill", "time": "10:15", "team": team, "killer_position": "MID"}
              for team, count in ((1, 20), (2, 10)) for _ in range(count)]

    timeline = team_gold_timeline(phases, events, 30, [], [])
    baseline = team_gold_timeline(phases, [], 30, [], [])

    assert timeline[10] == baseline[10]
    assert timeline[11]["g1"] - baseline[11]["g1"] == 6000
    assert timeline[11]["g2"] - baseline[11]["g2"] == 3000
    assert timeline[-1]["g1"] > timeline[-1]["g2"]


def test_farm_and_objectives_can_compensate_for_a_small_kill_deficit():
    events = [
        {"type": "first_blood", "time": "2:30", "team": 1, "killer_position": "MID", "assist_positions": ["JUNGLE"]},
        {"type": "first_tower", "time": "12:00", "team": 2},
        {"type": "baron", "time": "20:01", "team": 2},
    ]
    timeline = team_gold_timeline([], events, 30, [{"cs": 240}], [{"cs": 260}])
    baseline = team_gold_timeline([], [], 30, [{"cs": 240}], [{"cs": 260}])

    assert timeline[3]["g1"] - baseline[3]["g1"] == 550
    assert timeline[20]["g2"] - baseline[20]["g2"] == 650
    assert timeline[21]["g2"] - baseline[21]["g2"] == 1500
    assert timeline[-1]["g2"] > timeline[-1]["g1"]
    assert all(previous[key] <= current[key] for previous, current in zip(timeline, timeline[1:]) for key in ("g1", "g2"))
