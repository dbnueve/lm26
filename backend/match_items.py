"""Simulate shop inventories from pro purchase sequences and Riot recipes."""

import json
import re
import unicodedata
from functools import cache
from pathlib import Path

from match_economy import event_minute, event_second, kill_bounty, respawn_delay, turret_rewards

SUPPORT_STARTER = "3865"
BASIC_BOOTS = "1001"
RECALL_SECONDS = 8
MIN_BETWEEN_RECALLS = 100
TOP_COMPLETION_RECALL_INTERVAL = 60
TOP_COMPLETION_RETURN_WINDOW = 20
SHOP_OFFSETS = {"TOP": 12, "JUNGLE": 28, "MID": 20, "ADC": 37, "SUPPORT": 43}
MAJOR_OBJECTIVES = {"drake", "herald", "baron", "elder"}
# Mean final gold shares from 4,282 team performances in Oracle’s Elixir 2026.
ROLE_GOLD_WEIGHTS = {"TOP": 2012, "JUNGLE": 2022, "MID": 2104, "ADC": 2497, "SUPPORT": 1365}
# Residual income after direct kill and turret payouts. The previous weights
# understated TOP's observed final share. Keep ADC and SUPPORT weights stable.
MATCH_INCOME_WEIGHTS = {**ROLE_GOLD_WEIGHTS, "TOP": 2106, "JUNGLE": 1972, "MID": 2060}


