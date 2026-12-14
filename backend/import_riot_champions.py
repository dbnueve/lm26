"""Rebuild LM26's 2026 champion snapshots from pinned Data Dragon versions."""

import argparse
import json
from pathlib import Path
from urllib.request import urlopen

from champion_season import RELEASES

SOURCE = "https://ddragon.leagueoflegends.com/cdn/{version}/data/en_US/champion.json"
DEFAULT_OUTPUT = Path(__file__).with_name("riot_champions_2026.json")


def build():
    previous = {}
    patches = {}
    for minor in range(1, len(RELEASES) + 1):
        version = f"16.{minor}.1"
        with urlopen(SOURCE.format(version=version), timeout=20) as response:
            data = json.load(response)["data"]
        # Some patches include League Classic variants with the same display
        # names and different IDs. LM26 drafts use the Summoner's Rift entries.
        champions = [entry for entry in data.values() if not entry["id"].startswith("Jade_")]
        current = {
            entry["name"]: {key: entry[key] for key in ("id", "key", "tags", "stats")}
            for entry in champions
        }
        if not current or len(current) != len(champions):
            raise ValueError(f"Catalogue Riot incomplet pour {version}")
        patches[version] = {
            "updated": {name: entry for name, entry in current.items() if previous.get(name) != entry},
            "removed": sorted(previous.keys() - current.keys()),
        }
        previous = current
    return {"source": SOURCE, "patches": patches}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    data = build()
    temporary = args.output.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(args.output)
