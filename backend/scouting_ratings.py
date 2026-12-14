"""Game ratings for scouting prospects observed in Oracle's Elixir 2026."""

import csv
from bisect import bisect_left, bisect_right
from collections import defaultdict
from functools import cache
from math import isfinite
from pathlib import Path
from statistics import mean

from champion_season import POSITIONS
from csv_erl_data import SCOUTING_PLAYERS

CSV_2026 = Path(__file__).resolve().parent.parent / "data" / "2026_LoL_esports_match_data_from_OraclesElixir.csv"
WEIGHTS = {"kda": 0.45, "kill_participation": 0.20, "gold15": 0.35}
MIN_METRIC_GAMES = 5


def _key(name, team, league, position):
    return league, position, (name or "").strip().casefold(), (team or "").strip().casefold()


def _number(value):
    try:
        value = float(value)
    except (ValueError, TypeError):
        return None
    return value if isfinite(value) else None


def _metrics(matches):
    kda, participation, gold15 = [], [], []
    for row in matches:
        kills, deaths, assists, team_kills, gold = row
        if None not in (kills, deaths, assists):
            kda.append((kills + assists, deaths))
        if None not in (kills, assists, team_kills) and team_kills > 0:
            participation.append((kills + assists, team_kills))
        if gold is not None:
            gold15.append(gold)
    result = {}
    if kda:
        result["kda"] = sum(kda_row[0] for kda_row in kda) / max(1, sum(kda_row[1] for kda_row in kda)), len(kda)
    if participation:
        result["kill_participation"] = sum(row[0] for row in participation) / sum(row[1] for row in participation), len(participation)
    if gold15:
        result["gold15"] = mean(gold15), len(gold15)
    return result


@cache
def _ratings():
    if not CSV_2026.is_file():
        return {}
    leagues = {player["league"] for player in SCOUTING_PLAYERS}
    matches = defaultdict(dict)
    anchors = defaultdict(set)
    with CSV_2026.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            role = POSITIONS.get(row["position"])
            if (row["league"] not in leagues or not role or not row["playername"] or not row["gameid"]
                    or row["year"] != "2026" or row["result"] not in {"0", "1"}):
                continue
            anchor = _key(row["playername"], row["teamname"], row["league"], role)
            if not row["playerid"]:
                continue
            player_key = (*anchor[:2], row["playerid"])
            anchors[anchor].add(player_key)
            matches[player_key].setdefault(row["gameid"], tuple(_number(row.get(field)) for field in
                                                                  ("kills", "deaths", "assists", "teamkills", "golddiffat15")))

    metrics = {player: _metrics(games.values()) for player, games in matches.items()}
    populations = defaultdict(list)
    for player, values in metrics.items():
        for metric, (value, games) in values.items():
            if games >= MIN_METRIC_GAMES:
                populations[(*player[:2], metric)].append(value)
    for population in populations.values():
        population.sort()

    results = {}
    for anchor, identities in anchors.items():
        if len(identities) != 1:
            continue
        player = next(iter(identities))
        score = weight = 0.0
        for metric, (value, games) in metrics[player].items():
            population = populations[(*player[:2], metric)]
            if len(population) < MIN_METRIC_GAMES or (metric == "gold15" and games < MIN_METRIC_GAMES):
                continue
            percentile = (bisect_left(population, value) + bisect_right(population, value)) / (2 * len(population))
            score += WEIGHTS[metric] * (percentile - 0.5) * games / (games + 12)
            weight += WEIGHTS[metric]
        if weight:
            results[anchor] = (round(73.5 + 17 * score / weight), len(matches[player]))
    return results


def observed_scouting_rating(player):
    if player.get("is_newgen"):
        return None
    anchor = _key(player.get("name"), player.get("current_team") or player.get("team"),
                  player.get("league"), player.get("position"))
    return _ratings().get(anchor)
