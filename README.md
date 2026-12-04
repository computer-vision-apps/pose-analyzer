# Pose & Rep Analyzer

[![CI](https://github.com/computer-vision-apps/pose-analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/computer-vision-apps/pose-analyzer/actions/workflows/ci.yml)

Count a set of bodyweight squats with your camera, or open a recording and see exactly when the counter lost sight of your movement. Video stays in your browser.

![A recorded squat with shoulder-to-ankle overlay, estimated count and two measured angles](docs/recorded-review.png)

*The green line follows four tracked joints. Frame from “Squats 01” by Zimmermanns, CC BY 3.0, with the app’s overlay and measurements.*

**Try it locally** with the three commands below. Public demo: awaiting publication. Three licensed clips have been measured. Accuracy against independent human counts is still unknown.

## What you can do

- Start a live set and watch the count, knee angle and hip angle change as you move.
- Open a recording and scrub to a rep or a gap in tracking.
- Calibrate the counter with a standing pose and one slow squat.
- Inspect a rep’s descent time, ascent time and minimum knee angle.
- Save your reviewed count beside the estimate, then delete the review.
- Explore the chart and angle table with a six-second synthetic sample.

## Quick start

Use Node 22.13+ on the 22.x line or Node 24+. From the repository root:

```sh
npm ci
npm run build:static
npm run preview
```

Open [Pose Analyzer on this computer](http://127.0.0.1:5180/). Select **Try synthetic sample**, **Start camera**, or choose **Exercise video**, confirm permission and select **Analyze clip**. The first build fetches and verifies the pose model. The built site can run from a disconnected local web server.

## How it works

```mermaid
flowchart LR
    Source["Camera or local file"] --> Worker["Browser worker: pose model"]
    Worker --> Landmarks["Shoulder, hip, knee and ankle"]
    Landmarks --> Check["Visibility and view check"]
    Check --> Angles["Smooth coordinates and measure angles"]
    Angles --> Count["Standing → descent → bottom → ascent → standing"]
    Count --> Review["Overlay, events and human review"]
```

A Web Worker runs BlazePose on one frame at a time. The counter corrects for the image aspect ratio and follows one limb chain through a set. Missing joints, a frontal view or a long gap interrupt a rep. Select a detected rep to inspect the point where the counter first registered its bottom.

## Results

December 1, 2026 · Ryzen 7 7840HS · Edge 158.0.4370.45 · default thresholds and exponential smoothing. These are estimates on licensed recordings. No reviewer supplied a reference count.

| Original motion | Browser estimate | Python estimate | Browser assessable time | Inference fps |
| --- | ---: | ---: | ---: | ---: |
| Bodyweight Squats | 1 | 0 | 2.72 / 2.72 s | 15.3 |
| Squats Wikipedia excerpt | 0 | 0 | 0 / 8.00 s | 16.8 |
| Squats 01 animation | 0 | 0 | 3.53 / 5.00 s | 17.4 |

The browser and Python counters agreed on every event for identical landmarks across nine sequences and three filters. The two detectors can still return different landmarks from a video. [Full measurements, failures and commands](docs/evidence/evaluation.md)

## Limitations

Use a stable side view of one person. Loose clothes, poor light, frontal views and cropped legs can interrupt tracking. Live sets and recordings are limited to one minute. Measurements describe movement in the image plane. They cannot assess technique, health or injury risk. Desktop Edge was tested. Physical cameras, mobile browsers and manual screen readers still need checks.

## Project layout and development

| Path | What you’ll find |
| --- | --- |
| `web/` | Camera, private file analysis, geometry and review controls |
| `definitions/` | Joint mappings, thresholds and timing rules |
| `backend/` | Python counter, bounded video decoder, CLI, evaluator and optional local API |
| `fixtures/`, `tests/` | Licensed input register, recorded and scripted landmarks, unit and browser checks |
| `exercises/` | Five unfinished functions for practice |

Run `npm test` for parity, `npm run lint` for ESLint and `npm run build:static` for TypeScript and the production bundle. The [architecture guide](docs/architecture.md) includes the Python setup, optional local server, browser checks and API. The [user guide](docs/user-guide.md) explains each control. See [deployment](docs/deploy.md), [blind recording and annotation](docs/recording-protocol.md) and [worked lessons and exercises](docs/learning.md). No public release has been published by this work.

## License and credits

Project code uses the [MIT License](LICENSE). MediaPipe Tasks Vision and BlazePose GHUM Lite use [Apache-2.0](licenses/MediaPipe-Apache-2.0.txt). The three public recordings and their derived material retain their Creative Commons licenses. A fourth, public-domain military demonstration is registered for decoder smoke tests. [Creators, licenses and source links](docs/dataset-register.md)
