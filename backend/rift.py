"""Spatial state shared by combat, the shop and the replay (map units from 0 to 100)."""
from math import dist

from match_economy import respawn_delay
from match_items import player_inventory

ROLES = ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")
LANES = ("top", "mid", "bot")
BASE = {1: (8, 87), 2: (92, 10)}
NEXUS = {1: ((13, 81), (19, 86), (14, 86)), 2: ((87, 19), (81, 14), (86, 14))}
PITS = {"drake": (67, 70), "herald": (34, 30), "baron": (34, 30), "elder": (67, 70)}
# Outer, inner, inhibitor turret and inhibitor on each side of the wave's meeting point.
ROADS = {
    "top": ((9, 76), (8, 71), (11, 55), (13, 30), (17, 15), (29, 7), (54, 10), (71, 9), (76, 9)),
    "mid": ((22, 78), (25, 75), (34, 68), (40, 57), (50, 50), (61, 43), (66, 32), (75, 25), (78, 22)),
    "bot": ((24, 91), (29, 92), (47, 90), (71, 93), (83, 85), (93, 69), (89, 45), (92, 29), (91, 25)),
}
CAMPS = {1: ((20, 52), (28, 57), (35, 62), (51, 72), (57, 78), (64, 85)),
         2: ((36, 15), (43, 22), (49, 28), (65, 38), (72, 43), (80, 48))}


def sign(side):
    return 1 if side == 1 else -1


def road_point(lane, progress):
    road = ROADS[lane]
    k = max(0, min(8, 4 + progress))
    left = min(7, int(k))
    a, b = road[left], road[left + 1]
    return a[0] + (b[0] - a[0]) * (k - left), a[1] + (b[1] - a[1]) * (k - left)


class Lane:
    """Towers are permanent. A respawning inhibitor closes access to both Nexus turrets."""

    def __init__(self, name):
        self.name = name
        self.progress = 0
        self.towers = {1: 0, 2: 0}
        self.inhibitor_until = {1: 0, 2: 0}
        self.health = {1: 100, 2: 100}

    @property
    def wave(self):
        return road_point(self.name, self.progress)

    def limit(self, side):
        return sign(side) * (self.towers[side] + 1)

    def step(self, pressure):
        self.progress = max(self.limit(2), min(self.limit(1), self.progress + pressure))

    def target(self, side, second, guards):
        colour = "red" if side == 1 else "blue"
        tier = self.towers[side]
        if tier < 3:
            return ("tower", f"{colour}-{self.name}-{tier}", road_point(self.name, self.limit(side)))
        if self.inhibitor_until[side] <= second:
            return ("inhibitor", f"{colour}-{self.name}-inhibitor", road_point(self.name, self.limit(side)))
        point = NEXUS[3 - side][guards]
        if guards < 2:
            return "nexus_tower", f"{colour}-nexus-tower-{guards + 1}", point
        return "game_end", f"{colour}-nexus", point


class Participant:
    def __init__(self, side, row, enemies, skills, replay):
        self.side = side
        self.role = row["position"]
        self.row = row
        row.update(kills=0, deaths=0, assists=0, damage=0, cs=0, vision_score=0, wards_placed=0,
                   shutdown_gold=0, objectives=0, structure_damage=0)
        self.skills = {key: attr["value"] for key, attr in skills.items() if isinstance(attr, dict) and "value" in attr}
        self.shop = player_inventory(row, enemies)
        self.shop.credit(500)
        self.shop.visit(0, "spawn")
        self.xy = BASE[side]
        self.dead_until = self.recall = self.streak = 0
        self.ward_ready = 60 + ROLES.index(self.role) * 10
        self.replay = replay
        self.job = "base"
        self.last_kill = -100
        self.multi = 0
        self.xp = 0
        if replay:
            row.update(route=[[0, *self.xy, "base"]], wards=[], gold_timeline=[], item_timeline=self.shop.snapshots)

    def skill(self, key):
        return self.skills.get(key, 75)

    @property
    def power(self):
        # Components matter immediately. Extra efficiency for completed recipes.
        return (self.shop.value / 700 + self.shop.cores * .8 +
                (self.skill("combat") - 75) * .19 + (self.skill("survival") - 75) * .09)

    def close(self, point, radius=10):
        return not self.dead_until and not self.recall and dist(self.xy, point) <= radius

    def record(self, t, label):
        self.job = label
        if self.replay:
            route = self.row["route"]
            coords = [round(self.xy[0], 1), round(self.xy[1], 1)]
            if route[-1][0] == t:
                route.pop()
            route.append([t, *coords, label])

    def die(self, t):
        self.row["deaths"] += 1
        self.dead_until = t + respawn_delay(t)
        self.recall = self.streak = 0
        self.record(t, "dead")

    def move(self, t, goal, job, reset=False):
        elapsed = 10
        if self.dead_until:
            if self.dead_until > t:
                return
            self.xy = BASE[self.side]
            self.shop.visit(self.dead_until, "respawn")
            self.record(self.dead_until, "respawn")
            elapsed = t - self.dead_until
            self.dead_until = 0
        elif reset and self.shop.can_recall(t):
            self.record(t - 8, "recall")
            self.xy = BASE[self.side]
            self.shop.visit(t, "recall")
            self.record(t, "base")
            return
        if elapsed <= 0:
            return
        x, y = self.xy
        speed = 2.15 if dist(self.xy, BASE[self.side]) < 22 else 1.65
        length = dist(self.xy, goal)
        if length > elapsed * speed:
            k = elapsed * speed / length
            self.xy = (x + (goal[0] - x) * k, y + (goal[1] - y) * k)
            self.record(t, "rotation")
        else:
            self.xy = goal
            self.record(t, job)

    def snapshot(self, minute):
        record = {"minute": minute, "gold": self.shop.earned, "gold_earned": self.shop.earned,
                  "gold_available": self.shop.available, "cs": self.row["cs"], "xp": self.xp}
        if self.replay:
            self.row["gold_timeline"].append(record)
        if minute == 15:
            self.row["at_15"] = {key: record[key] for key in ("gold_earned", "cs", "xp")}
        self.row.update(gold=self.shop.earned, gold_earned=self.shop.earned,
                        gold_available=self.shop.available, completed_items=self.shop.cores)
