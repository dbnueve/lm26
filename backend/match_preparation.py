"""Pre-match reports from the save and dated professional match records."""

import csv
from collections import Counter, defaultdict
from datetime import date, timedelta
from functools import cache

from champion_season import POSITIONS, patch_context, patch_number
from matchup_stats import ORACLE_FILE, completed_simulated_games


def club_id(team):
    return team.get("id") if isinstance(team, dict) else team


def team_key(name):
    return "".join(c for c in (name or "").casefold() if c.isalnum())


@cache
def professional_games(year=2026):
    path = ORACLE_FILE if year == 2026 else ORACLE_FILE.with_name(ORACLE_FILE.name.replace("2026", str(year), 1))
    if not path.is_file():
        return ()
    games = defaultdict(dict)
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            side = row.get("side", "").casefold()
            if not row.get("gameid") or side not in ("red", "blue") or not row.get("date"):
                continue
            side_data = games[row["gameid"]].setdefault(side, {"picks": {}})
            if row["position"] == "team" and row.get("result") in ("0", "1"):
                side_data.update(team=row["teamname"], day=row["date"][:10], league=row["league"].upper(),
                    patch=patch_number(row["patch"]), won=row["result"] == "1", length=row.get("gamelength"),
                    bans=[row[f"ban{i}"] for i in range(1, 6) if row.get(f"ban{i}")],
                    objectives={key: row.get(field) for key, field in
                                (("Premier sang", "firstblood"), ("Première tour", "firsttower"),
                                 ("Premier dragon", "firstdragon"))})
            elif row.get("position") in POSITIONS and row.get("champion"):
                side_data["picks"][POSITIONS[row["position"]]] = (row["playername"], row["champion"])
    return tuple((gid, sides["blue"], sides["red"]) for gid, sides in games.items()
                 if all(sides.get(side, {}).get("team") for side in ("blue", "red")))


def international_series(state):
    tournament = state.get("international") or {}
    play_in = tournament.get("play_in") or {}
    stages = [play_in, tournament.get("bracket") or {}, tournament.get("knockout") or {},
              *((tournament.get("swiss") or {}).get("rounds") or [])]
    for stage in stages:
        yield from (stage.get("matches") or {}).items()
    if play_in.get("match"):
        yield "pi_main", play_in["match"]


def fixtures(state, team_id):
    phase = state.get("phase")
    if phase == "regular":
        week = state.get("current_week", 1)
        candidates = sorted((m for m in state.get("schedule", ()) if not m.get("played") and m["week"] <= week),
                            key=lambda m: (m["week"], m.get("day") or 0))
        yield from ((m["id"], m, None) for m in candidates if team_id in (m.get("team1"), m.get("team2")))
    elif phase == "playoffs":
        bracket = state.get("playoffs_bracket") or {}
        yield from ((m["id"], m, None) for m in bracket.get("matches", ())
                    if not m.get("completed") and m.get("round") in bracket.get("active_rounds", ())
                    and team_id in (m.get("team1"), m.get("team2")))
    elif phase == "offseason":
        tournament = state.get("international") or {}
        if tournament.get("user_champ_id") != team_id or tournament.get("completed"):
            return
        yield from ((mid, m, tournament["type"]) for mid, m in international_series(state)
                    if not m.get("locked") and not m.get("winner_id")
                    and team_id in (club_id(m.get("team1")), club_id(m.get("team2"))))


def lineups(state, team, original_rosters):
    from player_performance import preferred_lineup

    team_id = club_id(team)
    club = state.get("teams", {}).get(team_id, {})
    if not club:
        signed = {(p["name"], p["position"]) for p in state.get("players", {}).values() if p.get("team_id")}
        return {role: player["name"] for role, player in original_rosters.get(team_id, {}).items()
                if (player["name"], role) not in signed}
    ids = preferred_lineup(club.get("roster", ()), state.get("players", {}))
    return {role: state["players"][pid]["name"] for role, pid in ids.items()}


