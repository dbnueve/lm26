"""Shared mutable state for the LM26 backend.

All modules import GAME_STATE and state from here so that
in-process mutation is visible across modules (dict reference
and object attribute are the same object everywhere).
"""

from copy import deepcopy

_DEFAULTS = {
    "initialized": False,
    "user_team": None,
    "teams": {},
    "players": {},
    "erl_players": {},
    "schedule": [],
    "current_week": 0,
    "current_split": 1,
    "season": 2026,
    "phase": "regular",
    "playoffs_bracket": None,
    "history": [],
    "negotiations": [],
    "pending_negotiations": [],
    "draft_state": None,
    "champion_stats": {},
    "meta_champions": None,
    "total_games_played": 0,
    "league": "LEC",
    "tactics": None,
    "inbox": [],
    "match_previews_sent": {},
}


GAME_STATE = deepcopy(_DEFAULTS)


def replace_game(data=None):
    GAME_STATE.clear()
    GAME_STATE.update(deepcopy(_DEFAULTS))
    if data:
        GAME_STATE.update(data)


class _State:
    """Per-worker scalar state (not persisted to disk)."""
    active_slot: int | None = None
    worker_mtime: float = 0.0


state = _State()
