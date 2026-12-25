"""Finance system: salaires hebdo, prize money et transferts, ledger."""
import uuid
from app_state import GAME_STATE
from season_rules import weeks
from transfer_market import annual_salary, requested_salary

# ── Prize money par classement (fin de split) ─────────────────────────────────
# Calibré sur la LEC réelle (~200K total prize pool par split)
PRIZE_MONEY = {
    1: 80_000,
    2: 50_000,
    3: 35_000,
    4: 25_000,
    5: 15_000,
    6: 10_000,
    7: 5_000,
    8: 3_000,
    9: 2_000,
    10: 1_000,
}

def _add_ledger(team: dict, kind: str, label: str, amount: int):
    """Append a transaction to the team's financial ledger (max 30 entries)."""
    ledger = team.setdefault("financial_ledger", [])
    ledger.append({
        "id": str(uuid.uuid4())[:8],
        "week": GAME_STATE.get("current_week", 0),
        "kind": kind,
        "label": label,
        "amount": amount,
    })
    if len(ledger) > 30:
        team["financial_ledger"] = ledger[-30:]


def init_team_finances(team: dict):
    """Initialise les champs financiers manquants sur une team (non-destructif)."""
    if "season_income" not in team:
        team["season_income"] = 0
    if "season_expenses" not in team:
        team["season_expenses"] = 0
    if "financial_ledger" not in team:
        team["financial_ledger"] = []
    team.pop("sponsor", None)


def allocate_yearly_budget(team, reference, season):
    """Game rule: fund five reference salaries, without topping up beyond opening cash."""
    if team.get("allocation_year") == season:
        return
    init_team_finances(team)
    room = max(0, reference["budget"] - team["budget"])
    grant = min(room, 5 * annual_salary(reference["rating"]))
    team.update(allocation_year=season, annual_allocation=grant)
    if grant:
        team["budget"] += grant
        team["season_income"] += grant
        _add_ledger(team, "income", f"Dotation de la direction · {season}", grant)


def record_transfer(team: dict, player_name: str, amount: int):
    if not amount:
        return
    init_team_finances(team)
    team["budget"] += amount
    key = "season_income" if amount > 0 else "season_expenses"
    team[key] += abs(amount)
    label = "Vente" if amount > 0 else "Recrutement"
    _add_ledger(team, "income" if amount > 0 else "expense", f"{label} · {player_name}", amount)


def record_training_expense(team: dict, label: str, amount: int):
    if amount:
        init_team_finances(team)
        team["budget"] -= amount
        team["season_expenses"] += amount
        _add_ledger(team, "expense", f"Entraînement · {label}", -amount)


def _weekly_wage_expense(team: dict) -> int:
    """Somme des salaires hebdomadaires de tous les joueurs de la team."""
    team_id = team["id"]
    total = 0
    for p in GAME_STATE.get("players", {}).values():
        if p.get("team_id") == team_id:
            total += p.get("salary", 0)
    return _wage_installment(total)


def _wage_installment(annual_salary: int, *, upcoming=False) -> int:
    # Allocate each split's share over its actual number of weeks.
    split = GAME_STATE.get("current_split") or 1
    count = weeks(GAME_STATE)
    week = GAME_STATE.get("current_week") or 1
    due = min(count, max(1, week if upcoming else week - 1))
    share = annual_salary * split // 2 - annual_salary * (split - 1) // 2
    return share * due // count - share * (due - 1) // count


def process_weekly_finances(team_id: str | None = None):
    """
    Appelé chaque fois qu'une semaine se termine.
    Sans identifiant, les mêmes charges s'appliquent à toute la ligue.
    """
    if team_id is None:
        for uid in GAME_STATE["teams"]:
            process_weekly_finances(uid)
        return
    team = GAME_STATE["teams"].get(team_id)
    if not team:
        return

    init_team_finances(team)

    # 1. Déduction des salaires
    wages = _weekly_wage_expense(team)
    if wages > 0:
        team["budget"] -= wages
        team["season_expenses"] = team.get("season_expenses", 0) + wages
        _add_ledger(team, "expense", "Salaires joueurs", -wages)

    _check_financial_health(team_id, team, wages)


