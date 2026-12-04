# Recorded clips and counter checks

Measured December 3, 2026 on Windows 11 x64, AMD Ryzen 7 7840HS, Edge 158.0.4370.45, Node 22.13.1, Python 3.13.15 and MediaPipe 1.2.3. The code was built from commit `1e8830c` after a clean `npm run build:static`. The three inputs keep their original motion and timing. Their transcoded SHA-256 values are in the [media register](../../fixtures/media.json). Sorted lowercase hashes, each followed by a line feed, hash to `5ea4b4c3ead2b7e43a563ed7525e2b778eb3302c27bfa0f255211312e68653ed`. The thresholds in `definitions/squat.json` are unchanged from the first measurement (`git diff ff89e16 -- definitions` is empty), so these are the untuned baseline.

## Results

Each row is one run in a fresh browser tab. The three clips ran one after another, with nothing else of mine running. All three finished. Nobody has counted the squats in any of these clips, so this table shows what the counter reported and says nothing about whether it was right.

| Input | What it is | Browser count | Native count | Tracked time, browser | Tracked time, native | Human count |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Bodyweight Squats | 2.72 s animated GIF, side view | 1 | Not assessable | 2.72 / 2.72 s | 0 / 2.72 s | None |
| Squats Wikipedia excerpt | First 8 s of a video, framed close | Not assessable | Not assessable | 0 / 8.00 s | 0 / 8.00 s | None |
| Squats 01 | 10-frame animated GIF, 5 s | 0 | 0 | 3.53 / 5.00 s | 3.56 / 5.00 s | None |

"Not assessable" means no tracked time, so the counter saw nothing. It is not a count of zero. Squats 01 is a true zero: the counter tracked the person for 3.5 seconds and found no complete squat. The earlier version of this page, and the README, printed 0 for the first two rows.

| Input | Frames decoded | Worker speed | Wall-clock time | Wall-clock speed |
| --- | ---: | ---: | ---: | ---: |
| Bodyweight Squats | 41 | 21.8 fps | 3.7 s | 11.2 fps |
| Squats Wikipedia excerpt | 120 | 23.0 fps | 11.9 s | 10.1 fps |
| Squats 01 | 75 | 24.4 fps | 6.2 s | 12.2 fps |

Worker speed divides decoded frames by the time the model spent on them. Wall-clock time runs from pressing **Analyze clip** to the finished review, so it also covers file decoding, seeking, model startup and drawing. It is roughly twice the worker time. Speeds vary from run to run: the README's earlier figures (15 to 17 fps) and the reviewer's (27 to 30 fps) were measured under different load on the same computer.

## Who labeled what

| Kind of label | Clips | Notes |
| --- | ---: | --- |
| Independent human, blinded to the estimates | 0 | None collected. See the [recording protocol](../recording-protocol.md). |
| Author draft | 0 | None. |
| Program-derived | 6 scripted sequences | The expected events in `fixtures/golden.json` come from the scripted motion that generates them. They test the counters. They are not human counts. |
| Absent | 3 public clips | No one has counted them. |

The authors watched these three clips and their results while building the counter and wrote [recorded landmark fixtures](../../fixtures/recorded.json) from them. They are development inputs, not a held-out test, and nothing here estimates accuracy on new recordings. Accuracy against independent human counts: **not run**.

## Where the browser and native detectors differ

The two counters give identical results on identical landmarks, so differences come from the detectors, the sampling and the decoders. The [side-by-side report](side-by-side.md) compares landmark coverage, sampling and counter transitions on the same files.

- **Bodyweight Squats.** The browser tracked the whole clip and completed a squat at 2.6 s. The native pipeline found no usable joints at all. Tracked-time overlap is 0%. Which detector is right is unknown without a human count.
- **Squats Wikipedia excerpt.** Both paths lost the person for the whole clip. The browser reports joints missing for 62% of the time and low visibility for 38%. Native reports 55% and 45%.
- **Squats 01.** The paths agree: 71% tracked, 29% frontal-view suppression, identical counter transitions, and 97.7% tracked-time overlap.

Sampling differs by design. The browser seeks to 15 timestamps per second and its samples are evenly spaced. The native decoder takes the first source frame at or after each 15 Hz deadline, so its spacing follows the file's frame rate. For these 25 fps files the median gap is 80 ms and the average rate is 14.9 Hz.

## Failure cases

1. **Different detectors on the same animation.** Bodyweight Squats, above. The reference count remains unknown.
2. **Person not tracked.** On the Wikipedia excerpt, no interval had reliable joints in either path. The app reports Not assessable instead of a count.
3. **Front view during a descent.** On Squats 01 the browser suppressed 1533–2533 ms and 4533–5000 ms. Both interruptions break a repetition. The ratio is a heuristic and can vary through a rep even with a stationary camera.

## Counter parity on fixed landmarks

The [recorded fixture](../../fixtures/recorded.json) holds 236 selected-chain samples from the three inputs with their frontal-view decisions. The [scripted fixture](../../fixtures/golden.json) holds six sequences. Both languages check all three smoothing settings. Events, transitions and quality intervals match exactly. Joint angles agree within 0.005001 degrees because the Python reference stores two decimals. The same fixtures now also check `count_status`. Run `npm test` and `python -m pytest`.

## Not run

Accuracy and event-level precision and recall against independent human counts, calibrated real-world accuracy, a physical camera, mobile browsers and screen readers. The [physical checks list](physical-checks.md) names each one. The importer, the agreement check and the event metrics (precision, recall and F1 within ±1000 ms) are tested on synthetic labels only.

## Reproduce

Save the registered originals under the names below, then run the browser commands with the static preview open on port 5180 (`npm run preview`).

```powershell
python -m tools.sample_media .local/v2-bodyweight.mp4 --fixture bodyweight --source .local/v2-bodyweight.gif
python -m tools.sample_media .local/v2-obstruction.mp4 --fixture obstruction --source .local/v2-obstruction.webm
python -m tools.sample_media .local/v2-zimmermanns.mp4 --fixture bodyweight-frames --source .local/v2-zimmermanns.gif
foreach ($clip in "bodyweight","obstruction","zimmermanns") {
  $env:POSE_CLIP_ID = $clip
  node tools/measure-browser.mjs ".local/v2-$clip.mp4"
}
python -m backend.sidebyside .local/v2-bodyweight.mp4 .local/v2-obstruction.mp4 .local/v2-zimmermanns.mp4 --browser-dir .local/browser --markdown .local/side-by-side.md
```

The measurement command prints one JSON line with counts, tracked time, worker speed and `timing`. If a run stalls or the app shows an error, it exits with status 1 and prints a diagnostic to stderr instead: clip name, stage (`validate-and-decode`, `model-start`, `first-frame` or `inference`), frames decoded so far and the message the app showed. Set `POSE_MEASURE_TIMEOUT_MS` (1000 to 600000, default 180000) to change how long it waits. For this page the transcodes made on December 1 were reused after their SHA-256 values were checked against the captures. The three transcoding commands were not repeated. The measurement loop and the side-by-side command were run on December 3. The [register](../dataset-register.md) credits the sources and licenses.
