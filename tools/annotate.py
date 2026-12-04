"""Mark returns to standing on the original video without seeing model estimates."""

import argparse
import json
from hashlib import sha256
from pathlib import Path

from backend.cli import read_video_file
from backend.evaluate import Clip


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clip", type=Path)
    parser.add_argument("output", type=Path, help="New annotation manifest; place the clip beneath its directory")
    for key in ("id", "reviewer-code", "source-and-rights", "view", "speed", "clothing", "lighting"):
        parser.add_argument("--" + key, required=True)
    parser.add_argument("--origin", required=True, choices=("independent_human", "author_draft", "program_derived"),
                        help="Who made these marks. Only independent_human marks feed accuracy figures")
    parser.add_argument("--blinded", action="store_true", help="You have not seen the estimates")
    args = parser.parse_args()
    if args.origin == "independent_human" and not args.blinded:
        parser.error("independent_human marks need --blinded: label before seeing any model estimate.")
    if args.origin == "program_derived" and args.blinded:
        parser.error("program_derived marks cannot be blinded human marks.")
    relative = args.clip.resolve().relative_to(args.output.parent.resolve())
    if args.output.exists():
        parser.error("Choose a new output file to preserve previous annotations.")
    digest = sha256(read_video_file(args.clip)).hexdigest()
    import cv2

    video = cv2.VideoCapture(str(args.clip))
    marks = []
    try:
        if not video.isOpened():
            raise ValueError("Cannot open clip")
        print("Space: next frame. M: mark standing return and advance. U: undo. Q: discard.")
        while True:
            ok, image = video.read()
            if not ok:
                break
            ms = round(video.get(cv2.CAP_PROP_POS_MSEC))
            cv2.imshow("Blind count", image)
            key = cv2.waitKey(0) & 255
            while key not in (32, ord("m"), ord("q")):
                if key == ord("u") and marks:
                    marks.pop()
                key = cv2.waitKey(0) & 255
            if key == ord("q"):
                return
            if key == ord("m"):
                marks.append(ms)
        if input(f"Save {len(marks)} completions? [y/N] ").lower() != "y":
            return
        clip = Clip(
            id=args.id,
            path=relative.as_posix(),
            sha256=digest,
            source_and_rights=args.source_and_rights,
            scenario=args.view,
            reviewer_code=args.reviewer_code,
            reviewer_blinded=args.blinded,
            label_origin=args.origin,
            count=len(marks),
            completion_ms=marks,
            view=args.view,
            speed=args.speed,
            clothing=args.clothing,
            lighting=args.lighting,
        )
        with args.output.open("x", encoding="utf-8") as output:
            json.dump({"schema_version": 1, "clips": [clip.model_dump()]}, output, indent=2)
    finally:
        video.release()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
