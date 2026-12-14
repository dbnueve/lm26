# LM26 — Esport Manager

Manager d'esport League of Legends : draftez, simulez et gérez votre équipe à travers les saisons compétitives (LEC, LCK, LCS, CBLOL, LPL) basées sur les données réelles d'Oracle's Elixir.

## Table des matières

- [Fonctionnalités](#fonctionnalités)
- [Stack technique](#stack-technique)
- [Prérequis](#prérequis)
- [Installation](#installation)
- [Lancement](#lancement)
- [Configuration](#configuration)
- [Structure du projet](#structure-du-projet)
- [Sauvegardes](#sauvegardes)
- [Multijoueur](#multijoueur)
- [Données](#données)
- [Développement](#développement)

---

## Fonctionnalités

- **5 ligues majeures** avec rosters réels — LEC, LCK, LCS, CBLOL, LPL
- **Saison complète** : Spring Split → MSI → Summer Split → Worlds
- **Draft picks/bans** avec meta dynamique par ligue
- **Simulation de match** détaillée : timeline d'événements, kills, towers, dragons
- **Système ELO custom** pour le classement des équipes
- **Playoffs et compétitions internationales** (MSI, Worlds)
- **Mode multijoueur** : drafts partagés, lobbies, sauvegardes persistantes
- **3 slots de sauvegarde** indépendants
- **Négociations de transferts** et gestion de roster
- **Entraînements** pour faire progresser les joueurs

---

## Stack technique

| Couche | Technologies |
|---|---|
| Frontend | React 18, CRA + Craco, Tailwind, Radix UI, Axios, Framer Motion |
| Backend | FastAPI, Uvicorn (Python 3.10+) |
| Persistance solo | JSON fichier (écriture atomique) |
| Persistance multi | Fichiers JSON (`backend/mp_sessions/`) |
| ELO | Système custom (`backend/elo_system.py`) |
| Données | CSV Oracle's Elixir 2025 / 2026 |

---

## Prérequis

- Python 3.10+
- Node.js 18+
- npm

---

## Installation

```bash
# Backend
cd backend
python -m pip install -r requirements.txt

# Frontend
cd ../frontend
npm ci
```

---

## Lancement

**Backend** — port `8002` :
```bash
cd backend
uvicorn server:app --reload --port 8002
```

**Frontend** — port `3000` :
```bash
cd frontend
npm start
```

L'application est accessible sur [http://localhost:3000](http://localhost:3000).

Sous Windows, ouvrez deux terminaux PowerShell depuis le dossier LM26. Lancez le backend dans le premier et l’aperçu dans le second.

```powershell
cd backend
python -m uvicorn server:app --host 127.0.0.1 --port 8002
```

```powershell
cd frontend
$env:PORT = "3010"
$env:HOST = "127.0.0.1"
npm.cmd start
```

Ouvrez [LM26 sur le port 3010](http://127.0.0.1:3010/). `Get-NetTCPConnection -LocalPort 8002,3010 -State Listen` permet d’identifier les processus déjà à l’écoute.

---

## Configuration

- `frontend/.env` → `REACT_APP_BACKEND_URL` (vide = proxy Craco vers `localhost:8002`)
- Backend CORS : whitelist `http://localhost:3000` en dev ; variable `CORS_ORIGINS` en prod
- Tous les appels API passent par l'instance `API` exportée depuis [src/shared.js](frontend/src/shared.js)

---

## Structure du projet

```
lm26/
├── backend/
│   ├── server.py              # API FastAPI (54 endpoints)
│   ├── elo_system.py          # Calcul ELO custom
│   ├── league_meta_data.py    # Meta champions par ligue
│   ├── sessions.py           # Registre, WebSocket et persistance MP2
│   ├── mp_sessions/          # Sauvegardes JSON MP2 générées à l'exécution
│   ├── app_state.py           # GAME_STATE global
│   ├── game_save_*.json       # Sauvegardes solo (3 slots)
│   ├── active_slot.txt        # Slot actif
│   └── *.csv                  # Données Oracle's Elixir
└── frontend/
    └── src/
        ├── App.js                       # Routing + orchestration
        ├── shared.js                    # API client + contextes
        ├── hooks/
        │   └── useMp2Socket.js           # WebSocket client
        └── components/                  # 36+ composants React
            ├── MultiplayerLobby.js
            ├── MultiplayerGame.js
            ├── MultiplayerHub.js
            ├── SaveSelectionPage.js
            ├── DraftSystem.js
            ├── MatchSimulation.js
            └── ...
```

---

## Sauvegardes

### Solo
Les parties sont stockées dans `backend/game_save_{1,2,3}.json`. Le slot actif est suivi via `backend/active_slot.txt`. Les écritures utilisent un pattern atomique `tmp + rename` pour éviter la corruption.

### Multijoueur
Les parties multijoueur sont conservées dans `backend/mp_sessions/` (un fichier JSON par session) et persistent entre redémarrages du backend. Elles apparaissent à côté des saves solo dans la page de sélection.

---

## Multijoueur

Le mode multijoueur permet à plusieurs joueurs de partager une même save, avec drafts coordonnés en temps réel via WebSocket.

Les routes du lobby sont sous `/api/mp2/` et la connexion temps réel passe par `/ws/mp2/{sid}`. Les écritures via les routes de jeu partagées utilisent `session_id` et le `mp_token` du joueur. Les sessions JSON sont rechargées au démarrage du backend.

Utilisez MP2 sur un réseau privé entre joueurs de confiance. La récupération d'une place par code et pseudo est conçue pour cet usage.

---

## Données

Le projet utilise les datasets publics d'Oracle's Elixir :
- `2025_LoL_esports_match_data_from_OraclesElixir.csv` (~76 MB)
- `2026_LoL_esports_match_data_from_OraclesElixir.csv` (9 966 parties jusqu’au 6 décembre 2026)

**Ne pas modifier** ces fichiers — ils servent de source de vérité pour les rosters, métas et stats historiques.

Les nouveaux effectifs utilisent les cinq joueurs du dernier match 2026 documenté pour chaque équipe du jeu, championnat ou Worlds. Oh My God et Ultra Prime conservent leur dernier cinq de Split 2, ce qui explique les joueurs présents à la fois dans un effectif historique et dans leur équipe de fin de saison. Les profils de Leaguepedia servent à vérifier les nationalités. Pour une double nationalité, le jeu conserve le code existant s’il figure parmi les nationalités documentées. [CSV 2026](https://drive.google.com/file/d/1hnpbrUpBMS1TZI7IovfpKeZfWJH1Aptm/view) · [Champs des profils Leaguepedia](https://lol.fandom.com/wiki/Module:CargoDeclare/Players) · [LPL Split 3](https://liquipedia.net/leagueoflegends/LPL/2026/Split_3)

Les ratings sont des **notes de jeu sur 99**. Ils utilisent les percentiles par poste et par ligue des matchs domestiques 2026, avec 45 % pour le KDA, 20 % pour la participation aux éliminations et 35 % pour l’écart d’or à 15 minutes. Le groupe de comparaison exclut les joueurs sous cinq parties. Les deux autres mesures sont repondérées lorsque moins de cinq parties renseignent l’or à 15 minutes.

### Actualiser les sources de simulation

Placez les deux CSV Oracle’s Elixir à la racine du dossier LM26. Les pools et les statistiques de patch utilisent les lignes renseignées jusqu’à la date de la sauvegarde. Les catalogues Riot et les drafts GRID sont enregistrés dans `backend/`.

```powershell
cd backend
python import_riot_champions.py
python import_grid_drafts.py --from 2026-01-01 --through 2026-12-12
```

L’import GRID lit `GRID_API_KEY` depuis l’environnement. Pour comparer le moteur après un changement, lancez le benchmark depuis le dossier LM26. L’export des matchs GRID reliés à Oracle’s Elixir se trouve dans `../grid_export_2026/` par défaut. Les options `--export` et `--oracle` permettent de pointer vers d’autres fichiers.

```powershell
python backend/benchmark_matches.py --power rolling --partition validation --output VALIDATION_LM26.md
python backend/benchmark_matches.py --power rolling --partition reserve --output VALIDATION_LM26_RESERVE.md
```

Une capture `grid-minion/capture/v1` déjà disponible peut servir à vérifier les horaires des objectifs, des rappels et des structures. Le résumé indique aussi les intervalles réels entre relevés de positions.

```powershell
python backend/inspect_grid_capture.py chemin\vers\match.capture.json.gz
```

La note est la moyenne historique de la ligue plus `24 × (percentile pondéré − 0,5) × n / (n + 15)`, arrondie et bornée de 1 à 99. Le percentile est compris entre 0 et 1 et `n` désigne le nombre de parties domestiques au poste du joueur. Les moyennes avant la mise à jour étaient de 83,6 en LEC, 84,6 en LCK, 79,5 en LPL, 77,8 en LCS et 77,5 en CBLOL. Le rating d’équipe est la moyenne arrondie du cinq titulaire.

---

## Développement

Voir [CLAUDE.md](CLAUDE.md) pour :
- Conventions de code (immutabilité, taille des fichiers, cleanup React)
- Zones fragiles connues (`server.py`, simulation, sauvegardes atomiques)
- Règles d'édition prudente sur les gros fichiers
- Style de réponse et workflow attendu

### Commandes utiles

```bash
# Tests backend en mémoire, depuis backend/
python -m pytest -q --ignore=tests/test_lec_manager.py

# Build frontend
cd frontend && npm run build
```

Les tests HTTP historiques de `tests/test_lec_manager.py` écrivent dans la partie du serveur ciblé. Lancez-les sur un serveur dédié à la vérification, depuis une copie du projet sans sauvegarde personnelle, avec `REACT_APP_BACKEND_URL` réglée sur `http://127.0.0.1:8002`, puis exécutez `python -m pytest -q tests/test_lec_manager.py` depuis `backend/`.

---

## Licence

Projet personnel. Données Oracle's Elixir © leurs auteurs respectifs.
