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
- Node.js 24 et npm 11 pour reproduire le build de référence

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
│   ├── server.py              # API FastAPI et coordination des parties
│   ├── elo_system.py          # Calcul ELO custom
│   ├── league_meta_data.py    # Meta champions par ligue
│   ├── sessions.py           # Registre, WebSocket et persistance MP2
│   ├── mp_sessions/          # Sauvegardes JSON MP2 générées à l'exécution
│   ├── app_state.py           # GAME_STATE global
│   ├── game_save_*.json       # Sauvegardes solo (3 slots)
│   └── active_slot.txt        # Slot actif
├── data/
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
Les parties sont stockées dans `backend/game_save_{1,2,3}.json`. Le slot actif est suivi via `backend/active_slot.txt`. Chaque écriture passe par un fichier temporaire. La version précédente validée est conservée dans `game_save_N.bak`. Le sélecteur permet de la restaurer. Une suppression confirmée efface les deux versions. Les fichiers antérieurs sans numéro de format restent chargeables. Une version inconnue est refusée.

Le serveur renvoie une erreur 507 en cas d’échec d’écriture. Choisissez un autre emplacement ou restaurez la copie précédente si le jeu signale une sauvegarde endommagée. L’API de création demande `overwrite: true` pour remplacer une carrière dont le club a été choisi.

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

### Notes, progression et saison

Les notes de carrière et les caractéristiques sont sur **100**. La référence initiale utilise la saison professionnelle 2026 complète. Les rapports d’avant-match et les suggestions de draft utilisent la date virtuelle. Après 2026, le jeu conserve le dernier patch connu et utilise les parties simulées pour les profils quand l’échantillon est suffisant.

La **polyvalence** mesure le nombre moyen de champions distincts sur dix parties du joueur au même poste. Le calcul exact tient compte des fréquences de sélection, sans tirage aléatoire. Il faut au moins dix parties avec un champion connu. La note compare cette diversité aux profils du même poste, toutes ligues confondues. Elle est centrée sur 72, avec 10 points par écart-type et un coefficient de confiance de `n / (n + 8)`. Un écart-type minimal de 0,5 champion évite d'amplifier les petites différences. Elle sert au scouting et ne modifie pas la note globale.

Le calcul dans `backend/player_attributes.py` compare les performances par poste, avec des groupes par ligue, patch et champion quand il y a assez de données. Le poids de l’échantillon vaut `n / (n + 25)`. L’ajustement des performances est limité à ±10 et celui des adversaires à ±5. Le compteur d’entraînement garde les fractions de point entre les splits et chaque point entier compte dans la limite du potentiel.

Les notes de **match** sont sur **10**. Le KDA vaut jusqu’à 4 points, la victoire 2 et le couple farm/vision 4. La vision compte davantage pour les supports. Le bilan du split passé reste disponible pour le recrutement de l’IA.

En championnat, chaque split verse la moitié de la masse salariale annuelle, répartie sur les semaines du calendrier. Le calcul de trésorerie du scouting inclut les engagements en cours et les salaires du prochain demi-exercice. À la signature, le club paie l’indemnité. Les salaires sont prélevés aux échéances prévues.

Les primes du jeu suivent le classement final des playoffs, puis celui de saison régulière pour départager les clubs éliminés au même tour ou non qualifiés. Chaque année après la première, la direction de chaque club reconduit peut financer jusqu’à cinq salaires calculés sur la note initiale du club. Cette dotation ne fait jamais dépasser le budget de départ et ne réduit pas un excédent existant. Les montants sont des paramètres de simulation.

### Préparer et analyser une rencontre

Dans **Entraînement**, une séance de scrim peut se jouer en BO5 Fearless. Les choix manuels s’appliquent à la première manche. Chaque champion joué devient indisponible pour les deux équipes jusqu’à la fin de la série. La série entière occupe un créneau et coûte une séance. Chaque manche entraîne les champions joués par les titulaires. Une séance simple cible les choix manuels. Les scrims restent séparés du classement et des statistiques officielles.

Dans **Tactiques**, choisissez la priorité du premier dragon, le côté fort et les consignes avec ou sans le contrôle de la carte. La draft tient compte du poste, des champions travaillés et de la profondeur du pool en série. Face à un adversaire révélé, les recommandations utilisent les écarts d’or à 15 minutes des confrontations au même poste. Seuls les matchs antérieurs à la date virtuelle, sur un patch déjà disponible, entrent dans le calcul. Il faut au moins cinq mesures. Le poids augmente avec l’échantillon.

Le rapport d’après-match estime les chances de victoire à 10, 15, 20 et 25 minutes quand les relevés existent. Le modèle utilise uniquement l’écart d’or et a été ajusté sur Oracle’s Elixir 2025. Les variations affichées en points concernent l’équipe. Le détail des revenus distingue les éliminations avec leurs assists, les tours, les objectifs neutres et la composante simulée de farm et de pression. Les anciennes parties sans ventilation restent lisibles.

Pour les nouvelles parties, `live_match.py` avance par pas de dix secondes. Les inventaires, les balises, les participants et les structures sont résolus pendant la simulation. Les achats ont lieu à la base. Le bouton **Vision** alterne entre la carte complète et chaque camp. Les balises et les fronts de vague sont des estimations du moteur. Les anciens replays conservent leurs trajectoires reconstruites.

Les captures de structures nécessitent des attaquants sur place et la progression de la vague. Après les trois tours de la voie, l’inhibiteur doit être détruit pour atteindre les deux tours du Nexus. Il revient après cinq minutes. Une défense peut interrompre le siège.

