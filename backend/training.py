"""Training system: config, execution, and plan management."""
from collections import Counter

from app_state import GAME_STATE
from finances import record_training_expense
from player_performance import preferred_lineup
from career_development import practice_together

TRAINING_CONFIG = {
    "scrims": {
        "fatigue": +10, "moral": -3,
        "form_bonus": 2,
        "dev": {"mechanics": 2, "teamwork": 1},
        "cost": 50000,
        "label": "Scrims",
    },
    "vod_review": {
        "fatigue": +4, "moral": +3,
        "form_bonus": 1,
        "dev": {"game_sense": 3, "consistency": 1},
        "cost": 20000,
        "label": "VOD Review",
    },
    "bootcamp": {
        "fatigue": +18, "moral": -8,
        "form_bonus": 3,
        "dev": {"mechanics": 2, "game_sense": 2},
        "cost": 100000,
        "label": "Bootcamp",
    },
    "rest": {
        "fatigue": -25, "moral": +12,
        "form_bonus": 1,
        "dev": {},
        "cost": 0,
        "label": "Repos",
    },
}

DEV_XP_THRESHOLD = 10
MAX_TRAINING_GAIN_PER_SPLIT = 2.0


def apply_training_rating(player, base):
    """Keep fractional progress across splits and reloads without adding it twice."""
    earned = player.get("training_progress", 0)
    cap = min(100, max(base, player.get("potential") or 100))
    rating = min(cap, base + int(earned))
    player.update(rating=rating, training_bonus=rating - base)
    if player.get("attribute_profile"):
        profile = player["attribute_profile"]
        attrs = {}
        for key, entry in profile.get("attributes", {}).items():
            initial = entry.get("base_value", entry["value"])
            delta = round(player.get("skill_growth", {}).get(key, 0))
            attrs[key] = {**entry, "base_value": initial, "value": min(100, max(1, initial + delta))}
        player["attribute_profile"] = {**profile, "attributes": attrs, "rating": rating,
                                       "training_bonus": rating - base}


def _apply_training_effects(player: dict, cfg: dict) -> dict:
    """Apply fatigue, moral, form_bonus and dev_xp from a training config. Returns stat_gains."""
    player["fatigue"] = max(0, min(100, player.get("fatigue", 30) + cfg["fatigue"]))
    player["moral"] = max(0, min(100, player.get("moral", 75) + cfg["moral"]))
    player["form_bonus"] = min(6, player.get("form_bonus", 0) + cfg["form_bonus"])

    stat_gains = {}
    for stat, xp_gain in cfg["dev"].items():
        xp_key = f"dev_xp_{stat}"
        player[xp_key] = player.get(xp_key, 0) + xp_gain
        while player[xp_key] >= DEV_XP_THRESHOLD:
            player[xp_key] -= DEV_XP_THRESHOLD
            gain_key = f"training_gain_{stat}"
            total_gain = player.get(gain_key, 0.0)
            if total_gain < MAX_TRAINING_GAIN_PER_SPLIT:
                actual = min(0.3, MAX_TRAINING_GAIN_PER_SPLIT - total_gain)
                base = player.get("rating", 75) - player.get("training_bonus", 0)
                earned = player.get("training_progress", 0)
                remaining = min(100, player.get("potential") or 100) - base - earned
                actual = round(min(actual, remaining), 2)
                if actual > 0:
                    player["training_progress"] = round(earned + actual, 2)
                    player[gain_key] = round(total_gain + actual, 2)
                    stat_gains[stat] = actual
                    traits = {"mechanics": ("farm", "combat"), "teamwork": ("vision", "survival"),
                              "game_sense": ("lane", "vision"), "consistency": ("consistency",)}
                    growth = player.setdefault("skill_growth", {})
                    for skill in traits.get(stat, ()):
                        growth[skill] = min(8, round(growth.get(skill, 0) + actual, 2))
                    apply_training_rating(player, base)
    return stat_gains


def execute_training_apply(player: dict, training_type: str) -> dict:
    """Apply a one-off training session. Returns result dict (no save_state)."""
    cfg = TRAINING_CONFIG.get(training_type)
    if not cfg:
        return {"error": "Type d'entraînement inconnu"}

    stat_gains = _apply_training_effects(player, cfg)
    player["training_done_this_week"] = True

    return {
        "success": True,
        "player": player,
        "form_bonus_added": cfg["form_bonus"],
        "stat_gains": stat_gains,
        "effects_summary": {
            "fatigue": cfg["fatigue"],
            "moral": cfg["moral"],
            "form_bonus": cfg["form_bonus"],
        },
    }


def execute_training_plan(player: dict, team: dict) -> str | None:
    """Auto-apply a player's training_plan. Returns the plan actually applied, or None."""
    plan = player.get("training_plan")
    if not plan or player.get("training_done_this_week"):
        return None

    cfg = TRAINING_CONFIG.get(plan)
    if not cfg:
        return None

    cost = cfg["cost"]
    applied_plan = plan
    if cost > 0:
        if team.get("budget", 0) < cost:
            cfg = TRAINING_CONFIG["rest"]
            applied_plan = "rest"
        else:
            record_training_expense(team, cfg["label"], cost)

    _apply_training_effects(player, cfg)
    player["training_done_this_week"] = True
    return applied_plan


def program_key(week):
    return f"{GAME_STATE.get('season', 2026)}:{GAME_STATE.get('current_split', 1)}:{week}"


