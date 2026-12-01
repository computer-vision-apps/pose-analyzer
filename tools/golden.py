"""Freeze reference outputs before changing the counter. Run from the repository root."""
import json
from dataclasses import asdict
from pathlib import Path

from backend.evaluate import PRESETS, SYNTHETIC
from backend.fixtures import DURATION_MS, frames
from backend.pose import analyze

GOLDEN = Path(__file__).resolve().parents[1] / "fixtures/golden.json"


def reference(series, duration, aspect, preset, frontal_ms=None):
    run = analyze(series, duration, aspect=aspect, smoothing=preset, frontal_ms=frontal_ms)
    return {
        "events": run["reps"], "transitions": run["transitions"], "windows": run["quality_windows"],
        "angles": [[s["knee"], s["hip"]] for s in run["samples"]],
    }


def generate():
    cases = []
    for name, step, jitter, mixed, case, _ in SYNTHETIC:
        series = frames(step, jitter=jitter, mixed=mixed, case=case)
        cases.append({
            "id": name, "aspect": 1, "duration": DURATION_MS, "frames": [asdict(f) for f in series],
            "expected": {p: reference(series, DURATION_MS, 1, p) for p in PRESETS},
        })
    return cases


if __name__ == "__main__":
    GOLDEN.write_text(json.dumps(generate(), separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
