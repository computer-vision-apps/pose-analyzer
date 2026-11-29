"""Generate a synthetic video or transcode a checksum-pinned public fixture."""

import argparse
from fractions import Fraction
from hashlib import sha256
from itertools import chain, islice
import json
from pathlib import Path

import av

from backend.fixtures import DURATION_MS, sample

WIDTH, HEIGHT, FPS = 640, 480, 25
MANIFEST = Path(__file__).resolve().parents[1] / "fixtures" / "media.json"


def write_mp4(path: Path, images, size=(WIDTH, HEIGHT), fps=FPS) -> None:
    with av.open(str(path), "w", format="mp4", options={"movflags": "faststart"}) as video:
        stream = video.add_stream("libx264", rate=fps)
        stream.width, stream.height = size
        stream.pix_fmt = "yuv420p"
        stream.options = {"preset": "veryfast", "crf": "23", "threads": "2"}
        for index, image in enumerate(images):
            frame = av.VideoFrame.from_ndarray(image, format="rgb24")
            frame.pts = index
            frame.time_base = Fraction(1, fps)
            video.mux(stream.encode(frame))
        video.mux(stream.encode())


def synthetic_images(*, blank: bool = False, seconds: int = 6):
    import cv2
    import numpy as np

    for index in range(seconds * FPS):
        image = np.full((HEIGHT, WIDTH, 3), (18, 35, 31), dtype=np.uint8)
        if not blank:
            points = sample(index * 1000 // FPS % DURATION_MS, index).joints
            cv2.line(image, (110, 384), (520, 384), (115, 156, 145), 2)
            positions = [(round(HEIGHT * (p.x - 0.5) + WIDTH / 2), round(p.y * HEIGHT)) for p in points.values()]
            for first, second in zip(positions, positions[1:]):
                cv2.line(image, first, second, (123, 235, 197), 6, lineType=cv2.LINE_AA)
            for position in positions:
                cv2.circle(image, position, 6, (222, 255, 245), -1, lineType=cv2.LINE_AA)
        yield image


def public_images(source: Path, fixture: dict):
    import cv2

    start, end = fixture["start"], fixture["end"]
    size = tuple(fixture["size"])
    target = 0
    last = None
    with av.open(str(source), "r", format=fixture["format"]) as video:
        for frame in video.decode(video.streams.video[0]):
            stamp = float(frame.pts * frame.time_base)
            while last is not None and start + target / FPS < min(stamp - 0.001, end):
                yield last
                target += 1
            if stamp >= end:
                break
            last = cv2.resize(frame.to_ndarray(format="rgb24"), size, interpolation=cv2.INTER_AREA)
    while last is not None and start + target / FPS < end:
        yield last
        target += 1


def main():
    fixtures = json.loads(MANIFEST.read_text(encoding="utf-8"))["public_fixtures"]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--blank", action="store_true")
    parser.add_argument("--fixture", choices=fixtures)
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Choose a new output path.")
    if args.fixture:
        if args.source is None or args.blank:
            parser.error("Use --source with a public fixture and omit --blank.")
        fixture = fixtures[args.fixture]
        with args.source.open("rb") as source:
            checksum = sha256(source.read(15_000_001)).hexdigest()
        if checksum != fixture["sha256"]:
            parser.error("The public source bytes do not match the fixture checksum.")
        images = public_images(args.source, fixture)
        if fixture.get("reverse"):
            forward = list(images)
            images = chain(forward, islice(reversed(forward), 1, None))
        write_mp4(args.output, images, tuple(fixture["size"]))
    else:
        if args.source is not None:
            parser.error("Choose a --fixture for the supplied source.")
        write_mp4(args.output, synthetic_images(blank=args.blank))


if __name__ == "__main__":
    main()
