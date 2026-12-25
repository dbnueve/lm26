"""Chronological match engine. No winner, scoreboard or structure is assigned in advance."""
from collections import Counter
import math
import random

from match_combat import Combat
from rift import BASE, CAMPS, LANES, PITS, ROLES, Lane, Participant, sign
from player_performance import _player_performance_score

OBJECTIVES = {"herald": "Héraut", "drake": "Dragon", "baron": "Baron Nashor", "elder": "Dragon ancestral"}
STRUCTURES = {"tower": "Tour", "first_tower": "Première tour", "inhibitor": "Inhibiteur",
              "nexus_tower": "Tour de Nexus", "game_end": "Nexus"}
SIDES = (1, 2)


class Match:
    def __init__(self, powers, rosters, plans=None, *, skills=None, replay=True, rng=random):
        self.rng = rng
        self.powers = dict(zip(SIDES, powers))
        self.plans = dict(zip(SIDES, plans or ({}, {})))
        self.replay = replay
        self.t = 0
        self.teams = {}
        for side, roster in enumerate(rosters, 1):
            self.teams[side] = {
                row["position"]: Participant(side, row, rosters[2 - side],
                                             (skills or {}).get(row.get("player_id"), {}), replay)
                for row in roster
            }
            if len(roster) != 5 or set(self.teams[side]) != set(ROLES):
                raise ValueError(f"Cinq postes distincts sont requis pour le camp {side}")
        self.players = [p for team in self.teams.values() for p in team.values()]
        self.lanes = {k: Lane(k) for k in LANES}
        self.events, self.gold, self.waves, self.frames = [], [], [], []
        self.sources = Counter(kills=0, towers=0, monsters=0)
        self.combat = Combat(self)
        self.dragons, self.guards, self.baron, self.elder, self.herald = (Counter() for _ in range(5))
        self.spawn = {"drake": 300, "herald": 900, "baron": 1200}
        self.due = {"drake": rng.randrange(340, 480, 10), "herald": rng.randrange(940, 1150, 10),
                    "baron": rng.randrange(1460, 1780, 10)}
        self.soul = self.winner = self.first_tower = self.siege = None
        self.push = self.objective = None
        self.reset = Counter()
        self.capturing = {}
        self.lane_edge = {lane: rng.gauss(0, .21) for lane in LANES}
        self.control = {}
        self.outposts = Counter()
        self.camp_ready = {point: 80 for points in CAMPS.values() for point in points}
        self.observe()

    def gap(self):
        return sum(p.shop.earned * sign(p.side) for p in self.players)

    def call(self, side):
        plan = self.plans[side]
        condition = plan.get("win_condition")
        edge = self.gap() * sign(side)
        if condition:
            numbers = [sum(not p.dead_until for p in self.teams[s].values()) for s in (side, 3-side)]
            if numbers[0] < numbers[1]:
                return "defend"
            if numbers[0] > numbers[1] + 1 and edge > -3000:
                return "accelerate"
            if condition == "scale" and self.t < 1500:
                return "secure" if edge >= 0 else "defend"
        return plan.get("ahead", "secure") if edge >= 0 else plan.get("behind", "defend")

    def event(self, kind, side, text, **fields):
        e = {"time": f"{self.t // 60}:{self.t % 60:02}", "second": self.t,
             "type": kind, "team": side, "description": text, **fields}
        self.events.append(e)
        return e

    def nearby(self, point, radius=10):
        return {side: [p for p in self.teams[side].values() if p.close(point, radius)] for side in SIDES}

    def observe(self):
        minute = (self.t + 59) // 60
        gap = self.gap()
        snapshot = {"minute": minute, "second": self.t,
                    "gap_sources": {**self.sources, "farm_pressure": gap - sum(self.sources.values())}}
        for side in SIDES:
            players = self.teams[side].values()
            snapshot[f"g{side}"] = sum(p.shop.earned for p in players)
            snapshot[f"g{side}_available"] = sum(p.shop.available for p in players)
            for p in players:
                p.snapshot(minute)
        self.gold.append(snapshot)
        if minute in (15, 25):
            pressure = sum(lane.progress for lane in self.lanes.values())
            self.control[minute] = 1 if pressure > 0 or (pressure == 0 and gap >= 0) else 2

    def attack(self, side, lane_name, duration):
        self.push = (side, lane_name, self.t + duration)
        self.objective = None

    def commands(self):
        t = self.t
        if t >= 1185:
            self.due.pop("herald", None)
        if self.push and self.push[2] <= t:
            if self.siege and t - self.siege < 80:
                self.push = (*self.push[:2], t + 20)
                return
            if self.siege:
                self.retreat()
            self.push = None
        if self.push:
            return
        if self.objective:
            return
        options = [kind for kind in self.due if self.due[kind] <= t + 50]
        if options:
            self.objective = min(options, key=lambda k: self.due[k])
            return
        if t < 1130 or t % 60:
            return
        advantage = self.gap() + 1800 * sum(sign(p.side) for p in self.players if not p.dead_until)
        side = 1 if advantage > 0 or (not advantage and self.rng.random() < .5) else 2
        tempo = self.call(side)
        # Don't start a long push just before the first Baron setup unless
        # the team explicitly wants to accelerate or already has an open base.
        if (not self.baron and self.due.get("baron", math.inf) <= t + 80
                and tempo != "accelerate" and not any(l.inhibitor_until[side] > t for l in self.lanes.values())):
            return
        if t >= 1520 or (abs(advantage) > 2000 and self.rng.random() < (.75 if tempo == "accelerate" else .55)):
            self.attack(side, self.best_lane(side), 150 if t >= 1520 else 75)

    def best_lane(self, side):
        # Convert an early lead on a second lane before committing to the enemy base.
        open_lanes = [lane for lane in self.lanes.values() if lane.towers[side] < 2]
        if open_lanes and self.t < 1830 and (self.baron[side] <= self.t or self.outposts[side] < 4):
            return max(open_lanes, key=lambda lane: sign(side) * lane.progress - .8 * lane.towers[side]).name
        return max(self.lanes.values(), key=lambda l: (l.towers[side] + .45 * sign(side) * l.progress
                   + .25 * (l.name == "mid") + 4 * (l.inhibitor_until[side] > self.t))).name

    def assignment(self, p):
        t, side, role = self.t, p.side, p.role
        plan = self.plans[side]
        if self.reset[side] > t:
            return BASE[side], "retreat"
        lane_name = {"TOP": "top", "MID": "mid", "ADC": "bot", "SUPPORT": "bot"}.get(role)
        if self.push:
            attacker, lane, _ = self.push
            target_lane = self.lanes[lane]
            split = (side == attacker and role == "TOP" and lane != "top" and
                     self.call(side) == "split" and not self.siege and t < 2280)
            if not split:
                if target_lane.inhibitor_until[attacker] > t or self.siege:
                    return target_lane.target(attacker, t, self.guards[attacker])[2], "siege"
                lane_name = lane
        elif self.objective:
            kind = self.objective
            other_side = "top" if kind == "drake" else "bot"
            trade = (kind == "drake" and plan.get("dragon") == "trade" and max(self.dragons.values(), default=0) < 3)
            stays = (role == "TOP" and kind == "drake" and t < 1080 and plan.get("dragon") != "contest"
                     and plan.get("lanes", {}).get("TOP", {}).get("tp_usage") != "objectives")
            if trade:
                lane_name = other_side
            elif not stays and not (kind == "herald" and role == "ADC" and plan.get("strong_side") == "bot"):
                return PITS[kind], kind
        elif role == "JUNGLE":
            style = plan.get("jungle_style")
            # Alternate camps and gank windows. First clear follows the planned path.
            if t < 150 or (t < 1200 and (t // 30) % (5 if style == "farmer" else 3)):
                camps = CAMPS[3 - side if style == "invader" and t > 180 and t % 120 < 40 else side]
                idx = min(5, max(0, (t - 50) // 20)) if t < 150 else (t // 20) % 6
                if plan.get("jungle_pathing") == "bot_to_top":
                    idx = 5 - idx
                available = [point for point in camps if self.camp_ready[point] <= max(80, t + 10)]
                if available:
                    return min(available, key=lambda point: math.dist(point, p.xy) + .8 * math.dist(point, camps[idx])), "camp"
            lane_name = plan.get("strong_side") if t % 180 < 90 else "mid"
        elif role == "SUPPORT" and 200 < t < 900 and (t // 60) % 3 == 1:
            lane_name = {"roam_top": "top", "roam_mid": "mid"}.get(
                plan.get("lanes", {}).get(role, {}).get("roaming"), "bot")
        elif t >= 900 and role in ("MID", "ADC", "SUPPORT"):
            lane_name = "bot" if role == "MID" else "mid"
        lane = self.lanes.get(lane_name, self.lanes["mid"])
        return lane.wave, lane.name

    def move(self):
        from draft_ai import CHAMP_TRAITS
        rng, t = self.rng, self.t
        for p in self.players:
            goal, job = self.assignment(p)
            retreat = job == "retreat"
            regular = (not self.push and not self.objective and t > 150 and
                       (p.shop.available > 1250 or (p.shop.available >= 810 and rng.random() < .22)
                        or (p.role == "TOP" and p.shop.can_recall(t, completion_only=True))))
            if job not in ("camp", "retreat"):
                # Move around the active wave instead of standing on its centre.
                offset = 2 if job in PITS or job == "siege" else 3.8
                tags = CHAMP_TRAITS.get(p.row.get("champion"), ("", 0, ()))[2]
                spacing = 1.8
                if p.health < 35:
                    spacing = 4.5
                elif "tank" in tags or ("eng" in tags and p.ultimate_ready <= t):
                    spacing = .4
                elif p.role == "ADC" or "pok" in tags:
                    spacing = 2.8
                goal = (goal[0] + rng.uniform(-offset, offset) - sign(p.side) * spacing,
                        goal[1] + rng.uniform(-offset, offset) + sign(p.side) * spacing)
            p.move(t, goal, job, reset=regular or retreat)
            if p.job == "camp" and not p.dead_until and self.camp_ready[goal] <= t:
                self.camp_ready[goal] = t + 120
                p.camps += 1
                p.row["camps_cleared"] = p.camps
                if p.replay:
                    p.row.setdefault("camp_log", []).append([t, *goal, t + 120])
        self.combat.vision()

    def farm(self):
        t, rng = self.t, self.rng
        if t < 90:
            return
        for p in self.players:
            p.shop.credit(20)
            if t % 30 or p.dead_until or p.job in ("base", "respawn"):
                continue
            role = p.role
            if role == "SUPPORT":
                cs = int(rng.random() < .51)
                income = (32 if t < 900 else 21) + cs * 17
                xp = 214
            else:
                active = p.job in LANES or p.job == "camp"
                farm = p.skill("farm") * .65 + p.skill("lane") * .35
                if role == "JUNGLE":
                    target = (4.85 if active else 3.95) + min(2, p.camps - p.row.get("rewarded_camps", 0)) * .7
                    p.row["rewarded_camps"] = p.camps
                    value = 25
                else:
                    target = (5.5 if active else 3.7) + (.44 if role == "ADC" else .1 if role == "MID" else .37)
                    value = 20 + int(t >= 1320)
                if p.job in LANES:
                    target += sign(p.side) * self.lane_edge[p.job]
                    target += .25 * (self.plans[p.side].get("strong_side") == p.job)
                cs = min(7, max(0, round(rng.gauss(target + (farm - 75) * .026, .83))))
                # When outer towers fall, the winning team can collect enemy camps and safer waves.
                control = max(-4, min(4, self.outposts[p.side] - self.outposts[3 - p.side]))
                income = max(0, cs * value + control * ((10 if role == "JUNGLE" else 6) if t > 1500 else 2))
                xp = 102 + cs * 47
            p.row["cs"] += cs
            p.shop.credit(income)
            p.xp += xp

    def contest_objective(self):
        kind = self.objective
        t = self.t
        if not kind:
            return
        if kind not in self.due:
            self.objective = None
            return
        if t < max(self.due[kind], self.spawn[kind]):
            return
        point = PITS[kind]
        groups = self.nearby(point, 9)
        # A late Herald needs enough time to finish before despawn.
        if kind == "herald" and t + 20 >= 1185:
            del self.due[kind]
            self.objective = None
            return
        if max(map(len, groups.values())) < 2:
            if t > self.due[kind] + 45:
                self.due[kind] = t + 90
                self.objective = None
            return
        winner = self.combat.resolve(kind, point, groups, major=kind in ("baron", "elder") or (t >= 1430 and self.rng.random() < .48))
        secured = groups[winner]
        if not secured:
            return
        # A jungler in range may steal the objective only while still alive.
        smites = [p for side in SIDES for p in groups[side] if p.role == "JUNGLE" and p.smite_ready <= t]
        for jungler in smites:
            jungler.smite_ready = t + 90
        if (self.teams[3 - winner]["JUNGLE"] in smites
                and self.rng.random() < (.08 if self.teams[winner]["JUNGLE"] in smites else .28)):
            winner = 3 - winner
            secured = groups[winner]
        event = self.event(kind, winner, f"{OBJECTIVES[kind]} sécurisé", capture_positions=[p.role for p in secured],
                           x=point[0], y=point[1])
        for p in secured:
            p.row["objectives"] += 1
        self.combat.pay(event, "monsters")
        del self.due[kind]
        self.objective = None
        if kind == "herald":
            self.herald[winner] = t + 200
            self.attack(winner, self.best_lane(winner), 70)
        elif kind == "drake":
            self.dragons[winner] += 1
            if self.dragons[winner] == 4:
                self.soul = winner
                self.spawn["elder"] = t + 360
                self.due["elder"] = t + 390
            else:
                self.spawn[kind] = t + 300
                self.due[kind] = t + self.rng.randrange(330, 420, 10)
        else:
            if kind == "baron":
                self.baron[winner] = t + 180
            else:
                self.elder[winner] = t + 150
            self.spawn[kind] = t + 360
            self.due[kind] = t + self.rng.randrange(400, 490, 10)
            self.attack(winner, self.best_lane(winner), 160)

    def wave(self, lane):
        t = self.t
        point = lane.wave
        local = self.nearby(point, 10)
        push = self.push and self.push[1] == lane.name
        if all(local.values()) and not self.siege and t - self.combat.recent.get(lane.name, 0) >= 50:
            odds = .022 if not push else (.055 if self.call(3 - self.push[0]) == "force" else .028)
            for side, players in local.items():
                tactic = self.plans[side]
                if not push and any(p.role == "JUNGLE" for p in players):
                    odds += .045 if tactic.get("jungle_style") == "ganker" else .019
                if any(tactic.get("lanes", {}).get(p.role, {}).get("lane_style") == "kill_pressure" for p in players):
                    odds += .009
            if self.rng.random() < odds:
                won = self.combat.resolve(lane.name, point, local, major=bool(push and t > 1500))
                if push and won != self.push[0]:
                    self.retreat()
                    push = False
        counts = {side: len(group) for side, group in local.items()}
        edge = self.lane_edge[lane.name] + (self.powers[1] - self.powers[2]) * .012 + .041 * (self.outposts[1] - self.outposts[2])
        for side, players in local.items():
            if players:
                skills = sum((p.skill("lane") - 75) * .014 + p.power * .029 for p in players) / len(players)
                edge += sign(side) * (skills + .09 * (self.plans[side].get("strong_side") == lane.name))
        pressure = .33 * (counts[1] - counts[2]) + .48 * edge + self.rng.gauss(0, .24)
        if push:
            attacker = self.push[0]
            pressure += sign(attacker) * (.52 + .1 * (self.baron[attacker] > t))
        elif not all(counts.values()) and not any(counts.values()):
            pressure = 0 if self.siege else -.06 * lane.progress
        lane.advance_wave(t, pressure, counts, push)
        side = 1 if lane.progress > 0 else 2
        if abs(lane.progress - lane.limit(side)) > .35 or t < 340:
            return
        self.structure(lane, side)

    def retreat(self):
        if not self.push:
            return
        side, name, _ = self.push
        lane = self.lanes[name]
        if self.siege:
            key, point = lane.target(side, self.t, self.guards[side])[1:]
            self.event("siege_retreat", side, "Siège repoussé · repli des attaquants", lane=name,
                       location_structure_id=key, x=point[0], y=point[1])
        self.reset[side] = self.t + 40
        self.siege = self.push = None
        lane.step(-sign(side) * .85)

    def structure(self, lane, side):
        t = self.t
        kind, key, point = lane.target(side, t, self.guards[side])
        groups = self.nearby(point, 11)
        allies, enemies = groups[side], groups[3 - side]
        if not allies:
            return
        base = kind != "tower" or lane.towers[side] == 2
        if base:
            if not self.push or self.push[:2] != (side, lane.name):
                if not self.push and t > 1850 and not self.objective:
                    self.attack(side, lane.name, 120)
                return
            if not self.siege:
                if t < 1710 and len(enemies) >= len(allies) - 1 and self.baron[side] <= t:
                    return
                if len(allies) < 3 and enemies and t < 2700:
                    return
                self.siege = t
                self.event("siege_start", side, "Début du siège", location_structure_id=key, lane=lane.name,
                           capture_positions=[p.role for p in allies], x=point[0], y=point[1])
                return
            if enemies and len(enemies) >= len(allies) + 2:
                self.retreat()
                return
            if enemies and t - self.combat.recent.get("siege", 0) >= 60:
                won = self.combat.resolve("siege", point, groups, major=True, defender=3 - side)
                if side != won:
                    self.retreat()
                    return
            if len(allies) < len(enemies):
                return
        stationary = [p for p in allies if p.job != "rotation"]
        if not stationary:
            return
        involved = [p.role for p in stationary]
        if not base:
            cover = len(enemies) / len(allies)
            if cover > 1 or (cover == 1 and self.rng.random() > .8):
                return
            damage = (12 + 11 * len(stationary)) * (1 - cover * .49)
            damage *= .26 if t < 640 else .92 if t < 900 else 2.45
            if self.herald[side] > t:
                damage += 75
                self.herald[side] = 0
            if self.baron[side] > t:
                damage *= 1.65
        else:
            damage = (18 + 24 * len(stationary)) * (1.45 if self.baron[side] > t else 1)
            if t < 1600 and self.baron[side] <= t:
                damage *= .47
            if kind in ("nexus_tower", "game_end", "inhibitor"):
                damage *= 1.45
        previous = self.capturing.get(key)
        if not previous or previous[1] < t - 10:
            previous = (t, t)
        self.capturing[key] = (previous[0], t)
        for p in stationary:
            p.row["structure_damage"] += round(min(lane.health[side], damage) * 40 / len(stationary))
        lane.health[side] -= damage
        if lane.health[side] > 0:
            return
        lane.health[side] = 100
        if kind == "tower":
            lane.towers[side] += 1
            self.outposts[side] += 1
            if self.first_tower is None:
                self.first_tower = side
                kind = "first_tower"
        elif kind == "inhibitor":
            lane.inhibitor_until[side] = t + 300
        elif kind == "nexus_tower":
            self.guards[side] += 1
        else:
            self.winner = side
        e = self.event(kind, side, f"{STRUCTURES[kind]} · {lane.name}", structure_id=key, lane=lane.name,
                       capture_positions=involved, attack_start=previous[0], x=point[0], y=point[1])
        self.combat.pay(e, "towers")

    def phases(self):
        def first(kind):
            return next((e["team"] for e in self.events if e["type"] == kind), None)

        def totals(kinds, start=0, end=math.inf):
            counts = Counter(e["team"] for e in self.events if e["type"] in kinds and start < e["second"] <= end)
            return {side: counts[side] for side in SIDES}

        phases = [
            {"name": "Early Game", "duration": "0-15 min", "first_blood": self.combat.first_blood,
             "first_drake": first("drake"), "first_tower": self.first_tower},
            {"name": "Mid Game", "duration": "15-25 min", "rift_herald": first("herald"),
             "drakes": dict(self.dragons), "towers_destroyed": totals({"tower", "first_tower"}, end=1500)},
            {"name": "Late Game", "duration": f"25-{self.gold[-1]['minute']} min",
             "contests": [f for f in self.combat.fights if f["second"] >= 1200 or f["location"] == "siege"],
             "baron": first("baron"), "elder_drake": first("elder"),
             "towers_destroyed": totals({"tower", "nexus_tower"}, 1500),
             "inhibitors_destroyed": totals({"inhibitor"})},
        ]
        for phase, minute in zip(phases, (15, 25, None)):
            sample = self.gold[min(len(self.gold) - 1, minute)] if minute else self.gold[-1]
            gap = sample["g1"] - sample["g2"]
            phase.update(gold_diff=abs(gap), gold_leader=1 if gap > 0 else 2 if gap < 0 else None,
                         advantage=self.control.get(minute, self.winner))
        return phases

    def play(self):
        while not self.winner:
            self.t += 10
            if self.t > 7200:
                raise RuntimeError("Siège non résolu au bout de 120 minutes")
            self.commands()
            self.move()
            self.farm()
            self.contest_objective()
            if self.t >= 90:
                for lane in self.lanes.values():
                    self.wave(lane)
                    if self.winner:
                        break
            if self.replay:
                self.frames.append([self.t, *[p.shop.earned for p in self.players], *[p.row["cs"] for p in self.players]])
            if self.replay and self.t % 20 == 0:
                self.waves.append([self.t, *[round(v, 1) for lane in self.lanes.values() for v in lane.wave]])
            if self.t % 60 == 0 or self.winner:
                self.observe()
        duration = self.gold[-1]["minute"]
        phases = self.phases()
        for p in self.players:
            p.row["perf_score"] = _player_performance_score(p.row, p.side == self.winner, self.t / 60)
        result = {"winner": self.winner, "duration": duration, "duration_seconds": self.t,
                  "phases": phases, "events": self.events, "mvp_team": self.winner, "engine": "live",
                  "phase_wins": {side: sum(ph["advantage"] == side for ph in phases) for side in SIDES}}
        if self.replay:
            result.update(gold_timeline=self.gold, waves=self.waves, engagements=self.combat.fights,
                          economy_frames=self.frames)
        else:
            result["events"] = [e for e in self.events if not e.get("killer_position") or e["type"] == "first_blood"]
            phases[-1]["contests"] = []
        return result


def play_match(powers, blue, red, plans=None, **options):
    return Match(powers, (blue, red), plans, **options).play()
