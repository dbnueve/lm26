"""Match simulation: pure functions with no direct GAME_STATE access.

Functions that need team/player data receive it via arguments.
"""
import math
import random
from typing import Optional

from match_items import attach_item_timelines, projected_spikes
from match_economy import event_second, respawn_delay, team_gold_timeline
from match_structures import (
    SIEGE_EVENTS, STRUCTURE_EVENTS, available_attackers, confirm_structure_captures, resolve_structures,
    schedule_lane_captures, siege_event,
)


LANE_BY_POSITION = {"TOP": "top", "MID": "mid", "ADC": "bot", "SUPPORT": "bot"}


def resolve_late_game(powers, leader, gold, minute, plans, rng=random, *, gap15=0):
    """Resolve map control, then each push. A lost push returns control to the defence."""
    log = []
    control = leader
    lead = min(7, gold / 1200) * (1 if leader == 1 else -1)
    checkpoints = [(15, gap15)]
    turn = 0
    while True:
        calls = []
        pressure = []
        shops = []
        checkpoints.append((minute, round(lead * 1200)))
        for side, plan in enumerate(plans, 1):
            ahead = side == control
            call = plan.get("ahead", "secure") if ahead else plan.get("behind", "defend")
            calls.append(call)
            tempo = {"late": 2, "early": -1}.get(plan.get("game_timing"), 0)
            risk = 6 if call in ("force", "accelerate") else 2
            pressure.append(powers[side-1] + tempo + rng.gauss(0, risk))
            shops.append(projected_spikes(plan.get("picks"), plans[2-side].get("picks") or (),
                                          plan.get("version"), checkpoints, side))
        shared = sorted(shops[0].keys() & shops[1].keys())
        builds = [round(sum(shop[role]["cores"] for role in shared) / len(shared), 2)
                  if shared else None for shop in shops]
        # A team can lose map control without instantly losing its gold lead.
        # Once inventories fill, spare income matters less than completed items.
        gold_weight = max(.35, 1 - max(0, minute - 25) * .045)
        delta = pressure[0] - pressure[1] + lead * gold_weight
        if None not in builds:
            delta += max(-3, min(3, (builds[0] - builds[1]) * 3 * len(shared) / 5))
        if turn:
            advantage = 4 if calls[control-1] == "accelerate" else 2
            delta += (1 if control == 1 else -1) * (advantage + max(0, turn - 5) * 3)
        # A failed siege gives the defenders a chance to reset the map.
        scale = 23 if turn else 19
        side = 1 if rng.random() < 1 / (1 + math.exp(-delta / scale)) else 2
        finish = turn > 0 and side == control
        log.append({"minute": minute, "team": side, "calls": calls, "projected_cores": builds,
                    "compared_roles": shared, "projected_shop": shops,
                    "action": "breakthrough" if finish else "defence" if turn else "control"})
        if finish:
            return side, minute + 1, log
        control = side
        lead = lead * .65 + (2 if side == 1 else -2)
        minute += 1 if calls[side-1] == "accelerate" else 2
        turn += 1


