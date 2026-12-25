import random
from collections import defaultdict

from app_state import GAME_STATE
from international import intl_make_match


def _call(client, method, path, **kwargs):
    response = client.request(method, f"/api{path}", **kwargs)
    assert response.status_code == 200, (path, response.text)
    return response.json()


def _play_drafted_game(client, match):
    draft = _call(client, "POST", "/draft/start", json={"match_id": match["id"]})
    used = {player["champion"] for game in match["games"]
            for side in ("team1_stats", "team2_stats") for player in game[side] if player["champion"]}
    assert set(draft["fearless_excluded"]) == used
    while draft["phase"] != "complete":
        ban = draft["phase"].startswith("ban")
        unavailable = used | set(draft["banned_champions"]) | set(draft["picked_champions"])
        filled = {pick["position"] for pick in draft["user_picks"]}
        position, champion = next(
            (role, entry["name"]) for role, choices in draft["champions_by_position"].items()
            if role != "UNASSIGNED" and (ban or role not in filled)
            for entry in choices if entry["name"] not in unavailable
        )
        draft = _call(client, "POST", "/draft/action",
                      json={"action": "ban" if ban else "pick", "position": position, "champion": champion})
    for field in ("user_picks", "enemy_picks"):
        assert {pick["position"] for pick in draft[field]} == {"TOP", "JUNGLE", "MID", "ADC", "SUPPORT"}
    return {"picks": draft["user_picks"], "enemy_picks": draft["enemy_picks"], "bans": draft["user_bans"]}


def _finish_playoffs(client, user_team):
    drafted_series = None
    for _ in range(50):
        bracket = _call(client, "GET", "/playoffs")
        if bracket.get("champion"):
            return bracket["champion"]["id"]
        match = next(match for match in bracket["matches"]
                     if not match["completed"] and match["round"] in bracket["active_rounds"])
        endpoint = "play" if user_team in (match["team1"], match["team2"]) else "simulate-match"
        payload = {"match_id": match["id"]}
        if endpoint == "play":
            drafted_series = drafted_series or match["id"]
            if drafted_series == match["id"] and len(match["games"]) < 2:
                payload["user_draft"] = _play_drafted_game(client, match)
        _call(client, "POST", f"/playoffs/{endpoint}", json=payload)
    raise AssertionError("Playoffs did not complete")


def _finish_international(client, expected_type, expected_patch):
    tournament = _call(client, "POST", "/international/start")
    assert tournament["type"] == expected_type
    assert _call(client, "GET", "/game/state")["patch"] == expected_patch
    _call(client, "POST", "/saves/1/load")
    assert _call(client, "GET", "/international")["stage"] == tournament["stage"]
    for _ in range(100):
        tournament = _call(client, "GET", "/international")
        if tournament["completed"]:
            assert tournament["winner"]
            return
        if tournament["type"] == "msi":
            group = "play_in" if tournament["stage"] == "play_in" else "bracket"
            matches = tournament[group]["matches"].values()
        elif tournament["stage"] == "play_in":
            matches = [tournament["play_in"]["match"]]
        elif tournament["stage"] == "swiss":
            matches = tournament["swiss"]["rounds"][-1]["matches"].values()
        else:
            matches = tournament["knockout"]["matches"].values()
        match = next(match for match in matches if not match["locked"] and not match["winner_id"])
        _call(client, "POST", "/international/simulate", json={"match_id": match["id"]})
    raise AssertionError(f"{expected_type} did not complete")


def test_lec_career_reaches_next_year_and_preserves_history(fresh_game):
    client = fresh_game
    previous_random = random.getstate()
    random.seed(2601)
    try:
        for split, tournament, patch, next_patch in ((1, "msi", "16.13", "16.14"),
                                                     (2, "worlds", "16.20", "16.24")):
            state = _call(client, "GET", "/game/state")
            assert state["current_split"] == split
            _call(client, "POST", "/season/simulate")
            champion = _finish_playoffs(client, "g2")
            _finish_international(client, tournament, patch)
            _call(client, "POST", "/split/next")
            team = _call(client, "GET", "/teams/g2")
            _call(client, "POST", "/saves/1/load")
            loaded = _call(client, "GET", "/teams/g2")
            assert loaded["budget"] == team["budget"]
            assert [(p["id"], p["contract_years"]) for p in loaded["players"]] == [
                (p["id"], p["contract_years"]) for p in team["players"]
            ]
            state = _call(client, "GET", "/game/state")
            assert state["patch"] == next_patch
            history = _call(client, "GET", "/career/history")["history"]
            assert len(history) == split
            assert history[-1]["champion"]
            assert champion in {t["id"] for t in _call(client, "GET", "/teams")}
            if split == 1:
                _call(client, "POST", "/season/start")
        assert state["season"] == 2027
        assert state["current_split"] == 1
    finally:
        random.setstate(previous_random)


