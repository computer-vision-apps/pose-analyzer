"""Bound the subprocess lifetime and messages for the API and CLI."""

import asyncio
import json
import os
import subprocess
import sys

from backend.model import ROOT
from backend.pose import Smoothing
from backend.video import MAX_OUTPUT_BYTES, MAX_WORK_SECONDS, VideoError


async def send(pipe: asyncio.StreamWriter, video: bytes) -> None:
    try:
        for offset in range(0, len(video), 65536):
            pipe.write(video[offset:offset + 65536])
            await pipe.drain()
    except (BrokenPipeError, ConnectionResetError):
        pass
    finally:
        pipe.close()


async def receive(pipe: asyncio.StreamReader) -> bytearray:
    response = bytearray()
    while part := await pipe.read(65536):
        if len(response) + len(part) > MAX_OUTPUT_BYTES:
            raise VideoError("analysis_failed")
        response.extend(part)
    return response


async def run_video(video: bytes, smoothing: Smoothing, calibration: tuple[int, int] | None = None) -> dict:
    args = [str(v) for v in calibration] if calibration else []
    child = await asyncio.create_subprocess_exec(
        sys.executable, "-m", "backend.worker", smoothing, *args, cwd=ROOT,
        env={**os.environ, "MPLCONFIGDIR": str(ROOT / ".local" / "matplotlib"), "PYTHONNOUSERSITE": "1"},
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    stdin, stdout = child.stdin, child.stdout
    assert stdin is not None and stdout is not None  # Both streams are requested as PIPE.
    sender = asyncio.create_task(send(stdin, video))
    try:
        async with asyncio.timeout(MAX_WORK_SECONDS):
            raw = await receive(stdout)
            await sender
            if await child.wait():
                raise VideoError("analysis_failed")
        output = json.loads(raw)
    except TimeoutError as exc:
        raise VideoError("analysis_timeout") from exc
    except (json.JSONDecodeError, UnicodeError) as exc:
        raise VideoError("analysis_failed") from exc
    finally:
        if child.returncode is None:
            try:
                child.kill()
            except ProcessLookupError:
                pass
        if not sender.done():
            sender.cancel()
        await asyncio.gather(sender, return_exceptions=True)
        # Drain any buffered bytes so the killed worker transport can close.
        while await stdout.read(65536):
            pass
        await child.wait()
    if "error" in output:
        raise VideoError(output["error"])
    return output
