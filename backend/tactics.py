"""Tactics system: constants, evaluation, and modifier calculation."""
from app_state import GAME_STATE

DEFAULT_TACTICS = {
    "ahead": "secure",
    "behind": "defend",
    "dragon": "balanced",
    "strong_side":    "bot",
    "game_timing":    "mid",
    "jungle_style":   "ganker",
    "jungle_pathing": "top_to_bot",
    "lanes": {
        "TOP":     {"lane_style": "economy",       "tp_usage": "safety"},
        "MID":     {"lane_style": "lane_priority", "tp_usage": "objectives"},
        "ADC":     {"lane_style": "economy"},
        "SUPPORT": {"roaming": "play_lane"},
    },
}

COHERENCE_RULES = [
    ("Strong side bot avec lane style bot = Economy",
     lambda t: t["strong_side"] == "bot" and t["lanes"]["ADC"]["lane_style"] == "economy",
     -0.5),
    ("Strong side top avec lane style top = Economy",
     lambda t: t["strong_side"] == "top" and t["lanes"]["TOP"]["lane_style"] == "economy",
     -0.5),
    ("Economy sur le côté faible (top ≠ strong side)",
     lambda t: t["strong_side"] != "top" and t["lanes"]["TOP"]["lane_style"] == "economy",
     +0.5),
    ("Economy sur le côté faible (bot ≠ strong side)",
     lambda t: t["strong_side"] != "bot" and t["lanes"]["ADC"]["lane_style"] == "economy",
     +0.5),
    ("Support play lane + strong side bot",
     lambda t: t["strong_side"] == "bot" and t["lanes"]["SUPPORT"]["roaming"] == "play_lane",
     +0.5),
    ("Early game + Jungle Ganker",
     lambda t: t["game_timing"] == "early" and t["jungle_style"] == "ganker",
     +0.5),
    ("Late game + Jungle Farmer",
     lambda t: t["game_timing"] == "late" and t["jungle_style"] == "farmer",
     +0.5),
    ("Mid game + Jungle Invader",
     lambda t: t["game_timing"] == "mid" and t["jungle_style"] == "invader",
     +0.3),
    ("Mid lane priority + strong side mid",
     lambda t: t["strong_side"] == "mid" and t["lanes"]["MID"]["lane_style"] == "lane_priority",
     +0.4),
    ("Support roam top + strong side top",
     lambda t: t["strong_side"] == "top" and t["lanes"]["SUPPORT"]["roaming"] in ("roam_top", "roam_mid"),
     +0.4),
    ("Jungle pathing bot→top + strong side top",
     lambda t: t["strong_side"] == "top" and t["jungle_pathing"] == "bot_to_top",
     +0.3),
    ("Jungle pathing top→bot + strong side bot",
     lambda t: t["strong_side"] == "bot" and t["jungle_pathing"] == "top_to_bot",
     +0.3),
    ("Enabler jungle + Kill Pressure mid",
     lambda t: t["jungle_style"] == "enabler" and t["lanes"]["MID"]["lane_style"] == "kill_pressure",
     +0.4),
    ("Invader jungle + TP Safety top",
     lambda t: t["jungle_style"] == "invader" and t["lanes"]["TOP"]["tp_usage"] == "safety",
     -0.3),
]


def get_user_tactics() -> dict:
    if GAME_STATE.get("_mp_user_team_ids") and GAME_STATE.get("user_team") in GAME_STATE["teams"]:
        club = GAME_STATE["teams"][GAME_STATE["user_team"]]
        return club.setdefault("match_plan_settings", {
            **DEFAULT_TACTICS, "lanes": {k: dict(v) for k, v in DEFAULT_TACTICS["lanes"].items()}})
    if "tactics" not in GAME_STATE or not GAME_STATE["tactics"]:
        GAME_STATE["tactics"] = {
            **DEFAULT_TACTICS,
            "lanes": {k: {**v} for k, v in DEFAULT_TACTICS["lanes"].items()},
        }
    return GAME_STATE["tactics"]


