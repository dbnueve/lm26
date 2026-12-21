"""Approximate jungle barriers in LM26 map units, mirrored around mid."""
from heapq import heappop, heappush
from math import dist

_HALF = ((17, 58, 23, 62), (25, 45, 31, 51), (33, 54, 37, 58),
         (40, 73, 47, 77), (53, 65, 60, 68), (61, 76, 67, 80))
WALLS = _HALF + tuple((100-c, 100-d, 100-a, 100-b) for a,b,c,d in _HALF)


def outside(point):
    x, y = point
    for a, b, c, d in WALLS:
        if a < x < c and b < y < d:
            return min(((a,y), (c,y), (x,b), (x,d)), key=lambda p: dist(point, p))
    return point


def obstruction(start, end):
    """First rectangle crossed. Travelling along a boundary is allowed."""
    x, y = start
    u, v = end
    first, hit = 1, None
    for wall in WALLS:
        a, b, c, d = wall
        if x <= a and u <= a or x >= c and u >= c or y <= b and v <= b or y >= d and v >= d:
            continue
        left, right = sorted(((a-x)/(u-x), (c-x)/(u-x))) if u != x else (0, 1)
        bottom, top = sorted(((b-y)/(v-y), (d-y)/(v-y))) if v != y else (0, 1)
        entry = max(left, bottom, 0)
        if entry + 1e-8 < min(right, top, first):
            first, hit = entry, wall
    return hit


CORNERS = tuple((x, y) for a,b,c,d in WALLS for x in (a,c) for y in (b,d))
VISIBLE = {p: tuple(q for q in CORNERS if q != p and not obstruction(p, q)) for p in CORNERS}


def route(start, target):
    """Search the visibility graph, using direct distance as a lower bound."""
    target = outside(target)
    wall = obstruction(start, target)
    if not wall:
        return (target,)
    queue = [(0, 0, start, ())]
    visited = set()
    while queue:
        _, length, here, path = heappop(queue)
        if here in visited:
            continue
        visited.add(here)
        wall = obstruction(here, target)
        if not wall:
            return (*path, target)
        for point in VISIBLE.get(here, CORNERS):
            if point not in visited and (here in VISIBLE or not obstruction(here, point)):
                cost = length + dist(here, point)
                heappush(queue, (cost + dist(point, target), cost, point, (*path, point)))
    return (start,)
