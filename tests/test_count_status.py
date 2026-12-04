"""A set with no tracked time has no count; a tracked set with zero reps does."""

import json
from pathlib import Path

import pytest

from backend.evaluate import grouped, outcome, summary
from backend.fixtures import DURATION_MS, frames
from backend.pose import Frame, Point, analyze


def standing(ms: int) -> Frame:
    points = {"shoulder": (0.5, 0.2), "hip": (0.5, 0.5), "knee": (0.5, 0.7), "ankle": (0.5, 0.9)}
    return Frame(ms, {name: Point(x, y, 0.95) for name, (x, y) in points.items()})


def test_untracked_set_is_unassessable_and_tracked_zero_is_counted():
    untracked = analyze([Frame(ms, {}) for ms in range(0, 1000, 100)], 1000)
    assert (untracked["rep_count"], untracked["assessable_ms"]) == (0, 0)
    assert untracked["count_status"] == "unassessable"
    tracked = analyze([standing(ms) for ms in range(0, 1000, 100)], 1000)
    assert tracked["rep_count"] == 0 and tracked["assessable_ms"] > 0
    assert tracked["count_status"] == "counted"
    assert analyze(frames(), DURATION_MS)["count_status"] == "counted"


@pytest.mark.parametrize("case", json.loads(Path("fixtures/recorded.json").read_text()), ids=lambda c: c["id"])
def test_recorded_fixtures_agree_with_the_tracked_time_rule(case):
    series = [Frame(f["ms"], {k: Point(**v) for k, v in f["joints"].items()}) for f in case["frames"]]
    result = analyze(series, case["duration"], aspect=case["aspect"], smoothing="off",
                     frontal_ms=set(case["frontal_ms"]))
    tracked = any(w["reason"] == "assessable" for w in case["expected"]["off"]["windows"])
    assert result["count_status"] == ("counted" if tracked else "unassessable")


def test_evaluation_keeps_unassessable_clips_out_of_count_error():
    lost = outcome({"duration_ms": 100, "assessable_ms": 0, "reps": [], "rep_count": 0}, 3, [10, 40, 70])
    assert lost["count_status"] == "unassessable"
    assert lost["estimated"] is None and lost["absolute_error"] is None
    assert lost["missed"] == 3 and lost["recall"] == 0
    zero = outcome({"duration_ms": 100, "assessable_ms": 80, "reps": [], "rep_count": 0}, 3, [10, 40, 70])
    assert zero["count_status"] == "counted"
    assert zero["estimated"] == 0 and zero["absolute_error"] == 3
    both = summary([lost, zero])
    assert both["rep_count_mae"] == 3 and both["counted_clips"] == 1 and both["unassessable_clips"] == 1
    only_lost = summary([lost])
    assert only_lost["rep_count_mae"] is None and only_lost["unassessable_clips"] == 1
    row = {**lost, "view": "front", "speed": "slow", "lighting": "dim", "clothing": "loose",
           "label_origin": "independent_human"}
    assert grouped([row])["by"]["view"]["front"]["unassessable_clips"] == 1
