# Using Pose Analyzer

## Live camera

**What it does**

Watch a count and two angles while you move. The camera runs for up to a minute.

**When to use it**

Use this for a set you do not need to record.

**How to use it**

1. Put the device on a stable surface and turn sideways.
2. Select **Start camera** and allow camera access.
3. Select **Stop camera** to end capture.
4. Read **Last set** for the observed reps and the tracked and lost time. It stays until the next set starts.

**What you see**

The camera indicator stays visible. The count line reads **not assessable yet** until tracking has lasted long enough to assess a repetition. If framing is lost, step back or adjust the camera to keep your shoulder, hip, knee and ankle in view. Camera fps describes presented frames per second. Inference fps counts frames per second of model computation. If the camera stops sending frames or is muted, **Tracking unavailable** replaces the count, angles and rates until new frames are analyzed. A rep that was in progress is not completed across the gap. The example uses a licensed recording as the camera input.

![Live camera in the browser](images/camera.png)

**How it works**

One video frame goes to a worker at a time. The next callback runs after the worker returns, keeping the controls available. [Source](../web/Camera.tsx)

**Limits**

A busy camera, denied permission or missing WebGL support interrupts capture. Use **Exercise video** if camera access is unavailable.

## Analyze a recording

**What it does**

Open a file and review the full set at your own pace.

**When to use it**

Use a recording to inspect moments that happened too quickly to follow live.

**How to use it**

1. Choose **Exercise video** and select an MP4 or WebM.
2. Choose **Extra landmark smoothing** and confirm you have permission.
3. Select **Analyze clip**. Use **Cancel** to return to the form.

**What you see**

**Session results** shows a playback slider, the estimate and assessable time.

![Analyze a recording in the browser](recorded-review.png)

**How it works**

The browser seeks to 15 timestamps per second. A worker runs the model, and the counter follows the more consistently visible side. [Source](../web/inference.ts)

**Limits**

The browser must decode the file. Maximum length is 60 seconds, size 24 MiB and resolution 2.07 megapixels with a 1920-pixel longest edge.

## Skeleton overlay

**What it does**

See which shoulder, hip, knee and ankle the counter followed.

**When to use it**

Use this to spot a misplaced joint or an obstruction.

**How to use it**

1. Open a clip or select **Try synthetic sample**.
2. Check **Skeleton overlay** and move **Playback position**.
3. Uncheck the overlay to inspect the original image.

**What you see**

The green line joins four points. During an unavailable interval the line disappears.

![Skeleton overlay in the browser](recorded-review.png)

**How it works**

The player maps normalized points into the displayed video rectangle, preserving the original aspect ratio and margins. [Source](../web/graphics.ts)

**Limits**

A confident model point can still be misplaced. The overlay covers one tracked side.

## Knee and hip angles

**What it does**

Read projected knee and hip angles at the playhead or across the entire set.

**When to use it**

Use the table for exact values or when the chart is hard to read.

**How to use it**

1. Move **Playback position** with the slider or arrow keys.
2. Open **Show angle measurements** beneath **Joint angles**.

**What you see**

Each row gives time, angles, landmark score and tracking quality. Gaps in the chart mean the angles were unavailable.

![Knee and hip angles in the browser](images/angles.png)

**How it works**

The counter scales horizontal distances by width divided by height, computes each angle from two vectors and applies the selected coordinate filter before reporting it. [Source](../web/pose.ts)

**Limits**

A projected angle changes when you turn toward the camera. It is a two-dimensional measurement.

## Count complete repetitions

**What it does**

See which cycles reached the bottom and returned to standing.

**When to use it**

Use the rep list to inspect an estimate before saving a reviewed count.

**How to use it**

1. Open **Try synthetic sample**.
2. Under **Detected repetitions**, select **Rep 1** to jump to its detected bottom.

**What you see**

The sample contains one **Observed complete rep**. The partial descent and tracking gap do not add another. **Not assessable** means there was too little continuous tracking to assess a rep. A **0** under **Estimated reps** means the set had adequate coverage and the counter detected no complete squat.

![Count complete repetitions in the browser](images/quality.png)

**How it works**

The counter waits for stable standing, descent, a sustained bottom, ascent and return to standing. Separate entry and exit thresholds reduce repeated counts near the bottom. [Source](../definitions/squat.json)

**Limits**

An incomplete start, a very fast cycle or a long pause can prevent a rep from qualifying.

## Cannot assess

**What it does**

Find the portions where the counter could not measure movement.

**When to use it**

Check this before interpreting a zero count, and whenever **Not assessable** appears.

**How to use it**

1. Open **Try synthetic sample**.
2. Under **Tracking quality**, select **4.2–5.1 s**.

**What you see**

The playhead moves to the gap. Its label explains which check failed. Assessable time is the total covered by usable samples.

![Cannot assess in the browser](images/quality.png)

**Not assessable** can appear at 0% or with brief, disconnected fragments of tracking. In a longer partially tracked clip, **Observed complete reps** counts only movements the counter could follow through the entire cycle. Check **Lost tracking time** and the gap intervals before using the result.

