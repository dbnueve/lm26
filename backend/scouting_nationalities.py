"""Published country information, matched by player and observed club."""

import json
from pathlib import Path

GALIONS = "https://liquipedia.net/leagueoflegends/Galions"
WITCHCRAFT = "https://liquipedia.net/leagueoflegends/Witchcraft"
BWIPO = ("BE", ("BE", "BR"), "https://liquipedia.net/leagueoflegends/Bwipo")

VERIFIED = {
    ("thayger", "galions"): ("ES", ("ES",), "https://liquipedia.net/leagueoflegends/Thayger"),
    ("carlsen", "galions"): ("DK", ("DK",), GALIONS),
    ("harpoon", "galions"): ("PL", ("PL",), GALIONS),
    ("zoelys", "galions"): ("FR", ("FR",), GALIONS),
    ("bwipo", "estral esports"): BWIPO,
    ("bwipo", "forsaken"): BWIPO,
    ("bwipo", "witchcraft"): BWIPO,
    ("velja", "witchcraft"): ("RS", ("RS",), WITCHCRAFT),
    ("nemesis", "witchcraft"): ("SI", ("SI",), "https://liquipedia.net/leagueoflegends/Nemesis"),
    ("rekkles", "witchcraft"): ("SE", ("SE",), "https://liquipedia.net/leagueoflegends/Rekkles"),
}

_OLMANAGER_BASE = "https://github.com/OpenLeagueManager/olmanager-data/blob/main/players/"
_OLMANAGER_FILE = Path(__file__).with_name("scouting_nationalities_olmanager.json")
OLMANAGER = {
    (name.casefold(), club.casefold()): (code, (code,), _OLMANAGER_BASE + filename)
    for name, club, code, filename in json.loads(_OLMANAGER_FILE.read_text(encoding="utf-8"))
}
_WIKIS_FILE = Path(__file__).with_name("scouting_nationalities_wikis.json")
WIKI_NATIONALITIES = {
    (name.casefold(), club.casefold()): (codes[0], tuple(codes), source)
    for name, club, codes, source in json.loads(_WIKIS_FILE.read_text(encoding="utf-8"))["entries"]
}


def published_nationality(player: dict) -> tuple:
    if player.get("is_newgen"):
        code = player.get("nationality")
        return code, (code,) if code else (), None
    name = player["name"].strip().casefold()
    club = (player.get("current_team") or player.get("team") or "").strip().casefold()
    key = name, club
    return VERIFIED.get(key) or OLMANAGER.get(key) or WIKI_NATIONALITIES.get(key) or (None, (), None)