def program_sessions(team, week):
    program = team.get("weekly_training") or {}
    scheduled = (program.get("schedule") or {}).get(program_key(week))
    if scheduled is not None:
        return scheduled
    target = [GAME_STATE.get("season", 2026), GAME_STATE.get("current_split", 1), week]
    if target >= program.get("template_from", target):
        return program.get("template")
    return None


def scrim_sessions(team_id, sessions, week, previous_reports):
    officials = {opponent for fixture in GAME_STATE.get("schedule", ()) if fixture["week"] == week
                 and team_id in (fixture["team1"], fixture["team2"])
                 for opponent in (fixture["team1"], fixture["team2"]) if opponent != team_id}
    recent = Counter(report.get("opponent_id") for report in previous_reports[-12:] if report["week_key"] != program_key(week))
    used = set()
    for session in sessions:
        opponent = None
        if session["activity"] == "scrims":
            candidates = [club for club in GAME_STATE.get("teams", {}) if club != team_id and club not in used]
            opponent = min(candidates, key=lambda club: (club in officials, recent[club], club), default=None)
            if opponent:
                used.add(opponent)
        yield {**session, "opponent_id": opponent}


def reset_weekly_training_flags():
    for player in GAME_STATE.get("players", {}).values():
        player["training_done_this_week"] = False


def scrim_review(report):
    games = report.get("series") or [report]
    lanes = [g["gold_diff_15"] for g in games if g.get("gold_diff_15") is not None]
    leads = [g for g in games if (g.get("gold_diff_15") or 0) > 0]
    lost_leads = sum(not g["won"] for g in leads)
    if lost_leads:
        advice = "Revoir les retours à la base et la préparation du prochain objectif après une avance."
    elif lanes and sum(lanes) < 0:
        advice = "Travailler la gestion des vagues et les premiers passages du jungler."
    elif any(g.get("first_drake") is False for g in games):
        advice = "Synchroniser le push de la botlane et la pose de vision avant le premier dragon."
    else:
        advice = "Tester une seconde composition avec les mêmes duos."
    return {"games": len(games), "ahead": len(leads), "lost_leads": lost_leads,
            "mean_gap": round(sum(lanes) / len(lanes)) if lanes else None, "advice": advice}


def prepare_training_for_week(team, week, available_champions, simulate_scrim):
    key = program_key(week)
    if team.get("training_completed_week") == key:
        return
    sessions = program_sessions(team, week)
    players = GAME_STATE["players"]
    roster = team.get("roster", ())
    if sessions is None:
        if not (team.get("weekly_training") or {}).get("activated"):
            for pid in roster:
                if pid in players:
                    execute_training_plan(players[pid], team)
        team["training_completed_week"] = key
        return

    program = team["weekly_training"]
    program["activated"] = True
    program.setdefault("schedule", {}).setdefault(key, sessions)
    history = program.setdefault("reports", [])
    lineup = preferred_lineup(roster, players)
    participants = [players[pid] for pid in lineup.values() if not players[pid].get("training_done_this_week")]
    appointments = list(scrim_sessions(team["id"], sessions, week, history))
    for index, session in enumerate(appointments):
        activity = session["activity"]
        if activity == "off":
            continue
        cfg = TRAINING_CONFIG[activity]
        cost = cfg["cost"] * len(participants) // 5
        report = {"week": week, "week_key": key, "slot": index, "activity": activity, "cost": 0}
        reason = None
        if not participants:
            report.update(status="skipped", reason="lineup")
            history.append(report)
            continue
        if activity == "scrims" and not session["opponent_id"]:
            reason = "opponent"
        elif cost and team.get("budget", 0) < cost:
            reason = "budget"
        if reason:
            cfg = TRAINING_CONFIG["rest"]
            report.update(status="rest", reason=reason)
        else:
            if activity == "scrims":
                picks = {role: champion for role, champion in session.get("picks", {}).items()
                         if champion in available_champions and role in lineup}
                if session.get("fearless"):
                    excluded = set()
                    games = []
                    wins = 0
                    while max(wins, len(games) - wins) < 3:
                        game = simulate_scrim(session["opponent_id"], session["focus_lane"],
                                              picks if not games else {}, excluded)
                        excluded.update(game["champions"])
                        games.append(game)
                        wins += int(game["won"])
                    report.update(games[0], series=games, series_score=[wins, len(games) - wins])
                else:
                    report.update(simulate_scrim(session["opponent_id"], session["focus_lane"], picks))
                report["opponent_id"] = session["opponent_id"]
                report["review"] = scrim_review(report)
                report["opponent_name"] = GAME_STATE["teams"][session["opponent_id"]]["name"]
                practice_together(team, lineup, session["focus_lane"])
                report["duo_focus"] = {"top": "TOP / JGL", "mid": "MID / JGL",
                                       "bot": "ADC / SUP et JGL / SUP"}[session["focus_lane"]]
                # In Fearless the whole lineup trains depth, including the opening game.
                # Ordinary scrims keep their targeted practice bonus.
                for game in report.get("series", [report]):
                    for row in game["lineup"]:
                        role, champion = row["position"], row.get("champion")
                        if role not in lineup or not champion or ("series" not in report and role not in picks):
                            continue
                        player = players[lineup[role]]
                        champion_games = player.setdefault("scrim_champion_games", {}).setdefault(role, {})
                        champion_games[champion] = champion_games.get(champion, 0) + 1
            record_training_expense(team, cfg["label"], cost)
            report.update(status="completed", cost=cost)
        for player in participants:
            _apply_training_effects(player, cfg)
            player["training_done_this_week"] = True
        history.append(report)
    # Keep the current programme and recent reports compact across long careers.
    program["reports"] = history[-36:]
    team["training_completed_week"] = key
