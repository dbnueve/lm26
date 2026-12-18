"""Rebuild the compact Summoner's Rift shop history from Riot Data Dragon."""
import json
from pathlib import Path
from urllib.request import urlopen

from champion_season import RELEASES


def load(version):
    url = f"https://ddragon.leagueoflegends.com/cdn/{version}/data/en_US/item.json"
    with urlopen(url, timeout=30) as response:
        payload = json.load(response)
    if payload.get("version") != version:
        raise ValueError(f"Unexpected catalogue for {version}")
    return {key: {"name": item["name"], "cost": item["gold"]["total"],
                  "icon": item["image"]["full"], "recipe": item.get("from", []),
                  "purchasable": item["gold"]["purchasable"] and not item.get("requiredChampion")}
            for key, item in payload["data"].items() if item.get("maps", {}).get("11")}


if __name__ == "__main__":
    changes, previous = {}, {}
    for number in range(1, len(RELEASES) + 1):
        version = f"16.{number}.1"
        current = load(version)
        if not current:
            raise ValueError(version)
        changes[version] = {k: current.get(k) for k in sorted(previous.keys() | current.keys())
                            if current.get(k) != previous.get(k)}
        previous = current
        print(version, len(current), flush=True)
    Path(__file__).with_name("riot_item_changes.json").write_text(
        json.dumps(changes, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
