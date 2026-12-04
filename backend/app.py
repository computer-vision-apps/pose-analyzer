"""Local FastAPI entry point for Exercise Pose & Rep Analyzer. It only answers requests from this computer."""

import asyncio
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from starlette.requests import ClientDisconnect

from backend.fixtures import DURATION_MS, frames
from backend.pose import Smoothing, analyze
from backend.process import run_video
from backend.sessions import SessionStore
from backend.video import MAX_BYTES, VideoError

HOST = "127.0.0.1:8070"
ORIGIN = f"http://{HOST}"
BASE = "/api/v1/pose-sessions"
LOCAL_WEB = Path(__file__).resolve().parents[1] / "dist"
MEDIA_TYPES = {"video/mp4", "video/webm", "application/octet-stream"}
SECURITY_HEADERS = {
    "Content-Security-Policy": "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self'; connect-src 'self'; "
    "media-src blob:; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; "
    "form-action 'none'; object-src 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
}


async def expire(store: SessionStore) -> None:
    while True:
        await asyncio.sleep(15)
        store.expire()


@asynccontextmanager
async def lifespan(application: FastAPI):
    application.state.sessions = SessionStore()
    application.state.video_slot = asyncio.Lock()
    cleanup = asyncio.create_task(expire(application.state.sessions))
    try:
        yield
    finally:
        cleanup.cancel()
        await asyncio.gather(cleanup, return_exceptions=True)
        application.state.sessions.records.clear()


app = FastAPI(title="Exercise Pose & Rep Analyzer", docs_url=None, redoc_url=None,
              openapi_url=None, lifespan=lifespan)


@app.middleware("http")
async def local_boundary(request: Request, call_next):
    if request.headers.getlist("host") != [HOST]:
        return JSONResponse({"detail": "loopback_required"}, status_code=403, headers=SECURITY_HEADERS)
    origins = request.headers.getlist("origin")
    if (origins and origins != [ORIGIN]) or request.headers.get("sec-fetch-site") not in (None, "none", "same-origin"):
        return JSONResponse({"detail": "loopback_required"}, status_code=403, headers=SECURITY_HEADERS)
    response = await call_next(request)
    response.headers.update(SECURITY_HEADERS)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/health/live")
def liveness() -> dict[str, str]:
    return {"project": "pose-analyzer", "status": "ok"}


def owner(request: Request) -> str:
    keys = request.headers.getlist("x-pose-key")
    if len(keys) != 1 or re.fullmatch(r"[a-f0-9]{64}", keys[0]) is None:
        raise HTTPException(401, "session_key_required")
    return keys[0]


async def read_body(request: Request, limit: int) -> bytes:
    lengths = request.headers.getlist("content-length")
    if lengths and (len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit()
                    or len(lengths[0]) > 9 or int(lengths[0]) > limit):
        raise HTTPException(413, "request_too_large")
    body = bytearray()
    try:
        async with asyncio.timeout(20):
            async for part in request.stream():
                if len(body) + len(part) > limit:
                    raise HTTPException(413, "request_too_large")
                body.extend(part)
    except TimeoutError as exc:
        raise HTTPException(408, "upload_timeout") from exc
    except ClientDisconnect as exc:
        raise HTTPException(400, "disconnected") from exc
    return bytes(body)


async def wait_for_disconnect(request: Request) -> None:
    while (await request.receive())["type"] != "http.disconnect":
        pass


async def video_result(request: Request, smoothing: Smoothing) -> dict:
    if request.headers.get("content-type") not in MEDIA_TYPES or request.headers.get("content-encoding"):
        raise HTTPException(415, "unsupported_video")
    lock = request.app.state.video_slot
    if lock.locked():
        raise HTTPException(429, "analysis_busy", headers={"Retry-After": "5"})
    async with lock:
        data = await read_body(request, MAX_BYTES)
        work = asyncio.create_task(run_video(data, smoothing))
        disconnected = asyncio.create_task(wait_for_disconnect(request))
        try:
            await asyncio.wait((work, disconnected), return_when=asyncio.FIRST_COMPLETED)
            if disconnected.done():
                raise HTTPException(400, "disconnected")
            return await work
        except VideoError as exc:
            code = str(exc)
            status = {"video_limits": 422, "invalid_video": 422, "unsupported_video": 415,
                      "analysis_timeout": 504, "model_unavailable": 503}.get(code, 500)
            raise HTTPException(status, code) from exc
        finally:
            for task in (work, disconnected):
                if not task.done():
                    task.cancel()
            await asyncio.gather(work, disconnected, return_exceptions=True)


@app.post(BASE, status_code=201)
async def create_session(request: Request, source: Literal["demo", "video"] = "video", smoothing: Smoothing = "ema"):
    key = owner(request)
    store: SessionStore = request.app.state.sessions
    store.admit()
    if source == "demo":
        await read_body(request, 0)
        result = analyze(frames(), DURATION_MS, smoothing=smoothing)
        result.update(source="demo", model=None, media={"width": 640, "height": 640})
    else:
        result = await video_result(request, smoothing)
    return store.create(key, result).summary()


@app.get(f"{BASE}/{{session_id}}")
async def get_session(session_id: str, request: Request):
    return request.app.state.sessions.get(owner(request), session_id).summary()


@app.get(f"{BASE}/{{session_id}}/metrics")
async def get_metrics(session_id: str, request: Request):
    session = request.app.state.sessions.get(owner(request), session_id)
    return {**session.result, "correction": session.correction}


class Correction(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    count: int | None = Field(ge=0, le=100)


@app.patch(f"{BASE}/{{session_id}}/correction")
async def correct_session(session_id: str, request: Request):
    key = owner(request)
    if request.headers.get("content-type") != "application/json" or request.headers.get("content-encoding"):
        raise HTTPException(415, "invalid_correction")
    try:
        change = Correction.model_validate_json(await read_body(request, 128))
    except ValidationError as exc:
        raise HTTPException(422, "invalid_correction") from exc
    session = request.app.state.sessions.get(key, session_id)
    session.correction = change.count
    return session.summary()


@app.delete(f"{BASE}/{{session_id}}", status_code=204)
async def delete_session(session_id: str, request: Request):
    request.app.state.sessions.delete(owner(request), session_id)
    return Response(status_code=204)


@app.get("/")
async def home():
    if not (LOCAL_WEB / "index.html").is_file():
        return JSONResponse({"detail": "web_build_required"}, status_code=503)
    return FileResponse(LOCAL_WEB / "index.html", headers={"Cache-Control": "no-cache"})


app.mount("/assets", StaticFiles(directory=LOCAL_WEB / "assets", check_dir=False), name="assets")
