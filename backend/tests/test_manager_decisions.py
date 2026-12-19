import champion_season as champions
import player_attributes as attributes
import random

from app_state import GAME_STATE
from career_development import coordination, practice_together, prospect_range, develop, honours
from draft_ai import series_pick_score
from match_items import catalogue_for, adapt_targets
from simulation import resolve_late_game


def test_lane_evidence_is_dated_and_reversible(monkeypatch):
    import matchup_stats
    from draft_ai import lane_evidence, _lane_history
    lane = dict(role="MID", patch="16.01", date="2026-01-21",
                blue=dict(champion="Ahri", gold15=200), red=dict(champion="Azir"))
    rows = [lane] * 5 + [dict(lane, date="2026-01-22"), dict(lane, patch="16.03")]
    monkeypatch.setattr(matchup_stats, "professional_lanes", lambda: rows)
    context = {"patch": "16.02", "patch_date": "2026-01-22"}
    _lane_history.cache_clear()
    try:
        enemies = [{"position": "MID", "champion": "Azir"}]
        score, reason = lane_evidence(context, "MID", "Ahri", enemies)
        assert score == .5 and "5 parties" in reason
        assert lane_evidence(context, "TOP", "Ahri", enemies) == (0, None)
        assert lane_evidence(context, "MID", "Azir", [dict(enemies[0], champion="Ahri")])[0] == -score
        assert lane_evidence(dict(context, patch_date=lane["date"]), "MID", "Ahri", enemies) == (0, None)
    finally:
        _lane_history.cache_clear()


def test_missing_checkpoints_are_not_zeroes():
    fields = dict(killsat15=2, assistsat15=3, opp_killsat15=1, opp_assistsat15=2, deaths=2, teamdeaths=10)
    row = tuple(fields.get(k) for k in attributes.FIELDS)
    measured = attributes.metrics(row, row)
    assert measured["ka15"] == 2 and measured["death_share"] == -.2
    assert measured["gold10"] is None
    assert attributes.metrics((None,) * len(row), row)["ka15"] is None


def test_mastery_does_not_read_calendar_future_or_other_roles():
    player = {"position": "MID", "champion_pool_year": 2027,
              "champion_pool_year_stats": {"Ahri": {"games": 50}},
              "scrim_champion_games": {"TOP": {"Ahri": 8}}}
    assert champions.mastery_table(player) == {}
    player["simulated_champion_season"] = {"year": 2027, "games_by_position": {"MID": {"Ahri": 6}}}
    initial = champions.mastery_table(player)["Ahri"]
    player["scrim_champion_games"]["MID"] = {"Ahri": 2}
    assert initial < champions.mastery_table(player)["Ahri"] <= 100
    player["champion_pool_year"] = 2028
    assert champions.mastery_table(player)["Ahri"] == 58


def test_catalogues_isolated_and_recipes_resolvable():
    for i in range(1, 25):
        shop = catalogue_for(f"16.{i}.1")["items"]
        assert "3865" in shop
        assert all(set(item["recipe"]) <= shop.keys() for item in shop.values())
    assert catalogue_for("16.1.1")["items"] != catalogue_for("16.24.1")["items"]
    items = catalogue_for("16.7.1")["items"]
    keys = ["3089", "3157", "3135"]
    enemies = [{"champion": "Sion"}, {"champion": "Shen"}]
    assert adapt_targets(keys, items, enemies) == ["3089", "3135", "3157"]


def test_late_decisions_do_not_reserve_the_win_for_the_first_attacker():
    plans = ({"ahead": "accelerate"}, {"behind": "force"})
    games = [resolve_late_game((80, 80), 1, 2500, 27, plans, random.Random(i)) for i in range(80)]
    assert any(log[0]["team"] != winner for winner, _, log in games)
    for winner, end, log in games:
        assert log[-1]["team"] == winner and end > log[-1]["minute"]
        assert log[0]["calls"] == ["accelerate", "force"]
        assert all(b["minute"] > a["minute"] for a, b in zip(log, log[1:]))


def test_fight_projection_compares_matching_roles_only():
    plans = ({"picks": [{"position": "MID", "champion": "Ahri"}]},
             {"picks": [{"position": "ADC", "champion": "Jinx"}]})
    _, _, log = resolve_late_game((80, 80), 1, 2000, 27, plans, random.Random(3))
    assert log[0]["compared_roles"] == []
    assert log[0]["projected_cores"] == [None, None]


def test_series_and_duo_identity():
    p = {"champion_pool": ["Ahri", "Azir"], "scrim_champion_games": {"MID": {"Ahri": 4}}}
    bo = {"best_of": 5, "game_number": 1}
    first, reserve = series_pick_score(p, "MID", "Ahri", bo, set())
    assert reserve
    assert first < series_pick_score(p, "MID", "Ahri", bo, {"Azir"})[0]
    assert first < series_pick_score(p, "MID", "Ahri", {**bo, "game_number": 5}, set())[0]
    club = {}
    lineup = {"JUNGLE": "a", "MID": "b"}
    practice_together(club, lineup, "mid")
    assert coordination(club, lineup) > coordination(club, {**lineup, "MID": "c"})


