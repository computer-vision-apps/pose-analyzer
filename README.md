# Pose & Rep Analyzer

[![CI](https://github.com/computer-vision-apps/pose-analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/computer-vision-apps/pose-analyzer/actions/workflows/ci.yml)

Count a set of bodyweight squats with your camera, or open a recording and see exactly when the counter lost sight of your movement. Video stays in your browser.

![A recorded squat with shoulder-to-ankle overlay, estimated count and two measured angles](docs/recorded-review.png)

*The green line follows four tracked joints. Frame from “Squats 01” by Zimmermanns, CC BY 3.0, with the app’s overlay and measurements.*

**Try it locally** with the quick start below. Three licensed clips have been measured and still need independent human counts.

## What you can do

- Start a live set and watch the count, knee angle and hip angle change as you move.
- Open a recording and scrub to a rep or a gap in tracking.
- See **Not assessable** for insufficient tracking, **Observed complete reps** for partial coverage, or a set estimate when coverage is adequate.
- Calibrate the counter with a standing pose and one slow squat.
- Inspect a rep’s descent time, ascent time and minimum knee angle.
- Keep a reviewed count with the current tab and download a JSON summary of the count, correction, tracking coverage and limitations. The summary omits the video and keypoints, holds the saved correction, and the page says when the field has an unsaved edit.
- See **Tracking unavailable** in place of the live numbers when no new camera frame has been analyzed for 1.5 seconds, and end each set with a count of the tracked and lost time. No video is kept.
- Explore the chart and angle table with a six-second synthetic sample.

## Quick start

Use Node 22.13+ on the 22.x line or Node 24+. For a fresh checkout:

```sh
git clone --branch main https://github.com/computer-vision-apps/pose-analyzer.git
cd pose-analyzer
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

A Web Worker runs BlazePose on one frame at a time. The counter corrects for the image aspect ratio and follows one limb chain through a set. Missing joints, a frontal view or a sampling gap over 250 ms interrupt a rep. A set estimate needs enough continuous usable time for a cycle, at least 90% coverage, and no interior tracking break. A partial review includes only observed complete reps and reports lost time. The live panel checks frame freshness on its own timer and hides the readings when tracking becomes unavailable. After a freeze or mute, only a fresh frame captured after the interruption can restore tracking. Movement on either side of the interruption belongs to separate counting intervals. A correction remains in tab memory until reload, close, deletion, or 30-minute expiry. Choose **Download summary** to keep a copy.

## Results

Historical run on December 3, 2026 · Ryzen 7 7840HS · Edge 158.0.4370.45 · default thresholds and exponential smoothing. The table records the count labels from that earlier policy. Human counts remain pending.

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
- The freshness check sees missing or muted frames. A camera that keeps delivering the same picture as new frames looks live.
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

Run `npm test` for the TypeScript unit tests and counter parity, `npm run lint` for ESLint, `npm run build:static` for TypeScript and the production bundle, and `npm run test:static` for the browser suite against the built site (it skips the one test that needs the optional Python API). The Python checks, optional local server and API are in the [architecture guide](docs/architecture.md). The [user guide](docs/user-guide.md) explains each control. See also [deployment](docs/deploy.md), [recording and blind labeling](docs/recording-protocol.md) and [worked lessons and exercises](docs/learning.md).

## License and credits

Project code uses the [MIT License](LICENSE). MediaPipe Tasks Vision and BlazePose GHUM Lite use [Apache-2.0](licenses/MediaPipe-Apache-2.0.txt). The three public recordings and their derived material keep their Creative Commons licenses: Squats 01 by Zimmermanns (CC BY 3.0), Squats Wikipedia by CRiles23 (CC BY-SA 3.0) and Bodyweight Squats by Danielflefil (CC BY-SA 4.0). A fourth, public-domain military demonstration is registered for decoder smoke tests. [Creators, licenses and source links](docs/dataset-register.md)
