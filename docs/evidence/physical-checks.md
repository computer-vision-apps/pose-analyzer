# Checks that need a person and a device

Nothing on this page has been run. Automated tests use a generated camera stream, injected permission errors and a desktop browser, so they cannot stand in for these. When you run one, fill in the device, browser and date, and write what you saw, including failures.

| Check | How | Device | Browser and version | Date | Result |
| --- | --- | --- | --- | --- | --- |
| Real camera, side view | Select **Start camera** with a webcam, stand sideways, do three squats, select **Stop camera**. The camera light should go off. | | | | Not run |
| Phone rear and front camera | Open the hosted or local HTTPS page on a phone and repeat the camera check. | | | | Not run |
| Camera permission denied, then allowed | Block the camera in browser settings, select **Start camera**, read the message, allow it and try again without reloading. | | | | Not run |
| Phone browsers | Open a 10 to 30 second recording from the phone's own camera roll with **Exercise video**. Rotated phone video may be refused with the rotation message. | | | | Not run |
| Safari and iOS | Run the file and camera checks. WebGL and video-seeking behavior differ from Chromium. | | | | Not run |
| Screen reader | With NVDA or JAWS on Windows, VoiceOver on macOS or iOS, or TalkBack on Android, run: choose a file, analyze, hear the count and tracking quality, correct the count, delete the session. | | | | Not run |
| Text size and zoom | Set the browser to 200% zoom and a 320 px wide window, then repeat the file journey. Automated tests cover this with one wide fallback font. | | | | Not run |
| High contrast and forced colors | Turn on Windows contrast themes and confirm focus and buttons stay visible. | | | | Not run |
| Long clip on a slow computer | Analyze a one-minute, 1080p clip on a low-power laptop. Note how long it takes and whether the tab stays responsive. | | | | Not run |
| Deployed headers | After publishing, confirm the page and the worker carry the camera policy and that the network log shows only same-origin requests. | | | | Not run |

Recording consenting subjects and collecting blinded counts is separate work. See the [recording protocol](../recording-protocol.md).
