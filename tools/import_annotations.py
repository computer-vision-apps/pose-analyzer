"""Import a reviewer's own spreadsheet of squat completion times as an annotation manifest.

The CSV needs these columns, one row per clip, and nothing else (so a column of model estimates cannot slip in):
id, file, view, speed, clothing, lighting, source_and_rights, completion_seconds
`completion_seconds` lists the times the reviewer saw the person return to standing, separated by semicolons.
Leave it empty for a clip with no completed squat. Clip files must sit beneath the output manifest's folder.
"""

import argparse
import csv
import json
from hashlib import sha256
from pathlib import Path

from backend.cli import read_video_file
from backend.evaluate import Clip, LabelOrigin, Manifest, check_unique, clip_data, clip_path
from backend.video import VideoError

COLUMNS = ("id", "file", "view", "speed", "clothing", "lighting", "source_and_rights", "completion_seconds")


def parse_marks(text: str) -> list[int]:
    try:
        return [round(float(part) * 1000) for part in text.split(";") if part.strip()]
    except ValueError as exc:
        raise ValueError("Completion times must be numbers in seconds.") from exc


def import_marks(csv_path: Path, output: Path, *, reviewer_code: str, origin: LabelOrigin, blinded: bool) -> dict:
    if output.exists():
        raise ValueError("Choose a new output file to preserve previous annotations.")
    directory = output.parent.resolve()
    with csv_path.open(encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source)
        if reader.fieldnames is None or set(reader.fieldnames) != set(COLUMNS):
            raise ValueError("The CSV columns must be exactly: " + ", ".join(COLUMNS))
        rows = list(reader)
    clips = []
    for row in rows:
        marks = parse_marks(row["completion_seconds"] or "")
        draft = dict(id=row["id"], path=row["file"], sha256="0" * 64, source_and_rights=row["source_and_rights"],
                     scenario=row["view"], view=row["view"], speed=row["speed"], clothing=row["clothing"],
                     lighting=row["lighting"], reviewer_code=reviewer_code, reviewer_blinded=blinded,
                     label_origin=origin, count=len(marks), completion_ms=marks)
        try:
            digest = sha256(read_video_file(clip_path(Clip.model_validate(draft), directory))).hexdigest()
        except VideoError as exc:
            raise ValueError(str(exc)) from exc
        clip = Clip.model_validate({**draft, "sha256": digest})
        clip_data(clip, directory)
        clips.append(clip)
    manifest = check_unique(Manifest(schema_version=1, clips=clips))
    document = manifest.model_dump(mode="json")
    with output.open("x", encoding="utf-8") as saved:
        json.dump(document, saved, indent=2)
    return document


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("marks", type=Path, help="CSV of completion times")
    parser.add_argument("output", type=Path, help="New manifest; clips live beneath its folder")
    parser.add_argument("--reviewer-code", required=True, help="Coded reviewer name, such as r1")
    parser.add_argument("--origin", required=True, choices=("independent_human", "author_draft", "program_derived"))
    parser.add_argument("--blinded", action="store_true", help="The reviewer labeled without seeing model estimates")
    args = parser.parse_args()
    try:
        document = import_marks(args.marks, args.output, reviewer_code=args.reviewer_code, origin=args.origin,
                                blinded=args.blinded)
    except (ValueError, OSError) as exc:
        parser.exit(1, f"Annotation import error: {exc}\n")
    print(f"Wrote {len(document['clips'])} clips to {args.output} ({args.origin})")


if __name__ == "__main__":
    main()
