"""Summarize an authorized local grid-minion GameCapture for LM26 calibration."""

import argparse
import gzip
import json
from collections import Counter
from pathlib import Path
from statistics import median

OBJECTIVES = {"dragon", "baron", "riftherald", "voidgrub", "elder"}
SCHEMA = "grid-minion/capture/v1"


def summarize(capture: dict) -> dict:
    if capture.get("schema") != SCHEMA:
        raise ValueError(f"Format de capture attendu : {SCHEMA}")
    times = capture["positions"]["t_ms"]
    gaps = [(right - left) / 1000 for left, right in zip(times, times[1:])]
    if any(gap < 0 for gap in gaps):
        raise ValueError("Échantillons de positions hors ordre chronologique")
    events = capture["events"]
    objectives = []
    structures = []
    recalls = Counter()
    for event in events:
        detail = event["detail"]
        moment = event["t"]
        if event["kind"] == "monster_kill" and detail.get("monster") in OBJECTIVES:
            objectives.append({"seconds": moment, "side": event.get("side"), "type": detail["monster"]})
        elif event["kind"] == "building_destroyed":
            structures.append({"seconds": moment, "defending_side": detail.get("owner_side"),
                               "type": detail.get("building_type"), "tier": detail.get("tier"),
                               "lane": detail.get("lane")})
        elif event["kind"] == "channel_end" and detail.get("type") == "recall" and detail.get("interrupted") is False:
            player = capture["players"].get(str(event.get("pid"))) or {}
            recalls[player.get("role") or "UNKNOWN"] += 1
    counts = Counter(event["kind"] for event in events)
    return {
        "game": capture["game"],
        "players": len(capture["players"]),
        "events": len(events),
        "position_samples": len(times),
        "position_gap_median_s": median(gaps) if gaps else None,
        "position_gap_max_s": max(gaps, default=None),
        "kills": counts["kill"],
        "item_purchases": counts["item_purchased"],
        "completed_recalls_by_role": dict(recalls),
        "objectives": sorted(objectives, key=lambda event: event["seconds"]),
        "structures": sorted(structures, key=lambda event: event["seconds"]),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", type=Path, help="Fichier .capture.json ou .capture.json.gz")
    args = parser.parse_args()
    opener = gzip.open if args.capture.suffix == ".gz" else open
    with opener(args.capture, "rt", encoding="utf-8") as source:
        result = summarize(json.load(source))
    print(json.dumps(result, ensure_ascii=False, indent=2))
