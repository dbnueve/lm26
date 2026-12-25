"""
Helpers I/O pour le système de 3 slots de sauvegarde.
Pur : aucune dépendance sur GAME_STATE.
Extrait de server.py — Étape 1 du refactor.
"""
from __future__ import annotations

import logging
import os
from pathlib import Path

ROOT_DIR = Path(__file__).parent


def get_save_dir() -> Path:
    """Retourne le dossier des sauvegardes solo (LM26_SAVE_DIR ou backend/)."""
    raw = os.environ.get("LM26_SAVE_DIR", "").strip()
    return Path(raw).expanduser() if raw else ROOT_DIR


def get_save_path(slot: int) -> Path:
    """Retourne le chemin du fichier de sauvegarde pour un slot donné."""
    save_dir = get_save_dir()
    save_dir.mkdir(parents=True, exist_ok=True)
    return save_dir / f"game_save_{slot}.json"


def _read_active_slot_file() -> int | None:
    """Lit le slot actif depuis active_slot.txt. Retourne None si absent/invalide."""
    try:
        p = get_save_dir() / "active_slot.txt"
        if p.exists():
            v = int(p.read_text().strip())
            return v if v in (1, 2, 3) else None
    except Exception:
        return None
    return None


def _write_active_slot_file(slot: int) -> None:
    """Persiste le slot actif. Slot invalide = no-op avec log d'erreur."""
    if slot not in (1, 2, 3):
        logging.error(f"_write_active_slot_file: slot invalide {slot}")
        return
    save_dir = get_save_dir()
    save_dir.mkdir(parents=True, exist_ok=True)
    path = save_dir / "active_slot.txt"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(str(slot))
    tmp.replace(path)


def clear_active_slot():
    (get_save_dir() / "active_slot.txt").unlink(missing_ok=True)
