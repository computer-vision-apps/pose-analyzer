"""Deterministic, timestamped squat analysis in image-plane geometry."""

from collections import deque
from dataclasses import dataclass
from math import acos, degrees, exp, hypot, isfinite
from statistics import median
from typing import Iterable, Literal, Sequence, TypedDict

from backend.definition import SQUAT

JOINTS = tuple(SQUAT["joints"])
MAX_GAP_MS = 250
MIN_VISIBILITY = 0.60
Smoothing = Literal["off", "ema", "median"]
CountStatus = Literal["counted", "partial", "unassessable"]


@dataclass(frozen=True)
class Point:
    x: float
    y: float
    confidence: float


@dataclass(frozen=True)
class Frame:
    ms: int
    joints: dict[str, Point]


def angle(a: Point, b: Point, c: Point, aspect: float = 1.0) -> float | None:
    """Scale normalized x into y units before measuring the included angle."""
    x, y = (a.x - b.x) * aspect, a.y - b.y
    u, v = (c.x - b.x) * aspect, c.y - b.y
    first, second = hypot(x, y), hypot(u, v)
    if min(first, second) <= 1e-6 or not all(map(isfinite, (first, second))):
        return None
    dot = (x / first) * (u / second) + (y / first) * (v / second)
    return degrees(acos(max(-1.0, min(1.0, dot))))


def measure(
    frame: Frame, aspect: float, joints: Sequence[str] = JOINTS
) -> tuple[float | None, float | None, float, str]:
    if any(name not in frame.joints for name in joints):
        return None, None, 0.0, "missing_joints"
    points = [frame.joints[name] for name in joints]
    if any(not (0 <= p.confidence <= 1) or not all(map(isfinite, (p.x, p.y))) for p in points):
        return None, None, 0.0, "invalid_joints"
    confidence = min(p.confidence for p in points)
    if confidence < MIN_VISIBILITY or any(not (0 <= p.x <= 1 and 0 <= p.y <= 1) for p in points):
        return None, None, confidence, "low_visibility"
    shoulder, hip, knee, ankle = points
    angles = angle(hip, knee, ankle, aspect), angle(shoulder, hip, knee, aspect)
    if None in angles:
        return None, None, confidence, "invalid_geometry"
    return *angles, confidence, "assessable"


class Window(TypedDict):
    start_ms: int
    end_ms: int
    reason: str


class Filter:
    def __init__(self, mode: Smoothing):
        self.mode = mode
        self.values: deque[tuple[int, float]] = deque()

    def apply(self, ms: int, value: float) -> float:
        if self.mode == "ema" and self.values:
            last, previous = self.values.pop()
            value = previous + (1 - exp(-(ms - last) / 90)) * (value - previous)
        self.values.append((ms, value))
        while len(self.values) > 1 and ms - self.values[0][0] > (180 if self.mode == "median" else 0):
            self.values.popleft()
        return median(v for _, v in self.values) if self.mode == "median" else value


class LandmarkFilter:
    def __init__(self, mode: Smoothing, joints: Sequence[str] = JOINTS):
        self.axes = {name: (Filter(mode), Filter(mode)) for name in joints}

    def reset(self) -> None:
        for x, y in self.axes.values():
            x.values.clear()
            y.values.clear()

    def apply(self, frame: Frame) -> Frame:
        points = {}
        for name, (x, y) in self.axes.items():
            point = frame.joints[name]
            points[name] = Point(x.apply(frame.ms, point.x), y.apply(frame.ms, point.y), point.confidence)
        return Frame(frame.ms, points)


class Squat:
    """A cycle needs a fresh standing anchor and a continuous valid bottom."""

    def __init__(self, definition=SQUAT):
        self.rules = definition
        self.state = "seeking_up"
        self.standing_since: int | None = None
        self.started = 0
        self.bottom: int | None = None
        self.risen = False
        self.reps: list[dict[str, int]] = []

    def reset(self) -> None:
        self.state = "seeking_up"
        self.standing_since = None
        self.bottom = None
        self.risen = False

    def step(self, ms: int, knee: float, hip: float) -> None:
        d = self.rules
        standing = knee >= d["standing"] and hip >= d["extended"]
        if self.state == "seeking_up":
            if not standing:
                self.standing_since = None
            elif self.standing_since is None:
                self.standing_since = ms
            elif ms - self.standing_since >= d["anchorMs"]:
                self.state = "up"
        elif self.state == "up":
            if knee <= d["descent"]:
                self.started = ms
                self.state = "descending"
        elif ms - self.started > d["maxMs"]:
            self.reset()
        elif standing:
            if self.risen and self.bottom is not None and ms - self.started >= d["minMs"]:
                self.reps.append({"start_ms": self.started, "bottom_ms": self.bottom, "end_ms": ms})
            self.reset()
            self.standing_since = ms
        elif self.state == "descending" and knee <= d["bottom"] and hip <= d["flexed"]:
            self.state = "down"
            self.bottom = ms
        elif self.state == "down" and knee >= d["ascent"]:
            if self.bottom is not None and ms - self.bottom >= d["holdMs"]:
                self.state = "ascending"
                self.risen = True
            else:
                self.state = "descending"
                self.bottom = None
        elif self.state == "ascending" and knee <= d["bottom"]:
            self.state = "down"
            self.bottom = ms if hip <= d["flexed"] else None
            self.risen = False


