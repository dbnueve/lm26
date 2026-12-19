"""Team income for a simulated match, from farming and recorded events."""

from collections import defaultdict


OBJECTIVE_GOLD = {"first_tower": 650, "tower": 500, "drake": 75, "herald": 100, "baron": 850, "elder": 850}


def event_second(event: dict) -> int:
    minute, second = map(int, event["time"].split(":"))
    return minute * 60 + second


def event_minute(event: dict) -> int:
    return (event_second(event) + 59) // 60


def respawn_delay(second: int) -> int:
    minute = second / 60
    if minute >= 45:
        return min(90, 58 + int((minute - 45) * 2.5))
    if minute >= 30:
        return 28 + int((minute - 30) * 2)
    return 10 + max(0, int((minute - 15) * 1.2))


def kill_bounty(event: dict) -> tuple[int, int]:
    killer_gold = 400 if event.get("type") == "first_blood" else 300
    assist_gold = 150 if event.get("assist_positions") else 0
    return killer_gold + event.get("shutdown", 0), assist_gold


def shutdown_bonus(streak: int, role_lead: int) -> int:
    """LM26 model. Reward a streak, with extra risk when the player is ahead in gold."""
    if streak < 3:
        return 0
    return min(700, (streak - 2) * 100 + min(200, max(0, role_lead) // 500 * 50))


def distribute_income(event, roles):
    """Split one event's reward without rounding loss, even for an uncontested objective."""
    payout = dict.fromkeys(roles, 0)
    if event.get("killer_position"):
        killer = event["killer_position"]
        payout[killer], amount = kill_bounty(event)
        local = [r for r in event.get("assist_positions", ()) if r != killer]
    elif event.get("type") in {"drake", "herald", "baron", "elder"}:
        amount = OBJECTIVE_GOLD[event["type"]]
        local = roles if event["type"] in ("baron", "elder") else event["capture_positions"]
    else:
        global_gold, amount = turret_rewards(event)
        payout = dict.fromkeys(roles, global_gold)
        local = event.get("capture_positions", ())
    recipients = list(dict.fromkeys(local))
    for i, role in enumerate(recipients):
        payout[role] += (i + 1) * amount // len(recipients) - i * amount // len(recipients)
    return payout


def turret_rewards(event: dict) -> tuple[int, int]:
    """Return global gold per player and the shared local gold on capture."""
    kind = event.get("type")
    if kind == "nexus_tower":
        return 50, 0
    if kind not in {"tower", "first_tower"}:
        return 0, 0
    tier = (event.get("structure_id") or "").rsplit("-", 1)[-1]
    if tier == "0":
        # Plates aren't replayed individually. Value all five at capture time.
        minute = event_second(event) // 60
        plates = 5 * (120 - 10 * min(4, max(0, minute - 10)))
        return 50, plates + (300 if kind == "first_tower" else 0)
    if tier in {"1", "2"}:
        return 25, 600 + (300 if kind == "first_tower" else 0)
    return 0, 0


def team_gold_timeline(phases: list, events: list, duration: int, team1_stats: list, team2_stats: list) -> list:
    rewards = defaultdict(int)
    opened_lanes = defaultdict(int)
    net_rewards = defaultdict(lambda: {"kills": 0, "towers": 0, "monsters": 0})
    for event in events:
        global_gold, local_gold = turret_rewards(event)
        value = global_gold * 5 + local_gold or OBJECTIVE_GOLD.get(event.get("type"), 0)
        if event.get("killer_position"):
            value += sum(kill_bounty(event))
        if value and event.get("team") in (1, 2):
            minute = event_minute(event)
            rewards[minute, event["team"]] += value
            if event.get("structure_id") and event["type"] in {"tower", "first_tower"}:
                opened_lanes[minute] += value if event["team"] == 1 else -value
            category = ("kills" if event.get("killer_position") else "towers"
                        if event["type"] in {"first_tower", "tower", "nexus_tower"} else "monsters")
            net_rewards[minute][category] += value if event["team"] == 1 else -value

    # CS is the simulated final count. Spread its value across the match because we
    # do not simulate each minion death. Phase control supplies a smaller farm swing.
    cs_gap = sum(p.get("cs", 0) for p in team1_stats) - sum(p.get("cs", 0) for p in team2_stats)
    pressure = {0: 0.0, duration: 0.0}
    for phase, minute in zip(phases, (15, 25, duration)):
        minute = min(minute, duration)
        side = phase.get("advantage")
        sign = 1 if side == 1 else -1 if side == 2 else 0
        pressure[minute] = sign * (phase.get("pressure_estimate", phase.get("gold_diff")) or 0) * 0.15

    checkpoints = sorted(pressure.items())
    timeline = [{"minute": 0, "g1": 2500, "g2": 2500}]
    accumulated = [0, 0]
    breakdown = {"kills": 0, "towers": 0, "monsters": 0}
    checkpoint = 1
    map_control = 0
    tower_pressure = 0
    for minute in range(1, duration + 1):
        while minute > checkpoints[checkpoint][0]:
            checkpoint += 1
        start, low = checkpoints[checkpoint - 1]
        end, high = checkpoints[checkpoint]
        phase_pressure = low + (high - low) * (minute - start) / (end - start)
        # Open lanes allow more waves and camps to be collected on the next rotations.
        # Use only structures and neutral objectives already secured, never the eventual winner.
        pressure_income = tower_pressure + breakdown["monsters"]
        if minute > 20:
            map_control += max(-125, min(125, pressure_income * .045))
        tower_pressure += opened_lanes.get(minute, 0)
        farm_gap = round(max(-65 * minute, min(65 * minute, phase_pressure + cs_gap * 13 * minute / duration))
                         + map_control)
        base = 2500 + minute * 1450
        accumulated[0] += rewards[minute, 1]
        accumulated[1] += rewards[minute, 2]
        timeline.append({"minute": minute, "g1": max(timeline[-1]["g1"], base + farm_gap // 2 + accumulated[0]),
                         "g2": max(timeline[-1]["g2"], base - (farm_gap + 1) // 2 + accumulated[1])})
        for category, amount in net_rewards.get(minute, {}).items():
            breakdown[category] += amount
        if minute in (10, 15, 20, 25) or minute == duration:
            gap = timeline[-1]["g1"] - timeline[-1]["g2"]
            timeline[-1]["gap_sources"] = {**breakdown, "farm_pressure": gap - sum(breakdown.values())}
    return timeline
