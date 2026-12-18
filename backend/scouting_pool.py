"""Identity and provenance rules for the academy scouting catalogue."""

from csv_erl_data import SCOUTING_PLAYERS
from scouting_nationalities import published_nationality


def identity(player: dict) -> tuple[str, str]:
    name = player["name"].strip().casefold()
    if "scouting_identity_country" in player:
        return name, player["scouting_identity_country"]
    code, _, source = published_nationality(player)
    return name, code if source else (player.get("nationality") or "").strip().upper()


def _catalogue_key(player: dict) -> tuple:
    return (identity(player), player.get("league"),
            (player.get("current_team") or player.get("team") or "").strip().casefold())


_CATALOGUE = {_catalogue_key(player): player for player in SCOUTING_PLAYERS}


def catalogue_rating(player):
    entry = _CATALOGUE.get(_catalogue_key(player))
    return entry.get("rating") if entry else None


def evidence(player: dict) -> dict:
    if player.get("is_newgen"):
        return {"source": "generated"}
    league = player.get("league")
    entry = _CATALOGUE.get(_catalogue_key(player))
    if entry is None:
        return {"source": "unknown"}
    profile = player.get("attribute_profile")
    if profile:
        return {"source": "catalogue", "league": league, "as_of": profile["as_of"], "games": profile["games"]}
    return {"source": "catalogue", "league": league,
            "season": player.get("scouting_rating_season", 2025 if league == "DCup" else 2026),
            "games": player.get("scouting_rating_games", entry.get("csv_games"))}


def public_nationality(player: dict) -> dict:
    code, countries, source = published_nationality(player)
    return {"nationality": code, "nationalities": list(countries), "nationality_source": source}


def signed_nationality(player: dict) -> dict:
    return {"scouting_identity_country": identity(player)[1], **public_nationality(player),
            "age_estimated": evidence(player)["source"] == "catalogue" and player.get("age") is not None}


def available_prospects(pool, roster, followed=()) -> list:
    """Keep one record per identity and exclude signed players."""
    signed = {identity(player) for player in roster if player.get("team_id")}
    followed = set(followed)
    chosen = {}
    priorities = {}
    for prospect in pool:
        key = identity(prospect)
        if key in signed:
            continue
        source = evidence(prospect)
        priority = (prospect["id"] in followed, source.get("season", 0), source.get("games") or 0)
        if key not in chosen or priority > priorities[key]:
            chosen[key] = prospect
            priorities[key] = priority
    return list(chosen.values())
