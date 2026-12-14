from matchup_stats import matchup_stats, professional_lanes


def test_matchups_link_two_players_from_the_same_professional_game():
    observed = next(lane for lane in reversed(professional_lanes())
                    if lane["role"] == "MID" and lane["league"] == "LEC"
                    and lane["blue"]["gold15"] is not None and lane["blue"]["player"] and lane["red"]["player"])
    blue, red = observed["blue"], observed["red"]
    filters = ({}, "pro", "MID", "LEC", observed["patch"])
    result = matchup_stats(*filters, blue["champion"], red["champion"], 1)
    inverse = matchup_stats(*filters, red["champion"], blue["champion"], 1)
    assert result["summary"]["games"] == inverse["summary"]["games"]
    assert result["summary"]["wins"] + inverse["summary"]["wins"] == result["summary"]["games"]
    assert result["summary"]["gold15"]["value"] == -inverse["summary"]["gold15"]["value"]
    example = next(game for game in result["games"] if game["id"] == observed["id"])
    assert example["own"]["player"] == blue["player"]
    assert example["opponent"]["player"] == red["player"]


def test_saved_matchup_preserves_missing_lane_data_and_participant_names():
    state = {
        "league": "LEC",
        "teams": {"one": {"name": "Blue"}, "two": {"name": "Red"}},
        "schedule": [{
            "id": "m1", "played": True, "team1": "one", "team2": "two", "winner": "two",
            "match_details": {"patch": "16.01",
                              "team1_stats": [{"position": "MID", "champion": "Ahri", "player_name": "A", "gold": 10000}],
                              "team2_stats": [{"position": "MID", "champion": "Azir", "player_name": "B", "gold": 9000}]},
        }],
    }
    data = matchup_stats(state, "save", "MID", None, None, "Ahri", "Azir", 1)
    assert data["summary"]["wins"] == 0
    assert data["summary"]["gold_diff"] == {"value": 1000, "games": 1}
    assert data["summary"]["gold15"] == {"value": None, "games": 0}
    assert {player["name"] for player in data["players"]} == {"A", "B"}


def test_matchup_route_exposes_champions_and_rejects_an_invalid_position(client):
    response = client.get("/api/stats/matchups", params={"source": "pro", "role": "MID", "league": "LEC"})
    assert response.status_code == 200
    data = response.json()
    assert "Ahri" in data["champions"] and data["patches"]
    assert client.get("/api/stats/matchups", params={"role": "INVALID"}).status_code == 422
