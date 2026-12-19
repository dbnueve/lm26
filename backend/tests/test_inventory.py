import pytest

from match_economy import distribute_income, shutdown_bonus
from match_items import player_inventory


def test_accruing_gold_in_lane_never_changes_inventory():
    shop = player_inventory({"position": "MID", "champion": "Ahri"})
    shop.credit(500)
    shop.visit(0, "spawn")
    power = shop.value
    shop.credit(3850)
    assert shop.cores == 0 and shop.value == power and shop.can_recall(500)
    shop.visit(500, "recall")
    assert shop.value > power and shop.cores >= 1
    assert shop.earned == shop.spent + shop.available == 4350
    assert all(s["gold_available"] == s["gold_earned"] - s["spent"] for s in shop.snapshots)
    assert shop.snapshots[0]["value"] == power
    with pytest.raises(ValueError):
        shop.credit(-1)


@pytest.mark.parametrize("role", ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT"))
def test_flex_without_observed_inventory_gets_an_explicit_role_estimate(role):
    pick = {"position": role, "champion": "Test"}
    shop = player_inventory(pick)
    shop.credit(500)
    shop.visit(0, "spawn")
    assert pick["build_source"] == "role"
    assert shop.inventory and (shop.inventory[0] == "3865") == (role == "SUPPORT")
    for t in range(180, 2401, 180):
        shop.credit(1050)
        shop.visit(t, "recall")
        assert shop.available >= 0 and len(shop.inventory) <= 6
        assert shop.value <= shop.spent
    assert shop.cores >= 2


def test_rewards_follow_participants_without_double_counting_assists():
    roles = ["TOP", "ADC", "SUPPORT"]
    assert shutdown_bonus(2, 10000) == 0
    assert shutdown_bonus(10, 5000) == 700
    reward = distribute_income({"type": "kill", "killer_position": "ADC", "shutdown": shutdown_bonus(3, 500),
                                "assist_positions": ["SUPPORT", "SUPPORT", "ADC"]}, roles)
    assert reward == {"TOP": 0, "ADC": 450, "SUPPORT": 150}
    tower = distribute_income({"type": "tower", "time": "15:00", "structure_id": "red-top-1",
                               "capture_positions": ["TOP"]}, roles)
    assert tower == {"TOP": 625, "ADC": 25, "SUPPORT": 25}
    assert sum(distribute_income({"type": "baron"}, roles).values()) == 850
    assert sum(distribute_income({"type": "herald", "capture_positions": roles}, roles).values()) == 100
