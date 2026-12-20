"""Modelled yearly wages and negotiation terms for the LM26 economy."""


def _rounded(amount: float, step: int = 1000) -> int:
    return max(step, round(amount / step) * step)


def annual_salary(rating: int, age: int | None = None, *, academy: bool = False) -> int:
    skill = max(0, min(1, (rating - 55) / 44))
    base, premium = (18_000, 82_000) if academy else (40_000, 310_000)
    experience = 0.9 if age is not None and age <= 20 else 1.0
    return _rounded((base + premium * skill ** 2) * experience)


def market_value(rating: int, age: int | None = None, potential: int | None = None, *, academy=False) -> int:
    skill = max(0, min(1, (rating - 55) / 44))
    base, premium = (15_000, 260_000) if academy else (45_000, 940_000)
    upside = max(0, (potential or rating) - rating) * 2_500 if age is not None and age <= 23 else 0
    age_factor = 0.85 if age is not None and age >= 29 else 1.0
    return _rounded((base + premium * skill ** 2 + upside) * age_factor, 5000)


def asking_fee(player: dict, has_replacement: bool) -> int:
    years = player.get("contract_years", 1)
    if years <= 0:
        return 0
    contract_factor = 0.7 if years == 1 else 1.0 if years == 2 else 1.15
    role_factor = (1.10 if has_replacement else 1.35) if player.get("is_starter", True) else 0.80
    return _rounded(market_value(player.get("rating", 75), player.get("age"), player.get("potential"))
                    * contract_factor * role_factor, 5000)


def requested_salary(player: dict, buyer: dict, *, starter: bool, academy: bool = False) -> int:
    annual = annual_salary(player.get("rating", 75), player.get("age"), academy=academy)
    current = player.get("salary", 0) if player.get("contract_years", 1) > 0 else 0
    baseline = max(annual, current)
    prestige = buyer.get("prestige", 75)
    premium = min(0.20, max(0.0, (85 - prestige) * 0.006)) + (0 if starter else 0.12)
    return max(current, _rounded(baseline * (1 + premium)))


def term_salary(player, buyer, starter, years):
    base = requested_salary(player, buyer, starter=starter)
    age = player.get("age") or 25
    # Short commitments suit prospects, older players value security.
    premium = .08 if (age <= 22 and years >= 3) or (age >= 27 and years == 1) else 0
    return _rounded(base * (1 + premium))


def academy_fee(player: dict, league: str) -> int:
    return market_value(player.get("rating", 70), player.get("age"), player.get("potential"), academy=True) * (
        1 if player.get("scouting_for", league) == league else 2
    )


def committed_cost(fee: int, annual_wage: int, years: int) -> int:
    return fee + annual_wage * years


def offer_cash_required(fee: int, annual_payroll: int) -> int:
    return fee + (annual_payroll + 1) // 2


def recruitment_interest(player: dict, incumbent: dict | None, has_reserve: bool, *, listed: bool,
                         starter_committed: bool = False) -> tuple[int, str] | None:
    if incumbent is None:
        return 12, "starter"
    if has_reserve:
        return None
    gain = player.get("rating", 0) - incumbent.get("rating", 0)
    if not starter_committed and gain >= (2 if listed else 4):
        return gain, "starter"
    upside = player.get("potential", 0) - incumbent.get("rating", 0)
    if ((incumbent.get("age") or 0) >= 27 or incumbent.get("contract_years") == 1) and (
            (player.get("age") or 30) <= 22 and upside >= 3 and gain >= -8):
        return 2 + upside // 2, "reserve"
    if listed and (gain >= -5 or upside >= 5):
        return max(1, gain + 6, upside // 2), "reserve"
    return None