def adapt_plan(plan, previous, index, picks, enemies):
    """AI only. React to the last completed game, current draft and actual starting five."""
    from draft_ai import CHAMP_TRAITS
    def count(rows, trait):
        return sum(trait in CHAMP_TRAITS.get(row.get("champion"), ("", 0, ()))[2] for row in rows)
    result = dict(plan)
    result["win_condition"] = ("side" if count(picks, "sp") and count(enemies, "tf") >= 2 else
                               "five" if count(picks, "tf") >= 3 else
                               "scale" if count(picks, "scl") >= 2 else "tempo")
    if result["win_condition"] == "five":
        result.update(dragon="contest", ahead="secure")
    if previous:
        own = previous.get(f"team{index+1}_stats") or []
        # Protect the lane that lost the most farm in the last game.
        deficits = {p["position"]: p.get("cs", 0) - q.get("cs", 0)
                    for p in own for q in previous.get(f"team{2-index}_stats") or []
                    if p["position"] == q["position"] and p["position"] in ("ADC", "MID", "TOP")}
        if deficits and min(deficits.values()) < -30:
            result["strong_side"] = {"TOP": "top", "MID": "mid", "ADC": "bot"}[min(deficits, key=deficits.get)]
    if count(picks, "sp") and count(enemies, "tf") >= 2:
        result.update(ahead="split", dragon="trade")
    if count(picks, "eg") > count(picks, "scl"):
        result.update(game_timing="early", jungle_style="ganker")
    elif count(picks, "scl") >= 2:
        result.update(game_timing="late", jungle_style="farmer")
    if count(enemies, "eng") >= 2:
        result["behind"] = "defend"
    if previous:
        opponents = previous.get(f"team{2-index}_stats") or []
        threats = [p for p in opponents if p["position"] in ("ADC", "TOP", "MID")]
        if threats:
            carry = max(threats, key=lambda p: p.get("kills", 0) - p.get("deaths", 0))
            if carry.get("kills", 0) - carry.get("deaths", 0) >= 3:
                result["strong_side"] = {"TOP": "top", "MID": "mid", "ADC": "bot"}[carry["position"]]
                result["jungle_style"] = "ganker"
    result["jungle_pathing"] = "bot_to_top" if result.get("strong_side") == "top" else "top_to_bot"
    return result


def match_plans(sides, squads=None, previous=None):
    plans = []
    for index, team in enumerate(sides):
        if team in (GAME_STATE.get("_mp_user_team_ids") or ()):
            plans.append({**DEFAULT_TACTICS, **(GAME_STATE["teams"][team].get("match_plan_settings") or {})})
            continue
        if team == GAME_STATE.get("user_team") and not GAME_STATE.get("_mp_user_team_ids"):
            plans.append({**DEFAULT_TACTICS, **(GAME_STATE.get("tactics") or {})})
            continue
        roster = GAME_STATE["teams"].get(team, {}).get("roster", ())
        starters = [GAME_STATE["players"][pid] for pid in roster if GAME_STATE["players"][pid].get("is_starter")]
        def skill(key):
            values = [(p.get("attribute_profile") or {}).get("attributes", {}).get(key, {}).get("value", 75)
                      for p in starters]
            return sum(values) / len(values) if values else 75
        lanes = {"ADC": "bot", "TOP": "top", "MID": "mid"}
        candidates = [p for p in starters if p["position"] in lanes]
        carry = max(candidates, key=lambda p: p.get("rating", 0), default={})
        plan = {"strong_side": lanes.get(carry.get("position"), "mid"),
                "dragon": "contest" if skill("vision") >= skill("aggression") else "balanced",
                "ahead": "accelerate" if skill("aggression") > skill("survival") else "secure",
                      "behind": "force" if skill("combat") > skill("vision") else "defend",
                      "game_timing": "early" if skill("lane") > skill("combat") else "late"}
        plans.append(adapt_plan(plan, previous, index, squads[index], squads[1-index]) if squads else plan)
    return plans


def draft_plans(sides, draft, version):
    plans = match_plans(sides)
    if not draft:
        return plans
    return [{**plan, "version": version,
             "picks": draft.get("picks" if side == GAME_STATE.get("user_team") else "enemy_picks") or []}
            for side, plan in zip(sides, plans)]


def evaluate_coherence(tactics: dict) -> dict:
    checks = []
    net = 0.0
    for desc, condition, delta in COHERENCE_RULES:
        try:
            passed = condition(tactics)
        except (KeyError, TypeError):
            continue
        if passed:
            checks.append({"description": desc, "delta": delta, "passed": True})
            net += delta
    return {"checks": checks, "net": round(net, 2)}


def calculate_tactics_modifier(tactics: dict) -> float:
    coherence = evaluate_coherence(tactics)
    raw = coherence["net"]
    return max(-3.0, min(3.0, raw * 1.5))