def _allocate_player_gold(players: list, team_timeline: list, gold_key: str, events: list,
                          opponents: list = (), role_weights: dict | None = None) -> list:
    opposing_farm = {player.get("position"): player.get("cs") for player in opponents}
    role_weights = ROLE_GOLD_WEIGHTS if role_weights is None else role_weights
    weights = []
    for player in players:
        role = player.get("position")
        base_weight = role_weights.get(role, 2000)
        farm, opposing_cs = player.get("cs"), opposing_farm.get(role)
        if farm is not None and opposing_cs is not None and farm + opposing_cs > 0:
            # Compare the same role so a support's income is not treated as lane farm.
            base_weight += round(base_weight * 0.35 * (farm - opposing_cs) / (farm + opposing_cs))
        weights.append(base_weight)
    weight_total = sum(weights)
    positions = {player.get("position"): index for index, player in enumerate(players)}
    event_rewards = {}
    for event in events:
        killer = positions.get(event.get("killer_position"))
        global_gold, local_gold = turret_rewards(event)
        if killer is None and not (global_gold or local_gold):
            continue
        reward = event_rewards.setdefault(event_minute(event), [0] * len(players))
        if global_gold:
            for index in range(len(players)):
                reward[index] += global_gold
        nearby = dict.fromkeys(positions[role] for role in event.get("capture_positions", []) if role in positions)
        amount = local_gold
        if killer is not None:
            killer_gold, amount = kill_bounty(event)
            reward[killer] += killer_gold
            nearby = dict.fromkeys(positions[role] for role in event.get("assist_positions", [])
                                   if role in positions and positions[role] != killer)
        for offset, index in enumerate(nearby):
            reward[index] += amount * (offset + 1) // len(nearby) - amount * offset // len(nearby)

    starting_gold = team_timeline[0][gold_key]
    gold = [starting_gold * (index + 1) // len(players) - starting_gold * index // len(players)
            for index in range(len(players))]
    timelines = [[] for _ in players]
    previous_total = starting_gold
    for sample in team_timeline:
        minute = sample["minute"]
        team_total = max(previous_total, sample[gold_key])
        income = team_total - previous_total
        rewards = event_rewards.get(minute, [0] * len(players))
        reward_total = sum(rewards)
        if reward_total > income:
            rewards = [amount * income // reward_total for amount in rewards]
        farm = income - sum(rewards)
        cumulative = 0
        assigned = 0
        for index, weight in enumerate(weights):
            cumulative += weight
            apportioned = farm * cumulative // weight_total
            gold[index] += rewards[index] + apportioned - assigned
            assigned = apportioned
            timelines[index].append({"minute": minute, "gold_earned": gold[index], "gold": gold[index]})
        previous_total = team_total
    return timelines


def with_player_gold(details: dict) -> dict:
    """Reconstruct individual gold for replays that only recorded team totals."""
    timeline = details.get("gold_timeline")
    if not timeline:
        return details

    reconstructed = {}
    for team in (1, 2):
        stats_key = f"team{team}_stats"
        players = details.get(stats_key) or []
        if not players or all(player.get("gold_timeline") for player in players):
            continue
        events = [event for event in details.get("events", []) if event.get("team") == team]
        gold = _allocate_player_gold(players, timeline, f"g{team}", events)
        reconstructed[stats_key] = [
            {**player, "gold": samples[-1]["gold"], "gold_timeline": samples, "gold_reconstructed": True}
            for player, samples in zip(players, gold)
        ]
    return {**details, **reconstructed} if reconstructed else details


@cache
def _load_catalogue(filename: str) -> dict:
    return json.loads(Path(__file__).with_name(filename).read_text(encoding="utf-8"))


@cache
def catalogue_for(version):
    base = _load_catalogue("item_purchase_profiles.json")
    if not version:
        return base
    items = {}
    for patch, changes in _load_catalogue("riot_item_changes.json").items():
        for key, value in changes.items():
            if value is None:
                items.pop(key, None)
            else:
                items[key] = value
        if patch == version:
            break
    else:
        raise ValueError(f"Catalogue Riot absent pour {version}")
    shop = {k: v for k, v in items.items() if v["purchasable"] and v["cost"] > 0}
    # Do not let a recipe consume a transformation or an unavailable component.
    while True:
        invalid = [k for k, v in shop.items() if any(part not in shop for part in v["recipe"])]
        if not invalid:
            break
        for key in invalid:
            del shop[key]
    return {**base, "riot_patch": version, "items": shop, "all_items": items,
            "typical_seconds": {k: v for k, v in base["typical_seconds"].items() if k in shop}}


def adapt_targets(targets, items, opponents):
    """Keep the core build, bring forward a situational purchase already in the build."""
    from draft_ai import CHAMP_TRAITS
    traits = [CHAMP_TRAITS[p["champion"]] for p in opponents if p.get("champion") in CHAMP_TRAITS]
    priority = set()
    if sum("tank" in tags for _, _, tags in traits) >= 2:
        priority.update(("Void Staff", "Black Cleaver", "Lord Dominik's Regards", "Blade of The Ruined King"))
    if sum(kind == "AP" for kind, _, _ in traits) >= 3:
        priority.update(("Spirit Visage", "Kaenic Rookern", "Maw of Malmortius", "Banshee's Veil"))
    if sum(kind == "AD" for kind, _, _ in traits) >= 3:
        priority.update(("Frozen Heart", "Randuin's Omen", "Zhonya's Hourglass", "Thornmail"))
    slots = [i for i, key in enumerate(targets) if is_completed_item(items[key])]
    if len(slots) > 2:
        later = sorted((targets[i] for i in slots[1:]), key=lambda k: items[k]["name"] not in priority)
        for i, key in zip(slots[1:], later):
            targets[i] = key
    return targets


def _purchase_plan(profile: str, role: str, catalogue: dict) -> tuple[str | None, list]:
    builds = _load_catalogue("grid_item_builds.json")["builds"].get(profile, [])
    observed = catalogue["profiles"].get(profile, {}).get("purchases", [])
    items = catalogue["items"]
    reference = catalogue["typical_seconds"]
    if not observed and not builds and role != "SUPPORT":
        return None, []

    opener = SUPPORT_STARTER if role == "SUPPORT" else catalogue["role_openers"].get(role)
    if role != "SUPPORT" and observed and observed[0][0] <= 30 and observed[0][1] in items:
        opener = observed[0][1]
    if opener not in items:
        opener = None
    targets = list(dict.fromkeys(item for _, item in observed if item in reference and item != opener))
    observed_items = set(targets)
    def upgraded_boots(item: str) -> bool:
        return BASIC_BOOTS in items[item]["recipe"]

    # Extend a short recorded build with the compatible completed items found in GRID.
    if builds:
        build = max(builds, key=lambda group: (len(observed_items.intersection(group)), sum(item in reference for item in group)))
        for item in sorted(dict.fromkeys(item for item in build if item in reference), key=reference.__getitem__):
            if item == opener or item in observed_items:
                continue
            if upgraded_boots(item) and any(map(upgraded_boots, targets)):
                continue
            targets.append(item)
    return opener, targets


def phase_team_income(minute):
    """Expected income after starting gold, including shared combat and objective income."""
    # Oracle's Elixir 2025 team medians, LEC/LPL/LCK/LCS/CBLOL/MSI/WLDs.
    # 2050 rows at 10–20, 2034 at 25. Beyond 25 use median growth to game end
    # among matches lasting at least 30 minutes. Never credit this to the replay.
    previous, base = 0, 2500
    for end, total in ((10, 15868), (15, 24595), (20, 34001), (25, 43069)):
        if minute <= end:
            return base - 2500 + (minute - previous) * (total - base) / (end - previous)
        previous, base = end, total
    return base - 2500 + (minute - previous) * 2055


def projected_spikes(picks, enemies, version, checkpoints, side):
    """Run the shop on phase income estimates. Exclude recalls during each contest."""
    if not picks:
        return {}
    shop = catalogue_for(version)
    items = shop["items"]
    spikes = {}
    income = [(0, 0)]
    previous_gap = 0
    for minute, gap in checkpoints:
        start = income[-1][0]
        for t in range(start + 1, minute + 1):
            interpolated = previous_gap + (gap - previous_gap) * (t - start) / (minute - start)
            total = phase_team_income(t) + interpolated * (.5 if side == 1 else -.5)
            income.append((t, max(income[-1][1], round(total))))
        previous_gap = gap
    fights = [minute * 60 for minute, _ in checkpoints if minute > 15]
    end = income[-1][0] * 60
    for pick in picks:
        role = pick.get("position")
        name = unicodedata.normalize("NFKD", pick.get("champion") or "").lower()
        key = re.sub(r"[^a-z0-9]", "", name)
        if role not in ROLE_GOLD_WEIGHTS:
            continue
        opener, targets = _purchase_plan(f"{key}|{role}", role, shop)
        if not targets:
            continue
        adapt_targets(targets, items, enemies)
        timeline = [{"minute": t, "gold_earned": 500 + total * ROLE_GOLD_WEIGHTS[role] // 10000}
                    for t, total in income]
        visits = [(second, reason) for second, reason in _shop_visits(role, side, [], end)
                  if all(not fight - 45 <= second <= fight + RECALL_SECONDS for fight in fights)]
        snapshots, balances = _play_purchase_plan(opener, targets, items, timeline, visits,
                                                  500 if role == "SUPPORT" else 650, top_completion=role == "TOP")
        last = snapshots[-1] if snapshots else {}
        spikes[role] = {"cores": last.get("cores", 0),
                        "last_purchase": last.get("second"), "wallet": balances[-1]["gold_available"]}
    return spikes


def _combine(item: str, inventory: list, catalogue: dict) -> tuple[list, int]:
    remaining = inventory.copy()
    credit = 0

    def consume(component: str) -> None:
        nonlocal credit
        if component in remaining:
            remaining.remove(component)
            credit += catalogue[component]["cost"]
        else:
            for subcomponent in catalogue[component]["recipe"]:
                consume(subcomponent)

    for component in catalogue[item]["recipe"]:
        consume(component)
    return remaining, max(0, catalogue[item]["cost"] - credit)


def is_completed_item(item: dict) -> bool:
    return item["cost"] >= 1800 and bool(item["recipe"]) and BASIC_BOOTS not in item["recipe"]


def _shop_visits(role: str, team: int, events: list, end: int) -> list:
    blocked = []
    respawns = []
    for event in sorted(events, key=event_second):
        second = event_second(event)
        ally = event.get("team") == team
        kind = event.get("type")
        if kind == "game_end":
            end = min(end, second)
        elif kind in MAJOR_OBJECTIVES:
            blocked.append((second - 36, second + 8))
        elif not ally and event.get("victim_position") == role:
            if not respawns or second >= respawns[-1]:
                respawns.append(second + respawn_delay(second))
                blocked.append((second - 45, respawns[-1]))
        elif ally and (event.get("killer_position") == role or role in event.get("assist_positions", ())):
            blocked.append((second - 45, second + 3))
        elif ally and event.get("structure_id") and role in event.get("capture_positions", ()):
            blocked.append((event["attack_start"], second + 5))
        elif ally and kind in ("first_tower", "tower", "inhibitor"):
            lane = event.get("lane")
            if role in {"top": ("TOP",), "mid": ("MID",), "bot": ("ADC", "SUPPORT")}.get(lane, ()):
                blocked.append((second - 23, second + 3))

    visits = [(0, "spawn"), *((second, "respawn") for second in respawns if second < end)]
    offset = SHOP_OFFSETS.get(role, 20) + (4 if team == 2 else 0)
    return_window = TOP_COMPLETION_RETURN_WINDOW if role == "TOP" else 45
    for minute in range(2, end // 60 + 1):
        regular_visit = False
        for second in range(minute * 60 + offset, min(end - return_window, minute * 60 + 60), 5):
            if all(second < start or second - RECALL_SECONDS > stop for start, stop in blocked):
                if second < end - 45 and not regular_visit:
                    visits.append((second, "recall"))
                    regular_visit = True
                    if role != "TOP":
                        break
                elif all(second + TOP_COMPLETION_RETURN_WINDOW < start or second - RECALL_SECONDS > stop
                         for start, stop in blocked):
                    visits.append((second, "completion_recall"))
    return sorted(visits)


def _affordable_purchase(target: str, inventory: list, items: dict, available: int, opener: str | None):
    held = inventory.copy()
    components = []

    def needs(item: str) -> None:
        if item in held:
            held.remove(item)
            return
        components.append(item)
        for component in items[item]["recipe"]:
            needs(component)

    for component in items[target]["recipe"]:
        needs(component)

    # Finish the target if possible, otherwise buy the largest affordable piece of its recipe.
    for item in (target, *sorted(dict.fromkeys(components), key=lambda key: -items[key]["cost"])):
        remaining, cost = _combine(item, inventory, items)
        if cost > available:
            continue
        if len(remaining) == 6 and opener in remaining and item != opener and opener != SUPPORT_STARTER:
            remaining.remove(opener)
        if len(remaining) < 6:
            return item, [*remaining, item], cost
    return None


class Inventory:
    """One wallet per player. Purchases are committed only on visits to base."""

    def __init__(self, opener, targets, items, *, minimum_wallet=0, top_completion=False):
        self.opener = opener
        self.targets = targets
        self.items = items
        self.minimum_wallet = minimum_wallet
        self.top_completion = top_completion
        self.inventory = []
        self.snapshots = []
        self.index = self.last_visit = self.earned = self.spent = self.cores = self.value = 0

    @property
    def available(self):
        return self.earned - self.spent

    def credit(self, amount):
        if amount < 0:
            raise ValueError("Un revenu ne peut pas être négatif")
        self.earned += amount

    def next_purchase(self):
        while self.index < len(self.targets):
            target = self.targets[self.index]
            if target not in self.inventory:
                return _affordable_purchase(target, self.inventory, self.items, self.available, self.opener)
            self.index += 1
        return None

    def can_recall(self, second, *, completion_only=False):
        delay = second - self.last_visit
        if not completion_only and delay >= MIN_BETWEEN_RECALLS and self.available >= self.minimum_wallet:
            return self.next_purchase() is not None
        if not self.top_completion or self.cores != 2 or delay < TOP_COMPLETION_RECALL_INTERVAL:
            return False
        purchase = self.next_purchase()
        return bool(purchase and purchase[0] == self.targets[self.index]
                    and is_completed_item(self.items[purchase[0]]))

    def visit(self, second, reason):
        if reason == "spawn":
            if self.inventory or not self.opener or self.items[self.opener]["cost"] > self.available:
                return
            self.spent += self.items[self.opener]["cost"]
            self.inventory = [self.opener]
        else:
            if reason in ("recall", "completion_recall"):
                if not self.can_recall(second, completion_only=reason == "completion_recall"):
                    return
                reason = "recall"
            if reason == "respawn":
                self.last_visit = second
            previous = self.inventory
            while purchase := self.next_purchase():
                bought, self.inventory, cost = purchase
                self.spent += cost
                if bought == self.targets[self.index]:
                    self.index += 1
            if previous == self.inventory:
                return

        self.last_visit = second
        self.cores = sum(is_completed_item(self.items[item]) for item in self.inventory)
        self.value = sum(self.items[item]["cost"] for item in self.inventory)
        self.snapshots.append({
            "cores": self.cores, "value": self.value, "spent": self.spent, "gold_earned": self.earned,
            "minute": second // 60, "second": second, "reason": reason, "gold_available": self.available,
            "items": [{"name": self.items[item]["name"], "icon": self.items[item]["icon"]} for item in self.inventory],
        })


def _profile_key(name):
    ascii_name = unicodedata.normalize("NFKD", name or "").lower()
    return re.sub(r"[^a-z0-9]", "", ascii_name)


@cache
def _role_templates(champion, role):
    """Prefer a build of the same role and damage/archetype for a rare flex pick."""
    from draft_ai import CHAMP_TRAITS
    damage, _, tags = CHAMP_TRAITS.get(champion, (None, 0, ()))
    catalogue = _load_catalogue("item_purchase_profiles.json")["profiles"]
    profiles = []
    for candidate, (kind, _, traits) in CHAMP_TRAITS.items():
        key = f"{_profile_key(candidate)}|{role}"
        if key not in catalogue or candidate == champion:
            continue
        score = 4 * (kind == damage) + 2 * (("tank" in traits) == ("tank" in tags))
        score += len(set(tags).intersection(traits))
        profiles.append((score, catalogue[key].get("samples", 0), key))
    return tuple(key for _, _, key in sorted(profiles, reverse=True))


@cache
def _build(champion, role, version):
    catalogue = catalogue_for(version)
    items = catalogue["items"]
    if not champion:
        # A legacy score line with no champion is insufficient to infer a build.
        return (SUPPORT_STARTER if role == "SUPPORT" and SUPPORT_STARTER in items else None), (), "unknown"
    opener, targets = _purchase_plan(f"{_profile_key(champion)}|{role}", role, catalogue)
    source = "profile" if targets else "role"
    # A recorded game can end after just one completed item. Extend it only
    # with major purchases, never another starter, component or pair of boots.
    def has_boots():
        return any(key == BASIC_BOOTS or BASIC_BOOTS in items[key]["recipe"] for key in targets)

    required = 3 if role == "SUPPORT" else 5
    for key in _role_templates(champion, role):
        if sum(is_completed_item(items[k]) for k in targets) >= required and has_boots():
            break
        extra_opener, extra = _purchase_plan(key, role, catalogue)
        if not targets:
            opener, targets = extra_opener, extra
            continue
        for item in extra:
            if item in targets:
                continue
            if BASIC_BOOTS in items[item]["recipe"] and not has_boots():
                targets.insert(min(len(targets), 1), item)
            elif is_completed_item(items[item]) and sum(is_completed_item(items[k]) for k in targets) < required:
                targets.append(item)
                if source == "profile":
                    source = "extended"
    if role == "SUPPORT":
        opener = SUPPORT_STARTER
    if opener not in items or items[opener]["cost"] > 500:
        opener = catalogue["role_openers"].get(role)
    return opener if opener in items else None, tuple(targets), source


def player_inventory(player, opponents=()):
    role = player["position"]
    catalogue = catalogue_for(player.get("shop_version"))
    opener, build, source = _build(player.get("champion"), role, player.get("shop_version"))
    items = catalogue["items"]
    targets = adapt_targets(list(build), items, opponents)
    player["item_patch"] = catalogue["riot_patch"]
    player["build_source"] = source
    return Inventory(opener, targets, items, minimum_wallet=500 if role == "SUPPORT" else 650,
                     top_completion=role == "TOP")


def _play_purchase_plan(opener: str | None, targets: list, items: dict, gold_timeline: list,
                        visits: list, minimum_wallet: int = 0, *, top_completion: bool = False) -> tuple[list, list]:
    shop = Inventory(opener, targets, items, minimum_wallet=minimum_wallet, top_completion=top_completion)
    balances = []
    visit_index = 0
    for sample in gold_timeline:
        second = sample["minute"] * 60
        while visit_index < len(visits) and visits[visit_index][0] < second:
            shop.visit(*visits[visit_index])
            visit_index += 1
        shop.credit(sample["gold_earned"] - shop.earned)
        while visit_index < len(visits) and visits[visit_index][0] == second:
            shop.visit(*visits[visit_index])
            visit_index += 1
        balances.append({**sample, "gold_available": shop.available})
    return shop.snapshots, balances


def attach_item_timelines(players: list, gold_timeline: list, gold_key: str,
                          events: list = (), opponents: list = ()) -> None:
    if not players or not gold_timeline:
        return

    team = 1 if gold_key == "g1" else 2
    allied_events = [event for event in events if event.get("team", team) == team]
    player_timelines = _allocate_player_gold(players, gold_timeline, gold_key, allied_events, opponents,
                                              role_weights=MATCH_INCOME_WEIGHTS)
    for player, player_gold in zip(players, player_timelines):
        shop = player_inventory(player, opponents)
        visits = _shop_visits(player["position"], team, events, gold_timeline[-1]["minute"] * 60)
        inventory, balances = _play_purchase_plan(shop.opener, shop.targets, shop.items, player_gold, visits,
                                                  shop.minimum_wallet, top_completion=shop.top_completion)
        player["gold_timeline"] = balances
        player["gold"] = player["gold_earned"] = balances[-1]["gold_earned"]
        player["gold_available"] = balances[-1]["gold_available"]
        player["item_timeline"] = inventory

    for index, sample in enumerate(gold_timeline):
        sample[f"{gold_key}_available"] = sum(player["gold_timeline"][index]["gold_available"] for player in players)
