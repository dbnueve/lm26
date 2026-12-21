"""Atomic solo saves, with one validated previous version per slot."""
import json
import logging
from pathlib import Path
from typing import Callable

from app_state import GAME_STATE, state, replace_game
from save_paths import get_save_path, _read_active_slot_file

_post_load_hooks: list[Callable[[], None]] = []


def register_post_load_hook(fn: Callable[[], None]) -> None:
    _post_load_hooks.append(fn)


def packed_save(game):
    """Store repeated lane and player field names once per archived split."""
    history = []
    version = 2
    for split in game.get("history", []):
        lanes = split.get("analysis_lanes") or []
        if not lanes or not all(isinstance(row.get(k), dict) for row in lanes for k in ("blue", "red")):
            history.append(split)
            continue
        columns = [list(lanes[0]), list(lanes[0]["blue"]), list(lanes[0]["red"])]
        if any(set(data) != set(keys) for row in lanes
               for data, keys in zip((row, row["blue"], row["red"]), columns)):
            history.append(split)
            continue
        rows = [[row[k] for k in columns[0] if k not in ("blue", "red")] +
                [[row[side][k] for k in keys] for side, keys in zip(("blue", "red"), columns[1:])]
                for row in lanes]
        version = 3
        record = dict(split)
        del record["analysis_lanes"]
        record["lane_table"] = [columns, rows]
        history.append(record)
    return {**game, "history": history, "save_version": version}


def read_save(path: Path):
    with path.open(encoding="utf-8") as stream:
        data = json.load(stream)
    if (not isinstance(data, dict) or data.get("save_version", 1) not in (1, 2, 3) or not data.get("initialized")
            or not isinstance(data.get("teams"), dict) or not data["teams"]
            or not isinstance(data.get("players"), dict)
            or not isinstance(data.get("schedule"), list)
            or (data.get("user_team") and data["user_team"] not in data["teams"])):
        raise ValueError("Sauvegarde incomplète")
    if data.get("save_version") == 3:
        for split in data["history"]:
            if "lane_table" in split:
                (columns, blue, red), rows = split.pop("lane_table")
                fields = [k for k in columns if k not in ("blue", "red")]
                split["analysis_lanes"] = [
                    {**dict(zip(fields, row[:-2], strict=True)),
                     "blue": dict(zip(blue, row[-2], strict=True)),
                     "red": dict(zip(red, row[-1], strict=True))} for row in rows]
    return data


def save_state(*, restoring=False):
    if state.active_slot is None:
        return
    path = get_save_path(state.active_slot)
    tmp = path.with_suffix(".tmp")
    staging = path.with_suffix(".bak.tmp")
    try:
        # Encode once with the accelerated encoder rather than issuing millions
        # of tiny writes for a career containing detailed replays.
        payload = json.dumps(packed_save(GAME_STATE), allow_nan=False,
                             ensure_ascii=False, separators=(",", ":"))
        tmp.write_text(payload, encoding="utf-8")
        if path.exists() and not restoring:
            read_save(path)
            backup = path.with_suffix(".bak")
            staging.write_bytes(path.read_bytes())
            staging.replace(backup)
        tmp.replace(path)
        state.worker_mtime = path.stat().st_mtime
    finally:
        tmp.unlink(missing_ok=True)
        staging.unlink(missing_ok=True)


def load_state(slot=None, *, backup=False):
    slot = slot or state.active_slot or _read_active_slot_file()
    if slot is None:
        return False
    path = get_save_path(slot)
    if backup:
        path = path.with_suffix(".bak")
    previous = dict(GAME_STATE)
    old_slot, old_time = state.active_slot, state.worker_mtime
    try:
        data = read_save(path)
        replace_game(data)
        GAME_STATE["match_previews_sent"] = data.get("match_previews_sent") or {}
        GAME_STATE["meta_champions"] = None
        for hook in _post_load_hooks:
            hook()
        state.active_slot = slot
        state.worker_mtime = path.stat().st_mtime
        if backup:
            save_state(restoring=True)
        return True
    except Exception:
        logging.exception("Failed to load slot %s", slot)
        GAME_STATE.clear()
        GAME_STATE.update(previous)
        state.active_slot, state.worker_mtime = old_slot, old_time
        return False


def _sync_state_if_stale():
    slot = _read_active_slot_file()
    if slot is None:
        return
    path = get_save_path(slot)
    if path.exists() and (slot != state.active_slot or path.stat().st_mtime > state.worker_mtime):
        load_state(slot)
