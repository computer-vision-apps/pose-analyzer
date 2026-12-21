import json
from pathlib import Path

import pytest

from backend.evaluate import grouped, outcome, replay_capture
from backend.pose import Frame, Point
from tools.golden import reference


@pytest.mark.parametrize("case", json.loads(Path("fixtures/recorded.json").read_text()), ids=lambda c: c["id"])
def test_browser_landmarks_and_view_windows(case):
    frames = [Frame(f["ms"], {k: Point(**v) for k, v in f["joints"].items()}) for f in case["frames"]]
    for mode, expected in case["expected"].items():
        assert reference(frames, case["duration"], case["aspect"], mode, set(case["frontal_ms"])) == expected


def test_evaluation_rejects_drift_and_breaks_out_misses():
    capture = {
        "frames": [],
        "aspect": 1,
        "duration": 100,
        "frontal_ms": [],
        "settings": {"default": {"duration_ms": 101}},
    }
    with pytest.raises(ValueError, match="disagree"):
        replay_capture(capture, "default", None)
    row = outcome({"duration_ms": 100, "assessable_ms": 80, "reps": [], "rep_count": 0,
                   "count_status": "counted"}, 1, [50])
    conditions = {"view": "front", "speed": "slow", "lighting": "dim", "clothing": "loose"}
    result = grouped([{**row, **conditions, "label_origin": "independent_human"}])
    assert result["by"]["lighting"]["dim"]["missed"] == 1
    assert result["by"]["view"]["front"]["rep_count_mae"] == 1