def _simulated_records(state, teams, fixture, scope):
    if fixture.get("week"):
        current = fixture["week"], fixture.get("day") or 0
        schedule = [m for m in state.get("schedule", ()) if (m["week"], m.get("day") or 0) < current]
        games = list(completed_simulated_games({"schedule": schedule}))
    else:
        games = list(completed_simulated_games(state))
    for mid, match in international_series(state):
        if not scope or match is fixture:
            continue
        ids = club_id(match.get("team1")), club_id(match.get("team2"))
        games.extend((f"{mid}:{i}", ids, game, game.get("winner"))
                     for i, game in enumerate(match.get("games") or [], 1))
    for _, ids, game, winner in games:
        if not (set(ids) & set(teams)) or winner not in ids:
            continue
        bans = game.get("bans") or []
        records = []
        for index, team in enumerate(ids, 1):
            phases = game.get("phases") or []
            phase = phases[0] if phases else {}
            events = game.get("events") or game.get("timeline") or []
            dragon = next((e.get("team") for e in events if e.get("type") in ("first_dragon", "dragon", "drake")), None)
            records.append({"team": team, "won": winner == team, "length": None,
                            "bans": (game.get("bans_by_side") or {}).get(
                                "blue" if index == 1 else "red",
                                bans[(index - 1) * 5:index * 5] if len(bans) == 10 else []),
                            "picks": {p.get("position"): (p.get("player_name"), p["champion"])
                                      for p in game.get(f"team{index}_stats", ()) if p.get("champion")},
                            "objectives": {label: str(int(int(str(side)) == index)) if str(side) in ("1", "2") else None
                                           for label, side in (("Premier sang", phase.get("first_blood")),
                                                               ("Première tour", phase.get("first_tower")),
                                                               ("Premier dragon", dragon))}})
        yield records


def draft_report(team, lineup, history):
    players = []
    for role in POSITIONS.values():
        starter = lineup.get(role)
        rows = [(side["picks"][role], side["won"]) for side, _ in history if role in side["picks"]]
        personal = [(pick, won) for pick, won in rows
                    if starter and (pick[0] or "").casefold() == starter.casefold()]
        selected = personal or rows
        games = Counter(champ for (_, champ), _ in selected)
        wins = Counter(champ for (_, champ), won in selected if won)
        players.append({"role": role, "player": starter, "scope": "player" if personal else "role",
                        "games": len(selected), "wins": sum(wins.values()),
                        "champions": [{"name": champ, "games": count, "wins": wins[champ]}
                                      for champ, count in games.most_common(3)]})
    return {"team": team, "games": len(history), "players": players}


