"""Rebuild role labels from GRID x Oracle, and compare pro and LM26 pick order."""
import argparse
import csv
import json
import random
from collections import Counter, defaultdict
from pathlib import Path

from champion_season import POSITIONS
from grid_draft_history import _games, _key, PICK_SLOTS as SLOTS, OPENING_SLOTS

ROOT = Path(__file__).resolve().parent
LABELS = ROOT / "grid_pick_roles.json"
ROLES = ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")


def rebuild():
    with (ROOT.parent.parent / "grid_export_2026/matchs-grid-lm26-2026.jsonl").open(encoding="utf-8-sig") as src:
        links = {entry["game"]["id"]: entry["oracleGameId"] for entry in map(json.loads, src)
                 if entry.get("gridSeriesValid")}
    played = defaultdict(list)
    with (ROOT.parent / "data/2026_LoL_esports_match_data_from_OraclesElixir.csv").open(
            newline="", encoding="utf-8-sig") as src:
        for row in csv.DictReader(src):
            if row["position"] in POSITIONS and row["champion"]:
                played[row["gameid"]].append((_key(row["champion"]), POSITIONS[row["position"]], row["date"][:10]))
    labels = {}
    for game in _games():
        rows = played.get(links.get(game["game_id"]), [])
        if len(rows) != 10 or len({name for name, _, _ in rows}) != 10:
            continue
        by_name = {name: role for name, role, _ in rows}
        picks = [(slot, side, by_name.get(_key(champ))) for slot, side, kind, champ in game["actions"] if kind == "pick"]
        if tuple(slot for slot, _, _ in picks) != SLOTS:
            continue
        if any((side == picks[0][1]) != (slot in OPENING_SLOTS) for slot, side, _ in picks):
            continue
        if any({role for _, camp, role in picks if camp == side} != set(ROLES) for side in ("blue", "red")):
            continue
        labels[game["game_id"]] = [max(day for _, _, day in rows), [role for _, _, role in picks]]
    LABELS.write_text(json.dumps(labels, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")


def compare(samples, bans=False):
    import server
    from draft_ai import ai_select_pick, ai_select_ban, DRAFT_SEQUENCE
    random.seed(2601)
    labels = json.loads(LABELS.read_text(encoding="utf-8"))
    counts = defaultdict(Counter)
    for game in _games():
        if game["game_id"] not in labels:
            continue
        roles = labels[game["game_id"]][1]
        for slot, role in zip(SLOTS, roles):
            counts["pro", slot][role] += 1
    for week in (1, 5, 9, 13):
        state = {"league": "LEC", "teams": {}, "season": 2026, "current_split": 1 if week < 10 else 2}
        context = server._grid_context(state, "a", "b", "blue", week=week)
        server._rebuild_meta_lookup(context, "LEC")
        meta = server.get_meta_champions(context, "LEC")
        for _ in range(samples):
            teams = [[], []]
            blocked = []
            for slot, (actor, kind) in enumerate(DRAFT_SEQUENCE, 1):
                if kind == "ban" and not bans:
                    continue
                side = int(actor == "enemy")
                own, other = teams[side], teams[1-side]
                draft = {**context, "step": slot-1, "user_side": "blue" if side else "red",
                         "enemy_picks": own, "user_picks": other, "banned_champions": blocked,
                         "picked_champions": [p["champion"] for p in own + other]}
                if kind == "ban":
                    banned = ai_select_ban(draft, lambda: meta)
                    assert banned and banned not in blocked and banned not in draft["picked_champions"]
                    blocked.append(banned)
                    continue
                needed = [role for role in ROLES if role not in {p["position"] for p in own}]
                name, role = ai_select_pick(draft, needed, lambda: meta)
                assert name and role in needed and name not in draft["picked_champions"] and name not in blocked
                own.append({"champion": name, "position": role})
                counts["LM26", slot][role] += 1
    for source in ("pro", "LM26"):
        print(source, *ROLES)
        for slot in SLOTS:
            row = counts[source, slot]
            print(slot, sum(row.values()), *(row[role] for role in ROLES))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--rebuild", action="store_true")
    parser.add_argument("--bans", action="store_true")
    parser.add_argument("--samples", type=int, default=250)
    args = parser.parse_args()
    if args.rebuild:
        rebuild()
    compare(args.samples, args.bans)
