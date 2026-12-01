import pytest

from backend.definition import SQUAT, validate
from backend.pose import Frame, Point, analyze
from backend.view import frontal


@pytest.mark.parametrize(
    "patch", [{"standing": 92}, {"left": [11, 23, 25, 33]}, {"right": [12, 24, 24, 28]}, {"minMs": True}]
)
def test_invalid_definition(patch):
    with pytest.raises(ValueError):
        validate({**SQUAT, **patch})


def test_wide_view_interrupts_cycle():
    def side(x):
        return Frame(0, {k: Point(x, y, 1) for k, y in zip(SQUAT["joints"], [0.2, 0.4, 0.6, 0.8], strict=True)})

    assert frontal(side(0.2), side(0.8), 1)
    assert not frontal(side(0.2), side(0.21), 1)
    assert not frontal(side(0.2), Frame(0, {}), 1)
    run = analyze([side(0.2)], 100, frontal_ms={0})
    assert run["quality_windows"] == [{"start_ms": 0, "end_ms": 100, "reason": "frontal_view"}]
