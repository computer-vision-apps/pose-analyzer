# Exercise Pose & Rep Analyzer architecture

[Starting point](#1-starting-point) · [Processing](#2-processing-and-ownership) · [Squat contract](#3-squat-contract) · [API and lifecycle](#4-api-and-lifecycle) · [Review design](#5-review-design) · [Model and data](#6-model-card-and-data-register) · [Evaluation](#7-evaluation-and-evidence) · [Milestones](#8-milestones-and-learning)

## 1. Starting point

This Windows x64 local web app and CLI help one user review authorized footage of one person performing a bodyweight squat. The starter worked on an unborn `main` with no remote. Before edits, liveness returned HTTP 200 and `{"project":"CV-07","status":"ok"}` on port 8070. [Local setup](../README.md) · [Repository rules](../AGENTS.md) · [CV requirements](../../../portfolio_cv_backend_plan/projects/CV-07_POSE.md) · [CV extension](../../../portfolio_cv_backend_plan/02_CV_AGENT_EXTENSION.md) · [Assignment](../../Handoffs/CV-07_POSE_PROMPT.md)

M0–M2 use fixed portable landmarks. M3 adds bounded file decode and pretrained inference. M4 presents local review and deletion. M5 records reproducibility, results and limitations. The first slice supports prerecorded files and a synthetic fixture. Camera capture, native mobile inference, remote accounts and hosting are outside this slice.

## 2. Processing and ownership

```mermaid
flowchart LR
    File["Authorized local clip"]
    API["Bounded loopback upload or CLI"]
    Decode["PyAV decode and source timestamps"]
    Resize["OpenCV RGB resize"]
    Model["MediaPipe CPU landmark inference"]
    Judge["Visibility, projected angles, filter and squat FSM"]
    Demo["Scripted timestamped landmarks"]
    Result["Counts, quality intervals and angle series"]
    Review["React review, correction and deletion"]
    File --> API --> Decode --> Resize --> Model --> Judge --> Result --> Review
    Demo --> Judge
```

| Module | Public behavior | Ownership |
| --- | --- | --- |
| [Pose](../backend/pose.py) | `analyze(frames, duration_ms, aspect, smoothing)` | Geometry, FSM, angle samples, rep events and windows. Python standard library. |
| [Media](../backend/video.py), [model](../backend/model.py) | Extract four normalized joints on each side | PyAV timestamps, OpenCV resize and official MediaPipe CPU API. |
| [Worker](../backend/process.py) | Bounded bytes in, structured result out | Child process, deadlines and cancellation. |
| [FastAPI](../backend/app.py), [session store](../backend/sessions.py) | Same-origin review API and web build | Session cap, capability, TTL, correction and deletion. |
| [Review](../web) | File selection, playback, overlay, angles and review | Tab-local capability and object URL. Python owns count semantics. |

**ADR 1 · Keep the count independent of the model.** Fixed 2D landmarks diagnose the temporal logic without a model or codec. Classical silhouette contours can reveal motion but do not reliably identify the joints. A fixed pretrained model supplies them on CPU. One clip uses the limb side with the highest summed assessable score. Switching sides mid-cycle could fabricate a discontinuity.

**ADR 2 · Isolate native processing.** PyAV supplies official presentation timestamps and metadata. OpenCV resizes RGB with original aspect ratio. CLI and API share the same worker. The parent caps bytes and wall time, cancels and reaps the child, and declines overlapping analysis. No deferred job queue. Native libraries still execute with the user's OS privileges.

**ADR 3 · Use ephemeral review sessions.** The browser previews the original file. Only the analyzer reads its bytes. The server holds at most 12 derived results in memory, including a temporary overlay. Reloading the page loses its capability. The old session expires or disappears at process stop.

## 3. Squat contract

The domain accepts strictly increasing integer milliseconds and one shoulder, hip, knee and ankle in normalized image coordinates, each with a score in [0, 1]. Multiply horizontal displacement by width / height. Knee measures hip–knee–ankle and hip measures shoulder–hip–knee. Normalize the vectors, guard lengths ≤`1e-6`, clamp their dot product to [−1, 1] and apply arccos. The result is in degrees.

Absent/non-finite joints, out-of-frame coordinates, a score below 0.60 or a degenerate limb make both angles unavailable. A timestamp gap over 250 ms is also unavailable. Invalid observations or gaps reset the filters and active cycle. A valid observation's quality applies until the next sample within the maximum gap. Intervals are left-closed and right-open. The score is the minimum across required joints of the smaller of presence and visibility.

| State | Transition |
| --- | --- |
| Seeking standing | Knee ≥160° and hip ≥150° for 150 ms enter **UP**. |
| UP | Knee ≤145° enters **DESCENDING** and records the start. |
| DESCENDING | Knee ≤105° and hip ≤125° enter **DOWN**. Standing without enough depth abandons the cycle. |
| DOWN | Knee ≥120° after at least 100 ms in **DOWN** enters **ASCENDING**. Earlier exit returns to descent. A direct jump to standing skips the required ascent. |
| ASCENDING | Standing completes the cycle if descent-to-return took 500–8,000 ms. Returning to the bottom rechecks its dwell. |
| Rearm | Require a new standing anchor after completion, abandonment, timeout or lost tracking. Partial cycles at EOF produce no event. |

Extra smoothing is causal per landmark coordinate after raw visibility and geometry checks. Computed angles and overlay use these same filtered coordinates. EMA uses `1−exp(−Δt/90 ms)`. The median uses a trailing 180 ms window with equal weight per included sample. MediaPipe tracking is active in all three settings. Event time is the observed return-to-standing sample. Assessable time measures available geometry, and movement out of the image plane changes projected angles.

## 4. API and lifecycle

Session routes require a tab-generated 256-bit capability in `X-Pose-Key`. Use `http://127.0.0.1:8070`. Host, Origin and Fetch Metadata checks enforce the browser boundary. Missing keys receive 401, and IDs owned by another key receive 404. API responses are no-store. The documented launch disables access logs and forwarded headers. There is no CORS or runtime telemetry.

| Method / path | Request and result |
| --- | --- |
| `GET /health/live` | Public loopback liveness. |
| `POST /api/v1/pose-sessions` | `source=demo` expects an empty body. `source=video` accepts raw MP4/WebM. `smoothing=ema\|median\|off`. Returns 201 with ID, source, counts and TTL. |
| `GET /api/v1/pose-sessions/{id}` | Owned summary. |
| `GET /api/v1/pose-sessions/{id}/metrics` | Provenance, angles, overlay, quality windows, transitions, rep events and correction. |
| `PATCH /api/v1/pose-sessions/{id}/correction` | JSON `{"count":2}` replaces the correction. Strict 0–100 integer or null. |
| `DELETE /api/v1/pose-sessions/{id}` | Removes all derived session data immediately and returns 204. The browser revokes playback. |

Upload cap 24 MiB and 20 seconds. Decoder cap 30 seconds, 2,073,600 pixels, 1,920 pixels on the longer edge, 4–60 nominal FPS, 1,800 decoded frames, 15 sample slots/sec and one 60-second child deadline. Supported streams are one H.264 MP4 or VP8/VP9 WebM video and up to one ignored audio stream. Reject extra streams, external references, rotated or anamorphic frames, corrupt input and incompatible timings. Normalize the video timeline to its first decoded frame. Unusual edit lists or VFR durations may need a re-export. Cap worker output at 768 KiB, decline competing uploads with 429, and release the slot after canceled work stops. Results expire at 30 minutes and are swept every 15 seconds.

## 5. Review design

The intake screen offers file selection, explicit permission and a synthetic sample. Review places the player and metrics side by side on wider screens and stacks them at narrow widths. The legend pairs color with line styles and text. Text alternatives include a chronological angle table, quality intervals and current metrics. The timeline, overlays and correction/deletion flow have labels and keyboard controls. File or model failure preserves the selection. The review view remains usable with a failed video preview. Motion starts with Play.

Two directions were considered: full-screen playback with controls overlaid, and a measurement workspace with a distinct metrics panel. The workspace keeps values, source and gaps in view. November 27 references were frame inspection in Kinovea, short clip review in Onform and time-indexed annotations in Dartfish. Patterns only. Review uses original layout, Canvas drawing and system fonts, with no third-party browser requests. [Kinovea](https://www.kinovea.org/features.html) · [Onform](https://onform.com/) · [Dartfish](https://www.dartfish.com/)

| Target | Check |
| --- | --- |
| Windows 11 desktop Edge | Keyboard and browser journeys plus desktop and narrow rendered review. |
| Narrow browser | 320 CSS pixels and 200% text checked in desktop Edge. |
| Physical mobile device, camera, screen reader | Owner checks pending. Camera capture is outside the file workflow. |

## 6. Model card and data register

**Model.** Google BlazePose GHUM Lite MediaPipe Pose Landmarker Float16 bundle, artifact 1. Model inputs are 224×224 for detection and 256×256 for landmark inference. The local CPU delegate runs `mediapipe==1.2.3` in VIDEO mode with one pose, 0.5 detection, presence and tracking thresholds, and no segmentation masks. Preprocessing caps the source RGB image at 640 pixels on the longest edge. The bundle is pretrained and has no app fine-tuning. The verified artifact is 5,777,746 bytes with SHA-256 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`. [Apache-2.0 model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf) · [Artifact 1](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) · [MediaPipe license](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE)

**Intended use and limits.** Educational review of one person's bodyweight squats, ideally from a stable side view. Obstruction, foreshortening, loose clothes, rapid movement, low light and subject scale affect tracking. The model can hallucinate an obscured joint with a high score. The quality gates provide evidence about availability, with human review available if the estimate looks wrong. Outputs make no medical or safety assessment.

**Data boundaries.** Only four limb coordinates are included per assessable overlay sample. No retained raw frame, audio, face feature, identity, demographic attribute or training export. Raw video is transient in the analyzer. Reports omit skeleton coordinates. The browser holds an object URL until deletion, expiration or tab close. Browser reload loses the ephemeral capability.

| Input | Provenance and purpose | Labels and retention |
| --- | --- | --- |
| Timestamped landmarks v1 | Scripted geometry in [fixtures.py](../backend/fixtures.py). No participants or training. | Script phase timings and counts, reconstructed on demand. |
| Generated blank and limb-chain videos | [Sample tool](../tools/sample_media.py), no participants or audio. | Blank scene validates the no-person path. Drawn joints are outside the model's input domain. |
| Licensed public source and transcodes | [Versioned media manifest](../fixtures/media.json) pins sources, authors, licenses, checksums and transformations. The public exercise material is used only for local troubleshooting. | No independent labels supplied, no raw source or derived clip bundled. Share-alike obligations apply on redistribution of affected derivatives. |
| Independent evaluation | Authorized local recordings and coded reviewers, grouped by independent camera/source. | Checksum-pinned reference annotation manifest. Do not commit personal footage, labels or reviewer identities. |

The edited-cycle fixture uses the U.S. Marine Corps **Body Weight Squat** demonstration, credited to Cpl. Amber Jennings and posted by Capt. Joshua Pena. The local derivative trims, resizes, removes audio and reverses the descent to construct an ascent. The appearance of U.S. Department of War (DoW) visual information does not imply or constitute DoW endorsement. [DVIDS source](https://www.dvidshub.net/video/517502/body-weight-squat) · [Public-use notice](https://www.dvidshub.net/about/copyright)

OpenCV is Apache-2.0. PyAV is BSD-3-Clause and includes FFmpeg libraries with their own notices. React and React DOM are MIT. See upstream package/wheel metadata for transitive notices and the lock files for resolved versions. No paid or remote runtime services.

## 7. Evaluation and evidence

PowerShell from the repository root:

```powershell
.\.venv\Scripts\python.exe -m backend.evaluate
.\.venv\Scripts\python.exe -m backend.evaluate --labels .local/independent-labels.json
```

The default evaluation replays six deterministic development fixtures: the one-rep sequence at 20 Hz and 10 Hz, a within-clip rate change, alternating jitter, a fast scripted squat and a near-threshold partial. All settings receive the same landmarks. The fixtures informed implementation and are unsuitable for estimating independent clip accuracy.

| Filter | Scripted rep-count MAE, 6 cases | Duration-weighted assessable time | Median signed return latency, 4 matched |
| --- | ---: | ---: | ---: |
| Off | 0.3333 reps/clip | 89.94% | +24 ms |
| EMA | 0.1667 reps/clip | 89.94% | +69 ms |
| Median | 0.1667 reps/clip | 89.94% | +114 ms |

The EMA acceptance replay counted one rep at 2.000 s and marked 4.200–5.100 s unavailable, yielding 5.100 s assessable out of 6.000 s. Without smoothing, the near-threshold bounce generated a false rep because the knee left the bottom threshold but stayed inside its hysteresis band. Both filters removed this false rep. All three settings missed the fast squat because it failed the minimum interval or bottom criteria. EMA is the default for this development suite.

### Prerecorded and generated video checks

Windows 11 Home build 26300, AMD Ryzen 7 7840HS CPU, Python 3.13.15 x64, PyAV 19.0.2, OpenCV 5.1.0, MediaPipe 1.2.3. Preset EMA and local CPU timing. The model and original source bytes matched their SHA-256 records. A fresh download through the setup code also passed the model checksum.

| Input | Estimated reps | Assessable time | Sampled/decoded frames | Inference p50 / p95 |
| --- | ---: | ---: | ---: | ---: |
| Generated no-person MP4 | 0 | 0.000 / 6.000 s | 90 / 150 | 11.30 / 13.61 ms |
| Edited full-cycle MP4 | 1 | 9.000 / 9.000 s | 135 / 225 | 11.53 / 13.91 ms |
| Public close-framing excerpt | 0 | 0.000 / 8.000 s | 120 / 200 | 11.94 / 21.75 ms |
| Published 10-frame squat animation, transcoded | 0 | 5.000 / 5.000 s | 75 / 125 | 11.78 / 13.05 ms |
| Published 68-frame squat animation, transcoded | 0 | 0.000 / 2.720 s | 41 / 68 | 9.80 / 10.89 ms |

On the edited cycle, all settings returned one rep. The event completed at 4.480 s with smoothing off and 4.560 s with EMA or median. The 80 ms difference is relative to the unfiltered output. Repeat EMA runs had identical samples, transitions, windows and events after omitting wall-clock timings. The encoded test clip SHA-256 was `bb207e1481651c65efe36790f2c5e96981333b3eb478ac2a777d3b955f6794c3`. CPU child processing took 2.63 s in that run, including decode, model setup and tracking. It is a constructed workflow check. The close-framing excerpt never showed the full required joint chain, and the 10-frame squat animation never reached the projected 105° knee criterion with any preset. The other animation produced no pose landmarks. A positive assessable fraction measures geometry availability and can still coexist with a missed count.

Dated checks on November 28: the hash-pinned Python install and `pip check` succeeded, `npm ci` and the production build succeeded, and the 12 Python tests and 5 Edge browser tests passed. Browser checks used Edge 158.0.4370.45 and exercised the actual uploaded video, playback and deletion, plus synthetic correction, owner isolation, rejection of cross-origin requests, corrupted-upload recovery, 320-pixel reflow, 200% text, keyboard focus and axe. A separate real HTTP disconnect during inference freed the analysis slot and a retry counted one rep. The npm advisory scan reported zero entries at the time of the run. Physical-device camera, mobile-browser and manual screen-reader checks remain open. Hosted CI and coverage gates were not run.

**Independent references.** Have the reviewer view original authorized clips without estimates, mark each full return in milliseconds and report the total. Include side, oblique and front views, speed changes, partials, low FPS, loose clothing, low light and obstruction. Keep reference sources apart from development ones. Use one agreed reference count per unique clip and include `completion_ms` when reviewer timestamps are available. The evaluator reports MAE across decoded clips, duration-weighted assessable time, matched/missed/extra completions and signed time offsets. Chronological matching uses a ±1000 ms tolerance. Decode failures are reported separately. A decoded clip with 0% assessable time remains in the analysis.

```json
{
  "schema_version": 1,
  "clips": [
    {
      "id": "side-first",
      "path": "clips/side-first.mp4",
      "sha256": "<replace with the 64-character lowercase SHA-256>",
      "source_and_rights": "Local permission logged separately",
      "scenario": "side_view",
      "reviewer_code": "reviewer-a",
      "reviewer_blinded": true,
      "count": 1,
      "completion_ms": [2020]
    }
  ]
}
```

Independent rep-count MAE and human-referenced transition latency remain open. They require blinded human counts on authorized recordings, and completion timestamps for the latter. The included public fixtures have no such annotation. The sample license permits local analysis, with attribution and any applicable share-alike terms.

## 8. Milestones and learning

| Milestone | Evidence and owner exercise |
| --- | --- |
| M0 · Definition and provenance | Sections 3 and 6 define a squat and the data rights. Identify which periods in a clip can be labeled reliably and what a cropped view hides. Human references remain open. |
| M1 · Geometry | `test_known_angles_and_aspect` and `test_missing_degenerate_and_nonfinite` cover projection and degenerate inputs. Explain why applying the width/height ratio changes a diagonal angle. |
| M2 · Temporal decisions | Replay `python -m backend.fixtures` and inspect the unavailable frames. Predict the result when the gap moves into the bottom, then check `test_cut_clip_and_occluded_cycle`. |
| M3 · Media and evaluation | `backend.cli video` reuses the evaluation pipeline. Compare off and EMA on a fast authorized clip and explain what a 4 Hz sample can miss. Human evaluation remains open. |
| M4 · Review | Jump to a gap, open the angle table, set a reviewed count and delete. Explain where the original file, browser URL and session metrics live. |
| M5 · Demo and limitations | Use the README sequence as the walkthrough. Explain why assessable time, estimated count and independent error answer different questions. Owner teach-back and sign-off remain open. |

**Workspace handoff · November 28, 2026.** CV-07 work is local to its assigned repository. The starter and final API responded on port 8070. Synthetic replay, CPU video processing and browser review were verified locally. Independent human evidence, owner learning exercises, physical device checks and release approval are open. Main remains unborn with no remote. The shared ledger is left for owner integration.
