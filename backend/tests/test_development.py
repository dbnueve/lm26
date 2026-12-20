from career_development import develop
from training import apply_training_rating


def test_development_is_specific_and_not_reapplied_on_reload():
    original = {"value": 82}
    p = dict(age=20, position="TOP", rating=78, avg_perf=7, perf_history=[7]*10,
             attribute_profile={"attributes": {"lane": original, "combat": original}})
    develop(p)
    for _ in range(3):
        apply_training_rating(p, 78)
    assert p["attribute_profile"]["attributes"]["lane"]["value"] == 83
    assert p["attribute_profile"]["attributes"]["combat"]["value"] == original["value"] == 82
    p.update(age=31, avg_perf=5)
    develop(p)
    apply_training_rating(p, 77)
    assert p["attribute_profile"]["attributes"]["combat"]["value"] == 81
