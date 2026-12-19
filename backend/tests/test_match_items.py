from match_items import _load_catalogue, _play_purchase_plan, _shop_visits, attach_item_timelines, with_player_gold


def test_phase_income_excludes_initial_wallet_and_increases_across_checkpoints():
    from match_items import phase_team_income
    assert phase_team_income(0) == 0
    assert phase_team_income(25) + 2500 == 43069
    assert all(phase_team_income(t) < phase_team_income(t + 1) for t in range(50))


def test_fight_projection_requires_return_to_shop(monkeypatch):
    import match_items
    picks = [{"champion": "Ahri", "position": "MID"}]
    checkpoints = [(15, 1000), (27, 3000)]
    def estimate():
        return match_items.projected_spikes(picks, [], "16.5.1", checkpoints, 1)["MID"]

    normal = estimate()
    assert normal["cores"] >= 1 and normal["wallet"] >= 0
    assert 0 < normal["last_purchase"] < 27 * 60 - 45
    monkeypatch.setattr(match_items, "_shop_visits", lambda *_: [(0, "spawn"), (27 * 60 - 12, "recall")])
    blocked = estimate()
    assert blocked["cores"] == 0 and blocked["wallet"] > normal["wallet"]
    assert blocked["last_purchase"] == 0


def test_purchase_plan_reuses_component_and_waits_until_it_is_affordable():
    catalogue = _load_catalogue("item_purchase_profiles.json")
    earned = (500, 850, 1150, 1500, 1800)
    timeline = [{"minute": minute, "gold_earned": gold} for minute, gold in enumerate(earned)]
    items = catalogue["items"]
    visits = [(0, "spawn"), (65, "respawn"), (195, "recall")]
    snapshots, balances = _play_purchase_plan("1055", ["3133"], items, timeline, visits)

    assert [entry["second"] for entry in snapshots] == [0, 65, 195]
    assert [[item["icon"] for item in entry["items"]] for entry in snapshots] == [
        ["1055.png"], ["1055.png", "1036.png"], ["1055.png", "3133.png"],
    ]
    assert tuple(sample["gold_earned"] for sample in balances) == earned
    starter, sword, upgrade = (items[item]["cost"] for item in ("1055", "1036", "3133"))
    assert [sample["gold_available"] for sample in balances] == [
        earned[0] - starter,
        earned[1] - starter,
        earned[2] - starter - sword,
        earned[3] - starter - sword,
        earned[4] - starter - upgrade,
    ]
    assert snapshots[2]["gold_available"] == earned[3] - starter - upgrade


def test_short_top_reset_requires_a_fully_affordable_third_item():
    items = _load_catalogue("item_purchase_profiles.json")["items"]
    targets = ["3078", "3053", "6333"]
    two_items = sum(items[item]["cost"] for item in targets[:2])
    all_items = two_items + items[targets[2]]["cost"]
    visits = [(120, "recall"), (210, "completion_recall")]
    for final_gold, enabled, expected in ((all_items, True, 3), (all_items - 1, True, 2),
                                          (all_items, False, 2)):
        earned = [0, 0, two_items, final_gold, final_gold]
        timeline = [{"minute": minute, "gold_earned": gold} for minute, gold in enumerate(earned)]
        snapshots, balances = _play_purchase_plan(None, targets, items, timeline, visits, top_completion=enabled)
        assert len(snapshots[-1]["items"]) == expected
        assert snapshots[-1]["reason"] == "recall"
        assert [balance["gold_earned"] for balance in balances] == earned
        assert balances[-1]["gold_available"] == final_gold - sum(items[item]["cost"] for item in targets[:expected])


def test_late_top_shop_window_checks_the_return_and_only_applies_to_top():
    finish = {"type": "game_end", "team": 1, "time": "7:55"}
    siege = {"type": "tower", "team": 1, "time": "7:50", "structure_id": "red-top-2",
             "attack_start": 445, "capture_positions": ["TOP"]}
    assert (432, "completion_recall") in _shop_visits("TOP", 1, [finish], 480)
    assert all(reason != "completion_recall" for _, reason in _shop_visits("SUPPORT", 1, [finish], 480))
    assert all(second < 430 for second, reason in _shop_visits("TOP", 1, [siege, finish], 480)
               if reason == "completion_recall")


def test_shop_schedules_windows_away_from_fights_and_at_respawn():
    events = [
        {"time": "2:16", "type": "kill", "team": 2, "victim_position": "TOP"},
        {"time": "3:13", "type": "drake", "team": 1},
        {"time": "8:00", "type": "game_end", "team": 2},
    ]
    visits = _shop_visits("TOP", 1, events, 480)
    assert (146, "respawn") in visits
    for second, reason in visits:
        if reason == "recall":
            assert second - 8 > 146
            assert second < 157 or second - 8 > 201
            assert second < 435