def simulate_match_phases(team1_power: float, team2_power: float, *, plans=None) -> dict:
    """Granular 3-phase simulation returning winner, duration, phases and events."""
    phases = []
    events = []
    plans = plans or ({}, {})

    def win_prob(p1, p2, noise_scale=8):
        diff = p1 - p2 + random.gauss(0, noise_scale)
        return 1 / (1 + math.exp(-diff / 12))

    # ── EARLY GAME ──────────────────────────────────────────────────────────
    early_p1, early_p2 = (power * random.uniform(.90, 1.10) +
                          {"early": 2, "late": -1}.get(plan.get("game_timing"), 0)
                          for power, plan in zip((team1_power, team2_power), plans))
    early_win = 1 if random.random() < win_prob(early_p1, early_p2, noise_scale=12) else 2

    gold_early = abs(early_p1 - early_p2) * random.uniform(60, 130)
    first_blood_team = early_win if random.random() < 0.65 else (3 - early_win)
    drake_delta = sum(sign * {"contest": .12, "trade": -.12}.get(plan.get("dragon"), 0)
                      for sign, plan in zip((1, -1), plans))
    first_drake_team = 1 if random.random() < (.60 if early_win == 1 else .40) + drake_delta else 2

    phases.append({
        "name": "Early Game",
        "duration": "0-15 min",
        "advantage": early_win,
        "gold_diff": int(gold_early),
        "first_blood": first_blood_team,
        "first_drake": first_drake_team,
        "first_tower": early_win if random.random() < 0.70 else (3 - early_win),
    })
    if plans[2-first_drake_team].get("dragon") == "trade" and random.random() < .7:
        phases[0]["first_tower"] = 3 - first_drake_team
    events.append({
        "time": f"{random.randint(3, 8)}:00",
        "type": "first_blood",
        "team": first_blood_team,
        "description": f"First Blood pour l'équipe {first_blood_team}",
    })

    # ── MID GAME ─────────────────────────────────────────────────────────────
    egpm_mod = min(gold_early / 800.0, 5.0)
    momentum = 4 if early_win == 1 else -4
    if early_win == 1:
        mid_p1 = early_p1 + momentum + egpm_mod + random.gauss(0, 3)
        mid_p2 = early_p2 - momentum - egpm_mod * 0.5 + random.gauss(0, 3)
    else:
        mid_p1 = early_p1 + momentum - egpm_mod * 0.5 + random.gauss(0, 3)
        mid_p2 = early_p2 - momentum + egpm_mod + random.gauss(0, 3)
    mid_p1, mid_p2 = (power + (2 if plan.get("game_timing") == "mid" else 0)
                      for power, plan in zip((mid_p1, mid_p2), plans))
    mid_win = 1 if random.random() < win_prob(mid_p1, mid_p2, noise_scale=9) else 2

    rift_team = mid_win if random.random() < 0.65 else (3 - mid_win)
    gold_mid = gold_early + abs(mid_p1 - mid_p2) * random.uniform(120, 220)
    if mid_win == 1:
        drakes_1 = random.randint(2, 4)
        drakes_2 = random.randint(0, min(3, max(0, 4 - (drakes_1 - 2))))
    else:
        drakes_2 = random.randint(2, 4)
        drakes_1 = random.randint(0, min(3, max(0, 4 - (drakes_2 - 2))))

    phases.append({
        "name": "Mid Game",
        "duration": "15-25 min",
        "advantage": mid_win,
        "gold_diff": int(gold_mid),
        "rift_herald": rift_team,
        "drakes": {1: drakes_1, 2: drakes_2},
    })
    if random.random() < 0.55:
        events.append({
            "time": f"{random.randint(18, 24)}:00",
            "type": "teamfight",
            "team": mid_win,
            "description": f"L'équipe {mid_win} remporte le teamfight au Dragon",
        })

    # ── LATE GAME ────────────────────────────────────────────────────────────
    egpm_late_mod = min(gold_mid / 3000.0, 3.0)
    momentum_late = 2 if mid_win == 1 else -2
    if mid_win == 1:
        late_p1 = mid_p1 + momentum_late + egpm_late_mod * 0.4 + random.gauss(0, 2)
        late_p2 = mid_p2 - momentum_late - egpm_late_mod * 0.2 + random.gauss(0, 2)
    else:
        late_p1 = mid_p1 + momentum_late - egpm_late_mod * 0.2 + random.gauss(0, 2)
        late_p2 = mid_p2 - momentum_late + egpm_late_mod * 0.4 + random.gauss(0, 2)

    if mid_win == 1:
        late_p2 += random.uniform(0, 5)
    else:
        late_p1 += random.uniform(0, 5)

    same_phase_winner = (early_win == mid_win)
    start = random.randint(23, 29) if same_phase_winner else random.randint(26, 39)
    # The shop and the current lead already reflect lane pressure. Avoid carrying
    # the full early random swing into every subsequent teamfight.
    powers = (.25 * late_p1 + .75 * team1_power, .25 * late_p2 + .75 * team2_power)
    final_win, game_duration, contests = resolve_late_game(
        powers, mid_win, gold_mid, start, plans, gap15=gold_early if early_win == 1 else -gold_early)
    baron_team = contests[0]["team"]
    # Eligibility still requires an actual soul and six minutes for the spawn.
    elder_team = final_win if game_duration >= 30 and random.random() < 0.80 else None
    loser = 3 - final_win
    # 2026 GRID / Oracle calibration series: lane towers exclude the two Nexus
    # towers that the winning siege handles separately.
    lane_towers = {
        final_win: random.choices(range(3, 10), (2, 4, 13, 22, 30, 18, 11))[0],
        loser: random.choices(range(9), (12, 17, 25, 23, 9, 6, 4, 2, 2))[0],
    }
    if lane_towers[phases[0]["first_tower"]] == 0:
        phases[0]["first_tower"] = final_win
    inhibs = {
        final_win: min(lane_towers[final_win] // 3, random.choices((1, 2, 3), (60, 28, 12))[0]),
        loser: int(lane_towers[loser] >= 3 and random.random() < 0.13),
    }
    middle_towers = {}
    late_towers = {}
    for team, count in lane_towers.items():
        remaining = count - int(phases[0]["first_tower"] == team)
        # A team making a comeback does more of its pushing after the mid game.
        fraction = 0.75 if team == mid_win else 0.30
        middle_towers[team] = round(remaining * fraction)
        late_towers[team] = remaining - middle_towers[team]
    phases[1]["towers_destroyed"] = middle_towers
    gold_final = gold_mid + abs(late_p1 - late_p2) * random.uniform(50, 140)

    phases.append({
        "name": "Late Game",
        "contests": contests,
        "duration": f"25-{game_duration} min",
        "advantage": final_win,
        "gold_diff": int(gold_final),
        "baron": baron_team,
        "elder_drake": elder_team,
        "towers_destroyed": late_towers,
        "inhibitors_destroyed": inhibs,
    })
    events.append({
        "time": f"{game_duration}:00",
        "type": "game_end",
        "team": final_win,
        "description": f"L'équipe {final_win} détruit le Nexus!",
    })

    return {
        "winner": final_win,
        "duration": game_duration,
        "phases": phases,
        "events": events,
        "mvp_team": final_win,
        "phase_wins": {
            1: sum(1 for ph in phases if ph["advantage"] == 1),
            2: sum(1 for ph in phases if ph["advantage"] == 2),
        },
    }


def generate_kill_totals(duration: int, team1_won: bool) -> tuple[int, int]:
    """Return (team1_kills, team2_kills) coherent with competitive rates."""
    # Target ~28 kills around 32 minutes, counting every victim in multi-kills.
    total = max(10, int(duration * random.uniform(0.64, 1.14)))
    # Interpolate observed quantiles instead of always giving the winning team
    # between 55 and 72 percent of the kills.
    quantiles = ((0, 0.32), (0.1, 0.55), (0.3, 0.636), (0.5, 0.692),
                 (0.7, 0.75), (0.9, 0.834), (1, 0.94))
    draw = random.random()
    for (low_q, low_share), (high_q, high_share) in zip(quantiles, quantiles[1:]):
        if draw <= high_q:
            winner_share = low_share + (high_share - low_share) * (draw - low_q) / (high_q - low_q)
            break
    # Match duration varies less in LM26 than in the source games. Damp the
    # sampled share to preserve the observed spread of absolute kill gaps.
    winner_share = 0.5 + 0.94 * (winner_share - 0.5)
    w_kills = max(4, round(total * winner_share))
    l_kills = max(2, total - w_kills)
    return (w_kills, l_kills) if team1_won else (l_kills, w_kills)


def generate_detailed_events(
    phases: list,
    team1_stats: list,
    team2_stats: list,
    duration: int,
    winner: int,
    base_events: list,
    strong_sides: Optional[dict[int, str]] = None,
) -> tuple[list, list]:
    """Build chronological event timeline + per-minute gold snapshots.

    Returns (events, gold_timeline).
    """
    events: list[dict] = []

    kills_budget = {
        1: {p["position"]: int(p.get("kills", 0)) for p in team1_stats},
        2: {p["position"]: int(p.get("kills", 0)) for p in team2_stats},
    }
    deaths_budget = {
        1: {p["position"]: int(p.get("deaths", 0)) for p in team1_stats},
        2: {p["position"]: int(p.get("deaths", 0)) for p in team2_stats},
    }
    players = {
        1: {p["position"]: p for p in team1_stats},
        2: {p["position"]: p for p in team2_stats},
    }
    strong_sides = strong_sides or {}
    early_respawns = {1: {}, 2: {}}

    def lane_weight(team, killer, victim):
        source = LANE_BY_POSITION.get(killer)
        destination = LANE_BY_POSITION.get(victim)
        lane = destination or source
        if source and destination and source != destination:
            return 0
        weight = 1.0
        if killer == "JUNGLE" and lane and strong_sides.get(team):
            weight *= 3 if strong_sides[team] == lane else 0.6
        if source and source == destination and killer in ("TOP", "MID", "ADC"):
            farm_gap = players[team][killer].get("cs", 0) - players[3 - team][victim].get("cs", 0)
            if victim != "SUPPORT":
                weight *= max(0.65, min(1.6, 1 + farm_gap / 200))
        return weight

    def _sum_budget(budget_team: dict) -> int:
        return sum(budget_team.values())

    def pick_weighted(budget_team: dict):
        pool = [(pos, v) for pos, v in budget_team.items() if v > 0]
        if not pool:
            return None
        positions, weights = zip(*pool)
        return random.choices(positions, weights=weights)[0]

    def pinfo(team: int, pos: str) -> dict:
        return players[team].get(pos, {}) if pos else {}

    def mmss(minute_f: float) -> tuple[str, int]:
        mm = max(0, int(minute_f))
        ss = max(0, min(59, int((minute_f - mm) * 60)))
        return f"{mm}:{ss:02d}", mm * 60 + ss

    def add_kill(minute_f: float, team: int, evt_type: str = "kill", siege_target: Optional[str] = None):
        time_str, sec = mmss(minute_f)
        if siege_target:
            unavailable = {1: set(), 2: set()}
            for event in events:
                victim = event.get("victim_position")
                if victim and event["_sec"] <= sec < event["_sec"] + respawn_delay(event["_sec"]):
                    unavailable[3 - event["team"]].add(victim)
            killer_pos = pick_weighted({p: n for p, n in kills_budget[team].items() if p not in unavailable[team]})
            victim_pos = pick_weighted({p: n for p, n in deaths_budget[3 - team].items()
                                        if p not in unavailable[3 - team]})
            if not victim_pos:
                return None
        elif sec < 14 * 60:
            pairs = []
            weights = []
            for killer, kills in kills_budget[team].items():
                if kills <= 0 or early_respawns[team].get(killer, 0) > sec:
                    continue
                for victim, deaths in deaths_budget[3 - team].items():
                    if deaths <= 0 or early_respawns[3 - team].get(victim, 0) > sec:
                        continue
                    weight = lane_weight(team, killer, victim)
                    if weight:
                        pairs.append((killer, victim))
                        weights.append(kills * deaths * weight)
            if not pairs:
                return None
            killer_pos, victim_pos = random.choices(pairs, weights=weights)[0]
            early_respawns[3 - team][victim_pos] = sec + respawn_delay(sec)
        else:
            killer_pos = pick_weighted(kills_budget[team])
            victim_pos = pick_weighted(deaths_budget[3 - team])
        if not killer_pos:
            return None
        kills_budget[team][killer_pos] -= 1
        if victim_pos:
            deaths_budget[3 - team][victim_pos] -= 1

        k = pinfo(team, killer_pos)
        v = pinfo(3 - team, victim_pos) if victim_pos else {}
        k_name = k.get("player_name") or killer_pos
        k_champ = k.get("champion") or killer_pos
        v_name = v.get("player_name") or ""
        v_champ = v.get("champion") or ""

        if evt_type == "first_blood":
            desc = (
                f"First Blood ! {k_name} ({k_champ}) élimine {v_name}"
                + (f" ({v_champ})" if v_champ else "")
                if v_name
                else f"First Blood pour {k_name} ({k_champ}) !"
            )
        elif evt_type == "double_kill":
            desc = f"DOUBLE KILL — {k_name} ({k_champ}) !"
        elif evt_type == "triple_kill":
            desc = f"TRIPLE KILL — {k_name} ({k_champ}) !"
        elif evt_type == "quadra_kill":
            desc = f"QUADRA KILL — {k_name} ({k_champ}) !!"
        elif evt_type == "penta_kill":
            desc = f"PENTAKILL ! {k_name} ({k_champ}) !!!"
        else:
            if v_name:
                desc = f"{k_name} ({k_champ}) élimine {v_name}" + (f" ({v_champ})" if v_champ else "")
            else:
                desc = f"{k_name} ({k_champ}) signe un kill"

        ev = {
            "time": time_str,
            "_sec": sec,
            "type": evt_type,
            "team": team,
            "description": desc,
            "killer": k_name,
            "killer_champion": k_champ,
            "killer_position": killer_pos,
            "victim": v_name,
            "victim_champion": v_champ,
            "victim_position": victim_pos or "",
        }
        if siege_target:
            ev["location_structure_id"] = siege_target
            label = "Siège du Nexus" if team == winner else "Défense du Nexus"
            ev["description"] = f"{label} · {desc}"
        if killer_pos == "JUNGLE" and sec < 14 * 60 and victim_pos in LANE_BY_POSITION:
            ev["gank_lane"] = LANE_BY_POSITION[victim_pos]
        events.append(ev)
        return ev

    def add_obj(minute_f: float, team: int, evt_type: str, description: str, lane: Optional[str] = None):
        time_str, sec = mmss(minute_f)
        events.append({
            "time": time_str,
            "_sec": sec,
            "type": evt_type,
            "team": team,
            "description": description,
        })
        if lane:
            events[-1]["lane"] = lane

    fb_time = next((e["time"] for e in (base_events or []) if e.get("type") == "first_blood"), None)
    if fb_time and ":" in fb_time:
        try:
            mm, ss = fb_time.split(":")
            fb_min_f = int(mm) + int(ss) / 60.0
        except Exception:
            fb_min_f = random.uniform(3, 8)
    else:
        fb_min_f = random.uniform(3, 8)

    fb_team = phases[0].get("first_blood") if phases else random.choice([1, 2])
    if fb_team not in (1, 2):
        fb_team = random.choice([1, 2])

    end_time = next((e["time"] for e in (base_events or []) if e.get("type") == "game_end"), None)
    if end_time and ":" in end_time:
        try:
            mm, ss = end_time.split(":")
            end_sec = int(mm) * 60 + int(ss)
        except Exception:
            end_sec = duration * 60
    else:
        end_sec = duration * 60
    if end_sec <= 0:
        end_sec = max(duration, 20) * 60

    latest_allowed = max(60, end_sec - 20)
    latest_min = latest_allowed / 60.0
    total_kills_game = sum(_sum_budget(kills_budget[t]) for t in (1, 2))

    # First blood
    add_kill(fb_min_f, fb_team, "first_blood")

    reserve = {t: min(2 if t == winner else 1, _sum_budget(kills_budget[t])) for t in (1, 2)}

    def next_team_outside_siege(phase_advantage=None, *, lane=False):
        counts = [max(0, _sum_budget(kills_budget[t]) - reserve[t]) for t in (1, 2)]
        if phase_advantage in (1, 2):
            # Use part of each team's kill budget in lane instead of saving
            # nearly every kill of the more active side until after 25 minutes.
            weight = 1.65 if lane else 2.0
            counts = [(weight if team == phase_advantage else 1) * (count ** .45 if lane else 1) if count else 0
                      for team, count in enumerate(counts, 1)]
        return random.choices((1, 2), weights=counts)[0] if any(counts) else None

    early_kill_start = fb_min_f + 0.1
    remaining = sum(_sum_budget(kills_budget[t]) for t in (1, 2))
    early_target = max(0, int(round(total_kills_game * 0.21)) - 1)
    early_times = sorted(random.uniform(early_kill_start, 13.8) for _ in range(min(early_target, remaining)))
    for minute in early_times:
        t = next_team_outside_siege(phases[0].get("advantage") if phases else None, lane=True)
        if t is None:
            break
        add_kill(minute, t, "kill")

    def objective_window(team, earliest, latest, lanes):
        chances = [
            event for event in events
            if event["team"] == team and event.get("gank_lane") in lanes
            and earliest <= event["_sec"] / 60 <= latest - 0.5
        ]
        if chances:
            gank = random.choice(chances)
            return gank["_sec"] / 60 + random.uniform(0.25, 0.5), gank["gank_lane"]
        return random.uniform(earliest, latest), None

    last_drake_min: float = 0.0
    drakes_taken = {1: 0, 2: 0}
    soul_min = None
    if phases:
        ph1 = phases[0]
        if ph1.get("first_tower") in (1, 2):
            team = ph1["first_tower"]
            tower_min, lane = objective_window(team, 8, 13.5, {"top", "mid", "bot"})
            add_obj(tower_min, team, "first_tower", "Première tour détruite", lane)
        if ph1.get("first_drake") in (1, 2):
            team = ph1["first_drake"]
            drake_min, _ = objective_window(team, 5, 9.5, {"mid", "bot"})
            add_obj(drake_min, team, "drake", "Premier Drake sécurisé")
            last_drake_min = drake_min
            drakes_taken[team] += 1

    if len(phases) >= 2:
        ph2 = phases[1]
        if ph2.get("rift_herald") in (1, 2) and duration >= 17 and random.random() >= 0.02:
            add_obj(random.uniform(15.25, min(19.75, duration - 1)), ph2["rift_herald"], "herald", "Rift Herald capturé")
        towers = ph2.get("towers_destroyed") or {}
        for tn in (1, 2):
            n = towers.get(tn) or towers.get(str(tn)) or 0
            for _ in range(int(n)):
                add_obj(random.uniform(14, 24.6), tn, "tower", "Tour détruite")

        drakes = ph2.get("drakes") or {}
        drake_entries: list[tuple[int, int]] = []
        for tn in (1, 2):
            n = drakes.get(tn) or drakes.get(str(tn)) or 0
            for i in range(int(n)):
                drake_entries.append((tn, i))
        random.shuffle(drake_entries)
        for tn_d, _ in drake_entries:
            earliest = last_drake_min + 5.0
            latest = min(earliest + 1.5, duration - 1.0)
            if earliest > latest:
                break
            drake_min = random.uniform(earliest, latest)
            add_obj(drake_min, tn_d, "drake", "Drake sécurisé")
            last_drake_min = drake_min
            drakes_taken[tn_d] += 1
            if drakes_taken[tn_d] == 4:
                soul_min = drake_min
                break

    mid_target = int(round(total_kills_game * 0.33))
    for _ in range(mid_target):
        t = next_team_outside_siege(phases[1].get("advantage") if len(phases) >= 2 else None)
        if t is None:
            break
        add_kill(random.uniform(14, 24.8), t, "kill")

    if len(phases) >= 3:
        ph3 = phases[2]
        for team, count in (ph3.get("towers_destroyed") or {}).items():
            end_min = max(15.0, duration - 1.5)
            start_min = min(25.0, end_min)
            for _ in range(count):
                add_obj(random.uniform(start_min, end_min), int(team), "tower", "Tour détruite")
        if ph3.get("baron") in (1, 2) and duration >= 22 and random.random() >= 0.03:
            contests = ph3.get("contests") or []
            taken = contests[0]["minute"] if contests else random.uniform(20.5, min(duration - 1, 38))
            add_obj(taken, ph3["baron"], "baron", "Baron Nashor !")
        if ph3.get("elder_drake") in (1, 2) and soul_min is not None and soul_min + 6 <= duration - 1:
            add_obj(random.uniform(soul_min + 6, duration - 1), ph3["elder_drake"], "elder", "Elder Dragon !")
        inhibs = ph3.get("inhibitors_destroyed") or {}
        for tn in (1, 2):
            n = inhibs.get(tn) or inhibs.get(str(tn)) or 0
            for _ in range(int(n)):
                add_obj(random.uniform(28, max(29, duration - 1)), tn, "inhibitor", "Inhibiteur détruit")

    safety = 400
    while safety > 0:
        safety -= 1
        t = next_team_outside_siege()
        if t is None:
            break
        late_end = latest_min
        late_start = max(fb_min_f + 0.1, min(25.0, late_end - 1.5))
        add_kill(random.uniform(late_start, late_end), t, "kill")

    events.sort(key=lambda e: e["_sec"])
    for e in events:
        if e["_sec"] > latest_allowed:
            e["_sec"] = latest_allowed
            e["time"] = f"{latest_allowed // 60}:{latest_allowed % 60:02d}"

    events = resolve_structures(events, winner, end_sec, planned=len(phases) >= 3 and "towers_destroyed" in phases[2])
    finish = next(event for event in events if event["type"] == "game_end")
    nexus = finish["structure_id"]
    lane = finish["lane"]
    inhibitor = f'{nexus.removesuffix("-nexus")}-{lane}-inhibitor'
    roles = {t: list(players[t]) or ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"] for t in (1, 2)}
    schedule_lane_captures(events, roles)
    breach = next(event for event in events if event.get("structure_id") == inhibitor)
    end_sec = max(end_sec, breach["_sec"] + 35)
    events.append(siege_event(end_sec - 78, winner, "siege_start", inhibitor, lane, roles[winner]))

    defenders = 3 - winner
    clash = end_sec - 30
    if _sum_budget(kills_budget[defenders]):
        add_kill((clash + 0.1) / 60, defenders, siege_target=inhibitor)
    survivors = available_attackers(events, winner, roles[winner], clash)
    defence = available_attackers(events, defenders, roles[defenders], clash)
    regroup_end = end_sec
    if len(survivors) < len(defence):
        events.append(siege_event(clash, winner, "siege_retreat", inhibitor, lane, survivors))
        regroup_end += 90
        events.append(siege_event(regroup_end - 69, winner, "siege_start", inhibitor, lane, roles[winner]))
    for delay, location in ((24, f"{nexus}-tower-1"), (13, f"{nexus}-tower-2")):
        if _sum_budget(kills_budget[winner]):
            add_kill((regroup_end - delay + 0.1) / 60, winner, siege_target=location)
    for team in (1, 2):
        # A team without living participants spends its remaining kills earlier in the replay.
        for _ in range(_sum_budget(kills_budget[team])):
            add_kill(max(14, (end_sec - 140) / 60), team)
    confirm_structure_captures(events, winner, roles, regroup_end - 20, breach)
    duration = max(duration, math.ceil(finish["_sec"] / 60))
    if phases and phases[-1].get("duration", "").startswith("25-"):
        phases[-1]["duration"] = f"25-{duration} min"
    events.sort(key=lambda e: e["_sec"])

    # Multi-kill promotion
    i = 0
    while i < len(events):
        e = events[i]
        if e.get("type") in ("kill", "first_blood") and e.get("killer"):
            streak_idx = [i]
            j = i + 1
            while j < len(events) and (events[j]["_sec"] - events[streak_idx[-1]]["_sec"]) <= 12:
                if events[j].get("type") == "kill" and events[j].get("killer") == e["killer"]:
                    streak_idx.append(j)
                j += 1
            if len(streak_idx) >= 2:
                n = min(len(streak_idx), 5)
                label = {2: "double_kill", 3: "triple_kill", 4: "quadra_kill", 5: "penta_kill"}[n]
                last_ev = events[streak_idx[-1]]
                last_ev["type"] = label
                k_name = last_ev.get("killer") or ""
                k_champ = last_ev.get("killer_champion") or ""
                victims_parts = []
                for idx in streak_idx:
                    v = events[idx].get("victim") or ""
                    vc = events[idx].get("victim_champion") or ""
                    if v:
                        victims_parts.append(f"{v} ({vc})" if vc else v)
                victims_str = ", ".join(victims_parts)
                killed_suffix = f" — tue {victims_str}" if victims_str else ""
                prefix = {
                    "double_kill": "DOUBLE KILL",
                    "triple_kill": "TRIPLE KILL",
                    "quadra_kill": "QUADRA KILL",
                    "penta_kill": "PENTAKILL",
                }[label]
                bang = "!!!" if label == "penta_kill" else ("!!" if label == "quadra_kill" else "!")
                last_ev["description"] = f"{prefix} — {k_name} ({k_champ}){killed_suffix}{bang}"
            i = (streak_idx[-1] if streak_idx else i) + 1
        else:
            i += 1

    death_windows: dict[tuple[int, str], list] = {}
    for event in events:
        if event.get("victim_position"):
            second = event["_sec"]
            death_windows.setdefault((3 - event["team"], event["victim_position"]), []).append(
                (second, second + respawn_delay(second))
            )

    for team in (1, 2):
        team_kill_events = [e for e in events if e["team"] == team and e.get("killer_position")]
        for event in team_kill_events:
            event["assist_positions"] = []
        for position, player in players[team].items():
            eligible = [
                event for event in team_kill_events
                if event["killer_position"] != position and not any(
                    start <= event["_sec"] < end for start, end in death_windows.get((team, position), ())
                )
            ]
            assist_count = min(player.get("assists", 0), len(eligible))
            player["assists"] = assist_count
            player["perf_score"] = _player_performance_score(player, team == winner, duration)
            for event in random.sample(eligible, assist_count):
                event["assist_positions"].append(position)

    for event in events:
        event.pop("_sec", None)

    gold_timeline = team_gold_timeline(phases, events, int(duration), team1_stats, team2_stats)

    attach_item_timelines(team1_stats, gold_timeline, "g1", events, opponents=team2_stats)
    attach_item_timelines(team2_stats, gold_timeline, "g2", events, opponents=team1_stats)
    sync_phase_results(phases, gold_timeline, team1_stats, team2_stats)
    return events, gold_timeline


def sync_phase_results(phases, timeline, blue, red):
    """Keep control separate from the actual gold leader. Use the same snapshots as the HUD."""
    for phase, minute in zip(phases, (15, 25, len(timeline) - 1)):
        sample = timeline[min(minute, len(timeline) - 1)]
        phase.setdefault("pressure_estimate", phase.get("gold_diff", 0))
        gap = sample["g1"] - sample["g2"]
        phase.update(gold_diff=abs(gap), gold_leader=1 if gap > 0 else 2 if gap < 0 else None)
        for fight in phase.get("contests", ()):
            second = fight["minute"] * 60
            sample = timeline[fight["minute"]]
            fight["gold_gap"] = sample["g1"] - sample["g2"]
            snapshots = []
            for roster in (blue, red):
                held = {}
                for player in roster:
                    purchases = player.get("item_timeline")
                    if purchases is None:
                        continue
                    held[player["position"]] = next((entry["cores"] for entry in reversed(purchases)
                                                     if entry["second"] <= second), 0)
                snapshots.append(held)
            shared = sorted(snapshots[0].keys() & snapshots[1].keys())
            fight["replay_roles"] = shared
            fight["replay_cores"] = [sum(held[r] for r in shared) for held in snapshots] if shared else []


def apply_final_economy(result: dict, team1_stats: list, team2_stats: list) -> None:
    """Run the same economy for quick results, keeping only the final balances."""
    team1 = [player.copy() for player in team1_stats]
    team2 = [player.copy() for player in team2_stats]
    events, gold = generate_detailed_events(result["phases"], team1, team2, result["duration"],
                                            result["winner"], result["events"])
    result["duration"] = gold[-1]["minute"]
    def is_siege_event(event):
        return event["type"] in STRUCTURE_EVENTS | SIEGE_EVENTS or event.get("location_structure_id")

    other_events = [event for event in result["events"] if not is_siege_event(event)]
    siege_events = [event for event in events if is_siege_event(event)]
    result["events"][:] = sorted(other_events + siege_events, key=event_second)
    for stats, economy in zip((*team1_stats, *team2_stats), (*team1, *team2)):
        for point in economy.get("gold_timeline") or ():
            if point.get("minute") == 15:
                stats["at_15"] = {k: point[k] for k in ("gold_earned", "cs", "xp") if k in point}
                break
        stats.update({key: economy[key] for key in ("assists", "perf_score", "gold", "gold_earned", "gold_available")})


def _player_performance_score(player_stats: dict, won: bool, game_duration: float) -> float:
    kills = player_stats.get("kills", 0)
    deaths = player_stats.get("deaths", 0)
    assists = player_stats.get("assists", 0)
    cs = player_stats.get("cs", 0)
    pos = player_stats.get("position", "")

    kda = (kills + assists * 0.7) / max(1, deaths)
    minutes = max(1, game_duration)
    support = pos == "SUPPORT"
    farm_target = 1.5 if support else 9 if pos == "JUNGLE" else 10.5
    farm = min(1, cs / minutes / farm_target)
    vision = min(1, player_stats.get("vision_score", 0) / minutes / (4 if support else 2))
    utility = farm + 3 * vision if support else 3 * farm + vision
    return round(min(4, kda * .8) + utility + 2 * bool(won), 1)


def preferred_lineup(roster, players):
    lineup = {}
    for pid in roster:
        player = players.get(pid)
        if not player:
            continue
        role = player.get("position")
        incumbent = players.get(lineup.get(role), {})
        if role and (role not in lineup or player.get("is_starter", True) or not incumbent.get("is_starter", True)):
            lineup[role] = pid
    return lineup


def generate_player_stats(
    team_data: dict,
    players_data: dict,
    team_id: str,
    won: bool,
    game_duration: int,
    team_kills: int,
    opp_kills: int,
    get_meta_champions_fn,
    draft_picks: list = None,
    excluded: set = None,
) -> list:
    """Generate realistic post-game stats for a team.

    Accepts team_data and players_data dicts instead of reading GAME_STATE directly,
    and get_meta_champions_fn as a callable to avoid circular dependency.
    """
    positions = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"]

    team = team_data.get(team_id, {})
    roster = team.get("roster", [])

    player_by_position: dict[str, dict] = {}
    for pos, player_id in preferred_lineup(roster, players_data).items():
        player = players_data[player_id]
        player_by_position[pos] = {
            "name": player.get("name", f"Player ({pos})"),
            "pool": player.get("champion_pool", []),
            "attributes": (player.get("attribute_profile") or {}).get("attributes", {}),
            "rating": player.get("rating", 75),
        }

    picks_by_position: dict[str, str] = {}
    if draft_picks:
        for pick in draft_picks:
            champ = pick.get("champion") if isinstance(pick, dict) else None
            pos = pick.get("position") if isinstance(pick, dict) else None
            if champ and pos:
                picks_by_position[pos] = champ

    used_champs: set[str] = set(picks_by_position.values()) | (excluded or set())

    kill_w = {"TOP": 0.18, "JUNGLE": 0.18, "MID": 0.24, "ADC": 0.28, "SUPPORT": 0.12}
    death_w = {"TOP": 0.22, "JUNGLE": 0.20, "MID": 0.15, "ADC": 0.15, "SUPPORT": 0.28}
    assist_w = {"TOP": 0.16, "JUNGLE": 0.22, "MID": 0.18, "ADC": 0.12, "SUPPORT": 0.32}

    def factor(pos, skill):
        player = player_by_position.get(pos, {})
        value = player.get("attributes", {}).get(skill, {}).get("value", player.get("rating", 75))
        return 1 + max(-.15, min(.15, (value - 75) / 150))

    for pos in positions:
        kill_w[pos] *= factor(pos, "combat") * factor(pos, "aggression")
        death_w[pos] /= factor(pos, "survival")
        assist_w[pos] *= factor(pos, "vision") * factor(pos, "combat")

    def distribute(total, weights, limits=None):
        result = {p: 0 for p in positions}
        for _ in range(max(0, total)):
            eligible = positions if limits is None else [p for p in positions if result[p] < limits[p]]
            if not eligible:
                break
            chosen = random.choices(eligible, weights=[weights[p] for p in eligible])[0]
            result[chosen] += 1
        return result

    total_assists = int(team_kills * random.uniform(2.0, 2.8))
    kills_by_pos = distribute(team_kills, kill_w)
    deaths_by_pos = distribute(opp_kills, death_w)
    assists_by_pos = distribute(total_assists, assist_w, {pos: team_kills - kills_by_pos[pos] for pos in positions})

    meta_champions = get_meta_champions_fn()
    stats = []
    for pos in positions:
        kills = kills_by_pos[pos]
        deaths = deaths_by_pos[pos]
        assists = assists_by_pos[pos]

        if pos == "SUPPORT":
            cs = int(game_duration * random.uniform(0, 1.5))
        elif pos == "JUNGLE":
            cs = int(game_duration * random.uniform(6, 9))
        else:
            cs = int(game_duration * random.uniform(7.5, 10.5))

        info = player_by_position.get(pos, {"name": f"Player ({pos})", "pool": []})
        player_name = info["name"]

        champion = picks_by_position.get(pos)
        if not champion:
            pool = [c for c in info["pool"] if c not in used_champs]
            if not pool:
                meta_pool = [
                    c["name"] for c in meta_champions.get(pos, [])
                    if c["name"] not in used_champs
                ]
                pool = meta_pool[:10]
            if not pool:
                pool = [c["name"] for choices in meta_champions.values() for c in choices
                        if c["name"] not in used_champs]
            if pool:
                champion = random.choice(pool)
                used_champs.add(champion)

        stat = {
            "position": pos,
            "player_name": player_name,
            "champion": champion,
            "kills": kills,
            "deaths": deaths,
            "assists": assists,
            "cs": round(cs * (factor(pos, "farm") + factor(pos, "lane")) / 2),
            "damage": random.randint(10000, 35000) if pos != "SUPPORT" else random.randint(3000, 10000),
            "vision_score": random.randint(60, 120) if pos == "SUPPORT" else random.randint(30, 60),
        }
        stat["damage"] = round(stat["damage"] * factor(pos, "combat"))
        stat["vision_score"] = round(stat["vision_score"] * factor(pos, "vision"))
        stat["perf_score"] = _player_performance_score(stat, won, game_duration)
        stats.append(stat)

    return stats