![Not assessable in the browser](images/not-assessable.png)

**How it works**

Missing or unreliable joints, invalid geometry, a frontal view or a sampling gap break the current cycle. Adjacent intervals with the same reason are merged. [Source](../web/pose.ts)

**Limits**

The counter cannot reconstruct a rep through a gap.

## Personal calibration

**What it does**

Set standing and bottom thresholds using a short practice movement.

**When to use it**

Use this when you want the counter to use thresholds measured at your current camera position.

**How to use it**

1. Select **Calibrate camera** and allow access.
2. Stand still for two seconds. At the next prompt, do one slow squat and return to standing.
3. Read the saved thresholds. Select **Reset calibration** to restore the defaults.

**What you see**

The camera gives separate standing and movement prompts. Successful calibration shows two angles. The example uses a recording in the camera input.

![Personal calibration in the browser](images/calibration.png)

**How it works**

The calibration uses the median standing angle and the deepest visible knee angle, adds small margins and clamps both thresholds. It stores those two numbers locally. [Source](../web/calibration.ts)

**Limits**

A broken chain or incomplete return leaves your previous calibration in place. If local storage is blocked, the setting lasts only for the tab.

## Camera view warning

**What it does**

Find intervals where the camera appears too frontal for a knee measurement.

**When to use it**

Use the warning to reposition the camera before another set.

**How to use it**

1. For live use, select **Start camera**.
2. For a file, inspect **Tracking quality** and select a flagged time range.

**What you see**

The warning asks you to turn sideways. The affected interval is excluded from the count.

![Camera view warning in the browser](images/view.png)

**How it works**

The app compares how far apart the shoulders and hips appear with the projected length of the torso. A wide, visible pair suggests a frontal view. [Source](../web/calibration.ts)

**Limits**

The ratio can change mid-rep. Oblique views and poor landmarks can confuse it.

## Tempo and depth

**What it does**

Read the descent time, ascent time and smallest measured knee angle for a completed rep.

**When to use it**

Use these numbers to compare repetitions in the same recording.

**How to use it**

1. Select **Try synthetic sample** or analyze a file.
2. Read the measurements beside a rep under **Detected repetitions**.

**What you see**

Descent and ascent are in seconds. Minimum knee angle is in degrees.

![Tempo and depth in the browser](images/quality.png)

**How it works**

For each accepted cycle, the app finds the first sample with its smallest measured knee angle. It splits the elapsed time at that sample. [Source](../web/calibration.ts)

**Limits**

A pause at the bottom contributes time after the first minimum. Missing events have no tempo summary.

## Save a reviewed count

**What it does**

Record your count alongside the original estimate.

**When to use it**

Use this if you reviewed the playback and disagree with the automatic count.

**How to use it**

1. Under **Human review**, enter a whole number in **Reviewed count**.
2. Select **Save correction** or **Clear correction**. Until you save, a note beside the form says the download still has the earlier value.
3. Choose **Download summary** to keep the estimate, observed complete reps, correction and coverage as a JSON file. The summary leaves out video and keypoints.

**What you see**

The estimated number remains visible, with the reviewed count directly below it. The screenshot shows a worked example on the synthetic sample.

![Save a reviewed count in the browser](images/reviewed.png)

**How it works**

The tab stores the correction as a separate field on the current result. Changing it leaves the measured events intact. [Source](../web/main.tsx)

**Limits**

The review expires after 30 minutes or when you close or reload the tab. Downloaded summaries stay where you saved them.

## Privacy

**What it does**

Analyze a file or camera stream on your own device.

**When to use it**

Use this when you want to inspect movement without sending body video to a service.

**How to use it**

1. Use **Start camera** for live capture or **Exercise video** for a recording.
2. Read the permission statement before **Analyze clip**.

**What you see**

The intake screen explains the permission and storage choices.

![Privacy in the browser](images/intake.png)

**How it works**

The worker loads the app’s own model and WASM. Camera frames and local-file bitmaps stay inside the browser. The optional Python API is a separate developer interface. [Source](../web/detect.worker.ts)

**Limits**

A static host receives normal asset requests. Other people with access to your computer can still access your original files.

## Delete data

**What it does**

Remove the current measurements, correction and playback from the tab.

**When to use it**

Use this before giving someone else access to the browser.

**How to use it**

1. Select **Delete session**.
2. Confirm **Delete session** in the dialog, or choose **Keep session**.
3. Use **Reset calibration** on the start screen to remove personal thresholds.

**What you see**

The dialog names what will be cleared. After deletion the file chooser receives keyboard focus.

![Delete data in the browser](images/delete.png)

**How it works**

Removing the result releases its playback URL and clears tab state. Resetting calibration removes the site’s saved threshold entry. [Source](../web/main.tsx)

**Limits**

Deleting a review leaves the original file on disk. Developer measurement captures are separate files under the private output folder.