def _check_financial_health(team_id: str, team: dict, weekly_wages: int):
    """Génère des alertes inbox si la trésorerie est critique."""
    if team_id != GAME_STATE.get("user_team"):
        return
    budget = team.get("budget", 0)

    try:
        from inbox import add_inbox_message
        week = GAME_STATE.get("current_week", 0)

        if budget < 0:
            add_inbox_message(
                "board",
                "Président",
                "URGENT — Club en déficit",
                f"La trésorerie est négative ({budget:,} €). "
                f"Des mesures immédiates sont nécessaires (ventes de joueurs, renégociation de contrats).",
                week,
            )
        elif weekly_wages > 0:
            runway = budget // weekly_wages
            if runway < 4:
                add_inbox_message(
                    "board",
                    "Directeur Financier",
                    f"Trésorerie faible — {runway} semaine(s) de charges",
                    f"Au rythme actuel ({weekly_wages:,} €/semaine de salaires), "
                    f"la trésorerie ({budget:,} €) ne tient que {runway} semaine(s). "
                    f"Envisagez des ventes ou des renégociations.",
                    week,
                )
    except Exception:
        pass


def award_prize_money(team_id: str, rank: int):
    """Attribue le prize money de fin de split selon le classement."""
    team = GAME_STATE["teams"].get(team_id)
    if not team:
        return
    init_team_finances(team)
    amount = PRIZE_MONEY.get(rank, 0)
    if amount <= 0:
        return
    team["budget"] += amount
    team["season_income"] = team.get("season_income", 0) + amount
    _add_ledger(team, "prize", f"Prize money — #{rank}", amount)

    if team_id == GAME_STATE.get("user_team"):
        try:
            from inbox import add_inbox_message
            add_inbox_message(
                "board",
                "Directeur Financier",
                f"Prize money — {amount:,} € crédités",
                f"Félicitations pour votre #{rank} place ! "
                f"Le prize money de {amount:,} € a été versé sur le compte de l'organisation.",
                GAME_STATE.get("current_week", 0),
            )
        except Exception:
            pass


def get_finances_summary(team_id: str) -> dict:
    """Retourne un résumé complet des finances pour le dashboard."""
    team = GAME_STATE["teams"].get(team_id, {})
    init_team_finances(team)

    players = [
        p for p in GAME_STATE.get("players", {}).values()
        if p.get("team_id") == team_id
    ]
    roster_wages = [
        {
            "id": p["id"],
            "name": p.get("name", "?"),
            "position": p.get("position", "?"),
            "salary": p.get("salary", 0),
            "weekly": _wage_installment(p.get("salary", 0), upcoming=True),
            "contract_years": p.get("contract_years", 1),
            "renewal_salary": requested_salary(p, team, starter=p.get("is_starter", True))
            if p.get("contract_years", 1) <= 1 else None,
        }
        for p in players
    ]
    roster_wages.sort(key=lambda x: -x["salary"])

    total_annual_wages = sum(p.get("salary", 0) for p in players)
    weekly_wages = _wage_installment(total_annual_wages, upcoming=True)

    weekly_net = -weekly_wages

    budget = team.get("budget", 0)
    runway_weeks = max(0, budget // weekly_wages) if weekly_wages else None

    return {
        "budget": budget,
        "annual_allocation": team.get("annual_allocation", 0),
        "season_income": team.get("season_income", 0),
        "season_expenses": team.get("season_expenses", 0),
        "season_net": team.get("season_income", 0) - team.get("season_expenses", 0),
        "total_annual_wages": total_annual_wages,
        "weekly_wages": weekly_wages,
        "weekly_net": weekly_net,
        "runway_weeks": runway_weeks,
        "roster_wages": roster_wages,
        "financial_ledger": list(reversed(team.get("financial_ledger", []))),
    }
