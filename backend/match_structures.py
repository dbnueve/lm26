"""Build the sequence of structures destroyed in a simulated game."""

from match_economy import respawn_delay

LANES = ("mid", "bot", "top")
LANE_TOWER_EVENTS = {"first_tower", "tower"}
STRUCTURE_EVENTS = {*LANE_TOWER_EVENTS, "inhibitor", "nexus_tower", "game_end"}
SIEGE_EVENTS = {"siege_start", "siege_retreat"}
LANE_ATTACKERS = {"top": ("TOP", "JUNGLE", "MID"), "mid": ("MID", "JUNGLE", "SUPPORT"),
                  "bot": ("ADC", "SUPPORT", "JUNGLE")}


def _structure_event(second: int, team: int, kind: str, structure_id: str, description: str, **fields) -> dict:
    return {
        "time": f"{second // 60}:{second % 60:02d}", "_sec": second, "type": kind, "team": team,
        "structure_id": structure_id, "description": description, **fields,
    }


def available_attackers(events: list, team: int, positions, second: int, march: int = 0) -> list:
    absent = {
        event["victim_position"]
        for event in events
        if event.get("victim_position") and event["team"] == 3 - team
        and event["_sec"] <= second < event["_sec"] + respawn_delay(event["_sec"]) + march
    }
    return [position for position in positions if position not in absent]


def siege_event(second: int, team: int, kind: str, location: str, lane: str, positions: list) -> dict:
    description = "Les attaquants se regroupent pour le siège" if kind == "siege_start" else "Siège repoussé · les attaquants reculent"
    event = _structure_event(second, team, kind, location, description, lane=lane, capture_positions=positions)
    event["location_structure_id"] = event.pop("structure_id")
    return event


def schedule_lane_captures(events: list, roles: dict) -> None:
    last_on_lane = {}
    last_assignment = {}
    for event in sorted(events, key=lambda event: event["_sec"]):
        if event["type"] not in LANE_TOWER_EVENTS | {"inhibitor"}:
            continue
        team, lane = event["team"], event["lane"]
        second = max(event["_sec"], last_on_lane.get((team, lane), 0) + 24)
        priority = sorted(roles[team], key=lambda role: LANE_ATTACKERS[lane].index(role)
                          if role in LANE_ATTACKERS[lane] else 3)
        while True:
            attackers = [
                role for role in available_attackers(events, team, priority, second, march=28)
                if (team, role) not in last_assignment or last_assignment[team, role][0] == lane
                or second - last_assignment[team, role][1] >= 70
            ]
            if attackers:
                break
            second += 5
        for role in attackers[:2]:
            last_assignment[team, role] = lane, second
        event.update(_structure_event(second, team, event["type"], event["structure_id"], event["description"],
                                      lane=lane, capture_positions=attackers[:2], attack_start=max(0, second - 75)))
        last_on_lane[team, lane] = second


def confirm_structure_captures(events: list, winner: int, roles: dict, earliest_tower: int, breach: dict) -> None:
    """Wait for a live assault group before taking the Nexus structures."""
    last_siege = [event for event in events if event["type"] in ("nexus_tower", "game_end")]
    finish_lane = breach["lane"]
    last_lane_capture = max(event["_sec"] for event in events if event["type"] in LANE_TOWER_EVENTS | {"inhibitor"})
    start = max(earliest_tower, breach["_sec"] + 15, last_lane_capture + 1)
    offsets = (0, 12, 20)
    minimum = min(3, len(roles[winner]))
    inhibitor_respawn = breach["_sec"] + breach["respawn_seconds"]
    while True:
        if start < inhibitor_respawn + 8 and start + offsets[-1] >= inhibitor_respawn:
            start = inhibitor_respawn + 8
        groups = [available_attackers(events, winner, roles[winner], start + offset, march=28)
                  for offset in offsets]
        defenders = [len(available_attackers(events, 3 - winner, roles[3 - winner], start + offset))
                     for offset in offsets]
        if all(len(group) >= max(minimum, min(count, len(roles[winner])))
               for group, count in zip(groups, defenders)):
            break
        start += 5
    if start >= inhibitor_respawn + 8:
        second = start - 8
        events.append(_structure_event(second, winner, "inhibitor", breach["structure_id"], breach["description"],
                                       lane=finish_lane, respawn_seconds=300, capture_positions=groups[0],
                                       attack_start=second - 62))
    for event, group, offset in zip(last_siege, groups, offsets):
        second = start + offset
        event.update(_structure_event(second, winner, event["type"], event["structure_id"], event["description"],
                                      lane=finish_lane, capture_positions=group, attack_start=max(0, start - 60)))


def resolve_structures(events: list, winner: int, end: int, *, planned: bool = False) -> list:
    """Resolve tower and inhibitor objectives, then finish the winning siege."""
    completed = []
    for team in (1, 2):
        defender = "red" if team == 1 else "blue"
        towers = {lane: [] for lane in LANES}
        team_events = sorted((event for event in events if event["team"] == team), key=lambda event: event["_sec"])
        tower_events = [event for event in team_events if event["type"] in LANE_TOWER_EVENTS]
        wishes = [event["_sec"] for event in team_events if event["type"] == "inhibitor"][:3]
        if team == winner:
            wishes = [*wishes[:-1], end - 35]
        first_lane = (tower_events or [{}])[0].get("lane")
        lane_order = sorted(LANES, key=lambda lane: lane != first_lane)
        priority_lanes = lane_order[:len(wishes)] if planned else []
        for event in tower_events:
            available = [lane for lane in LANES if len(towers[lane]) < 3]
            if not available:
                break
            lane = next((lane for lane in priority_lanes if lane in available), event.get("lane"))
            if lane not in available:
                lane = min(available, key=lambda lane: len(towers[lane]))
            opened = towers[lane]
            index = len(opened)
            second = min(event["_sec"], end - 80)
            if opened:
                second = max(second, opened[-1] + 1)
            opened.append(second)
            completed.append(_structure_event(
                second, team, event["type"], f"{defender}-{lane}-{index}",
                f'{event["description"]} · {lane.upper()}', lane=lane,
            ))

        remaining = sorted(LANES, key=lambda lane: -len(towers[lane]))
        for lane, wish in zip(remaining, wishes):
            opened = towers[lane]
            last_tower = opened[-1] if opened else 0
            missing = 3 - len(opened)
            limit = end - 35 if team == winner else end - 2
            taken_at = max(last_tower + 10 * (missing + 1), min(wish, limit))
            for index in range(len(opened), 3):
                second = taken_at - (3 - index) * 10
                completed.append(_structure_event(
                    second, team, "tower", f"{defender}-{lane}-{index}",
                    f"Tour détruite · {lane.upper()}", lane=lane,
                ))
            completed.append(_structure_event(
                taken_at, team, "inhibitor", f"{defender}-{lane}-inhibitor",
                f"Inhibiteur détruit · {lane.upper()}", lane=lane, respawn_seconds=300,
            ))

        if team == winner:
            finish_lane = remaining[len(wishes) - 1]
            for index, seconds_before_end in enumerate((20, 8), 1):
                completed.append(_structure_event(
                    end - seconds_before_end, team, "nexus_tower", f"{defender}-nexus-tower-{index}",
                    f"Tour du Nexus détruite ({index}/2)", lane=finish_lane,
                ))
            completed.append(_structure_event(
                end, team, "game_end", f"{defender}-nexus", "Nexus détruit — fin de la partie !", lane=finish_lane,
            ))
    return [event for event in events if event["type"] not in STRUCTURE_EVENTS] + completed
