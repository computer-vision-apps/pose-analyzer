"""Compare extra smoothing on a fixed synthetic suite or independent clip annotations."""

import argparse
import asyncio
import json
import re
from hashlib import sha256
from pathlib import Path
from statistics import mean, median

from pydantic import BaseModel, ConfigDict, Field

from backend.cli import read_video_file
from backend.definition import SQUAT
from backend.fixtures import DURATION_MS, frames
from backend.pose import Frame, Point, Smoothing, analyze
from backend.process import run_video
from backend.video import VideoError

PRESETS: tuple[Smoothing, ...] = ("off", "ema", "median")
# IDs, sampling interval, jitter, mixed rate, motion script, expected completion times in ms.
SYNTHETIC: tuple[tuple[str, int, bool, bool, str, list[int]], ...] = (
    ("acceptance_20hz", 50, False, False, "acceptance", [1931]),
    ("acceptance_10hz", 100, False, False, "acceptance", [1931]),
    ("acceptance_mixed", 50, False, True, "acceptance", [1931]),
    ("acceptance_jitter", 40, True, False, "acceptance", [1931]),
    ("fast_single", 20, False, False, "fast", [987]),
    ("shallow_threshold_jitter", 20, True, False, "shallow", []),
)


class Calibration(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    standing: int = Field(ge=150, le=170)
    bottom: int = Field(ge=95, le=115)


class Clip(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: str = Field(pattern=r"^[a-z0-9_-]{1,48}$")
    path: str = Field(min_length=1, max_length=150)
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    source_and_rights: str = Field(min_length=1, max_length=300)
    scenario: str = Field(pattern=r"^[a-z0-9_-]{1,48}$")
    view: str = Field(default="unspecified", max_length=40)
    speed: str = Field(default="unspecified", max_length=40)
    clothing: str = Field(default="unspecified", max_length=40)
    lighting: str = Field(default="unspecified", max_length=40)
    calibration: Calibration | None = None
    reviewer_code: str = Field(pattern=r"^[a-z0-9_-]{1,32}$")
    reviewer_blinded: bool
    count: int = Field(ge=0, le=100)
    completion_ms: list[int] | None = Field(default=None, max_length=100)


class Manifest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    schema_version: int = Field(ge=1, le=1)
    clips: list[Clip] = Field(min_length=1, max_length=50)


def latency(predicted: list[int], reference: list[int] | None) -> dict:
    if reference is None:
        return {"matched": 0, "signed_ms": [], "missed": None, "extra": None}
    signed = []
    prediction_index = reference_index = 0
    while prediction_index < len(predicted) and reference_index < len(reference):
        delta = predicted[prediction_index] - reference[reference_index]
        if abs(delta) <= 1000:
            signed.append(delta)
            prediction_index += 1
            reference_index += 1
        elif delta < 0:
            prediction_index += 1
        else:
            reference_index += 1
    return {
        "matched": len(signed),
        "signed_ms": signed,
        "missed": len(reference) - len(signed),
        "extra": len(predicted) - len(signed),
    }


def outcome(result: dict, expected_count: int, reference_ms: list[int] | None) -> dict:
    ended = [rep["end_ms"] for rep in result["reps"]]
    return {
        "expected": expected_count,
        "estimated": result["rep_count"],
        "absolute_error": abs(result["rep_count"] - expected_count),
        "assessable_fraction": round(result["assessable_ms"] / result["duration_ms"], 4),
        "assessable_ms": result["assessable_ms"],
        "duration_ms": result["duration_ms"],
        **latency(ended, reference_ms),
    }


def summary(rows: list[dict]) -> dict:
    if not rows:
        return {
            "clips": 0,
            "rep_count_mae": None,
            "assessable_fraction": None,
            "matched": 0,
            "missed": None,
            "extra": None,
            "median_signed_ms": None,
        }
    delays = [delay for row in rows for delay in row["signed_ms"]]
    return {
        "clips": len(rows),
        "rep_count_mae": round(mean(row["absolute_error"] for row in rows), 4),
        "assessable_fraction": round(
            sum(row["assessable_ms"] for row in rows) / sum(row["duration_ms"] for row in rows), 4
        ),
        "matched": len(delays),
        "median_signed_ms": median(delays) if delays else None,
        "missed": sum(r["missed"] for r in rows) if all(r["missed"] is not None for r in rows) else None,
        "extra": sum(r["extra"] for r in rows) if all(r["extra"] is not None for r in rows) else None,
    }


def synthetic() -> dict:
    suites = {}
    for preset in PRESETS:
        rows = []
        for name, step, jitter, mixed, case, reference in SYNTHETIC:
            series = frames(step, jitter=jitter, mixed=mixed, case=case)
            result = analyze(series, DURATION_MS, smoothing=preset)
            rows.append({"id": name, **outcome(result, len(reference), reference)})
        suites[preset] = {"summary": summary(rows), "results": rows}
    return {"evidence": "scripted_landmarks_v1", "independent_human_labels": False, "settings": suites}


def load_manifest(path: Path) -> Manifest:
    with path.open("rb") as source:
        raw = source.read(64 * 1024 + 1)
    if len(raw) > 64 * 1024:
        raise ValueError("Annotation manifest exceeds 64 KiB.")
    manifest = Manifest.model_validate_json(raw)
    if len({item.id for item in manifest.clips}) != len(manifest.clips):
        raise ValueError("Clip IDs must be unique.")
    if len({item.sha256 for item in manifest.clips}) != len(manifest.clips):
        raise ValueError("Repeated clip bytes are not independent observations.")
    return manifest


def clip_data(clip: Clip, directory: Path) -> bytes:
    candidate = Path(clip.path)
    if candidate.is_absolute() or candidate.drive or not re.fullmatch(r"[\w./ -]+", clip.path):
        raise ValueError("Clip paths must be relative to the annotation manifest.")
    target = (directory / candidate).resolve()
    if not target.is_relative_to(directory):
        raise ValueError("Clip paths must stay inside the annotation directory.")
    data = read_video_file(target)
    if sha256(data).hexdigest() != clip.sha256:
        raise ValueError("Clip checksum does not match the recorded reference.")
    if not clip.reviewer_blinded:
        raise ValueError("The reviewer must label without viewing model estimates.")
    if clip.completion_ms is not None and (
        len(clip.completion_ms) != clip.count
        or clip.completion_ms != sorted(set(clip.completion_ms))
        or any(ms < 0 or ms >= 60_000 for ms in clip.completion_ms)
    ):
        raise ValueError("Completion times must be increasing and match the reference count.")
    return data


async def videos(path: Path) -> dict:
    manifest = load_manifest(path)
    settings: dict[Smoothing, dict] = {preset: {"results": [], "skipped": []} for preset in PRESETS}
    for clip in manifest.clips:
        data = clip_data(clip, path.parent.resolve())
        for preset in PRESETS:
            try:
                result = await run_video(data, preset)
            except VideoError as exc:
                settings[preset]["skipped"].append({"id": clip.id, "reason": str(exc)})
                continue
            if clip.completion_ms and clip.completion_ms[-1] >= result["duration_ms"]:
                raise ValueError("A reference completion time lies beyond its clip.")
            row = outcome(result, clip.count, clip.completion_ms)
            settings[preset]["results"].append({"id": clip.id, "scenario": clip.scenario, **row})
    for value in settings.values():
        value["summary"] = summary(value["results"])
        value["summary"]["skipped"] = len(value["skipped"])
    return {"evidence": "prerecorded_clips", "independent_human_labels": "reviewer-declared", "settings": settings}


def replay_capture(capture: dict, name: str, calibration: Calibration | None):
    series = [Frame(f["ms"], {k: Point(**p) for k, p in f["joints"].items()}) for f in capture["frames"]]
    rules = {**SQUAT, **(calibration.model_dump() if calibration else {})}
    reference = analyze(
        series, capture["duration"], aspect=capture["aspect"], rules=rules, frontal_ms=set(capture["frontal_ms"])
    )
    measured = capture["settings"][name]
    for key in ("duration_ms", "assessable_ms", "reps", "rep_count", "transitions", "quality_windows"):
        if reference[key] != measured[key]:
            raise ValueError(f"Browser and reference disagree on {key}")
    return measured


def grouped(rows):
    return {
        "overall": summary(rows),
        "by": {
            key: {value: summary([r for r in rows if r[key] == value]) for value in sorted({r[key] for r in rows})}
            for key in ("view", "speed", "clothing", "lighting")
        },
    }


async def paired(paths: list[Path], captures: Path) -> dict:
    groups: dict[str, list[dict]] = {key: [] for key in ("python_default", "browser_default", "python_calibrated", "browser_calibrated")}
    seen = set()
    skipped = []
    for path in paths:
        for clip in load_manifest(path).clips:
            if clip.sha256 in seen or clip.completion_ms is None:
                raise ValueError("Paired evaluation needs unique clips with completion timestamps")
            seen.add(clip.sha256)
            data = clip_data(clip, path.parent.resolve())
            with (captures / (clip.sha256 + ".json")).open("rb") as f:
                raw = f.read(4 * 1024 * 1024 + 1)
            if len(raw) > 4 * 1024 * 1024:
                raise ValueError("Browser capture exceeds 4 MiB")
            capture = json.loads(raw)
            if capture["sha256"] != clip.sha256:
                raise ValueError("Browser capture checksum does not match the clip")
            for name, calibration in (("default", None), ("calibrated", clip.calibration)):
                if name == "calibrated" and not calibration:
                    skipped.append({"id": clip.id, "condition": name, "reason": "No independent calibration"})
                    continue
                if calibration and capture["calibration"] != calibration.model_dump():
                    raise ValueError("Use the same calibration in both paths")
                browser = replay_capture(capture, name, calibration)
                try:
                    native = await run_video(
                        data, "ema", (calibration.standing, calibration.bottom) if calibration else None
                    )
                except VideoError as exc:
                    skipped.append({"id": clip.id, "condition": name, "reason": str(exc)})
                    continue
                for method, result in (("python", native), ("browser", browser)):
                    if clip.completion_ms and clip.completion_ms[-1] >= result["duration_ms"]:
                        raise ValueError("Completion outside clip")
                    row = {
                        "id": clip.id,
                        **clip.model_dump(include={"view", "speed", "clothing", "lighting"}),
                        **outcome(result, clip.count, clip.completion_ms),
                    }
                    groups[method + "_" + name].append(row)
    return {"settings": {k: {**grouped(rows), "clips": rows} for k, rows in groups.items()}, "skipped": skipped}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser-dir", type=Path, help="Folder of browser landmark captures for paired evaluation")
    parser.add_argument("--labels", type=Path, nargs="+", help="Independent human annotation manifest")
    args = parser.parse_args()
    try:
        if args.browser_dir and args.labels:
            results = asyncio.run(paired(args.labels, args.browser_dir))
        elif args.browser_dir or (args.labels and len(args.labels) != 1):
            parser.error("Supply both --labels and --browser-dir for paired evaluation")
        else:
            results = asyncio.run(videos(args.labels[0])) if args.labels else synthetic()
    except (ValueError, OSError, VideoError) as exc:
        parser.exit(1, f"Evaluation input error: {exc}\n")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
