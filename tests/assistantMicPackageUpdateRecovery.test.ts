import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync('android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java', 'utf8');
const receiver = readFileSync('android/app/src/main/java/com/viluong/ai/business/BootCompletedReceiver.java', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');

const bootPredicateStart = service.indexOf('public static boolean shouldRunForegroundServiceOnBoot(Context context)');
const bootPredicateEnd = service.indexOf('\n    }', bootPredicateStart);
assert.ok(bootPredicateStart >= 0 && bootPredicateEnd > bootPredicateStart, 'Boot recovery predicate must exist.');
const bootPredicate = service.slice(bootPredicateStart, bootPredicateEnd);
assert.ok(bootPredicate.includes('isBackgroundAssistantToggleActive()'), 'Boot recovery must respect the persisted background-assistant switch.');
assert.ok(bootPredicate.includes('Manifest.permission.RECORD_AUDIO'), 'Boot recovery must require the existing microphone runtime permission.');
assert.ok(!bootPredicate.includes('lockScreenAssistantEnabled'), 'The lock-screen UI switch must not disable background wake-word recovery.');

assert.ok(manifest.includes('android:name=".BootCompletedReceiver"'), 'The package recovery receiver must remain registered.');
assert.ok(manifest.includes('android.intent.action.MY_PACKAGE_REPLACED'), 'In-place APK replacement must reach the recovery receiver.');
const replacementStart = receiver.indexOf('if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(action))');
const replacementEnd = receiver.indexOf('WeatherAlertReceiver.restoreSchedule', replacementStart);
assert.ok(replacementStart >= 0 && replacementEnd > replacementStart, 'Package replacement recovery block must exist.');
const replacement = receiver.slice(replacementStart, replacementEnd);
assert.ok(replacement.includes('AiForegroundService.prepareForPackageReplacement(safeContext)'), 'APK replacement must clear only the stale mic-process marker before loading config.');
assert.ok(receiver.includes('AiForegroundService.shouldRunForegroundServiceOnBoot(safeContext)'), 'Receiver must restore the service only when saved settings require it.');
assert.ok(receiver.includes('startForegroundService(serviceIntent)'), 'Receiver must use the foreground-service startup path on supported Android versions.');

const resumeStart = activity.indexOf('private void startForegroundServiceOnlyIfMicGranted()');
const resumeEnd = activity.indexOf('\n    /**', resumeStart);
assert.ok(resumeStart >= 0 && resumeEnd > resumeStart, 'Foreground Activity recovery path must exist.');
const resume = activity.slice(resumeStart, resumeEnd);
assert.ok(resume.includes('AiForegroundService.isBackgroundAssistantToggleActive()'), 'Opening the updated app must reconcile the saved assistant wake setting.');
assert.ok(resume.includes('RECORD_AUDIO'), 'Foreground recovery must preserve runtime microphone permission checks.');
assert.ok(resume.includes('startForegroundService(serviceIntent)'), 'Foreground recovery must promote the existing service after the app is visible.');

const crashGuard = service.slice(service.indexOf('public static void prepareForPackageReplacement'), service.indexOf('public static void loadConfig'));
assert.ok(crashGuard.includes('.putBoolean(KEY_AUDIO_RECORD_DISABLED, false)'), 'A package update must allow one guarded fresh AudioRecord startup attempt.');
assert.ok(crashGuard.includes('.remove(KEY_AUDIO_ENGINE_ACTIVE)'), 'A process-killed-by-update marker must not be mistaken for a crash.');
assert.ok(crashGuard.includes('audioStartupGuardChecked = false'), 'The new process must re-read the repaired persisted startup guard.');

console.log('Assistant microphone package-update recovery regression: all assertions passed.');
