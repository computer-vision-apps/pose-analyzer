"""A four-joint chain and timing rules for a flexion/extension cycle."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "definitions"
SCHEMA = json.loads((ROOT / "exercise.schema.json").read_text(encoding="utf-8"))


def validate(d: dict) -> dict:
    schema = SCHEMA
    if set(d) != set(schema["required"]) or not isinstance(d["id"], str) or not d["id"]:
        raise ValueError("Invalid exercise keys or id")
    for name in ("joints", "left", "right"):
        values = d[name]
        if not isinstance(values, list) or len(values) != 4:
            raise ValueError("Four distinct joints are required")
        if name == "joints":
            if not all(isinstance(v, str) and v for v in values):
                raise ValueError("Invalid joint names")
        elif not all(type(i) is int and 0 <= i <= 32 for i in values):
            raise ValueError("Invalid landmark index")
        if len(set(values)) != 4:
            raise ValueError("Four distinct joints are required")
    for key, spec in schema["properties"].items():
        if spec["type"] == "integer" and (type(d[key]) is not int or not spec["minimum"] <= d[key] <= spec["maximum"]):
            raise ValueError("Invalid exercise threshold")
    if not (
        d["bottom"] < d["ascent"] < d["descent"] < d["standing"]
        and d["flexed"] < d["extended"]
        and d["holdMs"] <= d["minMs"] < d["maxMs"]
    ):
        raise ValueError("Invalid cycle ordering")
    return d


SQUAT = validate(json.loads((ROOT / "squat.json").read_text(encoding="utf-8")))
