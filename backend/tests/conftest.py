"""
Fixtures partagées.
Isolation : toutes les sauvegardes sont redirigées vers un tmp_path par test.
GAME_STATE et state sont réinitialisés entre chaque test.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import server  # noqa: E402
import save_paths
import sessions
import app_state


@pytest.fixture(autouse=True)
def isolated_saves(tmp_path, tmp_path_factory, monkeypatch):
    monkeypatch.setattr(save_paths, "ROOT_DIR", tmp_path)
    monkeypatch.setattr(sessions, "SESSIONS_DIR", tmp_path_factory.mktemp("mp_sessions"))
    app_state.state.active_slot = None
    app_state.state.worker_mtime = 0.0
    app_state.replace_game()
    sessions._reset_for_tests()
    yield tmp_path
    sessions._reset_for_tests()


@pytest.fixture
def client(isolated_saves):
    with TestClient(server.app) as c:
        yield c


@pytest.fixture
def fresh_game(client):
    """Slot 1 initialisé (LEC), équipe g2 sélectionnée, saison démarrée."""
    r = client.post("/api/saves/1/new", json={"league": "LEC"})
    assert r.status_code == 200, r.text
    r = client.post("/api/teams/select/g2")
    assert r.status_code == 200, r.text
    r = client.post("/api/season/start")
    assert r.status_code == 200, r.text
    return client
