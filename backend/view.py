from math import hypot

from backend.pose import Frame, Point


def frontal(left: Frame, right: Frame, aspect: float) -> bool:
    points: list[Point] = []
    for frame in (left, right):
        for name in ("shoulder", "hip"):
            point = frame.joints.get(name)
            if point is None or not point.confidence >= 0.6:
                return False
            points.append(point)
    ls, lh, rs, rh = points
    torso = (hypot((ls.x - lh.x) * aspect, ls.y - lh.y) + hypot((rs.x - rh.x) * aspect, rs.y - rh.y)) / 2
    return torso > 1e-6 and aspect * (abs(ls.x - rs.x) + abs(lh.x - rh.x)) / (2 * torso) > 0.72