def test_progression_and_uncertainty():
    player = {"rating": 76, "potential": 85, "age": 20, "avg_perf": 7, "perf_history": [7] * 8}
    assert prospect_range(player, 0) == [77, 93]
    assert prospect_range(player, 3) == [83, 87]
    develop(player)
    assert player["potential"] == 86


def test_opening_tactics_does_not_change_match_plan(fresh_game):
    from tactics import match_plans
    before = match_plans(("g2",))[0]
    assert fresh_game.get("/api/tactics").status_code == 200
    assert before == match_plans(("g2",))[0]


def test_match_plan_and_scout_observation_persist(fresh_game):
    client = fresh_game
    assert client.post("/api/tactics", json={"ahead": "other"}).status_code == 422
    assert client.post("/api/tactics", json={"behind": "force"}).status_code == 200
    pid = client.get("/api/scouting/all?summary=true").json()[0]["id"]
    assert client.post("/api/scouting/reports/" + pid).status_code == 200
    for week in range(1, 4):
        # /week/simulate deliberately skips every human manager's games.
        for fixture in GAME_STATE["schedule"]:
            if fixture["week"] == week and "g2" in (fixture["team1"], fixture["team2"]):
                result = client.post("/api/match/simulate", json={"match_id": fixture["id"]})
                assert result.status_code == 200, result.text
        assert GAME_STATE["current_week"] == week + 1
        assert GAME_STATE["teams"]["g2"]["observations"][pid] == week
    assert client.post("/api/saves/1/load").status_code == 200
    assert client.get("/api/tactics").json()["tactics"]["behind"] == "force"
    assert GAME_STATE["teams"]["g2"]["observations"][pid] == 3
    assert client.get("/api/career/elo-history").json()["target_rank"] in (2, 4, 6)
    assert honours(GAME_STATE, "g2")["champions"] == []


def test_fearless_scrim_does_not_repeat_champions(fresh_game):
    session = {"activity": "scrims", "fearless": True, "picks": {"MID": "Ahri"}}
    program = {"season": 2026, "split": 1, "week": 1,
               "sessions": [session, {"activity": "off"}, {"activity": "off"}]}
    result = fresh_game.put("/api/training/program", json=program)
    assert result.status_code == 200, result.text
    fixture = next(m for m in GAME_STATE["schedule"] if "g2" in (m["team1"], m["team2"]))
    result = fresh_game.post("/api/match/simulate", json={"match_id": fixture["id"]})
    assert result.status_code == 200, result.text
    report = fresh_game.get("/api/training/program?week=1").json()["reports"][0]
    assert max(report["series_score"]) == 3
    games = report["series"]
    assert 3 <= len(games) <= 5 and "Ahri" in games[0]["champions"]
    played = [champ for game in games for champ in game["champions"]]
    assert all(played) and len(played) == len(set(played)) == 10 * len(games)
    team = GAME_STATE["teams"]["g2"]
    for pid in team["roster"]:
        player = GAME_STATE["players"][pid]
        if player["is_starter"]:
            practice = player["scrim_champion_games"][player["position"]]
            assert sum(practice.values()) == len(games)
    assert team["wins"] + team["losses"] == 1


def test_scout_trial_is_isolated_and_unique_per_week(fresh_game):
    client = fresh_game
    squad = GAME_STATE["teams"]["g2"]
    before = list(squad["roster"]), squad["budget"], squad["wins"], squad["losses"]
    prospects = client.get("/api/scouting/all?summary=true").json()
    url = "/api/scouting/trials/"
    pid = prospects[0]["id"]
    first = client.post(url + pid)
    assert first.status_code == 200, first.text
    assert first.json()["champion"] and len(first.json()["kda"]) == 3
    assert client.post(url + pid).json() == first.json()
    assert client.post(url + prospects[1]["id"]).status_code == 409
    assert (squad["roster"], squad["budget"], squad["wins"], squad["losses"]) == before
    assert pid in GAME_STATE["erl_players"] and pid not in GAME_STATE["players"]


def test_academy_promotion_keeps_one_starter(fresh_game):
    client = fresh_game
    squad = GAME_STATE["teams"]["g2"]
    squad["budget"] = 20_000_000
    rows = client.get("/api/scouting/all?summary=true").json()
    rookie = next(p for p in rows if (p["age"] or 99) <= 22)
    pid = rookie["id"]
    starter = next(i for i in squad["roster"] if GAME_STATE["players"][i]["position"] == rookie["position"]
                   and GAME_STATE["players"][i]["is_starter"])
    result = client.post("/api/scouting/sign", json={"player_id": pid, "offered_salary": rookie["asking_salary"]})
    assert result.status_code == 200, result.text
    assert GAME_STATE["players"][pid]["academy"]
    assert client.post("/api/roster/swap", json={"player1_id": pid, "player2_id": starter}).status_code == 200
    assert not GAME_STATE["players"][pid]["academy"] and GAME_STATE["players"][pid]["is_starter"]
    assert not GAME_STATE["players"][starter]["is_starter"]
