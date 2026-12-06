"""Run local pose analysis or install the verified model artifact."""

import argparse
import asyncio
import json
import os
import stat
import sys
from pathlib import Path

from backend.fixtures import DURATION_MS, frames
from backend.model import MODEL_PATH, ModelUnavailable, setup_model
from backend.pose import analyze
from backend.process import run_video
from backend.video import MAX_BYTES, VideoError


def read_video_file(path: Path) -> bytes:
    if path.is_symlink() or not path.is_file():
        raise VideoError("Use a local regular MP4 or WebM file.")
    with path.open("rb") as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= MAX_BYTES:
            raise VideoError("Video must be between 1 byte and 24 MiB.")
        content = source.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise VideoError("Video must be at most 24 MiB.")
    return content


def report(result: dict) -> dict:
    return {key: value for key, value in result.items() if key not in ("samples", "transitions")}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("setup-model", help="Download the pinned model and verify SHA-256")
    video = commands.add_parser("video", help="Analyze a local MP4 or WebM clip")
    video.add_argument("clip", type=Path)
    demo = commands.add_parser("demo", help="Replay the timestamped synthetic acceptance fixture")
    for command in (video, demo):
        command.add_argument("--smoothing", choices=("off", "ema", "median"), default="ema")
    args = parser.parse_args()
    try:
        if args.command == "setup-model":
            setup_model()
            print(f"Verified model at {MODEL_PATH}")
        else:
            result = (analyze(frames(), DURATION_MS, smoothing=args.smoothing) if args.command == "demo"
                      else asyncio.run(run_video(read_video_file(args.clip), args.smoothing)))
            print(json.dumps(report(result), indent=2, allow_nan=False))
    except (OSError, ModelUnavailable, VideoError) as exc:
        print(f"pose-analyzer: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
