# Pose Analyzer architecture

[Processing](#1-processing) · [Components](#2-components) · [Counting](#3-counting-and-calibration) · [Privacy](#4-privacy-and-lifetime) · [API](#5-optional-local-api) · [Development](#6-development-and-checks) · [Data model](#7-data-model) · [Deployment](#8-deployment) · [Verification](#9-verification-record)

## 1. Processing

```mermaid
flowchart TD
    Camera["Camera track"] --> Stream["Presented video frames"]
    File["Local recording"] --> Seek["Seek at 15 samples per second"]
    Stream --> Detect["One bitmap in flight → worker → two limb chains"]
    Seek --> Detect
    Detect --> Gate["View, visibility and continuity"]
    Gate --> Browser["TypeScript counter"]
    Browser --> Review["Live readings or playback and review"]
    Original["Same recording on disk"] --> Native["Optional Python subprocess / PyAV / MediaPipe"]
    Native --> Reference["Python counter"]
    Gold["Shared landmark fixtures"] --> Browser
    Gold --> Reference
```

The public build is a static React application. The default journey runs without Python. The optional local API and CLI use CPU inference in a bounded child process. Both implementations consume normalized coordinates, image aspect and integer timestamps in milliseconds.

## 2. Components

| Source | Responsibility and contract |
| --- | --- |
| [Capture](../web/Camera.tsx) | Requests a video-only stream on a button press, updates on presented frames and stops tracks on exit. Locks the first assessable side for the set. |
| [Freshness](../web/freshness.ts) | Checks every 250 ms, independently of frame callbacks, that an analyzed frame was captured within 1.5 s. A stale or muted track hides the overlay, count, angles, rates and cue. The watchdog rejects late worker results from before the interruption. The first fresh result restarts the counter's current cycle and smoothing, even after a short mute. Wall-clock time fills gaps when source timestamps stand still. Builds the end-of-set counts and times. |
| [File analysis](../web/inference.ts) | Caps size, dimensions and duration, seeks by timestamp and transfers one resized bitmap at a time. Cancel terminates the worker and revokes the local URL. |
| [Worker](../web/detect.worker.ts) | Loads verified local assets and calls `detectForVideo`. Returns only four landmarks per side and measured inference time. |
| [Replay](../web/replay.ts) | Selects one side by summed assessable confidence across the recording. Computes events, quality and inference throughput. |
| [Geometry and state](../web/pose.ts) · [Python reference](../backend/pose.py) | Aspect-corrected angles, smoothing, continuity and complete-cycle counting. Independent implementations share fixtures. |
| [Playback](../web/Playback.tsx) · [Review](../web/Review.tsx) | Scrubbing, skeleton, chart, table, gap and rep jumps, count correction and deletion. |
| [Native decode](../backend/video.py) · [subprocess](../backend/process.py) | Checks signatures, codec, dimensions, timestamps, decoded-frame budget and output size. Terminates or reaps the child on failure or cancellation. |
| [Evaluation](../backend/evaluate.py) | Scores detections against labeled clips. Each label declares its origin, and only independent human labels feed headline figures. Reports count error, event precision and recall, and keeps unassessable clips out of count error. |
| [Annotation tools](../tools/annotate.py) · [CSV import](../tools/import_annotations.py) | Create a manifest of blind completion times from a frame viewer or a reviewer's spreadsheet. The import rejects extra columns, checks file hashes and writes a new file. `--agreement` compares two reviewers. |
| [Browser measurement](../tools/measure-browser.mjs) · [diagnostics](../tools/measure-diagnostic.mjs) | Runs one clip through the built site in a fresh browser, records landmarks, wall-clock time and worker time, and on a stall or app error prints the clip, stage, decoded frames and the message shown. |
| [Side-by-side report](../backend/sidebyside.py) | Compares the browser capture and the native result for one clip: tracking by reason, sampling, tracked-time overlap and counter transitions. |

## 3. Counting and calibration

A sample consists of a timestamp and a named four-point chain. Each point carries normalized x, y and confidence. The model predicts 33 landmarks. The adapters retain one shoulder, hip, knee and ankle per side. The browser API exposes visibility. The native adapter takes the lower of visibility and presence. Below 0.60 confidence, outside the image, or with a near-zero limb vector, the angle is unavailable.

The [squat definition](../definitions/squat.json) maps MediaPipe indices to two adjacent angles in the chain. Its [schema](../definitions/exercise.schema.json) and runtime guards constrain indices, angle ordering and durations. The rule structure covers a four-joint flexion/extension cycle. A different exercise needs its own definition, labels and evaluation before it can appear in the interface.

The filter operates on coordinates before measuring angles. Its exponential time constant is 90 ms. The median window is 180 ms. An observation gap over 250 ms resets both tracking history and the partial rep. A complete squat needs standing at knee ≥160° and hip ≥150° for 150 ms, descent through 145°, a bottom at knee ≤105° and hip ≤125°, then ascent through 120° after at least 100 ms at the bottom. Returning to standing completes an event lasting 500–8000 ms.

Calibration uses two seconds standing and a slow down-and-up movement. Incomplete, occluded or insufficiently sampled attempts preserve the previous setting. The standing threshold is the standing median minus 8°, limited to 150–170°. The bottom threshold is the minimum knee angle plus 5°, limited to 95–115°. The view check suppresses samples with reliable bilateral landmarks and a mean shoulder/hip width above 0.72 projected torso lengths. These values are engineering heuristics awaiting the paired study. [Calibration and cues](../web/calibration.ts)

The browser and Python project the same three states from ordered quality windows. **Unassessable** means no complete rep and no continuous usable span long enough for the standing anchor plus the minimum cycle (150 + 500 ms at the default settings). Isolated fragments do not add up to a usable span. **Counted** requires at least 90% of the clip in one uninterrupted usable span, with at most 250 ms of missing time at either edge. **Partial** means at least one cycle-length usable span or a completed rep, with coverage short of the counted rule. Adjacent unavailable intervals are combined even when their reasons differ. Missing joints, an unusable view, or a sampling gap over 250 ms reset the cycle. These thresholds are evidence rules for the product and have not been calibrated against human counts.

Both counters expose `count_status` beside the existing `rep_count` field. The field counts only observed complete events; for a whole-set estimate consumers must require `counted`. The evaluator computes whole-set count error only on counted clips and reports partial and unassessable clip totals. Tracking coverage and timestamped event scoring still include all clips. The live camera uses the same evidence up to the newest sample and offers framing guidance when required joints are unavailable. When a set ends by stop, the one-minute limit or a lost camera, the panel keeps observed reps, tracked seconds and lost seconds until the next set starts. Time without analyzed frames, including a frozen tail, is lost time. A calibration set writes no summary.

An event stores start, first accepted bottom and returned-standing times. Descent and ascent cues split at the earliest minimum measured knee angle. The reviewed integer count stays alongside the estimate. Quality windows cover the full duration, including an unsampled beginning or tail.

## 4. Privacy and lifetime

| Data | Location and lifetime | Control |
| --- | --- | --- |
| Camera frames | Browser video track, one worker bitmap at a time | Start explicitly. Stop ends the tracks. No microphone or recording. |
| Local file | Browser object URL during analysis and review | Cancel or delete releases it. The source file stays on disk. |
| Browser measurements and reviewed count | Tab memory, up to 30 minutes per review | Delete the session, reload or close the tab. |
| Summary download | User-chosen local destination | Download explicitly. JSON contains status, estimate, observed complete reps, correction, coverage and limitations. Delete the copy through the OS. |
| Calibration | Two integers in local storage, scoped to this site | Reset calibration or clear site data. |
| Optional API | Client explicitly supplies bytes to a service reachable only from this computer | Per-session key, memory-only results, 12 sessions, 30-minute expiry, delete endpoint. |
| Evaluation capture | Private file under `.local/browser`, created only by the measurement command | Remove local captures when the agreed retention period ends. |

**Decision — run inference on the device.** Processing files in the browser removes the need for a public video endpoint. Model startup and frame rate now depend on the browser and device. Private sessions use no accounts, analytics, cloud database or background jobs.

**Decision — qualify counts by tracking evidence.** Showing a whole-set number after only one usable frame overstated what the counter could observe. An uninterrupted supported set can show a true zero. A partial result labels its number as observed complete reps and reports lost time. The download uses a null whole-set estimate whenever the set is partial or unassessable.

**Decision — label origin is part of every label.** A count from the author, from a script or from the app's own output cannot stand in for a blinded human count. Each label therefore carries one of `independent_human`, `author_draft` or `program_derived`. The model refuses an independent label from an unblinded reviewer and a program label that claims a blinded one. Summaries use independent labels only and list the rest apart. This does not prove a reviewer was independent. It stops the tools from hiding the difference.

**Decision — keep two implementations.** Python remains usable for offline studies. Golden samples catch filter or state drift without requiring the native and web detectors to produce identical observations. The [model and data register](dataset-register.md) identifies the weights, licensed inputs and recording terms.

**Model card.** BlazePose GHUM Lite, float16 artifact version 1, predicts pose landmarks for a single person. Both paths use video mode, CPU inference and default 0.5 detection, presence and tracking thresholds. The packaged model is 5,777,746 bytes, SHA-256 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`. Poor visibility, clothing and camera projection affect results. No face recognition, identity, demographic or health inference is implemented. The browser build verifies the model and WASM assets during packaging. [Upstream model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf)

## 5. Optional local API

Bind to `127.0.0.1:8070`. The server checks Host, Origin and fetch context. All session requests need a client-generated 64-character lowercase hexadecimal `X-Pose-Key`. Use the same key for reads, corrections and deletion. The paths below abbreviate `/api/v1/pose-sessions` as `/sessions`. JSON examples show selected response fields.

| Method and path | Example request | Example response |
| --- | --- | --- |
| GET /health/live | Empty | 200, `{"project":"pose-analyzer","status":"ok"}` |
| POST /sessions?source=demo&smoothing=ema | Empty body, key header | 201, `{"id":"…","source":"demo","rep_count":1,"count_status":"partial","correction":null,"expires_in_seconds":1799}` |
| POST /sessions?source=video&smoothing=ema | Video bytes, `Content-Type: video/mp4`, key header | 201, same summary shape with source `video` |
| GET /sessions/{id} | Key header | 200, session summary |
| GET /sessions/{id}/metrics | Key header | 200, e.g. `{"rep_count":1,"count_status":"partial","duration_ms":6000,"assessable_ms":5100,"correction":null,…}` |
| PATCH /sessions/{id}/correction | JSON `{"count":2}` or `{"count":null}`, key header | 200, summary with updated correction |
| DELETE /sessions/{id} | Key header | 204, empty body |
| GET / | Empty | Built HTML, or 503 if it has not been built |

The service returns 401 for a missing key, 403 for a disallowed origin, 404 for a missing or inaccessible session, 413 for oversized input, 415 for an unsupported content type, 422 for an invalid correction and 429 for an occupied video slot or full store. The static UI never calls these routes.

## 6. Development and checks

On Windows x64, from the project root, use Python 3.13. The wheel hashes are platform-specific. Activate the environment or use its interpreter explicitly.

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python -m pip install --require-hashes -r backend/requirements.lock.txt -r backend/requirements-media.lock.txt -r backend/requirements-dev.lock.txt
.\.venv\Scripts\python -m backend.cli setup-model
.\.venv\Scripts\python -m backend.cli demo
.\.venv\Scripts\python -m backend.evaluate
.\.venv\Scripts\python -m ruff check backend tests tools exercises
.\.venv\Scripts\python -m mypy backend
.\.venv\Scripts\python -m pytest --cov=backend.pose --cov-branch --cov-fail-under=95
.\.venv\Scripts\python -m uvicorn backend.app:app --host 127.0.0.1 --port 8070 --no-access-log
```

In a second terminal, run `npm run test:web` against the local API and built UI. For a static-only check that needs no Python, build first, then run:

```sh
npm run build:static
npm run test:static
```

`test:static` starts the built site on port 5180 and skips the API test. It works the same in PowerShell, cmd and POSIX shells. Passing Playwright flags through `npm run test:web -- ...` loses them in Windows PowerShell, so use `npx playwright test` directly there.

The browser suite covers a generated blank video, synthetic camera frames, permission errors, stop, cancellation, playback, keyboard operation, narrow reflow and an automated accessibility scan. Three specs share a scripted worker that returns fixed landmarks, so file journeys do not depend on the model:

- `freshness.spec.ts` covers a frozen and a muted synthetic stream, delayed worker replies across both interruptions, recovery, gaps with stationary source timestamps, stop, the one-minute limit, restart and timer cleanup, keyboard, and 320 px at 200% text.
- `correction.spec.ts`: an edited but unsaved correction is labelled, the saved notice clears, and the download holds the saved value.
- `count.spec.ts`: an untracked clip shows Not assessable and a tracked clip with no squats shows 0.
- `journeys.spec.ts`: camera denied, allowed and stopped at 320 px with 200% text; a file analysis canceled halfway, then rerun; the live count before and after tracking.
- `measure.spec.ts`: the measurement tool's diagnostics on a forced timeout and on a clip the app rejects, and its wall-clock timing.

The 200% text checks use a wide fallback font stack, because a Linux runner falls back to a wider font than Windows and hid an overflow once. Physical-device and manual assistive-technology checks remain open: see the [checklist](evidence/physical-checks.md). Run `python -m pytest`, `npm test` and `npm run lint` for the unit layers. [Packaging and hosting](deploy.md)

## 7. Data model

| Record | Fields that matter | Lives in |
| --- | --- | --- |
| Run | `rep_count`, `count_status` (`counted`, `partial`, or `unassessable`), `duration_ms`, `assessable_ms`, `reps` (start, bottom and end times), `samples`, `quality_windows`, `transitions`, `correction`, `inference_fps` | Tab memory, or the optional API's session store |
| Quality window | `start_ms`, `end_ms`, `reason`: `assessable`, `missing_joints`, `low_visibility`, `invalid_geometry`, `invalid_joints`, `sampling_gap` or `frontal_view` | Part of a Run |
| Annotation manifest | `schema_version`, `clips[]`: `id`, `path` (relative to the manifest), `sha256`, `reviewer_code`, `reviewer_blinded`, `label_origin`, `count`, `completion_ms`, `view`, `speed`, `clothing`, `lighting`, `source_and_rights`, optional `calibration` | Private files outside Git |
| Browser capture | Clip hash and id, browser version, selected-chain landmarks, per-setting counts and windows, `timing` (wall-clock ms, worker ms, frames) | `.local/browser` |

## 8. Deployment

The build is a static folder served over HTTPS. [Packaging, hosts and rollback](deploy.md) has the steps. They were not run on a hosted account.

## 9. Verification record

December 13–14, 2026 checks ran on Windows x64, Node 22.13.1 and Python 3.13.15 from `2f9a2bd` plus local changes. `npm test` passed 44 tests, `npm run lint` and `npm run build:static` passed, and 55 Python tests passed at 95.77% combined line and branch coverage for `backend.pose`. The static Edge suite passed 34 cases on port 5180. The Edge suite with the local API on port 8070 passed 32 cases, including the API session and correction case, and skipped the three measurement diagnostics that run in the static suite only. A separate run of the built site with the shipped model and a synthetic camera reported no stale state in 8 s of normal running and reported a frozen stream after about 1.9 s. These are local results; nothing hosted or physical was checked.

On December 14, 2026, a build of `2f9a2bd` reproduced frozen camera readings and the saved notice persisting after a correction edit. In the working tree before the follow-up fix, a delayed inference brought back stale angles after both a freeze and a mute followed by unmute. The same Edge scenarios now keep tracking unavailable until a fresh frame arrives. The static suite on port 5180 passed 36 cases, including the correction download, reload, and both delayed-result regressions. The suite against the local API on port 8070 passed 34 cases, including API ownership and correction, and skipped the three static measurement cases. `npm test` passed 45 tests. Lint and the static build passed. The Python gate passed 55 tests at 95.77% combined line and branch coverage for `backend.pose`.

Direct comparison of the six scripted fixtures and three recorded landmark fixtures across all three smoothing modes gave 27 matching browser/Python replay pairs for count status, reps, coverage, quality intervals and transitions. Edge also analyzed three licensed videos through the shipped model. Bodyweight Squats yielded 1 with 2.72/2.72 s tracked in Edge and was unassessable in Python. Squats Wikipedia was unassessable in both paths. Squats 01 yielded zero observed complete reps with partial coverage in both paths at 3.53/5.00 s in Edge and 3.56/5.00 s in Python. The three browser reviews fetched only local resources. These comparisons describe detector outputs. Human labels are pending. [Input credits](dataset-register.md)

Keyboard, 320 px reflow and 200% text were checked in Edge. The 200% zoom regression verifies that the skeleton and angles fill their canvases after applying CSS zoom. Camera permission denial, stream interruption and retry used a synthetic stream. Physical-camera, mobile and manual assistive-technology checks remain open. [December 3 checks](evidence/checks.md) · [Physical check list](evidence/physical-checks.md)

| Feature | Done when | Code | Status and check | Risk |
| --- | --- | --- | --- | --- |
| Counter parity | Events, states and `count_status` match on shared inputs | Python and TypeScript counters | Unit suites, six scripted and three recorded sequences × three filters | Separate detectors can disagree |
| Count evidence | One usable frame or disjoint fragments cannot support a count. Partial coverage reports observed complete cycles and lost time. | Counters, review, live camera, evaluator | Shared scripted and recorded inputs plus file and camera browser tests | Requires independent human counts for accuracy evaluation |
| Correction lifetime and export | Reload clears the review. An explicit JSON download keeps the estimate, saved correction, and coverage without media or keypoints. An unsaved edit is labelled. | Review and tab state | Playwright file download, edit-after-save and reload | Exported files remain under the user's OS controls |
| Camera freshness | No live number outlives its frames; gaps are lost time and never complete a rep; the set ends with counts and times only | Camera, freshness | `freshness.spec.ts`, `freshness.test.ts` | Synthetic stream only; identical repeated frames are not detected |
| Detector comparison | Coverage, sampling and transitions shown for the same clip in both paths | Side-by-side report | Synthetic unit tests, then three licensed clips | Three clips only |
| Blind label import | A reviewer's spreadsheet becomes a validated manifest with its origin | Import tool, evaluator | Synthetic CSV tests, CLI run on a synthetic file | No real reviewer has used it |
| Measurement diagnostics | A stalled or failed run names the clip, stage, frames and the app's message | Measurement tool | Browser specs for a timeout and a rejected clip | Stage names are inferred from worker messages |
| Camera and cancel journeys | Denied, allowed, stopped, and canceled mid-analysis then rerun | Camera, file analysis | Browser specs at 320 px and 200% text; cancel spec fails when the abort is removed | Synthetic camera only |
| File review | Analyze, correct, play and delete locally | Worker, review, playback | Browser suite plus three licensed recordings | Codec and WebGL support vary |
| Camera | Start, show rates, stop and release the track | Camera | Synthetic stream and three permission-error checks passed | Physical camera untested |
| Calibration | Only a complete practice movement changes bounded thresholds | Calibration | Scripted boundary, interruption and return tests | Personal calibration study pending |
| Real accuracy | Compare 15–25 unique clips to blinded counts | Evaluator | Tools ready, independent labels missing | MAE and subgroup outcomes unknown |
| Static packaging | Review the complete workflow without an API | Build script and host configuration | Local static browser suite passed | Hosted CI and publication pending |
