# Record and label a squat set

Collect 15–25 independent 20–60 second clips across two or three consenting adults. Keep the camera still and include the full body. Record silent MP4 or WebM at up to 1920 × 1080, 4–60 fps and 24 MiB. Use a coded clip name. Keep originals, consent and references in private storage outside Git.

## Coverage

| Vary | Include |
| --- | --- |
| View | Side, 45 degrees, front |
| Motion | Slow and fast cycles, partial descents, long bottom pauses |
| Visibility | Close-fitting and loose clothes, bright and dim rooms, brief leg occlusion |

Distribute conditions across people. Record each clip's actual view, speed, clothing and lighting. A second crop or transcode of the same set is still one observation. Reserve these recordings for evaluation. For the calibrated comparison, collect a separate practice set at the same camera position and record the two displayed thresholds before examining results.

## Consent template

“I agree to local analysis of clip ____ for squat-count evaluation. My clip and landmarks may be seen by ____ until ____. I can ask ____ to remove them. Publishing an image, video or landmark sequence requires my separate permission. Publication permission and permitted material (leave blank to keep private): ____. Participant and recorder signatures/date: ____.”

Agree on retention, access and withdrawal contact before recording. Keep the signed form separately from coded measurement files.

## Blind count

Ask a reviewer who has never seen the model output to view the original video. Count a complete descent and return to standing after a visible bottom. Mark the first returned-standing frame. Exclude partials and clips cut mid-rep from completed events. Describe any ambiguous segment in a separate note before revealing estimates.

The annotation viewer opens the original frames one at a time. Space advances, M marks a return and advances, U removes the last mark, Q discards the draft. Confirm the count at the end. Each output is a new JSON file next to the private clips folder. Example with participant data (not tested with a human):

```powershell
python -m tools.annotate .local/reference/clips/side.mp4 .local/reference/side.json --id side --reviewer-code r1 --source-and-rights consent-form-01 --view side --speed slow --clothing loose --lighting bright --blinded
```

## Compare the two implementations

Use the static preview and a fresh browser tab. Give the capture tool the practice calibration's standing and bottom thresholds as its last two arguments, and add the same integers under `calibration` in the corresponding clip entry. Omit both when no separate calibration exists. Each run stores four joints per side or the selected chain locally during measurement. The saved capture contains only the selected chain, view flags and summaries.

Example using private references (not tested with a blinded dataset):

```powershell
node tools/measure-browser.mjs .local/reference/clips/side.mp4 162 103
python -m backend.evaluate --labels .local/reference/side.json .local/reference/front.json --browser-dir .local/browser
```

The evaluator checks unique input hashes, blind-review declarations, counts and timestamps. It compares the browser replay to Python on identical landmarks before scoring either detector. It reports the mean absolute count error in reps per clip, chronological one-to-one matches within ±1000 ms, missed and extra events, median predicted minus reference completion time and duration-weighted assessable share. Results include each condition by view, speed, clothing and lighting. Read skipped clips and group sizes alongside the averages. Zero assessable time remains in the denominator.

Pending human work: secure consent, collect the recordings and independent practice calibrations, freeze blinded counts and resolve any publication permissions.
