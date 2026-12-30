# GeckoView Trial and Safe Migration Plan

## Non-negotiable scope

- Keep the existing Android application, applicationId `com.viluong.ai.business`, Capacitor shell, React UI, Liquid Glass styling, seven-tab navigation, business modules, Firebase, Google Drive, SQLite/Room, native assistant, notification reader, and Media3 playback.
- Do not replace the Capacitor WebView.
- Evaluate GeckoView only for the dedicated browser owned by `EmbeddedBrowserManager`.
- Keep the current Android WebView implementation as the production fallback until every parity gate below passes.
- Do not switch the production browser engine or remove old code as part of the trial.
- Do not publish/export an APK for user installation without explicit approval.

## Current trial implementation

The GeckoView dependency is declared as `androidTestImplementation` only. It is therefore available to instrumentation tests but is not packaged into the production APK. The trial smoke test creates a temporary GeckoView in the existing MainActivity during instrumentation, loads a self-contained HTML document, and closes the session. It does not alter the production browser UI or browser state.

## Required parity gates before any production switch

1. Navigation: URL entry, redirects, back/forward, reload, multiple tabs, tab restore, desktop/mobile user-agent.
2. Identity/session: cookies, login persistence, storage, downloads requiring authenticated cookies.
3. Site compatibility: Shopee, TikTok Shop, Lazada, Tiki, Sendo, YouTube, ordinary HTML5 video, CAPTCHA and cross-origin iframe interactions.
4. Media/fullscreen: inline video, custom fullscreen, landscape/portrait transitions, exit/back handling, audio focus, PiP if currently supported.
5. Browser features: file chooser, camera/microphone/geolocation permissions, SSL error cancellation, downloads, long-press/context actions, text selection, translation, ad-block rules, history.
6. App integration: existing React-to-native browser bridge events, browser state callbacks, native shell attach/detach, lifecycle and Activity recreation.
7. Device validation: emulator and physical HONOR BRT-AN00 (Android/MagicOS version used by the user), both orientations.
8. Packaging: verify ABI coverage and final APK size before enabling GeckoView in production. GeckoView's native engine can materially increase package size; the universal artifact is intentionally test-only during evaluation.

## Rollback

Until all gates pass, production remains on the existing WebView. If the GeckoView trial fails, remove the test-only dependency, test class, Mozilla Maven repository entry, and trial workflow path; the production browser and its saved data remain untouched. If a later production trial is explicitly approved, retain an engine-selection switch and the old WebView implementation so rollback is possible without data migration or app recreation.

## Acceptance rule

A successful Gradle build or a local test-page load is not proof of browser parity. No production engine switch is accepted until the feature matrix passes and the user confirms the real-device result.
