"""Fill in these functions and run the reader exercises with pytest."""


def angle_degrees(
    a: tuple[float, float],
    b: tuple[float, float],
    c: tuple[float, float],
    aspect: float = 1.0,
) -> float | None:
    """Return the included angle at b, or None for a degenerate vector."""
    raise NotImplementedError


def smooth_ema(samples: list[tuple[int, float]], tau_ms: float) -> list[float]:
    """Smooth timestamped values. The first output equals the first input."""
    raise NotImplementedError


def low_angle_events(angles: list[float], enter_at: float, leave_at: float) -> int:
    """Start high and count each transition into the low state."""
    raise NotImplementedError


def match_events(predicted: list[int], reference: list[int], tolerance_ms: int) -> tuple[list[int], int, int]:
    """Return signed offsets, missed count and extra count using chronological one-to-one matching."""
    raise NotImplementedError


def view_score(
    left_shoulder: tuple[float, float],
    left_hip: tuple[float, float],
    right_shoulder: tuple[float, float],
    right_hip: tuple[float, float],
    aspect: float = 1.0,
) -> float | None:
    """Divide mean projected width by mean torso length, or return None for a degenerate torso."""
    raise NotImplementedError
