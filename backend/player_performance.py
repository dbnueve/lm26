def _player_performance_score(player_stats: dict, won: bool, game_duration: float) -> float:
    kills = player_stats.get("kills", 0)
    deaths = player_stats.get("deaths", 0)
    assists = player_stats.get("assists", 0)
    cs = player_stats.get("cs", 0)
    pos = player_stats.get("position", "")

    kda = (kills + assists * 0.7) / max(1, deaths)
    minutes = max(1, game_duration)
    support = pos == "SUPPORT"
    farm_target = 1.5 if support else 9 if pos == "JUNGLE" else 10.5
    farm = min(1, cs / minutes / farm_target)
    vision = min(1, player_stats.get("vision_score", 0) / minutes / (4 if support else 2))
    utility = farm + 3 * vision if support else 3 * farm + vision
    return round(min(4, kda * .8) + utility + 2 * bool(won), 1)


def preferred_lineup(roster, players):
    lineup = {}
    for pid in roster:
        player = players.get(pid)
        if not player:
            continue
        role = player.get("position")
        incumbent = players.get(lineup.get(role), {})
        if role and (role not in lineup or player.get("is_starter", True) or not incumbent.get("is_starter", True)):
            lineup[role] = pid
    return lineup
