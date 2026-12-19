"""Compare dated player attributes with a chronological Elo baseline on real games."""

from collections import defaultdict
from datetime import date
from math import log
from statistics import mean

from match_preparation import professional_games
from player_attributes import rating_snapshot

LEAGUES = {"LCK", "LPL", "LEC", "LCS", "CBLOL", "MSI", "WLDS"}


def probability(delta):
    return 1 / (1 + 10 ** (-delta / 400))


def benchmark(cutoff="2026-07-20", *, until=None):
    snapshot = rating_snapshot(cutoff)
    elo = defaultdict(lambda: 1500.0)
    scores = defaultdict(list)
    games = sorted(professional_games(), key=lambda row: row[1]["day"])

    def team_rating(team, profiles):
        ratings = []
        for role, (name, _) in team["picks"].items():
            key = name.casefold(), team["team"].casefold(), role
            profile = profiles.get(key) or profiles.get((key[0], None, role))
            if profile:
                ratings.append(profile["rating"])
        return mean(ratings) if len(ratings) >= 4 else None

    def add_score(model, p, won):
        scores[model].append((float((p > .5) == won) if p != .5 else .5,
                              (p - won) ** 2, -log(p if won else 1 - p)))

    updates = []
    current_period = None
    rolling = snapshot
    current_day = None
    last_seen = defaultdict(dict)
    for _, blue, red in games:
        day = blue["day"]
        if until and day >= until:
            break
        if day != current_day:
            for name, opponent, delta, team, used_day in updates:
                elo[name] += delta
                elo[opponent] -= delta
                for club, pool in team:
                    for role, (_, champion) in pool.items():
                        last_seen[club].setdefault(role, []).append((used_day, champion))
            updates.clear()
            current_day = day
        if blue["league"] not in LEAGUES or blue["won"] == red["won"]:
            continue
        home, away = blue["team"], red["team"]
        delta = elo[home] - elo[away]
        p = probability(delta)
        if day >= cutoff:
            period = max(cutoff, day[:7] + "-01")
            if period != current_period:
                rolling = rating_snapshot(period) if period != cutoff else snapshot
                current_period = period
            a, b = team_rating(blue, snapshot), team_rating(red, snapshot)
            if a is not None and b is not None:
                add_score("elo", p, blue["won"])
                rating_delta = (a - b) * 13.75
                add_score("attributes", probability(rating_delta), blue["won"])
                add_score("combined", probability(delta + rating_delta), blue["won"])
                left, right = team_rating(blue, rolling), team_rating(red, rolling)
                # Keep the exact same test set when a roster has too little recent data.
                recent = left - right if left is not None and right is not None else a - b
                add_score("monthly_attributes", probability(recent * 13.75), blue["won"])
                add_score("monthly_combined", probability(delta + recent * 13.75), blue["won"])
                add_score("monthly_blend", probability(.85 * delta + .15 * recent * 13.75), blue["won"])
            for team in (blue, red):
                for role, (_, champion) in team["picks"].items():
                    pool = last_seen[team["team"]].get(role, [])
                    if len(pool) < 5:
                        continue
                    plain, recent = defaultdict(float), defaultdict(float)
                    for when, pick in pool:
                        plain[pick] += 1
                        age = (date.fromisoformat(day) - date.fromisoformat(when)).days
                        recent[pick] += .5 ** (age / 60)
                    for model, weights in (("draft_frequency", plain), ("draft_recent", recent)):
                        top = sorted(weights, key=lambda pick: (-weights[pick], pick))[:3]
                        scores[model].append((float(champion in top), 0, 0))
        updates.append((home, away, 20 * (blue["won"] - p), ((home, blue["picks"]), (away, red["picks"])), day))
    return {name: {"n": len(rows), "accuracy": round(mean(hit for hit, _, _ in rows), 4),
                   **({"brier": round(mean(brier for _, brier, _ in rows), 4),
                       "log_loss": round(mean(loss for _, _, loss in rows), 4)} if not name.startswith("draft_") else {})}
            for name, rows in scores.items() if rows}


if __name__ == "__main__":
    for model, result in benchmark().items():
        print(model, result)
