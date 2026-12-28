import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'android/app/src/main/java/com/viluong/ai/business/';
const voice = readFileSync(root + 'ViLuongVoiceInteractionService.java', 'utf8');
const session = readFileSync(root + 'ViLuongVoiceInteractionSession.java', 'utf8');
const bubble = readFileSync(root + 'FloatingBubbleService.java', 'utf8');
const settings = readFileSync(root + 'NativeAssistantSettingsScreens.kt', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const voiceXml = readFileSync('android/app/src/main/res/xml/voice_interaction_service.xml', 'utf8');

let assertions = 0;
function check(condition: boolean, message: string): void {
  assert.ok(condition, message);
  assertions += 1;
}

// A working overlay is the UI for the active third-party app. Never foreground
// MainActivity just because the assistant was invoked from ChatGPT or another app.
const voiceRoute = voice.slice(voice.indexOf('public static void launchAssistantUi'));
check(voiceRoute.includes('if (!hasOverlay && !locked)'),
  'VoiceInteraction must launch the app only as an unlocked fallback when overlay permission is missing.');
check(!voiceRoute.includes('NativeWakeRouter.launch(\n            context,\n            cleanRem,\n            locked'),
  'VoiceInteraction must not unconditionally open the app behind a working overlay.');
check(session.includes('if (!hasOverlay && !locked)'),
  'System VoiceInteractionSession must preserve the current app when overlay is available and respect secure lock screen.');
check(session.includes('FloatingBubbleService.startWakeSession(\n            ctx, prefilledQuery, locked, "system_assist"'),
  'System assistant invocation must always attempt the native overlay session and let it handle permission fallback.');
check(bubble.includes('beginWakeSessionOnMain(\n                nextSessionId,\n                "",\n                isDeviceLocked(),\n                "bubble_caption_tap",\n                true'),
  'Tapping the floating caption must restart the existing popup session, not launch the app.');
check(settings.includes('Settings.ACTION_MANAGE_OVERLAY_PERMISSION'),
  'Native settings must provide a direct overlay permission route.');
check(settings.includes('FloatingBubbleService.canDrawOverlaySafely(context)'),
  'Native settings must show the real overlay permission state.');

// Default assistant integration must be registered as a system VoiceInteractionService.
check(manifest.includes('android:name=".ViLuongVoiceInteractionService"')
  && manifest.includes('android.permission.BIND_VOICE_INTERACTION'),
  'VoiceInteractionService must be registered with the protected bind permission.');
check(voiceXml.includes('android:supportsLaunchVoiceAssistFromKeyguard="true"'),
  'VoiceInteractionService must advertise lock-screen assist support.');
check(voice.includes('AiForegroundService.loadConfig(context);\n        KeyguardManager km'),
  'Saved lock-screen preference must be loaded before checking whether the device is locked.');

console.log(`Native assistant overlay and lock-screen routing: ${assertions} assertions passed.`);
