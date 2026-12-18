"""Fit symmetric gold-only estimates on 2025, keeping 2026 for out-of-time checks."""
import csv
import json
from math import exp
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent
MINUTES = (10, 15, 20, 25)


def samples(year):
    seen = set()
    rows = {minute: [] for minute in MINUTES}
    path = ROOT.parent / "data" / f"{year}_LoL_esports_match_data_from_OraclesElixir.csv"
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for r in csv.DictReader(stream):
            if (r["position"] != "team" or r["side"].lower() != "blue" or r["result"] not in ("0", "1")
                    or not r["gameid"] or r["gameid"] in seen or r["date"][:4] != str(year)):
                continue
            seen.add(r["gameid"])
            for minute in MINUTES:
                diff = r.get(f"golddiffat{minute}")
                if diff and int(r["gamelength"]) > minute * 60:
                    rows[minute].append((float(diff) / 1000, int(r["result"])))
    return rows


def probability(weight, gap):
    return 1 / (1 + exp(-weight * gap))


def fit(rows):
    if not rows:
        raise ValueError("Échantillon manquant")
    low, high = 0., 3.
    for _ in range(32):
        weight = (low + high) / 2
        if sum(x * (y - probability(weight, x)) for x, y in rows) > 0:
            low = weight
        else:
            high = weight
    return round(weight, 6)


if __name__ == "__main__":
    train, test = samples(2025), samples(2026)
    weights = {}
    for minute in MINUTES:
        w = weights[minute] = fit(train[minute])
        losses = [(probability(w, x) - y) ** 2 for x, y in test[minute]]
        print(minute, len(train[minute]), len(losses), "Brier", round(mean(losses), 4))
    (ROOT.parent / "frontend/src/goldProbability.json").write_text(json.dumps(weights, indent=2) + "\n")
