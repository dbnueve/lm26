"""Simulated reserve competition. Its results never enter official player statistics."""
from random import Random


def host_for(state, player, humans):
    taken = {(p.get("development_loan", {}).get("host"), p["position"])
             for p in state["players"].values() if p.get("development_loan")}
    options = [tid for tid in state["teams"] if tid not in humans and tid != player["team_id"]
               and (tid, player["position"]) not in taken]
    def competition(tid):
        return max((state["players"][pid]["rating"] for pid in state["teams"][tid]["roster"]
                    if pid in state["players"] and not state["players"][pid].get("is_starter")
                    and state["players"][pid]["position"] == player["position"]), default=0)
    return min(options, key=lambda tid: (competition(tid), tid), default=None)


def record_fixture(lineups, winner, rng):
    """Distribute the simulated reserve score across the players on the pitch."""
    for tid, lineup in lineups.items():
        for player in lineup.values():
            record = player.setdefault("reserve_stats", {"games": 0, "wins": 0, "kills": 0,
                                                        "deaths": 0, "assists": 0})
            record["games"] += 1
            record["wins"] += int(tid == winner)
    for tid, lineup in lineups.items():
        enemies = list(next(other for club, other in lineups.items() if club != tid).values())
        allies = list(lineup.values())
        weights = [max(1, p["rating"]) * {"SUPPORT": .3, "ADC": 1.4, "MID": 1.25}.get(p["position"], 1)
                   for p in allies]
        for _ in range(max(1, round(rng.gauss(17 if winner == tid else 10, 4)))):
            killer = rng.choices(allies, weights=weights)[0]
            killer["reserve_stats"]["kills"] += 1
            rng.choice(enemies)["reserve_stats"]["deaths"] += 1
            for teammate in allies:
                if teammate is not killer and rng.random() < (.75 if teammate["position"] == "SUPPORT" else .48):
                    teammate["reserve_stats"]["assists"] += 1


def academy_round(state, week):
    clubs = sorted(state["teams"])
    if len(clubs) < 2:
        return
    table = state.setdefault("academy_table", {})
    if any(record.get("week", -1) >= week for record in table.values()):
        return
    rng = Random(f'{state["season"]}-{state["current_split"]}-{week}-academy')
    lineups = {tid: {} for tid in clubs}
    for player in state["players"].values():
        loan = player.get("development_loan") or {}
        tid = loan.get("host") or player.get("team_id")
        if tid not in lineups or player.get("is_starter"):
            continue
        if loan or player["position"] not in lineups[tid]:
            lineups[tid][player["position"]] = player
    prospects = [p for p in state.get("erl_players", {}).values() if p.get("scouting_for") == state.get("league")]
    for role in ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT"):
        pool = sorted((p for p in prospects if p["position"] == role), key=lambda p: (-p["rating"], p["id"]))
        for lineup in lineups.values():
            if role not in lineup and pool:
                lineup[role] = pool.pop(0)
    for tid in clubs:
        table.setdefault(tid, {"wins": 0, "games": 0})["week"] = week
    if len(clubs) % 2:
        clubs.append(None)
    for _ in range((week - 1) % (len(clubs)-1)):
        clubs.insert(1, clubs.pop())
    for a, b in zip(clubs[:len(clubs)//2], reversed(clubs)):
        if not a or not b or not lineups[a] or not lineups[b]:
            continue
        def strength(tid):
            return sum(p["rating"] for p in lineups[tid].values()) / len(lineups[tid]) + rng.gauss(0, 6)
        winner = max((a, b), key=strength)
        record_fixture({a: lineups[a], b: lineups[b]}, winner, rng)
        for tid, opponent in ((a, b), (b, a)):
            record = table[tid]
            record.update(games=record["games"] + 1, wins=record["wins"] + int(tid == winner),
                          opponent=opponent, won=tid == winner)
            for p in lineups[tid].values():
                loan = p.get("development_loan")
                if loan:
                    loan["games"] = loan.get("games", 0) + 1
                    loan["wins"] = loan.get("wins", 0) + int(tid == winner)
    for team in state["teams"].values():
        team["academy_standings"] = sorted(
            [{"club": state["teams"][tid]["abbr"], "wins": row["wins"], "games": row["games"]}
             for tid, row in table.items() if tid in state["teams"]], key=lambda row: -row["wins"])
