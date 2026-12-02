# Learn from the squat counter

Work through the numbers with a pencil or a Python prompt. When you want to implement the underlying ideas, start with the exercises at the end.

## 1. Detect a person, then locate joints

A pose system first locates the person and extracts a region of interest. The landmark stage estimates the joint locations in that region. A tracker lets video frames reuse recent location information. For example, if a crop starts at image x = 200 and spans 400 pixels, a point halfway into the crop maps to image x = 400 before any rotation correction. The app requests one pose and picks four landmark indices per side. Find the two ordered chains in the exercise definition. [Worker](../web/detect.worker.ts) · [Squat definition](../definitions/squat.json)

At a later timestamp the tracker can reuse a previous box. If the person steps out of that box, a landmark may disappear before the detector finds them again. Inspect the worker’s result for a blank frame and then a visible chain. The counter should reset its current cycle while retaining previously completed events.

## 2. Image and world coordinates

An image point at (0.25, 0.75) in a 1280 × 720 frame sits at (320, 540) pixels. The model can also return world coordinates, which estimate a 3D point relative to the hips. The app keeps image coordinates for overlay and joint angles. When you measure a vector in the normalized image, multiply its x displacement by 1280 / 720 so that x and y have the same units. A normalized difference of (0.1, 0.1) then becomes (0.178, 0.1), the same direction as (128, 72) pixels. [Geometry](../web/pose.ts) · [Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web)

A wider image is not the same as a more side-on camera. Correcting horizontal scale accounts for pixel geometry only. It cannot recover what the lens projects into depth. Compare the same four points at two aspect ratios and see what changes in the overlay and in the angle calculation.

## 3. Joint angles from vectors

Place the knee at the origin, the hip to its left at (−1, 0), and the ankle at (0, 1). The dot product of the two unit vectors is zero, so arccos(0) gives 90°. If the hip lands on the knee, the first length is zero and division cannot give an angle. Try an oblique vector such as (1, 1), whose dot product with (1, 0) after normalization is 1/√2. The included angle is 45°. [Python geometry](../backend/pose.py)

Clamping the dot product protects arccos from a value such as 1.0000000000000002 after normalization. The clamp applies after the near-zero length check. Try an ankle only a millionth of the frame height from the knee and consider why the direction of such a small vector is fragile.

## 4. What camera angle changes

Imagine a vertical shin vector (0, 1) and an oblique thigh vector (1, 1). Their image-plane angle is 45°. Now rotate the camera so that the thigh’s horizontal component appears half as long. The angle between (0, 1) and (0.5, 1) is about 26.6°, even though the person held still. As a check, you can compare apparent shoulder and hip width with apparent torso length. A mean width of 0.32 against torso length 0.40 gives a ratio of 0.80, above this app’s 0.72 threshold. Test whether the ratio stays stable through the full motion. [View check](../web/calibration.ts)

The width ratio is a check on the camera view and the model observation. The estimate can shift when one limb is hidden or the person turns during a set. In the quality list, find a span whose label changes from assessable to frontal. Trace whether that span came from the gate or a missing point.

## 5. Timestamped smoothing

With a 90 ms exponential time constant, a 90 ms gap gives the new point weight 1 − exp(−1), about 0.632. If the previous x was 0.20 and the new observation is 0.80, the output is about 0.579. A 45 ms gap gives weight about 0.393 and output 0.436 from the same starting value. The median of three observations 0.20, 0.80 and 0.22 is 0.22. Medians reject isolated spikes while an exponential filter changes smoothly. Both can delay a threshold crossing. Compare each filter on the fast fixture. [Filters](../web/pose.ts) · [Scripted fixtures](../backend/fixtures.py)

Try samples at 0, 50 and 250 ms under a 180 ms median window. At 250 ms the first two samples have aged out. A regular three-sample median still uses them. This is why timestamps matter when browsers drop frames or phone clips use a changing frame rate.

## 6. State machines and hysteresis

With a 105° bottom threshold and a 120° ascent threshold, passing 105° can move the counter into the bottom state. A reading of 110° leaves it there. A later reading of 120° can start the ascent if the minimum hold time passed. For example, reaching the bottom at 600 ms and crossing 120° at 680 ms gives an 80 ms hold, too short for the 100 ms rule. Add a tracking gap that crosses the accepted bottom and work out what state follows. [Counter](../web/pose.ts) · [Thresholds](../definitions/squat.json)

Count an event only when the state returns to the standing criterion after a valid ascent. A clip that begins halfway down lacks a standing anchor. You can test the boundary by removing the first 200 ms of a scripted series and comparing the transition list with the original.

## 7. Count error and event timing

For three clips with reference counts [1, 4, 2] and estimates [0, 4, 3], the absolute errors are [1, 0, 1] and MAE is 2/3 reps per clip. Counts can agree while individual reps differ. With a ±1000 ms window, reference times [2000, 5000, 7000] and predictions [2020, 7050] give two matches, one miss, zero extras and median signed offset +35 ms. The evaluator pairs events chronologically, one prediction per reference. [Evaluation code](../backend/evaluate.py)

Report assessable time independently of count error. If a four-second clip is usable for three seconds and an eight-second clip for one, the duration-weighted share is 4/12 or 33.3%. Averaging the two clip percentages would give 43.75%. Equal clip weight makes sense for rep-count MAE because each absolute error is one clip outcome.

## 8. WASM, workers and frame budgets

At 30 camera fps there is about 33 ms between frames. If inference takes 55 ms, its compute-only rate is about 18 fps. Queuing all 30 frames each second would add around 12 frames of backlog. The live app waits for the model before requesting another presented frame. The page still renders while the worker runs WebAssembly. Playback analysis seeks in timestamp order and measures inference independently of seek time. [Camera loop](../web/Camera.tsx) · [Worker messages](../web/inference.ts)

The transfer list moves the bitmap handle to the worker. The worker must close it when detection finishes or fails. Try closing the clip review mid-analysis and observe which objects the main thread releases. Compare inference fps with live frame rate if you have a slow device or a high-resolution camera.

## Exercises

Open [the stubs](../exercises/pose_exercises.py), then run the marked tests. Starting failures identify the unfinished functions. The normal test run excludes this directory.

```powershell
.\.venv\Scripts\python -m pytest exercises -m exercise
```

### Debug a recorded failure

The browser counted one event in **Bodyweight Squats**. Python counted zero. Which boundary first explains the difference: video sampling, model landmarks, the view gate, or the counter? Start with the timings in the [recorded results](evidence/evaluation.md) and the selected joints in [the fixture](../fixtures/recorded.json). Compare the same captured chain in both counters and then inspect the input samples from each detector.
