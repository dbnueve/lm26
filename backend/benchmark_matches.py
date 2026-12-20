"""Compare saved professional observations with reproducible offline LM26 games."""

import argparse
import csv
import json
import random
import re
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
from statistics import median, quantiles

from match_economy import event_second
from match_items import is_completed_item, catalogue_for
from live_match import play_match

ROOT = Path(__file__).resolve().parent
ROLES = dict(zip(("top", "jng", "mid", "bot", "sup"), ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")))
METRICS = ("duration", "gold15", "gold25", "gold_final", "kills", "drake", "herald", "baron", "tower", "inhibitor")


def oracle_rows(path, ids):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = defaultdict(list)
        for row in csv.DictReader(stream):
            if row["gameid"] in ids or row["position"] == "team":
                rows[row["gameid"]].append(row)
    return rows


def number(row, field):
    value = row.get(field)
    return int(float(value)) if value else None


def add(values, metric, value):
    if value is not None:
        values[metric].append(value)


def team_rows(oracle):
    return {row["side"].casefold(): row for row in oracle if row["position"] == "team"}


def rolling_power(rows):
    """Estimate pre-game strength using results available before each match timestamp."""
    elos = defaultdict(lambda: 1500.0)
    ratings = {}
    dates = defaultdict(list)
    for game_id, observations in rows.items():
        teams = team_rows(observations)
        if not {"blue", "red"} <= teams.keys():
            continue
        blue, red = teams["blue"], teams["red"]
        if blue["date"] and blue["teamid"] and red["teamid"] and blue["result"] in {"0", "1"}:
            dates[blue["date"]].append((game_id, blue["teamid"], red["teamid"], int(blue["result"])))
    for timestamp in sorted(dates):
        changes = defaultdict(float)
        for game_id, blue, red, outcome in dates[timestamp]:
            gap = elos[blue] - elos[red]
            margin = max(-16, min(16, gap / 20))
            ratings[game_id] = 80 + margin / 2, 80 - margin / 2
            change = 24 * (outcome - 1 / (1 + 10 ** (-gap / 400)))
            changes[blue] += change
            changes[red] -= change
        for team, change in changes.items():
            elos[team] += change
    return ratings


def item_reference(version=None):
    data = catalogue_for(version)
    items = data.get("all_items", data["items"])
    # Compare both sides with the same catalogue and definition. Basic items,
    # upgraded boots and support quest items do not count as completed purchases.
    completed = {item["name"].casefold() for item in items.values() if is_completed_item(item)}
    return completed, {item["name"].casefold() for item in items.values()}, data["riot_patch"]


def pro_metrics(entry, oracle, values, roles, completed, known, unclassified):
    game = entry["game"]
    duration = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?([\d.]+)S", game.get("duration") or "")
    if duration:
        hours, minutes, seconds = duration.groups()
        add(values, "duration", int(hours or 0) * 60 + int(minutes or 0) + float(seconds) / 60)
    teams = {team["side"].casefold(): team for team in game["teams"]}
    oe_teams = team_rows(oracle)
    for minute in (15, 25):
        diff = number(oe_teams.get("blue", {}), f"golddiffat{minute}")
        add(values, f"gold{minute}", abs(diff) if diff is not None else None)
        if diff is not None and diff != 0 and oe_teams["blue"]["result"] in {"0", "1"}:
            add(values, f"comeback{minute}", (diff > 0) != (oe_teams["blue"]["result"] == "1"))
        blue, red = (number(oe_teams.get(side, {}), f"killsat{minute}") for side in ("blue", "red"))
        if blue is not None and red is not None:
            add(values, f"kills{minute}", blue + red)
            add(values, f"kill_gap{minute}", abs(blue - red))
    totals = [team.get("totalMoneyEarned") for team in teams.values()]
    if len(totals) == 2 and all(value is not None for value in totals):
        add(values, "gold_final", abs(totals[0] - totals[1]))
    kills = [team.get("kills") for team in teams.values()]
    if len(kills) == 2 and all(value is not None for value in kills):
        add(values, "kills", sum(kills))
        add(values, "kill_gap", abs(kills[0] - kills[1]))
    for metric, field in (("drake", "elementaldrakes"), ("herald", "heralds"), ("baron", "barons"),
                          ("tower", "towers"), ("inhibitor", "inhibitors"), ("elder", "elders")):
        counts = [number(oe_teams.get(side, {}), field) for side in ("blue", "red")]
        if all(count is not None for count in counts):
            add(values, metric, sum(counts))
            if metric == "tower":
                add(values, "tower_gap", abs(counts[0] - counts[1]))
    structures = {structure["id"]: structure for structure in game.get("structures") or []}
    for side in teams:
        nexus = structures.get(f"{side}-nexus")
        towers = [structures.get(f"{side}-turret-base-{slot}") for slot in (1, 2)]
        if nexus and nexus.get("destroyed") and all(towers):
            add(values, "nexus_snapshot_gap", any(not tower.get("destroyed") for tower in towers))
    role_lookup = {(row["side"].casefold(), row["playername"].casefold()): ROLES[row["position"]]
                   for row in oracle if row["position"] in ROLES}
    for side, team in teams.items():
        for player in team.get("players", []):
            role = role_lookup.get((side, player["name"].casefold()))
            inventory = (player.get("inventory") or {}).get("items")
            if role and inventory:
                names = [item["name"].casefold() for item in inventory]
                add(values, "inventory_entries", len(names))
                unclassified.update(name for name in names if name not in known)
                roles[role].append(sum(name in completed for name in names))


def runtime_draft(oracle):
    return {side: [{"position": ROLES[row["position"]], "champion": row["champion"]}
                   for row in oracle if row["side"].casefold() == side and row["position"] in ROLES]
            for side in ("blue", "red")}


def verify_replay(game, events, gold, blue, red):
    """Fail the run on a discrepancy instead of silently reporting two different results."""
    finish, = [event for event in events if event["type"] == "game_end"]
    if finish["team"] != game["winner"]:
        raise ValueError("Winner differs from Nexus event")
    for team, roster in enumerate((blue, red), 1):
        for sample in gold:
            minute = sample["minute"]
            balances = [player["gold_timeline"][minute] for player in roster]
            if sum(row["gold_earned"] for row in balances) != sample[f"g{team}"]:
                raise ValueError(f"Unbalanced gold at {minute} for team {team}")
            if any(not 0 <= row["gold_available"] <= row["gold_earned"] for row in balances):
                raise ValueError(f"Invalid wallet at {minute} for team {team}")
        for player in roster:
            role = player["position"]
            actual = (sum(e["team"] == team and e.get("killer_position") == role for e in events),
                      sum(e["team"] != team and e.get("victim_position") == role for e in events),
                      sum(e["team"] == team and role in e.get("assist_positions", ()) for e in events))
            if actual != (player["kills"], player["deaths"], player["assists"]):
                raise ValueError(f"KDA mismatch in team {team} at {role}: {actual}")
            if any(s["second"] > event_second(finish) for s in player.get("item_timeline", ())):
                raise ValueError("Purchase after Nexus destruction")
    frames = {row[0]: row for row in game["economy_frames"]}
    for point in gold[1:]:
        frame = frames[point["second"]]
        if (sum(frame[1:6]), sum(frame[6:11])) != (point["g1"], point["g2"]):
            raise ValueError("Individual replay income differs from the minute totals")
    for fight in game["engagements"]:
        second = fight["second"]
        if second > event_second(finish):
            raise ValueError("Fight outside replay")
        for index, roster in enumerate((blue, red)):
            held = value = 0
            for player in roster:
                if player["position"] in fight["participants"][index]:
                    snap = next((s for s in reversed(player["item_timeline"]) if s["second"] <= second), {})
                    held += snap.get("cores", 0)
                    value += snap.get("value", 0)
            if (held, value) != (fight["replay_cores"][index], fight["inventory_value"][index]):
                raise ValueError("Fight inventory differs from replay")
    for event in events:
        if not (event.get("structure_id") or event["type"] in ("drake", "herald", "baron", "elder")):
            continue
        roster = blue if event["team"] == 1 else red
        if not event.get("capture_positions"):
            raise ValueError("Empty capture")
        for role in event["capture_positions"]:
            player = next(p for p in roster if p["position"] == role)
            _, x, y, job = next(p for p in player["route"] if p[0] == event_second(event))
            if job in ("dead", "base", "respawn") or (x-event["x"])**2 + (y-event["y"])**2 > 11.1**2:
                raise ValueError(f"Absent attacker {role} at {event}")


def simulate(draft, values, roles, completed, power=(80, 80), version=None):
    blue, red = [[dict(p, shop_version=version, player_name=p["position"]) for p in draft[side]]
                 for side in ("blue", "red")]
    game = play_match(power, blue, red)
    winner = game["winner"]
    events, gold = game["events"], game["gold_timeline"]
    verify_replay(game, events, gold, blue, red)
    end = max(event_second(event) for event in events if event["type"] == "game_end")
    add(values, "duration", end / 60)
    add(values, "gold15", abs(gold[15]["g1"] - gold[15]["g2"]))
    if end >= 1500:
        add(values, "gold25", abs(gold[25]["g1"] - gold[25]["g2"]))
    add(values, "gold_final", abs(gold[-1]["g1"] - gold[-1]["g2"]))
    counts = Counter(event["type"] for event in events)
    eliminations = [event for event in events if event.get("killer_position")]
    add(values, "kills", len(eliminations))
    add(values, "engagements", len(game["engagements"]))
    add(values, "kill_gap", abs(sum(p["kills"] for p in blue) - sum(p["kills"] for p in red)))
    for minute in (15, 25):
        if end < minute * 60:
            continue
        kills = Counter(event["team"] for event in eliminations if event_second(event) <= minute * 60)
        add(values, f"kills{minute}", sum(kills.values()))
        add(values, f"kill_gap{minute}", abs(kills[1] - kills[2]))
        diff = gold[minute]["g1"] - gold[minute]["g2"]
        if diff:
            add(values, f"comeback{minute}", (diff > 0) != (winner == 1))
    towers = Counter(event["team"] for event in events if event["type"] in {"tower", "first_tower", "nexus_tower"})
    add(values, "tower", sum(towers.values()))
    add(values, "tower_gap", abs(towers[1] - towers[2]))
    for objective in ("drake", "herald", "baron", "inhibitor", "elder"):
        add(values, objective, counts[objective])
        timestamp = min((event_second(event) for event in events if event["type"] == objective), default=None)
        add(values, f"first_{objective}", timestamp / 60 if timestamp is not None else None)
    for event in events:
        if event["type"] != "game_end":
            continue
        prefix = event["structure_id"].split("-")[0]
        fallen = {structure.get("structure_id") for structure in events
                  if event_second(structure) < event_second(event)}
        add(values, "nexus_order_error", not all(f"{prefix}-nexus-tower-{i}" in fallen for i in (1, 2)))
    for player in blue + red:
        inventory = player.get("item_timeline") or []
        items = inventory[-1]["items"] if inventory else []
        roles[player["position"]].append(sum(item["name"].casefold() in completed for item in items))


def cell(pro, sim):
    def format_sample(values):
        if not values:
            return "—"
        result = median(values)
        return f"{result:.1f}".removesuffix(".0").replace(".", ",") + f" ({len(values)})"

    return f"{format_sample(pro)} / {format_sample(sim)}"


def report(export, oracle, samples, seed, power_mode="neutral", partition="all"):
    sample_rng = random.Random(seed)
    game_rng = random.Random(seed)
    entries = {}
    with export.open(encoding="utf-8-sig") as stream:
        for line in stream:
            entry = json.loads(line)
            entries[entry["oracleGameId"]] = entry
    rows = oracle_rows(oracle, entries)
    power = rolling_power(rows) if power_mode == "rolling" else {}
    grouped = defaultdict(list)
    for game_id, entry in sorted(entries.items()):
        observations = rows[game_id]
        if not observations or entry.get("gridSeriesValid") is not True:
            continue
        # A series belongs entirely to one sample so games of a BO cannot cross the split.
        holdout = sha256(entry["gridSeriesId"].encode()).digest()[0] % 2 == 0
        if (partition in {"validation", "reserve"} and not holdout) or (partition == "calibration" and holdout):
            continue
        draft = runtime_draft(observations)
        if any(len(side) != 5 or {pick["position"] for pick in side} != set(ROLES.values())
               or any(not pick["champion"] for pick in side) for side in draft.values()):
            continue
        match = re.fullmatch(r"16\.(\d{1,2})", observations[0]["patch"])
        if match:
            grouped[int(match[1])].append((entry, observations, draft))

    item_patch = "Riot par patch"
    totals = [defaultdict(list) for _ in range(4)]
    unclassified = Counter()
    match_lines, role_lines = [], []
    labels = ("Durée (min)", "|Δ or 15 min|", "|Δ or 25 min|", "|Δ or final|", "Kills", "Drakes", "Hérauts", "Barons", "Tours", "Inhib.")
    for patch, candidates in sorted(grouped.items()):
        completed, known, version = item_reference(f"16.{patch}.1")
        pro, sim, pro_roles, sim_roles = (defaultdict(list) for _ in range(4))
        selection = sample_rng.sample(candidates, min(samples, len(candidates)))
        if partition == "reserve":
            selected_series = {entry["gridSeriesId"] for entry, _, _ in selection}
            selection = [candidate for candidate in candidates if candidate[0]["gridSeriesId"] not in selected_series]
        for entry, observed, draft in selection:
            pro_metrics(entry, observed, pro, pro_roles, completed, known, unclassified)
            random.seed(game_rng.getrandbits(64))
            strength = power.get(entry["oracleGameId"], (80, 80))
            add(sim, "power_gap", abs(strength[0] - strength[1]))
            simulate(draft, sim, sim_roles, completed, strength, version)
        for total, patch_values in zip(totals, (pro, sim, pro_roles, sim_roles)):
            for key, values in patch_values.items():
                total[key].extend(values)
        match_lines.append((f"26.{patch:02}", [cell(pro[key], sim[key]) for key in METRICS]))
        role_lines.append((f"26.{patch:02}", [cell(pro_roles[key], sim_roles[key]) for key in ROLES.values()]))
    pro, sim, pro_roles, sim_roles = totals

    def table(headers, lines):
        yield "| Patch | " + " | ".join(label.replace("|", "&#124;") for label in headers) + " |"
        yield "|---|" + "---:|" * len(headers)
        for patch, cells in lines:
            yield "| " + patch + " | " + " | ".join(cells) + " |"

    yield "# Comparatif des matchs pros et de LM26"
    yield ""
    yield f"{len(sim['duration'])} matchs pros appariés à autant de simulations, graine {seed}."
    yield "Contrôles du replay réussis sur chaque simulation · vainqueur, KDA, or par minute, soldes et objets aux combats."
    if partition == "reserve":
        yield "Séries de la partition validation exclues du tirage de référence à 30 matchs par patch."
    else:
        yield f"Échantillon plafonné à {samples} matchs par patch sur {len(grouped)} patchs."
    yield ("Les compositions professionnelles sont reprises. Les résultats et les événements LM26 sont simulés "
           "par le moteur utilisé en match.")
    if power_mode == "rolling":
        yield ("Les forces avant match sont dérivées d’un Elo calculé sur les résultats Oracle antérieurs "
               "avec un écart de puissance plafonné à 16 points. "
               f"Écart absolu médian injecté · {median(sim['power_gap']):.1f} points.")
    else:
        yield "Les deux équipes commencent à puissance égale (80)."
    if partition != "all":
        yield f"Sous-échantillon · {partition}. La séparation est déterministe par série GRID."
    yield ("Chaque cellule donne la médiane observée / LM26 et le nombre d’observations entre parenthèses. "
           "L’export GRID fournit la durée, l’or final, les kills, les inventaires et les structures. "
           "Oracle’s Elixir fournit le patch, les rôles, l’or à 15 min et les totaux d’objectifs.")
    yield ""
    yield from table(labels, [*match_lines, ("Tous", [cell(pro[key], sim[key]) for key in METRICS])])
    yield ""
    yield from table(("|Δ kills final|", "|Δ tours final|"), [("Tous", [cell(pro[key], sim[key]) for key in ("kill_gap", "tower_gap")])])
    yield ""
    for minute in (15, 25):
        yield (f"- À {minute} min · kills totaux {cell(pro[f'kills{minute}'], sim[f'kills{minute}'])}, "
               f"écart de kills {cell(pro[f'kill_gap{minute}'], sim[f'kill_gap{minute}'])}.")
        for label, source in (("pro", pro), ("LM26", sim)):
            comebacks = source[f"comeback{minute}"]
            if comebacks:
                yield f"  Victoires en étant derrière à {minute} min · {label} {sum(comebacks)}/{len(comebacks)}."
    for label, source in (("pro", pro), ("LM26", sim)):
        if len(source["kill_gap"]) >= 2:
            quartiles = quantiles(source["kill_gap"], n=4, method="inclusive")
            yield f"- Écart de kills final, quartiles {label} · {' / '.join(str(v) for v in quartiles)}."
    yield ""
    entries = sum(pro["inventory_entries"])
    covered = entries - sum(unclassified.values())
    yield "## Objets terminés par joueur"
    yield (f"Inventaires équipés vérifiés sur les deux camps lors de {sum(sim['engagements'])} combats. "
           "Les participations aux prises d’objectifs et de structures sont vérifiées sur les trajectoires.")
    if entries:
        yield f"Couverture du catalogue {item_patch} · {covered}/{entries} entrées GRID reconnues ({covered/entries:.1%})."
    yield ""
    yield (f"Objets reconnus dans le catalogue commun {item_patch}, avec recette et coût total d’au moins 1 800 or, "
           f"hors bottes. {sum(unclassified.values())} entrées GRID hors catalogue sont exclues de ce décompte.")
    yield ""
    yield from table(ROLES.values(), [*role_lines, ("Tous", [cell(pro_roles[key], sim_roles[key]) for key in ROLES.values()])])
    for role, threshold, at_least in (("TOP", 3, True), ("SUPPORT", 2, False)):
        samples_by_source = [source[role] for source in (pro_roles, sim_roles)]
        counts = [sum(count >= threshold if at_least else count == threshold for count in sample)
                  for sample in samples_by_source]
        share = [f"{count}/{len(sample)} ({count / len(sample):.1%})" if sample else "—"
                 for count, sample in zip(counts, samples_by_source)]
        qualifier = "au moins" if at_least else "exactement"
        yield ""
        yield f"{role} avec {qualifier} {threshold} objets terminés · pro {share[0]}, LM26 {share[1]}."
    yield ""
    yield "## Chronologie et structures"
    yield ""
    yield "L’export GRID est un état final. Les horaires pros de prise des objectifs et l’ordre de chute des structures sont indisponibles dans cet export."
    for label, key in (("aucun héraut", "herald"), ("aucun baron", "baron"), ("au moins un dragon ancestral", "elder")):
        counts = [f"{sum(bool(value) == (key == 'elder') for value in source[key])}/{len(source[key])}"
                  for source in (pro, sim)]
        yield f"- Parties avec {label} · pro {counts[0]}, LM26 {counts[1]}."
    for label, key in (("drake", "drake"), ("héraut", "herald"), ("baron", "baron"), ("inhibiteur", "inhibitor")):
        yield f"- Temps médian du premier {label} dans LM26 en minutes · {cell([], sim[f'first_{key}']).split(' / ')[1]}."
    yield (f"- LM26 · {sum(sim['nexus_order_error'])}/{len(sim['nexus_order_error'])} Nexus détruits sans trace des deux tours préalables.")
    yield (f"- GRID · {sum(pro['nexus_snapshot_gap'])}/{len(pro['nexus_snapshot_gap'])} instantanés montrent un Nexus détruit "
           "avec au moins une tour du Nexus encore marquée debout. Ce champ final seul ne valide pas l’ordre réel.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", type=Path, default=ROOT.parent.parent / "grid_export_2026" / "matchs-grid-lm26-2026.jsonl")
    parser.add_argument("--oracle", type=Path, default=ROOT.parent / "data" / "2026_LoL_esports_match_data_from_OraclesElixir.csv")
    parser.add_argument("--samples", type=int, default=30)
    parser.add_argument("--seed", type=int, default=2601)
    parser.add_argument("--power", choices=("neutral", "rolling"), default="neutral")
    parser.add_argument("--partition", choices=("all", "calibration", "validation", "reserve"), default="all")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.samples < 1:
        parser.error("--samples must be positive")
    args.output.write_text("\n".join(report(args.export, args.oracle, args.samples, args.seed, args.power, args.partition)) + "\n", encoding="utf-8")
