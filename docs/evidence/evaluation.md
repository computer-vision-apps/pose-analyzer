# Recorded clips and counter checks

December 1, 2026. Windows x64, AMD Ryzen 7 7840HS, Edge 158.0.4370.45, Node 22.13.1, Python 3.13.15, MediaPipe 1.2.3. All rows use default thresholds and exponential smoothing. The three inputs preserve their original motion and timing. None has an independent human label. The clip-set SHA-256 is `5ea4b4c3ead2b7e43a563ed7525e2b778eb3302c27bfa0f255211312e68653ed` (sorted lowercase transcode hashes, each followed by LF).

| Public input | Browser reps | Python reps | Browser assessable / total | Python assessable | Browser inference fps |
| --- | ---: | ---: | ---: | ---: | ---: |
| Bodyweight Squats | 1 | 0 | 2.720 / 2.720 s | 0 s | 16.1 |
| Squats Wikipedia, close-framing excerpt | 0 | 0 | 0 / 8.000 s | 0 s | 17.9 |
| Squats 01 | 0 | 0 | 3.533 / 5.000 s | 3.560 s | 17.2 |

Inference fps divides sampled frames by worker detection time. It excludes file seeking, presentation and model startup. Native decode samples source frames at or after each sampling deadline. Browser playback seeks to 15 timestamps per second. Detector output can differ even though the two counters produce identical results on the same landmarks.

## Failure gallery

1. **Different detectors on the same animation.** On Bodyweight Squats, the browser found a full chain and completed an event at 2600 ms. The native pipeline never produced an assessable interval. The reference count remains unknown.
2. **Missing knee or ankle.** On Squats Wikipedia, every browser interval lacked reliable joints. A zero here tells you that the app could not follow a set.
3. **Front view during a descent.** On Squats 01, the browser suppressed 1533–2533 ms and 4533–5000 ms. Both interruptions broke continuity. The ratio is a heuristic and can vary through a rep even with a stationary camera.

## Fixed inputs

The [recorded fixture](../../fixtures/recorded.json) contains 236 selected-chain samples from the three licensed inputs, their transcoded SHA-256 values and frontal-view decisions. The [scripted fixture](../../fixtures/golden.json) contains six sequences, SHA-256 `fad407b640ef2aedf4fb093aa2fd3806becc31a2854fd38a175c86e86a29a351`. Both languages check all three smoothing settings. Events, transitions and quality intervals match exactly. Joint-angle tolerance is 0.005001 degrees because the Python reference serializes two decimal places.

Human-referenced MAE, event matching, offsets, condition breakdowns and calibrated real-world accuracy: **not run**. See the [recording protocol](../recording-protocol.md).

## Reproduce the measurements

The media manifest supplies the exact source hashes and licenses. With the registered originals saved under the names below, the following commands create the local inputs. Run the browser commands with the static preview open on port 5180.

```powershell
python -m tools.sample_media .local/v2-bodyweight.mp4 --fixture bodyweight --source .local/v2-bodyweight.gif
python -m tools.sample_media .local/v2-obstruction.mp4 --fixture obstruction --source .local/v2-obstruction.webm
python -m tools.sample_media .local/v2-zimmermanns.mp4 --fixture bodyweight-frames --source .local/v2-zimmermanns.gif
foreach ($clip in "bodyweight","obstruction","zimmermanns") {
  python -m backend.cli video ".local/v2-$clip.mp4"
  node tools/measure-browser.mjs ".local/v2-$clip.mp4"
}
python -m backend.evaluate
```

Each local capture stores browser version, selected landmarks, timestamps, view flags, inference rate and event output. Measurements above report the final recorded run for each clip. The [register](../dataset-register.md) credits the sources and identifies their licenses.
