"""Long release check. Run explicitly with pytest tests/endurance_career.py."""
from test_career_year import _career_through_worlds


def test_five_years_and_ten_reloads(fresh_game):
    _career_through_worlds(fresh_game, 5)
