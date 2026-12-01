"""The child process owns bounded, local decoding and model inference."""

import io
from contextlib import nullcontext
from math import ceil
from time import perf_counter

from backend.definition import SQUAT
from backend.model import INDICES, MODEL, Landmarker
from backend.pose import Frame, Smoothing, analyze, measure
from backend.view import frontal

MAX_BYTES = 24 * 1024 * 1024
MAX_DURATION_MS = 60_000
MAX_DECODED_FRAMES = 3600
MAX_OUTPUT_BYTES = 768 * 1024
MAX_WORK_SECONDS = 60
MAX_INPUT_EDGE = 1920
MAX_INPUT_PIXELS = 1920 * 1080
INFERENCE_EDGE = 640
SAMPLE_FPS = 15


class VideoError(Exception):
    pass


def container_format(data: bytes) -> str:
    if data[4:8] == b"ftyp":
        return "mov"
    if data[:4] == b"\x1a\x45\xdf\xa3" and b"\x42\x82\x84webm" in data[:128]:
        return "webm"
    raise VideoError("unsupported_video")


def refuse_external_file(*_args):
    raise OSError("External media references are disabled")


def video_stream(container, media_type: str):
    codecs = {"mov": {"h264"}, "webm": {"vp8", "vp9"}}
    videos, audio = container.streams.video, container.streams.audio
    if len(videos) != 1 or len(audio) > 1 or len(container.streams) != len(videos) + len(audio):
        raise VideoError("unsupported_video")
    stream = videos[0]
    if stream.codec_context.name not in codecs[media_type]:
        raise VideoError("unsupported_video")
    aspect = stream.sample_aspect_ratio
    if aspect is not None and aspect.numerator not in (0, aspect.denominator):
        raise VideoError("unsupported_video")
    validate_dimensions(stream.width, stream.height)
    fps = float(stream.average_rate or stream.base_rate or 0)
    if not 4 <= fps <= 60:
        raise VideoError("video_limits")
    stream_duration = None if stream.duration is None else round(float(stream.duration * stream.time_base) * 1000)
    total_duration = stream_duration or round((container.duration or 0) / 1000)
    if not 0 < total_duration <= MAX_DURATION_MS:
        raise VideoError("video_limits")
    return stream, fps, total_duration


def validate_dimensions(width: int, height: int) -> None:
    if not 32 <= min(width, height) <= max(width, height) <= MAX_INPUT_EDGE or width * height > MAX_INPUT_PIXELS:
        raise VideoError("video_limits")


def rounded_percentile(values: list[float], fraction: float) -> float | None:
    if not values:
        return None
    return round(sorted(values)[ceil(fraction * len(values)) - 1], 2)


def decode(container, stream, detector):
    import cv2

    cv2.setNumThreads(1)
    stream.thread_count = 2
    stream.codec_context.options = {**stream.codec_context.options, "max_pixels": str(MAX_INPUT_PIXELS)}
    sides: dict[str, list[Frame]] = {side: [] for side in INDICES}
    times = []
    origin = previous = None
    next_sample = 0.0
    dimensions = (stream.width, stream.height)
    for index, frame in enumerate(container.decode(stream), start=1):
        if index > MAX_DECODED_FRAMES:
            raise VideoError("video_limits")
        if frame.is_corrupt or frame.pts is None or frame.time_base is None:
            raise VideoError("invalid_video")
        if (frame.width, frame.height) != dimensions or frame.rotation % 360 != 0:
            raise VideoError("unsupported_video")
        stamp = round(float(frame.pts * frame.time_base) * 1000)
        if origin is None:
            origin = stamp
        ms = stamp - origin
        if ms >= MAX_DURATION_MS or previous is not None and ms - previous < 15:
            raise VideoError("video_limits")
        previous = ms
        if ms < next_sample:
            continue
        next_sample = (int(ms * SAMPLE_FPS / 1000) + 1) * 1000 / SAMPLE_FPS
        rgb = frame.to_ndarray(format="rgb24")
        scale = min(1.0, INFERENCE_EDGE / max(dimensions))
        if scale < 1:
            rgb = cv2.resize(rgb, tuple(round(size * scale) for size in dimensions), interpolation=cv2.INTER_AREA)
        started = perf_counter()
        landmarks = detector.detect(rgb, ms)
        times.append((perf_counter() - started) * 1000)
        for side, landmarks_frame in landmarks.items():
            sides[side].append(landmarks_frame)
    if previous is None:
        raise VideoError("invalid_video")
    return sides, times, previous, index


def analyze_video(data: bytes, smoothing: Smoothing, detector=None, rules=SQUAT) -> dict:
    if not data or len(data) > MAX_BYTES:
        raise VideoError("video_limits")
    media_type = container_format(data)
    import av

    started = perf_counter()
    try:
        with av.open(io.BytesIO(data), format=media_type, io_open=refuse_external_file,
                     options={"enable_drefs": "0", "protocol_whitelist": "file", "err_detect": "explode"}) as container:
            stream, fps, declared_ms = video_stream(container, media_type)
            with (Landmarker() if detector is None else nullcontext(detector)) as active:
                sides, times, final_ms, decoded_frames = decode(container, stream, active)
            width, height = stream.width, stream.height
    except av.error.FFmpegError as exc:
        raise VideoError("invalid_video") from exc
    duration_ms = final_ms + round(1000 / fps)
    if abs(duration_ms - declared_ms) > max(250, 2 * 1000 / fps):
        raise VideoError("invalid_video")
    if duration_ms > MAX_DURATION_MS:
        raise VideoError("video_limits")
    aspect = width / height

    def quality(side: str) -> float:
        return sum(confidence for frame in sides[side] for _, _, confidence, reason in [measure(frame, aspect)]
                   if reason == "assessable")

    selected = max(sides, key=quality)
    frontal_ms = {left.ms for left, right in zip(sides["left"], sides["right"], strict=True) if frontal(left, right, aspect)}
    result = analyze(sides[selected], duration_ms, aspect=aspect, smoothing=smoothing, rules=rules, frontal_ms=frontal_ms)
    result.update(model=MODEL, source="video", media={
        "width": width, "height": height, "side": selected if result["assessable_ms"] else None,
        "decoded_frames": decoded_frames, "sampled_frames": len(times), "nominal_fps": round(fps, 3),
        "inference_p50_ms": rounded_percentile(times, 0.5), "inference_p95_ms": rounded_percentile(times, 0.95),
        "analysis_ms": round((perf_counter() - started) * 1000, 2),
    })
    return result
