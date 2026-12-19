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


def read_save(path: Path):
    with path.open(encoding="utf-8") as stream:
        data = json.load(stream)
    if (not isinstance(data, dict) or data.get("save_version", 1) not in (1, 2) or not data.get("initialized")
            or not isinstance(data.get("teams"), dict) or not data["teams"]
            or not isinstance(data.get("players"), dict)
            or not isinstance(data.get("schedule"), list)
            or (data.get("user_team") and data["user_team"] not in data["teams"])):
        raise ValueError("Sauvegarde incomplète")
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
        payload = json.dumps({**GAME_STATE, "save_version": 2}, allow_nan=False,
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
