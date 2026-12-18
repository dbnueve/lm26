from inbox import add_inbox_message


def test_archived_message_can_be_restored_and_stops_counting_as_unread(fresh_game):
    message = add_inbox_message("transfer_offer", "Club", "Offre de test", "Message de test")
    base = f"/api/inbox/{message['id']}"
    before = fresh_game.get("/api/inbox").json()["unread_total"]

    assert fresh_game.post(f"{base}/archive").json()["message"]["archived"]
    assert fresh_game.get("/api/inbox").json()["unread_total"] == before - 1
    assert fresh_game.post("/api/inbox/read-all").status_code == 200
    restored = fresh_game.post(f"{base}/archive", params={"archived": False}).json()["message"]
    assert not restored["archived"]
    assert not restored["read"]
    assert fresh_game.post(f"{base}/read").json()["message"]["read"]
    assert not fresh_game.post(f"{base}/read", params={"read": False}).json()["message"]["read"]


def test_scouting_report_reuses_price_and_is_not_duplicated(fresh_game):
    prospect = fresh_game.get("/api/scouting/all").json()[0]
    assert prospect["contract_total"] == prospect["asking_price"] + 2 * prospect["asking_salary"]
    payroll = fresh_game.get("/api/finances").json()["total_annual_wages"]
    assert prospect["budget_required"] == prospect["asking_price"] + (payroll + prospect["asking_salary"] + 1) // 2
    path = f"/api/scouting/reports/{prospect['id']}"
    first = fresh_game.post(path).json()
    assert first["created"]
    assert fresh_game.post(path).json() == {"message_id": first["message_id"], "created": False}
    assert fresh_game.post("/api/saves/1/load").status_code == 200
    message = next(msg for msg in fresh_game.get("/api/inbox").json()["messages"] if msg["id"] == first["message_id"])
    assert message["scout_player_id"] == prospect["id"]
    assert f"{prospect['contract_total']:,} €" in message["body"]
def test_scouting_report_follows_the_prospect_through_signature(fresh_game):
    client = fresh_game
    before = client.get("/api/teams/g2").json()
    prospect = next(player for player in client.get("/api/scouting/all").json()
                    if player["budget_required"] <= before["budget"])
    player_id = prospect["id"]
    watched = client.put(f"/api/scouting/watchlist/{player_id}", params={"followed": True})
    assert player_id in watched.json()
    report = client.post(f"/api/scouting/reports/{player_id}").json()

    def message():
        return next(entry for entry in client.get("/api/inbox").json()["messages"]
                    if entry["id"] == report["message_id"])

    assert message()["scout_status"] == "available"
    payload = {"player_id": player_id, "offered_salary": prospect["asking_salary"]}
    signed = client.post("/api/scouting/sign", json=payload)
    assert signed.status_code == 200, signed.text
    assert signed.json()["new_budget"] == before["budget"] - prospect["asking_price"]
    assert client.post("/api/saves/1/load").status_code == 200
    assert message()["scout_status"] == "signed"
    assert player_id not in client.get("/api/scouting/watchlist").json()
    assert any(p["id"] == player_id for p in client.get("/api/teams/g2").json()["players"])

