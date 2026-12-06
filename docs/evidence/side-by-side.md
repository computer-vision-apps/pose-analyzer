# Browser and native detectors side by side

Both pipelines use the same counter, and the counters match exactly on identical landmarks (see [Counter parity](evaluation.md#counter-parity-on-fixed-landmarks)). That says nothing about the detectors, which see the video differently. This page lines them up on the same three files so you can see where they diverge: how much of each clip each path could track, how often it sampled, and how the counter moved between states.

Measured December 3, 2026 on the setup described in the [evaluation](evaluation.md), default thresholds and exponential smoothing. The table is the output of the command at the bottom of this page.

| Clip | Path | Count | Tracking by reason | Samples | Counter transitions |
| --- | --- | ---: | --- | --- | ---: |
| bodyweight | Browser | 1 | assessable 100% | 41 at 15.0 Hz | 5 |
| bodyweight | Native | Not assessable | missing joints 100% | 41 at 14.93 Hz | 0 |
| obstruction | Browser | Not assessable | missing joints 62%, low visibility 38% | 120 at 15.0 Hz | 0 |
| obstruction | Native | Not assessable | missing joints 55%, low visibility 45% | 120 at 14.95 Hz | 0 |
| zimmermanns | Browser | 0 | assessable 71%, frontal view 29% | 75 at 15.0 Hz | 4 |
| zimmermanns | Native | 0 | assessable 71%, frontal view 29% | 75 at 14.92 Hz | 4 |

## How to read it

- **Count.** "Not assessable" means the path tracked no part of the clip. It is not a count of zero.
- **Tracking by reason.** Share of the clip in each state. "Missing joints" means the model returned no usable limb chain. "Low visibility" means a joint scored under 0.60 or fell outside the frame. "Frontal view" means the view check suppressed the sample.
- **Samples.** How many times the path looked at the clip. The browser seeks to 15 timestamps a second. The native decoder keeps the first source frame at or after each 15 Hz deadline.
- **Counter transitions.** How many times the counter changed state (up, descending, down, ascending). A path with no tracked time never leaves its first state.

## What it shows

1. **Bodyweight Squats: the detectors disagree completely.** The browser tracked 100% of the clip and counted one squat. The native path tracked 0%. The tracked time of the two paths does not overlap at all. This is a detector difference, not a counter difference.
2. **Squats Wikipedia excerpt: both lose the person.** Neither path tracked any time. Their split between missing joints and low visibility differs by a few points.
3. **Squats 01: the paths agree.** 71% tracked in both, 29% frontal-view suppression in both, four counter transitions each in the same order. Their tracked time overlaps by 97.7% (3,506 ms of 3,587 ms combined).

Three clips cannot say how often the detectors agree on recordings of real people. They show that the comparison works and that disagreement happens.

## Reproduce

```powershell
node tools/measure-browser.mjs .local/v2-bodyweight.mp4
node tools/measure-browser.mjs .local/v2-obstruction.mp4
node tools/measure-browser.mjs .local/v2-zimmermanns.mp4
python -m backend.sidebyside .local/v2-bodyweight.mp4 .local/v2-obstruction.mp4 .local/v2-zimmermanns.mp4 --browser-dir .local/browser --markdown .local/side-by-side.md
```

The first three commands need the static preview running on port 5180. The last one prints the full JSON, including sample spacing, tracked-time overlap and the first differing counter transition, and refuses to overwrite an existing `--markdown` file.
