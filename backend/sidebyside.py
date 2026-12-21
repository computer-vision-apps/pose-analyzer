"""Put the browser and native pipelines side by side on the same clip.

Matching counters on identical landmarks (checked elsewhere) says nothing about the detectors. This report shows where
they differ: how much of the clip each could track, how often each sampled it, and where the counter state changed.
"""

import argparse
import asyncio
import json
from hashlib import sha256
from pathlib import Path
from statistics import median

from backend.cli import read_video_file
from backend.pose import SQUAT, count_evidence
from backend.process import run_video
from backend.video import VideoError

DURATION_TOLERANCE_MS = 50


def coverage(windows: list[dict], duration_ms: int) -> dict:
    """Share of the clip spent in each tracking state."""
    shares: dict[str, int] = {}
    for window in windows:
        shares[window["reason"]] = shares.get(window["reason"], 0) + window["end_ms"] - window["start_ms"]
    return {reason: round(ms / duration_ms, 4) for reason, ms in shares.items()}


def sampling(sample_ms: list[int]) -> dict:
    gaps = [b - a for a, b in zip(sample_ms, sample_ms[1:])]
    span = sample_ms[-1] - sample_ms[0] if len(sample_ms) > 1 else 0
    return {
        "samples": len(sample_ms),
        "median_interval_ms": median(gaps) if gaps else None,
        "max_gap_ms": max(gaps) if gaps else None,
        "rate_hz": round((len(sample_ms) - 1) * 1000 / span, 2) if span else None,
    }


def spans(windows: list[dict], reason: str) -> list[tuple[int, int]]:
    return [(w["start_ms"], w["end_ms"]) for w in windows if w["reason"] == reason]


def overlap(first: list[dict], second: list[dict], reason: str = "assessable") -> dict:
    """Intersection over union of the time each path could track."""
    a, b = spans(first, reason), spans(second, reason)
    both = sum(max(0, min(x1, y1) - max(x0, y0)) for x0, x1 in a for y0, y1 in b)
    union = sum(end - start for start, end in a) + sum(end - start for start, end in b) - both
    return {"overlap_ms": both, "union_ms": union, "iou": round(both / union, 4) if union else None}


def divergence(first: list[dict], second: list[dict]) -> dict:
    """Compare the order of counter states, ignoring small timing offsets."""
    for index in range(max(len(first), len(second))):
        a = first[index] if index < len(first) else None
        b = second[index] if index < len(second) else None
        if (a and a["state"]) != (b and b["state"]):
            return {"browser": len(first), "native": len(second), "same_sequence": False, "first_difference": {
                "index": index, "browser": a and [a["ms"], a["state"]], "native": b and [b["ms"], b["state"]]}}
    return {"browser": len(first), "native": len(second), "same_sequence": True, "first_difference": None}


def view(duration_ms: int, sample_ms: list[int], result: dict) -> dict:
    minimum_ms = SQUAT["anchorMs"] + SQUAT["minMs"]
    _, status = count_evidence(result["quality_windows"], duration_ms, minimum_ms, result["rep_count"])
    return {
        "duration_ms": duration_ms, "sample_ms": sample_ms, "windows": result["quality_windows"],
        "transitions": result["transitions"], "reps": result["reps"], "rep_count": result["rep_count"],
        "assessable_ms": result["assessable_ms"],
        "count_status": status,
    }


def from_browser(capture: dict) -> dict:
    result = capture["settings"]["default"]
    return view(result["duration_ms"], [frame["ms"] for frame in capture["frames"]], result)


def from_native(result: dict) -> dict:
    return view(result["duration_ms"], [s["ms"] for s in result["samples"]], result)


def summarize(path: dict) -> dict:
    return {
        "count_status": path["count_status"], "rep_count": path["rep_count"], "assessable_ms": path["assessable_ms"],
        "coverage": coverage(path["windows"], path["duration_ms"]), "sampling": sampling(path["sample_ms"]),
        "rep_ends_ms": [rep["end_ms"] for rep in path["reps"]],
    }


def compare(clip: str, browser: dict, native: dict) -> dict:
    if abs(browser["duration_ms"] - native["duration_ms"]) > DURATION_TOLERANCE_MS:
        raise ValueError("The two paths did not analyze the same clip length.")
    return {
        "clip": clip,
        "duration_ms": {"browser": browser["duration_ms"], "native": native["duration_ms"]},
        "browser": summarize(browser), "native": summarize(native),
        "tracked_overlap": overlap(browser["windows"], native["windows"]),
        "transitions": divergence(browser["transitions"], native["transitions"]),
        "agree_on_count_status": browser["count_status"] == native["count_status"],
        "agree_on_rep_count": browser["rep_count"] == native["rep_count"],
    }


def shares(values: dict) -> str:
    return ", ".join(f"{reason.replace('_', ' ')} {round(share * 100)}%" for reason, share in
                     sorted(values.items(), key=lambda item: -item[1])) or "none"


def table(rows: list[dict]) -> str:
    lines = ["| Clip | Path | Count | Tracking by reason | Samples | Counter transitions |",
             "| --- | --- | ---: | --- | --- | ---: |"]
    for row in rows:
        for label, key in (("Browser", "browser"), ("Native", "native")):
            path = row[key]
            count = {"unassessable": "Not assessable", "partial": f"{path['rep_count']} observed"}.get(
                path["count_status"], str(path["rep_count"])
            )
            rate = path["sampling"]["rate_hz"]
            samples = f"{path['sampling']['samples']} at {rate} Hz" if rate else str(path["sampling"]["samples"])
            lines.append(f"| {row['clip']} | {label} | {count} | {shares(path['coverage'])} | {samples} "
                         f"| {row['transitions'][key]} |")
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clips", type=Path, nargs="+", help="Local MP4 or WebM clips already captured in the browser")
    parser.add_argument("--browser-dir", type=Path, required=True, help="Folder written by tools/measure-browser.mjs")
    parser.add_argument("--markdown", type=Path, help="Also write the comparison table to this new file")
    args = parser.parse_args()
    rows = []
    try:
        for clip in args.clips:
            data = read_video_file(clip)
            capture = json.loads((args.browser_dir / (sha256(data).hexdigest() + ".json")).read_text(encoding="utf-8"))
            native = asyncio.run(run_video(data, "ema"))
            rows.append(compare(capture.get("clip_id") or clip.stem, from_browser(capture), from_native(native)))
        if args.markdown:
            with args.markdown.open("x", encoding="utf-8", newline="\n") as saved:
                saved.write(table(rows))
    except (ValueError, OSError, VideoError) as exc:
        parser.exit(1, f"Side-by-side error: {exc}\n")
    print(json.dumps(rows, indent=2))


if __name__ == "__main__":
    main()
