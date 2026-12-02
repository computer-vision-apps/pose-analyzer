import pytest

from exercises.pose_exercises import angle_degrees, low_angle_events, match_events, smooth_ema, view_score

pytestmark = pytest.mark.exercise


def test_angle_degrees():
    assert angle_degrees((1, 0), (0, 0), (0.5, 1), aspect=2) == pytest.approx(45)
    assert angle_degrees((0, 0), (0, 0), (0, 1)) is None


def test_smooth_ema():
    assert smooth_ema([], 100) == []
    assert smooth_ema([(0, 0), (100, 100), (200, 100)], 100) == pytest.approx([0, 63.212056, 86.466472])


def test_low_angle_events():
    assert low_angle_events([162, 104, 108, 103, 120, 114, 105], 105, 120) == 2
    assert low_angle_events([], 105, 120) == 0


def test_match_events():
    assert match_events([100, 2020, 7050], [2000, 5000, 7000], 1000) == ([20, 50], 1, 1)
    assert match_events([900, 1100], [1000], 100) == ([-100], 0, 1)


def test_view_score():
    assert view_score((0.3, 0.25), (0.3, 0.65), (0.7, 0.25), (0.7, 0.65)) == pytest.approx(1)
    assert view_score((0.3, 0.25), (0.3, 0.25), (0.7, 0.25), (0.7, 0.25)) is None
