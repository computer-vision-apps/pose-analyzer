"""Private subprocess protocol. Only bounded local bytes enter the decoder."""

import json
import sys
from typing import cast

from backend.definition import SQUAT, validate
from backend.model import ModelUnavailable
from backend.pose import Smoothing
from backend.video import MAX_BYTES, VideoError, analyze_video


def main() -> None:
    try:
        data = sys.stdin.buffer.read(MAX_BYTES + 1)
        rules = SQUAT if len(sys.argv) == 2 else validate({**SQUAT, "standing": int(sys.argv[2]), "bottom": int(sys.argv[3])})
        smoothing = sys.argv[1]
        if smoothing not in ("off", "ema", "median"):
            raise VideoError("analysis_failed")
        payload = analyze_video(data, cast(Smoothing, smoothing), rules=rules)
    except (ModuleNotFoundError, ModelUnavailable):
        payload = {"error": "model_unavailable"}
    except VideoError as exc:
        payload = {"error": str(exc)}
    except Exception:
        # The parent emits a stable error without native paths or input metadata.
        payload = {"error": "analysis_failed"}
    print(json.dumps(payload, allow_nan=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
