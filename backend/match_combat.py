"""Local engagements resolved using active participants, vision and current inventory."""
from math import dist, exp

from match_economy import distribute_income, shutdown_bonus
from draft_ai import CHAMP_TRAITS

KILL_WEIGHT = {"TOP": 1.05, "JUNGLE": 1, "MID": 1.4, "ADC": 1.8, "SUPPORT": .32}
TARGET_WEIGHT = {"TOP": 1.2, "JUNGLE": 1, "MID": .85, "ADC": 1, "SUPPORT": 1.35}
STREAKS = ("kill", "kill", "double_kill", "triple_kill", "quadra_kill", "penta_kill")


class Combat:
    def __init__(self, game):
        self.game = game
        self.fights = []
        self.first_blood = None
        self.wards = []
        self.recent = {}

    def visibility(self, side, xy):
        return sum(1 for team, x, y, expiry in self.wards if team == side and self.game.t < expiry
                   and dist(xy, (x, y)) <= 14)

    def vision(self):
        t = self.game.t
        self.wards = [ward for ward in self.wards if ward[3] > t]
        for player in self.game.players:
            if player.dead_until or player.ward_ready > t or player.job in ("base", "respawn"):
                continue
            support = player.role == "SUPPORT"
            x, y = player.xy
            # Watch a nearby river entrance, without granting remote vision.
            point = (round(x + (50 - x) * .15), round(y + (50 - y) * .15))
            interval = (40 if support else 95) - (player.skill("vision") - 75) * .55
            player.ward_ready = t + max(30, round(interval))
            self.wards.append((player.side, *point, t + 90))
            player.row["wards_placed"] += 1
            if player.replay:
                player.row["wards"].append([t, *point, t + 90])
            player.row["vision_score"] += 2 if self.game.rng.random() < .75 else 1

    def pay(self, event, source):
        side = event["team"]
        team = self.game.teams[side]
        amounts = distribute_income(event, team)
        for role, amount in amounts.items():
            team[role].shop.credit(amount)
        self.game.sources[source] += sum(amounts.values()) * (1 if side == 1 else -1)

    def kill(self, allies, victims, location):
        game = self.game
        rng = game.rng
        killer = rng.choices(allies, [KILL_WEIGHT[p.role] * (1 + p.power / 50)
                                      * (1 + (p.skill("aggression") - 75) / 160) for p in allies])[0]
        assassin = "ass" in CHAMP_TRAITS.get(killer.row.get("champion"), ("", 0, ()))[2]
        protected = any("dis" in CHAMP_TRAITS.get(p.row.get("champion"), ("", 0, ()))[2]
                        for p in victims)
        def exposure(p):
            if p.role in ("ADC", "MID"):
                return (1.45 if assassin else 1) * (.8 if protected and len(victims) > 1 else 1)
            return 1
        victim = rng.choices(victims, [exposure(p) * TARGET_WEIGHT[p.role] * (1 + (75 - p.skill("survival")) / 110)
                                       * (1.7 - p.health / 140) * (.8 if p.flash_ready <= game.t else 1)
                                       for p in victims])[0]
        opp = game.teams[killer.side][victim.role]
        bounty = shutdown_bonus(victim.streak, victim.shop.earned - opp.shop.earned)
        killer.row["kills"] += 1
        killer.row["shutdown_gold"] += bounty
        killer.streak += 1
        killer.multi = killer.multi + 1 if game.t - killer.last_kill <= 12 else 1
        killer.last_kill = game.t
        kind = STREAKS[min(5, killer.multi)]
        if not self.first_blood:
            self.first_blood = killer.side
            kind = "first_blood"
        assists = []
        for ally in allies:
            if ally != killer and rng.random() < (.98 if ally.role == "SUPPORT" else .85):
                assists.append(ally.role)
                ally.row["assists"] += 1
        label = "Premier sang · " if kind == "first_blood" else ""
        if killer.multi > 1:
            label = f"{killer.multi} éliminations · "
        text = f'{label}{killer.row["player_name"]} élimine {victim.row["player_name"]}'
        if bounty:
            text += f" · prime +{bounty}"
        victim.die(game.t)
        event = game.event(kind, killer.side, text, killer=killer.row["player_name"], victim=victim.row["player_name"],
                           killer_champion=killer.row.get("champion"), victim_champion=victim.row.get("champion"),
                           killer_position=killer.role, victim_position=victim.role, assist_positions=assists,
                           shutdown=bounty, respawn_second=victim.dead_until, location=location,
                           gank_lane=location if location in ("top", "mid", "bot") and game.t < 900
                           and any(p.role == "JUNGLE" for p in allies) else None,
                           x=round(victim.xy[0], 1), y=round(victim.xy[1], 1))
        self.pay(event, "kills")
        victims.remove(victim)

    def strength(self, side, participants, vision):
        g = self.game
        plan = g.plans[side]
        phase = "early" if g.t < 900 else "mid" if g.t < 1500 else "late"
        tempo = 1.8 if plan.get("game_timing") == phase else 0
        # Power is measured before this engagement. Unspent gold has no effect.
        items_and_skill = sum(p.power for p in participants) / len(participants)
        readiness = 0
        for p in participants:
            _, cc, tags = CHAMP_TRAITS.get(p.row.get("champion"), ("", 0, ()))
            readiness += 1.5 * ("eg" in tags and phase == "early") + 2 * ("scl" in tags and phase == "late")
            readiness += 1.5 * ("sp" in tags and len(participants) <= 2)
            readiness += (p.health - 100) / 17 + .7 * (p.flash_ready <= g.t)
            readiness += (1 + cc * .35 + .7 * ("tf" in tags and len(participants) >= 3)) * (p.ultimate_ready <= g.t)
        return (readiness / len(participants) + .52 * g.powers[side] + 6.5 * len(participants) + (1.65 if g.t >= 1200 else 1.0) * items_and_skill
                + 1.6 * min(2, vision) + tempo + 4.5 * (g.baron[side] > g.t)
                + 6 * (g.elder[side] > g.t) + g.dragons[side] * .6)

    def resolve(self, location, point, groups, *, major=False, defender=None):
        """Mutate both local groups in casualty order. Dead players cannot assist or secure."""
        g, rng = self.game, self.game.rng
        if not all(groups.values()):
            return 1 if groups[1] else 2 if groups[2] else None
        sides = (1, 2)
        visibility = [self.visibility(side, point) for side in sides]
        strength = [self.strength(side, groups[side], visibility[side - 1]) for side in sides]
        delta = strength[0] - strength[1] + (3 if defender == 1 else -3 if defender else 0)
        participants = groups[1] + groups[2]
        consistency = sum(p.skill("consistency") for p in participants) / len(participants)
        spread = (5.6 if g.t >= 1320 else 8.8) * (1 + (75 - consistency) / 150)
        winner = 1 if rng.random() < 1 / (1 + exp(-max(-10, min(10, delta / spread)))) else 2
        loser = 3 - winner
        contest = {
            "minute": g.t // 60, "second": g.t, "team": winner, "location": location,
            "action": "defence" if winner == defender else "breakthrough" if defender else "control",
            "participants": [[p.role for p in groups[side]] for side in sides],
            "replay_cores": [sum(p.shop.cores for p in groups[side]) for side in sides],
            "inventory_value": [sum(p.shop.value for p in groups[side]) for side in sides],
            "gold_gap": g.gap(), "vision": visibility, "calls": [g.call(side) for side in sides],
        }
        self.fights.append(contest)
        self.recent[location] = g.t
        contest["spells"] = []
        for p in participants:
            _, cc, tags = CHAMP_TRAITS.get(p.row.get("champion"), ("", 0, ()))
            ult = p.ultimate_ready <= g.t
            if ult:
                p.ultimate_ready = g.t + max(60, 110 + 5 * cc - g.t // 40)
            damage = rng.uniform(520, 1340) * (1 + p.power / 26) * KILL_WEIGHT[p.role]
            p.row["damage"] += round(damage * (1.15 if ult else .92))
            lost = (48 if p.side == loser else 25) * (.75 if "tank" in tags else 1)
            flash = p.flash_ready <= g.t and p.health - lost < 40
            if flash:
                p.flash_ready = g.t + 300
            p.health = max(1, round(p.health - lost * (.6 if flash else 1)))
            contest["spells"].append({"side": p.side, "role": p.role, "ultimate": ult, "flash": flash})
        # Return kills occur before the winning side cleans up. Preserve a surviving victor.
        losses = min(len(groups[winner]) - 1, rng.choices((0, 1, 2), (.64, .31, .05))[0] if major
                     else int(rng.random() < .16))
        deaths = min(len(groups[loser]), max(losses + 1, rng.choices((1, 2, 3, 4, 5), (1, 3, 5, 3, 2))[0]
                     if major else 1 + int(rng.random() < .15)))
        for _ in range(losses):
            self.kill(groups[loser], groups[winner], location)
        for _ in range(deaths):
            self.kill(groups[winner], groups[loser], location)
        contest["casualties"] = [losses, deaths] if winner == 1 else [deaths, losses]
        contest["health_after"] = [p.health for p in participants]
        return winner
