"""Pinned MediaPipe CPU landmarker and optional model setup."""

from hashlib import sha256
from os import link
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

from backend.definition import SQUAT
from backend.pose import JOINTS, Frame, Point

ROOT = Path(__file__).resolve().parents[1]
MODEL_PATH = ROOT / ".local" / "pose_landmarker_lite.task"
MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
    "pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
)
MODEL_SIZE = 5_777_746
MODEL_SHA256 = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a"
MODEL = {
    "name": "MediaPipe BlazePose GHUM Lite", "artifact_version": 1, "sha256": MODEL_SHA256,
    "license": "Apache-2.0", "runtime": "mediapipe==1.2.3", "delegate": "CPU",
    "detection_threshold": 0.5, "presence_threshold": 0.5, "tracking_threshold": 0.5,
    "model_card": "https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf",
}
INDICES = {side: SQUAT[side] for side in ("left", "right")}


class ModelUnavailable(Exception):
    pass


def verify(data: bytes) -> bytes:
    if len(data) != MODEL_SIZE or sha256(data).hexdigest() != MODEL_SHA256:
        raise ModelUnavailable("The model failed its SHA-256 check.")
    return data


def read_model() -> bytes:
    try:
        with MODEL_PATH.open("rb") as source:
            return verify(source.read(MODEL_SIZE + 1))
    except OSError as exc:
        raise ModelUnavailable("Run python -m backend.cli setup-model first.") from exc


def setup_model() -> None:
    try:
        read_model()
        return
    except ModelUnavailable:
        if MODEL_PATH.exists():
            raise
    with urlopen(MODEL_URL, timeout=25) as response:
        data = verify(response.read(MODEL_SIZE + 1))
    MODEL_PATH.parent.mkdir(exist_ok=True)
    with NamedTemporaryFile(dir=MODEL_PATH.parent, delete=False, suffix=".download") as file:
        staging = Path(file.name)
    try:
        staging.write_bytes(data)
        try:
            link(staging, MODEL_PATH)
        except FileExistsError:
            read_model()
    finally:
        staging.unlink()


class Landmarker:
    def __enter__(self):
        import mediapipe as mp

        self.mp = mp
        self.detector = mp.tasks.vision.PoseLandmarker.create_from_options(mp.tasks.vision.PoseLandmarkerOptions(
            base_options=mp.tasks.BaseOptions(model_asset_buffer=read_model(), delegate=mp.tasks.BaseOptions.Delegate.CPU),
            running_mode=mp.tasks.vision.RunningMode.VIDEO, num_poses=1, output_segmentation_masks=False,
            min_pose_detection_confidence=MODEL["detection_threshold"],
            min_pose_presence_confidence=MODEL["presence_threshold"],
            min_tracking_confidence=MODEL["tracking_threshold"],
        ))
        return self

    def __exit__(self, *exc):
        self.detector.close()

    def detect(self, rgb, ms: int) -> dict[str, Frame]:
        image = self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=rgb)
        poses = self.detector.detect_for_video(image, ms).pose_landmarks
        return {side: Frame(ms, get_points(poses, side)) for side in INDICES}


def get_points(poses, side: str) -> dict[str, Point]:
    if not poses or len(poses[0]) != 33:
        return {}
    points = {}
    for name, index in zip(JOINTS, INDICES[side], strict=True):
        joint = poses[0][index]
        confidence = min(float(joint.visibility or 0), float(joint.presence or 0))
        points[name] = Point(float(joint.x), float(joint.y), confidence)
    return points
