import champion_season as champions
import player_attributes as attributes
import random

from app_state import GAME_STATE
from career_development import coordination, practice_together, prospect_range, develop, honours
from draft_ai import series_pick_score
from match_items import catalogue_for, adapt_targets
from simulation import resolve_late_game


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


def test_match_plan_and_scout_observation_persist(fresh_game):
    client = fresh_game
    assert client.post("/api/tactics", json={"ahead": "other"}).status_code == 422
    assert client.post("/api/tactics", json={"behind": "force"}).status_code == 200
    pid = client.get("/api/scouting/all?summary=true").json()[0]["id"]
    assert client.post("/api/scouting/reports/" + pid).status_code == 200
    for _ in range(3):
        assert client.post("/api/week/simulate").status_code == 200
    assert client.post("/api/saves/1/load").status_code == 200
    assert client.get("/api/tactics").json()["tactics"]["behind"] == "force"
    assert GAME_STATE["teams"]["g2"]["observations"][pid] == 3
    assert client.get("/api/career/elo-history").json()["target_rank"] in (2, 4, 6)
    assert honours(GAME_STATE, "g2")["champions"] == []