Le prêt de développement se propose dans **Effectif** en saison régulière pour un remplaçant de l’académie sans promesse de titularisation. Le joueur progresse dans la limite de son potentiel et revient aux playoffs. Retrouvez ses manches, victoires et K/D/A simulés dans sa fiche.

Dans **Historique**, les distinctions nationales utilisent la moyenne des notes sur au moins cinq manches. Les records internationaux utilisent les rencontres sauvegardées avec leur compétition. Les anciens splits sans ces champs restent consultables.

Dans **Scouting**, demander un rapport commence trois semaines d’observation. La fourchette de potentiel se resserre chaque semaine. La comparaison avec le titulaire utilise les caractéristiques mesurées chez les deux joueurs. Un essai par semaine permet de tester une recrue sans modifier l’effectif ni le classement. Les recrues du vivier de 22 ans ou moins rejoignent l’académie jusqu’à leur titularisation.

### Progression de carrière

Utilisez **Ctrl K** ou la loupe pour trouver une page. Les flèches changent la sélection, Entrée ouvre la page et Échap ferme la recherche. En multijoueur, la barre du haut indique le temps aller-retour mesuré avec le serveur.

Après deux défaites consécutives, la boîte mail permet de privilégier le repos ou une revue collective. Un joueur recruté comme titulaire qui reste deux semaines sur le banc peut demander un entretien. Le jeu vérifie sa participation au prochain match avant d'appliquer les effets sur le moral.

Les retraites sont des règles de simulation. À la fin de l’année, un joueur sans contrat part à 36 ans ou dès 33 ans si sa moyenne du dernier split est inférieure à 5,5 sur 10. Les retraites apparaissent dans les archives.

Les déplacements contournent douze obstacles simplifiés de la jungle. Les coordonnées restent des estimations du moteur. Le placement dépend de la santé et des caractéristiques du champion.

En draft solo, une fois les dix champions choisis, utilisez les sélecteurs de poste de votre équipe pour échanger deux affectations, puis **Valider les postes**. Les synergies professionnelles sont calculées sur les parties identifiables antérieures à la date de draft, avec un minimum de cinq observations du duo.

À partir de 2027, la méta de la ligue active reprend les choix et bannissements simulés. Jusqu’à la vingtième partie du split, le calcul inclut également le split précédent. Les classements individuels de la fiche comparent les performances au même poste, avant application de la progression de carrière.

Les prêts de développement envoient les remplaçants éligibles dans la réserve d’un autre club. Le salaire reste à la charge du club d’origine. La ligue de réserves utilise les remplaçants et les joueurs disponibles du vivier pour simuler un résultat hebdomadaire. Ces rencontres restent séparées des statistiques officielles. Le prêt se termine au début des playoffs.

Les sauvegardes solo contenant des historiques de match homogènes utilisent le format 3. Il regroupe les noms de colonnes des duels par split. Les anciennes sauvegardes restent lisibles. Conservez une copie avant de revenir à une version du jeu qui ne prend en charge que les formats 1 et 2.

### Actualiser les sources de simulation

Placez les deux CSV Oracle’s Elixir dans `data/` à la racine du projet. Les pools et les statistiques de patch utilisent les lignes renseignées jusqu’à la date de la sauvegarde. Les catalogues Riot et les drafts GRID sont enregistrés dans `backend/`.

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

---

## Développement

### Vérification avant une bêta solo

Utilisez un emplacement vide. Les tests Python emploient leurs propres dossiers temporaires. Pour un essai manuel, conservez vos sauvegardes habituelles à part.

1. Créez une carrière, ouvrez le titulaire de chaque poste et comparez la polyvalence avec celle d’un prospect au même poste. Une valeur absente est normale sous dix parties exploitables.
2. Pendant le mercato, recrutez un titulaire et contrôlez l’indemnité, le contrat et le statut du joueur remplacé. Vérifiez le solde avant et après rechargement.
3. Lancez une draft et une simulation rapide. Comparez le KDA, l’or et les objets au dernier instant du replay et dans le bilan. Vérifiez le filtre des objectifs.
4. Terminez les playoffs, vérifiez la prime, puis passez au split suivant. Contrôlez les archives, le calendrier et la conservation des contrats.
5. Après les Worlds, vérifiez les fins de contrat et la dotation annuelle. Rechargez la carrière pour contrôler que le solde reste identique.

En cas d’écart, relevez le club, la saison, le split, la semaine, la dernière action et les valeurs avant et après. Ne publiez pas de clé API ni de fichier de configuration.

### Commandes utiles

```bash
# Depuis backend/
python -m pip install -r requirements-dev.txt
python -m pytest -q
# Cinq saisons LEC avec 20 rechargements et contrôle des titulaires et budgets
python -m pytest -q -s tests/endurance_career.py::test_five_years_at_checkpoints
# Même parcours avec toutes les écritures intermédiaires sur disque
python -m pytest -q tests/endurance_career.py::test_five_years_and_twenty_reloads

# Depuis frontend/
npm ci
npm test -- --watchAll=false --runInBand
npm run build
```

Les tests de l’API utilisent le client FastAPI en mémoire et des répertoires temporaires. Aucun serveur lancé à part n’est nécessaire. La suite comprend deux splits en rapide et en détaillé pour chaque ligue, les scénarios de panne et les votes multijoueur.

Le calendrier et le scouting acceptent `?summary=true`. Pour ouvrir un match ou une fiche complète, utiliser `/api/match/{id}` ou `/api/scouting/all?player_id={id}`. Les routes sans filtre conservent leurs réponses complètes.

---

## Licence

Projet personnel. Données Oracle's Elixir © leurs auteurs respectifs.
