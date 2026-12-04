# Pose & Rep Analyzer

[![CI](https://github.com/computer-vision-apps/pose-analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/computer-vision-apps/pose-analyzer/actions/workflows/ci.yml)

Count a set of bodyweight squats with your camera, or open a recording and see exactly when the counter lost sight of your movement. Video stays in your browser.

![A recorded squat with shoulder-to-ankle overlay, estimated count and two measured angles](docs/recorded-review.png)

*The green line follows four tracked joints. Frame from “Squats 01” by Zimmermanns, CC BY 3.0, with the app’s overlay and measurements.*

**Try it locally** with the three commands below. No public demo has been published yet. Three licensed clips have been measured, but nobody has counted their squats, so accuracy against human counts is unknown.

## What you can do

- Start a live set and watch the count, knee angle and hip angle change as you move.
- Open a recording and scrub to a rep or a gap in tracking.
- Tell a clip the counter could not track (**Not assessable**) from a clip it tracked with no complete squat (**0**).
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

A Web Worker runs BlazePose on one frame at a time. The counter corrects for the image aspect ratio and follows one limb chain through a set. Missing joints, a frontal view or a long gap interrupt a rep. If no part of a clip can be tracked, the review says **Not assessable** instead of printing 0. Select a detected rep to inspect the point where the counter first registered its bottom.

## Results

December 3, 2026 · Ryzen 7 7840HS · Edge 158.0.4370.45 · default thresholds and exponential smoothing. The clips ran one after another from a clean build. These are the counter’s outputs on licensed inputs, not accuracy: nobody has counted these squats, and no threshold was changed in this round.

| Input | Browser count | Python count | Browser tracked time | Human count | Worker fps | Wall-clock fps |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| Bodyweight Squats (2.7 s GIF animation) | 1 | Not assessable | 2.72 / 2.72 s | None | 21.8 | 11.2 |
| Squats Wikipedia (first 8 s of a video, close framing) | Not assessable | Not assessable | 0 / 8.00 s | None | 23.0 | 10.1 |
| Squats 01 (10-frame GIF animation) | 0 | 0 | 3.53 / 5.00 s | None | 24.4 | 12.2 |

Wall-clock speed runs from **Analyze clip** to the finished review and includes decoding and seeking, so it is about half the worker speed. On identical landmarks the browser and Python counters agreed on every event across nine sequences and three filters. On video the two detectors can disagree: on Bodyweight Squats the browser tracked the whole clip and Python tracked none of it. [Full measurements](docs/evidence/evaluation.md) · [Browser and Python side by side](docs/evidence/side-by-side.md)

## Limitations

- There is no independent human count for any clip, so the counter’s accuracy is unmeasured. Two of the three inputs are short animations and the third is an excerpt.
- Use a stable side view of one person. Loose clothes, poor light, frontal views and cropped legs can interrupt tracking.
- Live sets and recordings are limited to one minute. Measurements describe movement in the image plane and cannot assess technique, health or injury risk.
- Only desktop Edge on Windows has run the app locally. Physical cameras, mobile browsers, Safari and screen readers are unchecked: see the [checklist](docs/evidence/physical-checks.md).

## Releases and CI

No release has been published. Every push and pull request runs two jobs from [the workflow](.github/workflows/ci.yml):

| Job | Runs on | What it checks |
| --- | --- | --- |
| `reference` | Windows | Python lint, types and tests with at least 95% counter coverage |
| `browser` | Linux | ESLint, unit tests, static build, then the Chromium suite against the built site |

## Project layout and development

| Path | What you’ll find |
| --- | --- |
| `web/` | Camera, private file analysis, geometry and review controls |
| `definitions/` | Joint mappings, thresholds and timing rules |
| `backend/` | Python counter, bounded video decoder, CLI, evaluator, side-by-side report and optional local API |
| `fixtures/`, `tests/` | Licensed input register, recorded and scripted landmarks, unit and browser checks |
| `tools/` | Browser measurement, annotation import and viewer, media sampling |
| `exercises/` | Five unfinished functions for practice |

Run `npm test` for the TypeScript unit tests and counter parity, `npm run lint` for ESLint, `npm run build:static` for TypeScript and the production bundle, and `POSE_STATIC=1 npm run test:web -- --grep-invert health` for the browser suite against the built site (the one skipped test needs the optional Python API). The Python checks, optional local server and API are in the [architecture guide](docs/architecture.md). The [user guide](docs/user-guide.md) explains each control. See also [deployment](docs/deploy.md), [recording and blind labeling](docs/recording-protocol.md) and [worked lessons and exercises](docs/learning.md).

## License and credits

Project code uses the [MIT License](LICENSE). MediaPipe Tasks Vision and BlazePose GHUM Lite use [Apache-2.0](licenses/MediaPipe-Apache-2.0.txt). The three public recordings and their derived material keep their Creative Commons licenses: Squats 01 by Zimmermanns (CC BY 3.0), Squats Wikipedia by CRiles23 (CC BY-SA 3.0) and Bodyweight Squats by Danielflefil (CC BY-SA 4.0). A fourth, public-domain military demonstration is registered for decoder smoke tests. [Creators, licenses and source links](docs/dataset-register.md)
