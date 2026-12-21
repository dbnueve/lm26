"""Manager conversations are scoped to one club, one split and its next match."""
from fastapi import HTTPException

from app_state import GAME_STATE
from inbox import add_inbox_message

OPTIONS = {
    "bench": {
        "start": "Promettre une place au prochain match",
        "honest": "Maintenir la concurrence au poste · moral −2",
    },
    "losses": {
        "rest": "Accorder une pause · fatigue −8, moral +2",
        "review": "Analyser la série ensemble · fatigue +4, travail en duo",
    },
}


def active(team):
    return [m for m in GAME_STATE.get("inbox", []) if m.get("recipient") == team["id"]
            and m.get("conversation") and not m.get("outcome")
            and m["season"] == GAME_STATE["season"] and m["split"] == GAME_STATE["current_split"]]


def invite(team, player=None):
    if GAME_STATE.get("phase") != "regular" or not any(
            not m.get("played") and team["id"] in (m["team1"], m["team2"])
            for m in GAME_STATE.get("schedule", [])):
        return
    kind = "bench" if player else "losses"
    pid = player["id"] if player else None
    if any(m.get("subject_player") == pid for m in active(team)):
        return
    msg = add_inbox_message("board", player["name"] if player else "Vestiaire",
                            "Temps de jeu" if player else "Deux défaites de suite",
                            "Je devais être titulaire. Puis-je compter sur le prochain match ?" if player else
                            "Le groupe hésite entre récupérer et revoir les deux défaites. Quelle priorité donner ?",
                            recipient=team["id"])
    msg.update(conversation=kind, subject_player=pid, choices=OPTIONS[kind])


def respond(team, msg, choice):
    if not msg or msg.get("recipient") != team["id"] or not msg.get("conversation"):
        raise HTTPException(404, "Discussion introuvable.")
    if (msg.get("choice") or msg.get("outcome") or GAME_STATE.get("phase") != "regular"
            or msg["season"] != GAME_STATE["season"] or msg["split"] != GAME_STATE["current_split"]):
        raise HTTPException(409, "Cette discussion est close.")
    if choice not in OPTIONS[msg["conversation"]]:
        raise HTTPException(422, "Décision invalide.")
    players = GAME_STATE["players"]
    if msg["conversation"] == "bench":
        p = players.get(msg["subject_player"])
        if not p or p.get("team_id") != team["id"] or p.get("development_loan"):
            raise HTTPException(409, "Joueur indisponible.")
        if choice == "honest":
            p["moral"] = max(0, p.get("moral", 75) - 2)
            msg["outcome"] = "La place reste ouverte. Moral −2."
        elif any(m.get("choice") == "start" and players.get(m["subject_player"], {}).get("position") == p["position"]
                 for m in active(team)):
            raise HTTPException(409, "Une place est déjà promise à ce poste.")
    else:
        lineup = {}
        for pid in team["roster"]:
            p = players[pid]
            if p.get("is_starter") and not p.get("development_loan"):
                lineup[p["position"]] = pid
                p["fatigue"] = min(100, max(0, p.get("fatigue", 0) + (-8 if choice == "rest" else 4)))
                if choice == "rest":
                    p["moral"] = min(100, p.get("moral", 75) + 2)
        if choice == "review":
            from career_development import practice_together
            practice_together(team, lineup)
            practice_together(team, lineup)
        msg["outcome"] = OPTIONS["losses"][choice]
    msg.update(choice=choice, read=True)
    return msg


def after_game(team, rows, won):
    if GAME_STATE.get("phase") != "regular":
        return
    played = {r.get("player_id") for r in rows}
    for msg in active(team):
        if msg.get("choice") != "start":
            msg["outcome"] = "Discussion expirée au match suivant."
            continue
        pid = msg["subject_player"]
        player = GAME_STATE["players"].get(pid)
        if not player or player.get("team_id") != team["id"]:
            msg["outcome"] = "Le joueur a quitté le club."
            continue
        kept = pid in played
        player["moral"] = max(0, min(100, player.get("moral", 75) + (6 if kept else -9)))
        msg["outcome"] = "Promesse tenue · moral +6" if kept else "Promesse rompue · moral −9"
        add_inbox_message("board", player["name"], "Bilan de notre entretien", msg["outcome"], recipient=team["id"])
    team["consecutive_losses"] = 0 if won else team.get("consecutive_losses", 0) + 1
    if team["consecutive_losses"] == 2:
        invite(team)
