import pytest

from app_state import GAME_STATE
from finances import process_weekly_finances


@pytest.fixture
def preseason(client):
    assert client.post("/api/saves/1/new", json={"league": "LEC"}).status_code == 200
    assert client.post("/api/teams/select/g2").status_code == 200
    return client


def test_sponsor_from_old_save_no_longer_pays(preseason):
    team = GAME_STATE["teams"]["g2"]
    team["sponsor"] = {"weekly_income": 1_000_000, "weeks_remaining": 5}
    old_balance = team["budget"]
    old_income = team["season_income"]
    summary = preseason.get("/api/finances").json()
    process_weekly_finances("g2")
    assert "sponsor" not in summary
    assert team["budget"] == old_balance - summary["weekly_wages"]
    assert team["season_income"] == old_income
    assert preseason.post("/api/finances/sponsor").status_code in (404, 405)


def test_market_counter_separates_fee_and_salary_and_charges_the_quote(preseason):
    url = "/api/negotiations/offer"
    players = preseason.get("/api/negotiations/available").json()
    player = min((p for p in players if p["asking_price"] > 0), key=lambda p: p["asking_price"])
    salary = player["asking_salary"]
    fee = player["asking_price"]
    offer = {"player_id": player["id"], "offered_amount": fee, "offered_salary": salary * 9 // 10}
    team = GAME_STATE["teams"]["g2"]
    before = team["budget"]
    result = preseason.post(url, json=offer).json()
    assert not result["accepted"]
    assert result["counter_offer"] == {"amount": fee, "salary": salary, "affordable": True}
    assert team["budget"] == before

    bypass = preseason.post(url, json={**offer, "offered_amount": 0, "is_counter_offer": True}).json()
    assert not bypass["accepted"]
    assert team["budget"] == before

    result = preseason.post(url, json={**offer, "offered_salary": salary}).json()
    assert result["accepted"], result
    assert result["player"]["salary"] == salary
    assert team["budget"] == before - fee
    assert team["financial_ledger"][-1]["amount"] == -fee
    starters = [GAME_STATE["players"][pid] for pid in team["roster"]
                if GAME_STATE["players"][pid]["is_starter"] and GAME_STATE["players"][pid]["position"] == player["position"]]
    assert [p["id"] for p in starters] == [player["id"]]

    GAME_STATE["phase"] = "offseason"
    response = preseason.post("/api/split/next")
    assert response.status_code == 200, response.text
    assert player["id"] in GAME_STATE["teams"]["g2"]["roster"]
    assert GAME_STATE["teams"]["g2"]["budget"] == before - fee


def test_ai_bids_are_limited_and_use_actual_budget(preseason):
    team = GAME_STATE["teams"]["g2"]
    candidate = GAME_STATE["players"][team["roster"][0]]
    candidate["rating"] = 99
    response = preseason.post("/api/negotiations/simulate-offers")
    assert 0 < response.json()["offers"] <= 2
    bids = preseason.get("/api/negotiations/pending").json()["incoming"]
    assert len(bids) == response.json()["offers"]
    for offer in bids:
        assert offer["offered_salary"] > 0
        buyer = GAME_STATE["teams"][offer["from_team_id"]]
        assert buyer["budget"] >= offer["offered_amount"] + (offer["offered_salary"] + 3) // 4
    assert preseason.post("/api/negotiations/simulate-offers").json()["already_simulated"]
    sale = bids[0]
    message = next(m for m in preseason.get("/api/inbox").json()["messages"] if m.get("offer_id") == sale["id"])
    assert message["offer_status"] == "pending"
    before = team["budget"]
    result = preseason.post(f"/api/negotiations/{sale['id']}/accept")
    assert result.status_code == 200, result.text
    assert result.json()["player"]["team_id"] == sale["from_team_id"]
    assert team["budget"] == before + sale["offered_amount"]
    assert preseason.post("/api/saves/1/load").status_code == 200
    assert GAME_STATE["players"][sale["player_id"]]["team_id"] == sale["from_team_id"]
    assert GAME_STATE["teams"]["g2"]["budget"] == before + sale["offered_amount"]
    message = next(m for m in preseason.get("/api/inbox").json()["messages"] if m.get("offer_id") == sale["id"])
    assert message["offer_status"] == "accepted"


def test_renewal_uses_last_year_quote_and_persists(preseason):
    team = GAME_STATE["teams"]["g2"]
    player = GAME_STATE["players"][team["roster"][0]]
    player["contract_years"] = 1
    wage = next(row for row in preseason.get("/api/finances").json()["roster_wages"] if row["id"] == player["id"])
    path = f"/api/finances/contracts/{player['id']}/renew"
    quote = wage["renewal_salary"]
    assert preseason.post(path, params={"salary": quote - 1, "years": 3}).status_code == 409
    assert preseason.post(path, params={"salary": quote, "years": 3}).status_code == 200
    assert preseason.post(path, params={"salary": quote, "years": 3}).status_code == 409
    assert preseason.post("/api/saves/1/load").status_code == 200
    assert GAME_STATE["players"][player["id"]]["contract_years"] == 3
    assert GAME_STATE["players"][player["id"]]["salary"] == quote


def test_human_counter_offer_keeps_the_correct_buyer_and_seller(preseason, monkeypatch):
    player = min((p for p in preseason.get("/api/negotiations/available").json()
                  if p["asking_price"] > 0), key=lambda p: p["asking_price"])
    seller_id = player["team_id"]
    monkeypatch.setitem(GAME_STATE, "_mp_user_team_ids", ["g2", seller_id])
    fee = player["asking_price"]
    response = preseason.post("/api/negotiations/offer", json={
        "player_id": player["id"], "offered_amount": fee,
        "offered_salary": player["asking_salary"], "is_counter_offer": True,
    })
    assert response.status_code == 200 and response.json()["pending"]
    path = f"/api/negotiations/{response.json()['negotiation_id']}"
    monkeypatch.setitem(GAME_STATE, "user_team", seller_id)
    assert preseason.post(f"{path}/counter", json={"counter_amount": fee + 5000}).status_code == 200
    monkeypatch.setitem(GAME_STATE, "user_team", "g2")
    response = preseason.post(f"{path}/accept")
    assert response.status_code == 200, response.text
    assert response.json()["player"]["team_id"] == "g2"
    assert preseason.post(f"{path}/accept").status_code == 404


def test_recruitment_role_and_sale_listing_are_separate(preseason):
    from simulation import preferred_lineup

    team = GAME_STATE["teams"]["g2"]
    starter = next(GAME_STATE["players"][pid] for pid in team["roster"]
                   if GAME_STATE["players"][pid]["position"] == "MID")
    players = [p for p in preseason.get("/api/negotiations/available").json() if p["position"] == "MID"]
    reserve, replacement = sorted(players, key=lambda p: p["asking_price"])[:2]
    result = preseason.post("/api/negotiations/offer", json={"player_id": reserve["id"],
                             "offered_amount": reserve["asking_price"], "roster_role": "reserve"})
    assert result.json()["accepted"], result.text
    assert preferred_lineup(team["roster"], GAME_STATE["players"])["MID"] == starter["id"]
    assert not starter.get("transfer_listed")

    result = preseason.post("/api/negotiations/offer", json={"player_id": replacement["id"],
                             "offered_amount": replacement["asking_price"], "roster_role": "starter",
                             "player_to_swap_id": starter["id"], "list_replaced_player": True})
    assert result.json()["accepted"], result.text
    assert preferred_lineup(team["roster"], GAME_STATE["players"])["MID"] == replacement["id"]
    assert starter["transfer_listed"] and starter["team_id"] == "g2"

    starter["rating"] = 99
    price = 100_000
    listing = f"/api/negotiations/listings/{starter['id']}"
    other_club = next(club for club in GAME_STATE["teams"] if club != "g2")
    assert preseason.put(listing, json={"asking_price": price}).status_code == 200
    assert preseason.post(f"{listing}/propose", json={"team_id": other_club}).json()["offers"] == 1
    assert preseason.post(f"{listing}/propose", json={"team_id": other_club}).json()["offers"] == 0
    pending = preseason.get("/api/negotiations/pending").json()["incoming"]
    offer = next(o for o in pending if o["player_id"] == starter["id"])
    assert offer["offered_amount"] == price and starter["team_id"] == "g2"
    assert preseason.post(f"/api/negotiations/{offer['id']}/accept").json()["accepted"]
    assert preseason.post("/api/saves/1/load").status_code == 200
    sold = GAME_STATE["players"][starter["id"]]
    assert sold["team_id"] == other_club and not sold["transfer_listed"]


def test_expired_player_becomes_a_free_agent_and_can_sign(preseason):
    team = GAME_STATE["teams"]["g2"]
    player = GAME_STATE["players"][team["roster"][0]]
    player["contract_years"] = 1
    GAME_STATE.update(phase="offseason", current_split=2)
    result = preseason.post("/api/split/next")
    assert result.status_code == 200, result.text
    assert GAME_STATE["season"] == 2027
    assert player["team_id"] is None and player["id"] not in GAME_STATE["teams"]["g2"]["roster"]
    public = next(p for p in preseason.get("/api/negotiations/available").json() if p["id"] == player["id"])
    assert public["free_agent"] and public["asking_price"] == 0
    result = preseason.post("/api/negotiations/offer", json={"player_id": player["id"], "offered_amount": 0})
    assert result.json()["accepted"], result.text
    assert player["contract_years"] == 2 and player["team_id"] == "g2"


def test_market_round_rejects_stale_requests_and_closes_at_the_deadline(preseason):
    endpoint = "/api/negotiations/advance"
    assert preseason.post(endpoint, json={"expected_round": 1}).json()["market_round"] == 2
    assert preseason.post(endpoint, json={"expected_round": 1}).status_code == 409
    assert preseason.post(endpoint, json={"expected_round": 2}).json()["market_round"] == 3
    assert preseason.post(endpoint, json={"expected_round": 3}).status_code == 409
    assert preseason.post("/api/season/start").status_code == 200
    assert preseason.post(endpoint, json={"expected_round": 3}).status_code == 409


def _sell_skewmond_to_karmine(client):
    assert client.post("/api/saves/1/new", json={"league": "LEC"}).status_code == 200
    assert client.post("/api/teams/select/kc").status_code == 200
    GAME_STATE["teams"]["kc"]["budget"] = 10_000_000
    players = client.get("/api/negotiations/available").json()
    skewmond = next(player for player in players if player["name"] == "SkewMond")
    thayger = next(p for p in GAME_STATE["erl_players"].values() if p["name"] == "Thayger")
    GAME_STATE["erl_players"] = {thayger["id"]: thayger}
    g2 = GAME_STATE["teams"]["g2"]
    cash_before = g2["budget"]
    bought = client.post("/api/negotiations/offer", json={"player_id": skewmond["id"],
                         "offered_amount": skewmond["asking_price"]})
    assert bought.json()["accepted"], bought.text
    assert g2["budget"] == cash_before + skewmond["asking_price"]
    assert thayger["id"] in GAME_STATE["erl_players"]
    assert not any(GAME_STATE["players"][pid]["position"] == "JUNGLE" for pid in g2["roster"])
    return g2, thayger


def test_g2_can_buy_yike_before_recruiting_an_emergency_jungler(client):
    g2, thayger = _sell_skewmond_to_karmine(client)
    yike = next(p for p in GAME_STATE["players"].values() if p["name"] == "Yike")
    listing = f"/api/negotiations/listings/{yike['id']}"
    assert client.put(listing, json={"asking_price": 250_000}).status_code == 200
    assert client.post(f"{listing}/propose", json={"team_id": "g2"}).json()["offers"] == 1
    offer = next(offer for offer in GAME_STATE["pending_negotiations"] if offer["player_id"] == yike["id"])
    assert offer["roster_role"] == "starter"
    skewmond = next(p for p in GAME_STATE["players"].values() if p["name"] == "SkewMond")
    other_listing = f"/api/negotiations/listings/{skewmond['id']}"
    assert client.put(other_listing, json={"asking_price": 250_000}).status_code == 200
    assert client.post(f"{other_listing}/propose", json={"team_id": "g2"}).json()["offers"] == 0
    # Older saves can still contain two pending starter bids for the same position.
    GAME_STATE["pending_negotiations"].append({**offer, "id": "legacy-jungle-offer",
                                               "player_id": skewmond["id"], "player_name": skewmond["name"]})
    assert client.post(f"/api/negotiations/{offer['id']}/accept").json()["accepted"]
    assert client.post("/api/negotiations/legacy-jungle-offer/accept").status_code == 409
    assert skewmond["team_id"] == "kc"
    yike["avg_perf"] = 1.0
    assert client.post("/api/season/start").status_code == 200
    assert [(GAME_STATE["players"][pid]["name"], GAME_STATE["players"][pid]["is_starter"])
            for pid in g2["roster"] if GAME_STATE["players"][pid]["position"] == "JUNGLE"] == [("Yike", True)]
    assert thayger["id"] not in g2["roster"]


def test_ai_fills_a_vacant_position_once_at_market_close(client):
    from server import _ai_recruitment_interest, _market_roster

    g2, thayger = _sell_skewmond_to_karmine(client)
    assert client.post("/api/season/start").status_code == 200
    lineup = [p for p in _market_roster(g2) if p["position"] == "JUNGLE"]
    assert [p["id"] for p in lineup] == [thayger["id"]]
    yike = next(p for p in GAME_STATE["players"].values() if p["name"] == "Yike")
    bid = _ai_recruitment_interest({**yike, "transfer_listed": True}, _market_roster(g2))
    assert bid is None or bid[1] == "reserve"
