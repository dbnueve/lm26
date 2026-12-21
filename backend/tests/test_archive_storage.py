import json

from persistence import packed_save, read_save


def test_archived_match_round_trip(tmp_path):
    player = {"player_id": "p", "champion": "Gnar", "performance": 7, "gold15": None}
    game = {"initialized": True, "teams": {"a": {}}, "players": {}, "schedule": [],
            "history": [{"analysis_lanes": [{"id": i, "blue": player, "red": player} for i in range(50)]}]}
    path = tmp_path / "archive.json"
    payload = json.dumps(packed_save(game))
    assert len(payload) < len(json.dumps(game)) * .65
    path.write_text(payload, encoding="utf-8")
    assert read_save(path)["history"] == game["history"]
