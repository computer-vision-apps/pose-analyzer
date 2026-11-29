"""Versioned synthetic geometry. Expected labels come from the scripted phases."""

from math import cos, radians, sin

from backend.pose import Frame, Point

DURATION_MS = 6000
OCCLUSION = (4200, 5100)
KEYFRAMES = (
    (0, 174, 171), (450, 174, 171), (1050, 92, 98), (1350, 92, 98), (2050, 174, 171),
    (2700, 174, 171), (3150, 126, 132), (3475, 126, 132), (3900, 174, 171), (6000, 174, 171),
)
NEAR_THRESHOLD = (
    (0, 174, 171), (400, 174, 171), (740, 111, 120), (760, 100, 120), (840, 100, 120),
    (860, 111, 120), (1000, 111, 120), (1500, 174, 171), (6000, 174, 171),
)
FAST_REP = (
    (0, 174, 171), (430, 174, 171), (630, 101, 108), (720, 101, 108),
    (1050, 174, 171), (6000, 174, 171),
)


def joints(knee: float, hip: float) -> dict[str, Point]:
    knee_direction = radians(knee - 90)
    torso_direction = radians(270 - knee + hip)
    knee_xy = (0.61, 0.62)
    hip_xy = (knee_xy[0] + 0.18 * cos(knee_direction), knee_xy[1] - 0.18 * sin(knee_direction))
    shoulder_xy = (hip_xy[0] + 0.19 * cos(torso_direction), hip_xy[1] + 0.19 * sin(torso_direction))
    return {
        "shoulder": Point(*shoulder_xy, 1), "hip": Point(*hip_xy, 1),
        "knee": Point(*knee_xy, 1), "ankle": Point(0.61, 0.80, 1),
    }


def sample(ms: int, index: int, *, jitter: bool = False, case: str = "acceptance") -> Frame:
    if case == "acceptance" and OCCLUSION[0] <= ms < OCCLUSION[1]:
        return Frame(ms, {})
    keyframes = {"acceptance": KEYFRAMES, "fast": FAST_REP, "shallow": NEAR_THRESHOLD}[case]
    for (start, first_knee, first_hip), (end, last_knee, last_hip) in zip(keyframes, keyframes[1:]):
        if start <= ms <= end:
            weight = (ms - start) / (end - start)
            noise = (3 if index % 2 else -3) if jitter else 0
            return Frame(ms, joints(first_knee + weight * (last_knee - first_knee) + noise,
                                    first_hip + weight * (last_hip - first_hip)))
    raise ValueError("Fixture timestamp out of bounds")


def frames(step_ms: int = 50, *, jitter: bool = False, mixed: bool = False, case: str = "acceptance") -> list[Frame]:
    times = list(range(0, 2600, step_ms)) + list(range(2600, DURATION_MS, 100)) if mixed else range(
        0, DURATION_MS, step_ms,
    )
    return [sample(ms, index, jitter=jitter, case=case) for index, ms in enumerate(times)]


if __name__ == "__main__":
    import json
    from dataclasses import asdict

    print(json.dumps({
        "schema_version": 1, "source": "scripted_landmarks", "duration_ms": DURATION_MS,
        "expected": {"rep_count": 1, "unavailable_interval_ms": OCCLUSION},
        "frames": [asdict(frame) for frame in frames()],
    }, indent=2))