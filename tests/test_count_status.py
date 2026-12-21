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
    assert analyze(frames(), DURATION_MS)["count_status"] == "partial"


def test_short_fragments_large_edge_gaps_and_an_interruption():
    series = [standing(ms) for ms in range(0, 6000, 100)]

    def tracking(has_tracking):
        return analyze([f if has_tracking(f.ms) else Frame(f.ms, {}) for f in series], 6000)

    one = tracking(lambda ms: ms == 300)
    assert (one["count_status"], one["assessable_ms"]) == ("unassessable", 100)
    assert tracking(lambda ms: ms % 1000 == 300)["count_status"] == "unassessable"
    assert tracking(lambda ms: ms < 1000)["count_status"] == "partial"
    assert tracking(lambda ms: ms != 1000)["count_status"] == "partial"
    assert tracking(lambda ms: ms >= 100)["count_status"] == "counted"
    assert tracking(lambda ms: ms >= 300)["count_status"] == "partial"


@pytest.mark.parametrize("case", json.loads(Path("fixtures/recorded.json").read_text()), ids=lambda c: c["id"])
def test_recorded_fixtures_distinguish_tracking_evidence(case):
    series = [Frame(f["ms"], {k: Point(**v) for k, v in f["joints"].items()}) for f in case["frames"]]
    result = analyze(series, case["duration"], aspect=case["aspect"], smoothing="off",
                     frontal_ms=set(case["frontal_ms"]))
    expected = {"bodyweight": "counted", "obstruction": "unassessable", "bodyweight-frames": "partial"}
    assert result["count_status"] == expected[case["id"]]


def test_evaluation_keeps_unassessable_clips_out_of_count_error():
    lost = outcome(analyze([Frame(ms, {}) for ms in range(0, 1000, 100)], 1000), 3, [10, 40, 70])
    assert lost["count_status"] == "unassessable"
    assert lost["estimated"] is None and lost["absolute_error"] is None
    assert lost["missed"] == 3 and lost["recall"] == 0
    zero = outcome(analyze([standing(ms) for ms in range(0, 1000, 100)], 1000), 3, [10, 40, 70])
    assert zero["count_status"] == "counted"
    assert zero["estimated"] == 0 and zero["absolute_error"] == 3
    both = summary([lost, zero])
    assert both["rep_count_mae"] == 3 and both["counted_clips"] == 1 and both["unassessable_clips"] == 1
    only_lost = summary([lost])
    assert only_lost["rep_count_mae"] is None and only_lost["unassessable_clips"] == 1
    partial = outcome(analyze(frames(), DURATION_MS), 2, [1950, 5750])
    assert partial["estimated"] is None and partial["observed_complete_reps"] == 1
    combined = summary([zero, lost, partial])
    assert combined["counted_clips"] == combined["unassessable_clips"] == combined["partial_clips"] == 1
    row = {**lost, "view": "front", "speed": "slow", "lighting": "dim", "clothing": "loose",
           "label_origin": "independent_human"}
    assert grouped([row])["by"]["view"]["front"]["unassessable_clips"] == 1