def create_report(state, match, scope, own_id, original_rosters=None):
    teams = (match.get("team1"), match.get("team2"))
    ids = tuple(map(club_id, teams))
    clubs = tuple(state.get("teams", {}).get(t, {}) for t in ids)
    names = tuple(c.get("name") or (t.get("name") if isinstance(t, dict) else t) for t, c in zip(teams, clubs))
    context = patch_context(state, week=match.get("week"), scope=scope)
    day, patch = context["patch_date"], patch_number(context["patch"])
    roles = [lineups(state, team, original_rosters or {}) for team in teams]
    is_save = state.get("season", 2026) > 2026
    keys = ids if is_save else tuple(map(team_key, names))
    histories = [[], []]
    h2h = [0, 0]
    if is_save:
        past = _simulated_records(state, ids, match, scope)
    else:
        earliest = (date.fromisoformat(day) - timedelta(days=180)).isoformat()
        past = (({**a, "team": team_key(a["team"])}, {**b, "team": team_key(b["team"])})
                for _, a, b in (*professional_games(2025), *professional_games())
                if earliest <= a["day"] < day and (0, 0) < a["patch"] <= patch)
    for game in past:
        by_team = {side["team"]: (side, game[1 - i]) for i, side in enumerate(game)}
        for i, key in enumerate(keys):
            if key and key in by_team:
                histories[i].append(by_team[key])
                if keys[1 - i] in by_team:
                    h2h[i] += by_team[key][0]["won"]

    def summary(index):
        games = histories[index]
        own_bans, bans_against = Counter(), Counter()
        picks = defaultdict(Counter)
        preferences = defaultdict(Counter)
        objectives = defaultdict(list)
        lengths = []
        for side, other in games:
            own_bans.update(side["bans"])
            bans_against.update(other["bans"])
            weight = 1 if is_save else .5 ** ((date.fromisoformat(day) - date.fromisoformat(side["day"])).days / 60)
            for role, (player, champion) in side["picks"].items():
                picks[role][champion] += 1
                same_player = roles[index].get(role, "").casefold() == (player or "").casefold()
                preferences[role][champion] += weight * (3 if same_player else 1)
            for label, value in side["objectives"].items():
                if value in ("0", "1"):
                    objectives[label].append(int(value))
            if side["length"] and str(side["length"]).isdigit():
                lengths.append(int(side["length"]) / 60)
        result = {role: [{"champion": champ, "games": picks[role][champ]} for champ, _ in pref.most_common(3)]
                  for role, pref in preferences.items()}
        return {"games": len(games), "picks": result, "bans": own_bans.most_common(5),
                "target_bans": bans_against.most_common(5), "objectives": {label: (sum(v), len(v)) for label, v in objectives.items()},
                "duration": (sum(lengths) / len(lengths), len(lengths)) if lengths else None}

    own = ids.index(own_id)
    enemy = 1 - own
    a, b = summary(own), summary(enemy)
    source = "Matchs joués dans la sauvegarde" if is_save else f"Oracle’s Elixir · 180 jours avant le {day}"
    lines = [f"{names[own]} – {names[enemy]} · Patch {context['patch_label']}", source,
             f"Échantillon : {a['games']} / {b['games']} parties · Face-à-face : {h2h[own]}–{h2h[enemy]}", "", "Duels par poste"]
    reports = {"source": source, "patch": context["patch_label"], "duels": [h2h[own], h2h[enemy]]}
    for key, index, profile in (("own", own, a), ("enemy", enemy, b)):
        reports[key] = {**draft_report(names[index], roles[index], histories[index]),
                        **{field: profile[field] for field in ("bans", "target_bans", "objectives", "duration")}}
    for role in POSITIONS.values():
        def duel(side):
            row = next(p for p in reports[side]["players"] if p["role"] == role)
            pool = ", ".join(f"{c['name']} ({c['games']} p., {c['wins']} V)" for c in row["champions"])
            label = "poste du club · " if pool and row["scope"] == "role" else ""
            return f"{row['player'] or 'Titulaire inconnu'} · {label}{pool or 'pool indisponible'}"
        lines.append(f"{role} · {duel('own')} / {duel('enemy')}")
    for index, profile in ((own, a), (enemy, b)):
        lines.extend(("", names[index]))
        for label, name in (("Bans utilisés", "bans"), ("Bans subis", "target_bans")):
            lines.append(f"{label} · " + (", ".join(f"{champ} ({n})" for champ, n in profile[name]) or "Données indisponibles"))
        for label, (taken, count) in profile["objectives"].items():
            lines.append(f"{label} · {taken}/{count} parties")
        if profile["duration"]:
            duration, count = profile["duration"]
            lines.append(f"Durée moyenne · {duration:.1f} min ({count} parties)")
    plan = [{"role": role, "champion": row[0]["champion"]} for role, row in a["picks"].items() if row]
    alternatives = [{"role": role, "champion": item["champion"]} for role, picks in a["picks"].items()
                    for item in picks[1:2]]
    return {"body": "\n".join(lines), "opponent": names[enemy], "training": plan, "alternatives": alternatives,
            "bans": [champ for champ, _ in b["target_bans"]], "as_of": day, "reports": reports}