def analyze(frames: Iterable[Frame], duration_ms: int, *, aspect: float = 1.0, smoothing: Smoothing = "ema",
            rules: dict = SQUAT, frontal_ms: set[int] | None = None) -> dict:
    if duration_ms < 1 or not isfinite(aspect) or aspect <= 0 or smoothing not in ("off", "ema", "median"):
        raise ValueError("Invalid analysis parameters")
    squat = Squat(rules)
    joints = rules["joints"]
    landmarks = LandmarkFilter(smoothing, joints)
    samples, transitions = [], []
    windows: list[Window] = []
    previous: int | None = None
    previous_reason = "sampling_gap"

    def cover(start: int, end: int, reason: str) -> None:
        if end <= start:
            return
        if windows and windows[-1]["reason"] == reason:
            windows[-1]["end_ms"] = end
        else:
            windows.append({"start_ms": start, "end_ms": end, "reason": reason})

    def cover_until(ms: int) -> None:
        if previous is None:
            cover(0, ms, "sampling_gap")
        elif ms - previous > MAX_GAP_MS:
            cover(previous, ms, "sampling_gap")
        else:
            cover(previous, ms, previous_reason)

    for frame in frames:
        ms = frame.ms
        if not 0 <= ms < duration_ms or previous is not None and ms <= previous:
            raise ValueError("Frame timestamps must increase within the clip")
        cover_until(ms)
        before = squat.state
        if previous is not None and ms - previous > MAX_GAP_MS:
            squat.reset()
            landmarks.reset()
        knee, hip, confidence, reason = measure(frame, aspect, joints)
        if reason == "assessable" and frontal_ms and ms in frontal_ms:
            knee, hip, reason = None, None, "frontal_view"
        if reason == "assessable":
            frame = landmarks.apply(frame)
            knee, hip, _, reason = measure(frame, aspect, joints)
        if knee is None or hip is None:
            squat.reset()
            landmarks.reset()
        else:
            squat.step(ms, knee, hip)
        if squat.state != before:
            transitions.append({"ms": ms, "state": squat.state})
        samples.append({
            "ms": ms, "knee": None if knee is None else round(knee, 2), "hip": None if hip is None else round(hip, 2),
            "confidence": round(confidence, 3), "reason": reason, "state": squat.state,
            "overlay": [[round(p.x, 4), round(p.y, 4)] for p in (frame.joints[name] for name in joints)]
            if reason == "assessable" else None,
        })
        previous, previous_reason = ms, reason
    cover_until(duration_ms)
    assessable_ms, status = count_evidence(windows, duration_ms, rules["anchorMs"] + rules["minMs"], len(squat.reps))
    return {
        "algorithm": rules["id"], "smoothing": smoothing, "duration_ms": duration_ms, "rep_count": len(squat.reps),
        "count_status": status,
        "reps": squat.reps, "samples": samples, "quality_windows": windows, "transitions": transitions,
        "assessable_ms": assessable_ms,
    }


def count_evidence(
    windows: Sequence[Window], duration_ms: int, minimum_ms: int, reps: int
) -> tuple[int, CountStatus]:
    assessable_ms = longest_usable = lost = longest_lost = 0
    interrupted = False
    for window in windows:
        span = window["end_ms"] - window["start_ms"]
        if window["reason"] == "assessable":
            interrupted = interrupted or (assessable_ms > 0 and lost > 0)
            assessable_ms += span
            longest_usable = max(longest_usable, span)
            lost = 0
        else:
            lost += span
            longest_lost = max(longest_lost, lost)
    if longest_usable < minimum_ms and reps == 0:
        return assessable_ms, "unassessable"
    if not interrupted and assessable_ms * 10 >= duration_ms * 9 and longest_lost <= MAX_GAP_MS:
        return assessable_ms, "counted"
    return assessable_ms, "partial"
