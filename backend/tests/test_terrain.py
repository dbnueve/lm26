from terrain import obstruction, route, outside
from rift import BASE, CAMPS, PITS, ROADS


def test_blocked_and_clear_routes():
    assert len(route((15, 60), (25, 60))) == 3
    assert route((15, 58), (25, 58)) == ((25, 58),)
    assert outside((18, 60)) == (17, 60)


def test_all_objective_routes_avoid_walls():
    points = [*BASE.values(), *PITS.values(), *CAMPS[1], *CAMPS[2], *sum(ROADS.values(), ())]
    for start in points:
        assert start == outside(start)
        for end in points:
            steps = route(start, end)
            assert steps[-1] == end, (start, end)
            assert not any(obstruction(a, b) for a,b in zip((start, *steps), steps))
