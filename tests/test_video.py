import tempfile
import unittest
from functools import lru_cache
from importlib.util import find_spec
from pathlib import Path

from backend.fixtures import frames
from backend.model import ModelUnavailable, verify
from backend.pose import Frame, Point
from backend.video import VideoError, analyze_video, container_format


class AdmissionTests(unittest.TestCase):
    def test_format_signatures(self):
        self.assertEqual(container_format(b"\x00\x00\x00\x18ftypisom"), "mov")
        self.assertEqual(container_format(b"\x1a\x45\xdf\xa3\x42\x82\x84webm"), "webm")
        with self.assertRaisesRegex(VideoError, "unsupported_video"):
            container_format(b"\x1a\x45\xdf\xa3\x42\x82\x88matroska")

    def test_reject_changed_model(self):
        with self.assertRaisesRegex(ModelUnavailable, "SHA-256"):
            verify(b"corrupt")


class ScriptedDetector:
    def __init__(self):
        self.source = {frame.ms: frame.joints for frame in frames(1)}

    def detect(self, rgb, ms):
        # Equal angles at 4:3 resolution after the projection correction.
        points = {name: Point(0.5 + (p.x - 0.5) * 0.75, p.y, p.confidence)
                  for name, p in self.source[ms].items()}
        return {"left": Frame(ms, points), "right": Frame(ms, {})}


@lru_cache(1)
def generated_video() -> bytes:
    from tools.sample_media import synthetic_images, write_mp4

    with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parents[1] / ".local") as folder:
        path = Path(folder) / "scene.mp4"
        write_mp4(path, synthetic_images(blank=True))
        return path.read_bytes()


@unittest.skipUnless(all(find_spec(package) for package in ("av", "cv2")), "Optional media stack is not installed")
class MediaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        (Path(__file__).resolve().parents[1] / ".local").mkdir(exist_ok=True)

    def test_actual_decode_and_scripted_landmark_adapter(self):
        media = generated_video()
        result = analyze_video(media, "ema", ScriptedDetector())
        self.assertEqual(result["duration_ms"], 6000)
        self.assertEqual(result["rep_count"], 1)
        self.assertEqual(result["media"]["side"], "left")
        self.assertEqual(result["media"]["decoded_frames"], 150)
        self.assertLessEqual(result["media"]["sampled_frames"], 90)
        self.assertTrue(any(window["reason"] == "missing_joints" for window in result["quality_windows"]))

    def test_truncated_video_is_not_a_zero_count(self):
        media = generated_video()
        with self.assertRaisesRegex(VideoError, "invalid_video"):
            analyze_video(media[:len(media) // 2], "ema", ScriptedDetector())
