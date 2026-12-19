"""Use observed GRID draft frequency as a prior for local draft decisions."""

import json
import re
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from functools import cache, lru_cache
from pathlib import Path


_PATH = Path(__file__).with_name("grid_drafts.json")
PICK_SLOTS = (7, 8, 9, 10, 11, 12, 17, 18, 19, 20)
OPENING_SLOTS = (7, 10, 11, 18, 19)


@cache
def _role_labels():
    path = _PATH.with_name("grid_pick_roles.json")
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


@lru_cache(maxsize=32)
def _order_counts(day, patch, league):
    from champion_season import patch_number
    counts = defaultdict(Counter)
    labels = _role_labels()
    cutoff = patch_number(patch)
    for game in _games():
        label = labels.get(game["game_id"])
        if not label or not label[0] or label[0] >= day or game["scheduled"][:10] >= day:
            continue
        if patch_number(game["patch"]) > cutoff:
            continue
        earlier = {True: set(), False: set()}
        for slot, role in zip(PICK_SLOTS, label[1]):
            filled = earlier[slot in OPENING_SLOTS]
            weight = 1 + (game["league"] == league) + (patch_number(game["patch"]) == cutoff)
            counts[slot, None][role] += weight
            counts[slot, frozenset(filled)][role] += weight
            filled.add(role)
    return counts


def pick_order(draft, needed):
    """Conditional role frequencies by pick order, independent of map side."""
    day = draft.get("grid_as_of") or draft.get("patch_date")
    patch = draft.get("grid_patch") or draft.get("patch")
    slot = draft.get("step", -1) + 1
    if not day or not patch or slot not in PICK_SLOTS or not needed:
        return {}
    counts = _order_counts(day, patch, draft.get("grid_league"))
    prior = counts.get((slot, None))
    if not prior:
        return {}
    filled = frozenset(("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")).difference(needed)
    observed = counts.get((slot, filled), Counter())
    total = sum(prior[r] + 1 for r in needed)
    weights = {r: observed[r] + 15 * (prior[r] + 1) / total for r in needed}
    denominator = sum(weights.values())
    return {role: weight / denominator for role, weight in weights.items()}
# Sponsorship spellings observed in GRID for the clubs named differently in LM26.
_TEAM_ALIASES = {
    "geng": ("Gen.G Esports",),
    "hle": ("Hanwha Life Esports",),
    "c9": ("Cloud9 Kia",),
    "jdg": ("Beijing JDG Esports",),
    "we": ("Xi'an Team WE",),
    "red": ("RED Kalunga", "RED Canids Kalunga"),
    "navi": ("NAVI",),
    "lng": ("Suzhou LNG Esports",),
    "nip": ("Shenzhen NINJAS IN PYJAMAS",),
    "tl": ("Team Liquid Alienware",),
    "les": ("LOS",),
}


def _key(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", value).casefold())


@dataclass
class _Counts:
    games: int = 0
    actions: Counter = field(default_factory=Counter)
    slots: Counter = field(default_factory=Counter)

    def add(self, actions):
        self.games += 1
        self.actions.update((kind, _key(name)) for _, kind, name in actions)
        self.slots.update((slot, kind, _key(name)) for slot, kind, name in actions)


class DraftHistory:
    def __init__(self, games):
        self.by_patch = defaultdict(_Counts)
        self.by_league = defaultdict(_Counts)
        self.by_team = defaultdict(_Counts)
        self.team_ids = defaultdict(set)
        for game in games:
            patch, league = game["patch"], game["league"]
            for side, (team_id, name) in game["teams"].items():
                self.team_ids[_key(name)].add(team_id)
                actions = [(slot, kind, champion) for slot, camp, kind, champion in game["actions"] if camp == side]
                self.by_patch[patch, side].add(actions)
                self.by_league[patch, league, side].add(actions)
                self.by_team[patch, team_id, side].add(actions)

    @staticmethod
    def _sort(patches):
        return sorted(set(patches), key=lambda patch: tuple(map(int, patch.split("."))), reverse=True)

    def patches(self, league=None):
        if league:
            return self._sort(patch for patch, scope, _ in self.by_league if scope == league)
        return self._sort(patch for patch, _ in self.by_patch)

    def profile(self, patch, league, team_id, team_name, side):
        counts = self.by_league.get((patch, league, side))
        scope = league if counts else "patch"
        counts = counts or self.by_patch.get((patch, side), _Counts())
        aliases = (team_name or "", *_TEAM_ALIASES.get(team_id, ()))
        ids = set().union(*(self.team_ids.get(_key(alias), ()) for alias in aliases if alias))
        club = _Counts()
        if len(ids) == 1:
            club = self.by_team.get((patch, next(iter(ids)), side), club)
        return DraftProfile(counts, club, scope, side)


@dataclass
class DraftProfile:
    baseline: _Counts
    team: _Counts
    scope: str
    side: str

    def bias(self, champion, kind, slot):
        if not self.baseline.games:
            return 0.0
        key = kind, _key(champion)
        rate = self.baseline.actions[key] / self.baseline.games
        club_rate = (self.team.actions[key] + 5 * rate) / (self.team.games + 5)
        order = self.baseline.slots[(slot, *key)] / self.baseline.games
        return 24 * rate + 52 * (club_rate - rate) + 18 * order

    def evidence(self, champion, kind):
        key = kind, _key(champion)
        count = self.team.actions[key]
        if count:
            return {"count": count, "games": self.team.games, "scope": "équipe"}
        count = self.baseline.actions[key]
        if count:
            return {"count": count, "games": self.baseline.games, "scope": self.scope}
        return None


@cache
def _games():
    if not _PATH.is_file():
        return []
    return json.loads(_PATH.read_text(encoding="utf-8"))["games"]


@cache
def history(as_of=None):
    games = _games()
    return DraftHistory(game for game in games if not as_of or game["scheduled"][:10] < as_of)


def profile_for(draft, actor):
    side = draft.get("user_side", "blue")
    if actor == "enemy":
        side = "red" if side == "blue" else "blue"
    return history(draft.get("grid_as_of")).profile(draft.get("grid_patch"), draft.get("grid_league"),
                             draft.get(f"{actor}_team_id"), draft.get(f"{actor}_team_name"), side)
