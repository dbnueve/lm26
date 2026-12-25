from app_state import GAME_STATE
import match_preparation
import player_attributes


def test_preview_is_delivered_before_draft_and_persists(fresh_game):
    client = fresh_game
    messages = client.get("/api/inbox").json()["messages"]
    report, = [message for message in messages if message["type"] == "match_preview"]
    assert report["recipient"] == "g2"
    assert report["training_week"] == 1
    assert "Duels par poste" in report["body"]
    draft = client.post("/api/draft/start", json={"match_id": report["match_id"]})
    assert draft.status_code == 200
    assert draft.json()["match_plan"] == report["match_plan"]
    reports = draft.json()["reports"]
    assert len(reports["own"]["players"]) == len(reports["enemy"]["players"]) == 5
    assert reports["enemy"]["team"] != reports["own"]["team"]
    assert [m["id"] for m in client.get("/api/inbox").json()["messages"] if m["type"] == "match_preview"] == [report["id"]]
    assert client.post("/api/saves/1/load").status_code == 200
    assert [m["id"] for m in client.get("/api/inbox").json()["messages"] if m["type"] == "match_preview"] == [report["id"]]
    match = next(m for m in GAME_STATE["schedule"] if m["id"] == report["match_id"])
    assert not match["played"]


def test_preview_can_add_champion_to_weekly_scrim(fresh_game):
    client = fresh_game
    report = next(msg for msg in GAME_STATE["inbox"] if msg["type"] == "match_preview")
    # Use a valid known recommendation independently of the CSV snapshot.
    report["match_plan"]["training"] = [{"role": "MID", "champion": "Ahri"}]
    url = f"/api/inbox/{report['id']}/training"
    for _ in range(2):
        response = client.post(url, params={"role": "MID"})
        assert response.status_code == 200
        assert response.json()["champion"] == "Ahri"
    program = client.get("/api/training/program").json()
    assert sum(slot["picks"].get("MID") == "Ahri" for slot in program["sessions"]) == 1
    def preview():
        return next(m for m in client.get("/api/inbox").json()["messages"] if m["id"] == report["id"])

    assert preview()["scheduled"] == {"MID": response.json()["slot"]}
    assert preview()["preview"]["own"]["players"]
    GAME_STATE["current_week"] = report["training_week"] + 1
    assert not preview()["training_open"]
    assert client.post(url, params={"role": "MID"}).status_code == 409


def test_profile_baselines_never_receive_same_day_or_future_rows(monkeypatch):
    player_attributes.rating_snapshot.cache_clear()
    anchor = ("test", "club", "MID")
    rows = [(day, "LEC", "16.01", "Ahri", anchor, "id", {})
            for day in ("2025-01-01", "2026-03-01", "2026-03-02", "2026-03-03")]
    monkeypatch.setattr(player_attributes, "observations", lambda: rows)
    monkeypatch.setattr(player_attributes, "_profiles", lambda observed, *_: list(observed))
    assert player_attributes.rating_snapshot("2026-03-02") == [rows[1][1:]]
    player_attributes.rating_snapshot.cache_clear()


def test_match_report_excludes_same_day_and_future_professional_results(monkeypatch):
    def row(team, day, champion):
        return {"team": team, "day": day, "patch": (16, 1), "picks": {"MID": (team, champion)},
                "won": team == "Club", "bans": [champion], "objectives": {}, "length": "1800"}

    games = [(i, row("Club", day, champion), row("Rival", day, champion)) for i, (day, champion) in enumerate(
        (("2026-01-17", "Ahri"), ("2026-01-18", "Karma"), ("2026-01-19", "Lulu")))]
    monkeypatch.setattr(match_preparation, "professional_games", lambda year=2026: games if year == 2026 else ())
    state = {"teams": {"a": {"name": "Club"}, "b": {"name": "Rival"}}, "season": 2026}
    report = match_preparation.create_report(state, {"team1": "a", "team2": "b", "week": 1}, None, "a")
    assert report["bans"] == ["Ahri"]
    assert report["training"] == [{"role": "MID", "champion": "Ahri"}]
    assert "Karma" not in report["body"] and "Lulu" not in report["body"]
    assert report["reports"]["own"]["games"] == 1
    assert "Karma" not in str(report["reports"]) and "Lulu" not in str(report["reports"])


def test_draft_report_separates_starter_from_role():
    games = [({"picks": {"MID": (name, champ)}, "won": won}, {}) for name, champ, won in
             [("Former", "Ahri", True), ("Current", "Azir", False), ("Current", "Azir", True)]]

    def mid(name):
        report = match_preparation.draft_report("Club", {"MID": name}, games)
        return next(row for row in report["players"] if row["role"] == "MID")

    assert mid("current")["champions"] == [{"name": "Azir", "games": 2, "wins": 1}]
    assert mid("New")["scope"] == "role"
    assert mid("New")["games"] == 3


def test_champion_profile_and_player_attributes(fresh_game):
    client = fresh_game
    profile = client.get("/api/stats/champions/Ahri", params={"source": "pro"})
    assert profile.status_code == 200
    assert profile.json()["bans"] >= 0
    player = next(player for player in GAME_STATE["players"].values() if player["name"] == "Caps")
    attributes = client.get(f"/api/players/{player['id']}/attributes")
    assert attributes.status_code == 200
    rating = attributes.json()
    assert rating["games"] >= 5
    assert all(1 <= attr["value"] <= 100 for attr in rating["attributes"].values())
    assert player["rating"] == rating["rating"]
    assert rating["as_of"] == player_attributes.BASELINE_2026
    assert rating["rating"] == rating["rating_raw"] + rating["opponent_adjustment"]
    assert rating["opponent_games"] > 0


def test_opponent_strength_only_uses_results_from_earlier_days():
    fixtures = [("2026-01-10", "a", "LEC", "strong", "rival", 1),
                ("2026-01-10", "b", "LEC", "other", "strong", 1),
                ("2026-01-11", "c", "LEC", "other", "rival", 0),
                ("2026-01-12", "d", "LEC", "other", "rival", 1)]
    values = player_attributes.opponent_strength(fixtures)
    assert values["a"] == values["b"] == {"blue": 0, "red": 0}
    assert values["c"]["blue"] == -12
    assert values["c"] == player_attributes.opponent_strength(fixtures[:3])["c"]


def test_opponent_strength_adjusts_global_rating_without_changing_attributes():
    rows = []
    for player, elo in (("hard", 200), ("easy", -200)):
        for i in range(10):
            rows.append(("LEC", "16.01", "Ahri", (player, player, "MID"), player,
                         {"damage": i, "cs": i, "gold15": i, "_opponent_elo": elo}))
    result = player_attributes._profiles(rows, "test", None)
    hard, easy = (result[(name, name, "MID")] for name in ("hard", "easy"))
    assert hard["attributes"] == easy["attributes"]
    assert hard["rating_raw"] == easy["rating_raw"]
    assert hard["rating"] > easy["rating"]


def test_career_rating_uses_competitive_reference_and_sample_size():
    short = {"rating_raw": 86, "opponent_adjustment": 4, "games": 5}
    long = {**short, "games": 100}
    early = player_attributes.career_profile(short, 77)
    established = player_attributes.career_profile(long, 77)
    assert 77 < early["rating"] < established["rating"]
    assert established["rating"] == established["rating_raw"] + established["opponent_adjustment"]
    assert player_attributes.career_profile(short, 90)["rating"] > established["rating"]