def test_ahri_opens_with_its_observed_laning_items_before_boots():
    player = {"champion": "Ahri", "position": "MID", "gold": 10000}
    timeline = [{"minute": minute, "g1": 500 + minute * 500} for minute in range(31)]

    attach_item_timelines([player], timeline, "g1")

    inventories = player["item_timeline"]
    assert inventories[0]["minute"] == 0
    assert [item["name"] for item in inventories[0]["items"]] == ["Doran's Ring"]
    first_lost_chapter = next(entry for entry in inventories if any(item["name"] == "Lost Chapter" for item in entry["items"]))
    first_boots = next(entry for entry in inventories if any(item["name"] == "Boots" for item in entry["items"]))
    assert first_lost_chapter["minute"] < first_boots["minute"]
    assert all(len(entry["items"]) <= 6 for entry in inventories)


def test_support_starts_with_atlas_and_finishes_fewer_major_items_than_adc():
    roles = ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")
    champions = ("Aatrox", "Vi", "Ahri", "Jinx", "Nautilus")
    team = [{"position": role, "champion": champion} for role, champion in zip(roles, champions)]
    timeline = [{"minute": minute, "g1": 2500 + minute * 1700} for minute in range(33)]

    attach_item_timelines(team, timeline, "g1")

    adc, support = team[-2:]
    assert support["item_timeline"][0]["reason"] == "spawn"
    assert support["item_timeline"][0]["items"] == [{"name": "World Atlas", "icon": "3865.png"}]
    catalogue = _load_catalogue("item_purchase_profiles.json")["items"]

    def completed_items(player):
        return sum(catalogue[item["icon"][:-4]]["cost"] >= 1750 for item in player["item_timeline"][-1]["items"])

    assert completed_items(adc) >= 3
    assert 0 < completed_items(support) < completed_items(adc)
    assert all(
        sample["g1_available"] == sum(p["gold_timeline"][i]["gold_available"] for p in team)
        < sample["g1"] == sum(p["gold_timeline"][i]["gold_earned"] for p in team)
        for i, sample in enumerate(timeline)
    )


def test_individual_gold_adds_up_to_team_gold_and_rewards_fight_participants():
    roles = ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")
    team = [{"position": role} for role in roles]
    timeline = [{"minute": 0, "g1": 2500}, {"minute": 1, "g1": 4150}, {"minute": 2, "g1": 5900}]
    attach_item_timelines(team, timeline, "g1", [
        {"time": "0:38", "killer_position": "TOP", "assist_positions": ["JUNGLE"]},
    ])

    assert [sum(p["gold_timeline"][i]["gold"] for p in team) for i in range(3)] == [2500, 4150, 5900]
    assert team[0]["gold_timeline"][1]["gold"] > team[3]["gold_timeline"][1]["gold"]
    assert all(p["gold"] == p["gold_timeline"][-1]["gold"] for p in team)
    assert all(p["gold_available"] == p["gold_earned"] for p in team[:-1])
    assert team[-1]["gold_available"] < team[-1]["gold_earned"]


def test_farm_advantage_affects_gold_against_same_role_with_equal_team_totals():
    team1 = [{"position": "TOP", "cs": 120}, {"position": "MID", "cs": 80}]
    team2 = [{"position": "TOP", "cs": 80}, {"position": "MID", "cs": 120}]
    timeline = [{"minute": 0, "g1": 1000, "g2": 1000}, {"minute": 10, "g1": 6000, "g2": 6000}]
    attach_item_timelines(team1, timeline, "g1", opponents=team2)
    attach_item_timelines(team2, timeline, "g2", opponents=team1)

    assert team1[0]["gold_earned"] > team2[0]["gold_earned"]
    assert team1[1]["gold_earned"] < team2[1]["gold_earned"]
    assert sum(p["gold_earned"] for p in team1) == sum(p["gold_earned"] for p in team2) == 6000


def test_legacy_replay_uses_team_totals_and_events_without_changing_saved_stats():
    roles = ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")
    details = {
        "team1_stats": [{"position": role, "gold": 8532} for role in roles],
        "team2_stats": [{"position": role, "gold": 15578} for role in roles],
        "gold_timeline": [{"minute": 0, "g1": 2483, "g2": 2530}, {"minute": 1, "g1": 4400, "g2": 4200}],
        "events": [{"time": "0:38", "team": 1, "killer_position": "TOP", "assist_positions": ["SUPPORT"]}],
    }

    result = with_player_gold(details)

    assert all(p["gold_reconstructed"] for p in result["team1_stats"])
    assert [sum(p["gold_timeline"][i]["gold"] for p in result["team1_stats"]) for i in range(2)] == [2483, 4400]
    assert [sum(p["gold_timeline"][i]["gold"] for p in result["team2_stats"]) for i in range(2)] == [2530, 4200]
    assert result["team1_stats"][-1]["gold"] > result["team2_stats"][-1]["gold"]
    assert "gold_timeline" not in details["team1_stats"][-1]
    assert details["team1_stats"][-1]["gold"] == 8532
    assert "gold_available" not in result["team1_stats"][-1]["gold_timeline"][-1]
    assert with_player_gold(result) is result
