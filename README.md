# Exercise Pose & Rep Analyzer

CV-07 is a local review tool for bodyweight squat clips. Play a recording with a toggleable skeleton overlay, inspect knee and hip angles, and review an illustrative rep count. Tracking gaps are marked **Cannot assess**. You can save a human-reviewed count alongside the estimate.

![Synthetic review showing one repetition, angle traces and a cannot-assess interval](docs/synthetic-review.png)

## Run locally

Use Windows x64, Python 3.13, Node.js 22.13 or newer within the versions in `package.json`, and a current desktop Edge or Chromium browser. Run these from the repository root in PowerShell.

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --require-hashes -r backend/requirements.lock.txt -r backend/requirements-media.lock.txt
.\.venv\Scripts\python.exe -m backend.cli setup-model
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe -m uvicorn backend.app:app --host 127.0.0.1 --port 8070 --no-proxy-headers --no-access-log --timeout-graceful-shutdown 5
```

Open [the local review app](http://127.0.0.1:8070/) and check liveness from another terminal.

```powershell
Invoke-RestMethod http://127.0.0.1:8070/health/live
```

**Try the synthetic sample.** Select **Try synthetic sample**, then select the detected rep to jump to its bottom or **4.2–5.1 s** to inspect the tracking gap. Open **Show angle measurements** for the table. Save a reviewed count, clear it, and delete the session. For synthetic-only setup, install only `backend/requirements.lock.txt` and skip model setup.

**Analyze a clip.** Choose an authorized upright MP4 (H.264) or WebM (VP8/VP9) of one person performing a bodyweight squat, preferably from the side. Confirm permission, choose an optional filter and select **Analyze clip**. Limits are 30 seconds, 24 MiB, 4–60 frames per second, 1920 pixels on the longest edge and 2,073,600 pixels per frame. Apply any phone-video rotation on export. The CLI uses the same pipeline.

```powershell
.\.venv\Scripts\python.exe -m backend.cli video .local/your-authorized-clip.mp4 --smoothing ema
```

A complete cycle starts from visible standing (knee ≥160°, hip ≥150° for 150 ms), crosses into descent (knee ≤145°), enters the bottom (knee ≤105°, hip ≤125°), stays in the bottom state for at least 100 ms, crosses into ascent (knee ≥120°), and returns to standing. Descent to standing must take 500–8,000 ms. A new cycle requires another standing anchor. Missing or unreliable evidence breaks the cycle.

## Reproduce the checks and examples

```powershell
.\.venv\Scripts\python.exe -m backend.fixtures
.\.venv\Scripts\python.exe -m backend.cli demo --smoothing ema
.\.venv\Scripts\python.exe -m backend.evaluate
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe -m tools.sample_media .local/blank.mp4 --blank
.\.venv\Scripts\python.exe -m backend.cli video .local/blank.mp4
npm.cmd run test:web
```

The generated `blank.mp4` is a no-person decoder/model check. It should return zero reps with the full interval unavailable. Browser checks use installed Edge and the running service. Set `CV07_TEST_VIDEO` to an authorized clip to exercise its upload and playback. The [architecture guide](docs/architecture.md#7-evaluation-and-evidence) includes evidence and the independent annotation format.

### Reproduce the positive video smoke test

This nine-second MP4 is constructed from a licensed demonstration by reversing the descent to create an ascent. The expected result is one estimated rep. It verifies the native decode-to-count flow.

```powershell
curl.exe -fL --max-time 120 --max-filesize 15000000 https://d34w7g4gy10iej.cloudfront.net/video/1704/DOD_104245094/DOD_104245094-1024x576-1769k.mp4 -o .local/dvids-source.mp4
.\.venv\Scripts\python.exe -m tools.sample_media .local/edited-cycle.mp4 --fixture edited-cycle --source .local/dvids-source.mp4
.\.venv\Scripts\python.exe -m backend.cli video .local/edited-cycle.mp4
```

Open the local app and select `.local/edited-cycle.mp4` to review the overlay and count. Remove the downloaded source and temporary clip when finished. Source credit and terms appear in [the fixture register](docs/architecture.md#6-model-card-and-data-register).

## Privacy and limitations

Playback uses a temporary browser object URL. The analyzer receives clip bytes on loopback, holds them in memory and decodes video frames only. Session measurements and four overlay points per assessable sample are held in memory for up to 30 minutes or until deletion or process stop. Keep the service bound to `127.0.0.1`. The file picker and synthetic sample work without camera or microphone permissions.

Camera position, obstruction, loose clothing, blur, rapid motion and joint visibility affect these projected 2D measurements. A zero count with low assessable time carries limited evidence. The output is for descriptive review.

The pretrained BlazePose GHUM Lite model and MediaPipe runtime are Apache-2.0. Model weights and local recordings are excluded from Git. See the [model and dataset register](docs/architecture.md#6-model-card-and-data-register) for source, licenses and attribution.

## Layout

- `backend` owns geometry, the count state machine, media processing, evaluation and the session API.
- `web` owns the review experience. `public/pose-analyzer.model.json` supplies its authored text.
- `tests` covers geometry, replay, evaluation, media boundaries and the browser journey.
- `tools/sample_media.py` generates reproducible local media checks.
- [Architecture and review checkpoints](docs/architecture.md) describes design, limits and evidence.
