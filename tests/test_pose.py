import unittest

from backend.fixtures import DURATION_MS, frames, joints
from backend.pose import Frame, Point, analyze, angle, measure


class GeometryTests(unittest.TestCase):
    def test_known_angles_and_aspect(self):
        center = Point(0, 0, 1)
        right, down, left = Point(1, 0, 1), Point(0, 1, 1), Point(-1, 0, 1)
        for first, second, expected in ((right, down, 90), (right, left, 180), (right, right, 0)):
            self.assertAlmostEqual(angle(first, center, second), expected)
        self.assertAlmostEqual(angle(right, center, Point(0.5, 1, 1), 2), 45)
        knee, hip, _, _ = measure(Frame(0, joints(93, 117)), 1)
        self.assertAlmostEqual(knee, 93)
        self.assertAlmostEqual(hip, 117)

    def test_missing_degenerate_and_nonfinite(self):
        self.assertEqual(measure(Frame(0, {}), 1)[-1], "missing_joints")
        self.assertIsNone(angle(Point(1e-8, 0, 1), Point(0, 0, 1), Point(1, 0, 1)))
        points = joints(90, 100)
        points["ankle"] = points["knee"]
        self.assertEqual(measure(Frame(0, points), 1)[-1], "invalid_geometry")
        points["ankle"] = Point(float("nan"), 0.5, 1)
        self.assertEqual(measure(Frame(0, points), 1)[-1], "invalid_joints")
        points["ankle"] = Point(0.6, 0.8, 0.2)
        self.assertEqual(measure(Frame(0, points), 1)[-1], "low_visibility")


class SquatTests(unittest.TestCase):
    def test_acceptance_sampling_jitter_and_determinism(self):
        for samples in (frames(), frames(100), frames(50, mixed=True), frames(40, jitter=True)):
            with self.subTest(samples=len(samples)):
                first = analyze(samples, DURATION_MS)
                self.assertEqual(first, analyze(samples, DURATION_MS))
                self.assertEqual(first["rep_count"], 1)
                self.assertTrue(any(w["reason"] == "missing_joints" for w in first["quality_windows"]))
                self.assertTrue(all(s["overlay"] is None and s["knee"] is None
                                    for s in first["samples"] if s["reason"] != "assessable"))
        result = analyze(frames(), DURATION_MS)
        self.assertEqual(result["assessable_ms"], 5100)
        self.assertIn({"start_ms": 4200, "end_ms": 5100, "reason": "missing_joints"}, result["quality_windows"])

    def test_cut_clip_and_occluded_cycle(self):
        fixture = frames()
        through_bottom = [frame for frame in fixture if frame.ms < 1450]
        self.assertEqual(analyze(through_bottom, 1450)["rep_count"], 0)
        hidden = [Frame(f.ms, {}) if 950 <= f.ms < 1200 else f for f in fixture]
        self.assertEqual(analyze(hidden, DURATION_MS)["rep_count"], 0)
        dropped = [f for f in fixture if not 950 <= f.ms < 1400]
        self.assertEqual(analyze(dropped, DURATION_MS)["rep_count"], 0)

    def test_no_cycle_from_bottom_or_short_spike(self):
        starts_crouched = [f for f in frames() if f.ms >= 1100]
        self.assertEqual(analyze(starts_crouched, DURATION_MS)["rep_count"], 0)
        fast = [Frame(i * 50, joints(knee, knee)) for i, knee in enumerate(
            [175, 175, 175, 175, 140, 90, 90, 125, 175, 175],
        )]
        self.assertEqual(analyze(fast, 500, smoothing="off")["rep_count"], 0)

    def test_reject_non_increasing_timestamps(self):
        with self.assertRaises(ValueError):
            analyze([Frame(0, {}), Frame(0, {})], 100)
