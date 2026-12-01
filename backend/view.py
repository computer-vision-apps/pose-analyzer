from math import hypot

from backend.pose import Frame


def frontal(left: Frame, right: Frame, aspect: float) -> bool:
    points = [f.joints.get(j) for f in (left, right) for j in ("shoulder", "hip")]
    if any(p is None or not p.confidence >= 0.6 for p in points):
        return False
    ls, lh, rs, rh = points
    torso = (hypot((ls.x - lh.x) * aspect, ls.y - lh.y) + hypot((rs.x - rh.x) * aspect, rs.y - rh.y)) / 2
    return torso > 1e-6 and aspect * (abs(ls.x - rs.x) + abs(lh.x - rh.x)) / (2 * torso) > 0.72
