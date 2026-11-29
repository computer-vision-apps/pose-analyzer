"""Private subprocess protocol. Only bounded local bytes enter the decoder."""

import json
import sys

from backend.model import ModelUnavailable
from backend.video import MAX_BYTES, VideoError, analyze_video


def main() -> None:
    try:
        data = sys.stdin.buffer.read(MAX_BYTES + 1)
        payload = analyze_video(data, sys.argv[1])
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