def test_second_year_through_worlds_and_reload(fresh_game):
    _career_through_worlds(fresh_game, 2)


def _career_through_worlds(fresh_game, years, inspect_split=None):
    previous = random.getstate()
    random.seed(2602)
    try:
        for index in range(2 * years):
            if index and index % 2 == 0:
                # The human manager is responsible for replacing expired contracts.
                for pid in starters:
                    if GAME_STATE["players"][pid]["team_id"] is None:
                        offer = _call(fresh_game, "POST", "/negotiations/offer",
                                      json={"player_id": pid, "offered_amount": 0})
                        assert offer["accepted"]
            if index:
                _call(fresh_game, "POST", "/season/start")
            starters = list(GAME_STATE["teams"]["g2"]["roster"])
            if inspect_split:
                inspect_split(index, GAME_STATE)
            _call(fresh_game, "POST", "/season/simulate")
            _finish_playoffs(fresh_game, "g2")
            _finish_international(fresh_game, ("msi", "worlds")[index % 2],
                                  ("16.13", "16.20")[index] if index < 2 else "16.24")
            _call(fresh_game, "POST", "/split/next")
            _call(fresh_game, "POST", "/saves/1/load")
            assert len(_call(fresh_game, "GET", "/career/history")["history"]) == index + 1
        state = _call(fresh_game, "GET", "/game/state")
        assert (state["season"], state["current_split"]) == (2026 + years, 1)
    finally:
        random.setstate(previous)


def test_international_games_add_player_stats_to_the_simulated_year(fresh_game):
    client = fresh_game
    GAME_STATE.update(season=2027, phase="offseason", current_split=1)
    g2 = {**GAME_STATE["teams"]["g2"], "league": "LEC"}
    caps_id = next(pid for pid in g2["roster"] if GAME_STATE["players"][pid]["name"] == "Caps")
    msi = _call(client, "POST", "/international/start")
    match = msi["play_in"]["matches"]["pi_ub1"]
    opponent = match["team2"]
    GAME_STATE["international"]["play_in"]["matches"]["pi_ub1"]["team1"] = g2
    GAME_STATE["international"]["user_champ_id"] = None
    msi = _call(client, "POST", "/international/simulate", json={"match_id": "pi_ub1"})
    msi_games = msi["play_in"]["matches"]["pi_ub1"]["games"]
    assert len(msi_games) >= 3
    used = set()
    for game in msi_games:
        picks = {p["champion"] for field in ("team1_stats", "team2_stats") for p in game[field]}
        assert len(picks) == 10 and not picks & used
        assert sum(p["kills"] for p in game["team1_stats"]) == sum(p["deaths"] for p in game["team2_stats"])
        used.update(picks)

    GAME_STATE.update(current_split=2, international=None)
    _call(client, "POST", "/international/start")
    match_id = "sw_test"
    worlds = GAME_STATE["international"]
    worlds.update(stage="swiss", user_champ_id="g2")
    worlds["swiss"]["rounds"] = [{"matches": {match_id: intl_make_match(match_id, "Swiss", 3, opponent, g2)}}]
    draft = {"picks": [{"position": "MID", "champion": "Ahri"}]}
    worlds = _call(client, "POST", "/international/simulate", json={"match_id": match_id, "user_draft": draft})
    worlds_game = worlds["swiss"]["rounds"][0]["matches"][match_id]["games"][0]
    assert next(p for p in worlds_game["team2_stats"] if p["player_id"] == caps_id)["champion"] == "Ahri"
    assert client.post("/api/international/simulate", json={"match_id": match_id, "user_draft": draft}).status_code == 400

    totals = defaultdict(list)
    for game, side in [(game, 1) for game in msi_games] + [(worlds_game, 2)]:
        stat = next(p for p in game[f"team{side}_stats"] if p["player_id"] == caps_id)
        totals[stat["champion"]].append((game["winner"] == "g2", (stat["kills"] + stat["assists"]) / max(stat["deaths"], 1)))
    expected = {champion: {"games": len(games), "winrate": round(100 * sum(won for won, _ in games) / len(games), 1),
                          "kda": round(sum(kda for _, kda in games) / len(games), 2)}
                for champion, games in totals.items()}
    _call(client, "POST", "/saves/1/load")
    caps = _call(client, "GET", f"/players/{caps_id}")
    assert caps["champion_pool_year_stats"] == expected
    signature = min(totals, key=lambda champion: (-len(totals[champion]), champion))
    assert caps["champion_signature"] == signature
    assert caps["champion_signature_games"] == len(totals[signature])
