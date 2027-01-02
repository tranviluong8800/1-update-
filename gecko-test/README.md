# GeckoView background-media probe

This is a standalone diagnostic app. It is intentionally isolated from the production
VĨ LƯƠNG BUSINESS application and does not change its package, dependencies, services,
7-tab UI, WebView, Media3 player, Firebase, or Google Drive setup.

## Build

Run the manually triggered workflow **GeckoView Background Probe** to build a debug APK.
The workflow is deliberately `workflow_dispatch` only; it does not run on normal pushes.

## Device test plan (HONOR / Android 16+)

1. Open YouTube in the probe and play a normal video.
2. Press Home and verify audio continues.
3. Lock the screen and verify audio continues.
4. Verify lock-screen / notification Play and Pause controls.
5. Return to the app and verify playback resumes/pauses correctly.
6. Repeat with a non-YouTube HTML5 audio/video page.
7. Repeat after screen rotation and after leaving the app in background for 10 minutes.

Record: device model, Android/MagicOS version, URL, whether audio continues, whether
media controls appear, and any logcat errors tagged `GeckoRuntime`, `GeckoView`,
or `GeckoMediaProbe`.

## Important limits

This probe only tests GeckoView plus Android MediaSession/foreground-service behavior.
It does not prove that YouTube will permit background playback, that HONOR firmware
will preserve the process, or that GeckoView can replace the production embedded
browser without regressions. Those decisions require real-device tests first.
