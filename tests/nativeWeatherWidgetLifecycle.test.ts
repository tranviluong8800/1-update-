import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business');
const read = (name: string) => readFileSync(resolve(root, name), 'utf8');
const primary = read('WeatherCalendarWidgetProvider.java');

const cancelStart = primary.indexOf('public static void cancelWeatherRefreshIfNoWidgets(');
const refreshAllStart = primary.indexOf('public static void refreshAll(Context context)', cancelStart);
assert.ok(cancelStart >= 0 && refreshAllStart > cancelStart, 'Widget alarm cancellation method must exist');
const cancel = primary.slice(cancelStart, refreshAllStart);
for (const provider of [
  'WeatherCalendarWidgetProvider',
  'SplitGlassWeatherWidgetProvider',
  'HeroCenterWeatherWidgetProvider',
  'UltraClearWeatherWidgetProvider',
  'HorizonWeatherWidgetProvider',
]) {
  assert.ok(cancel.includes(provider + '.class'),
    'Alarm lifecycle must count every registered weather provider: ' + provider);
}
assert.ok(cancel.includes('remainingWidgetCount += ids.length'),
  'The shared alarm must remain scheduled while any weather widget exists');
assert.ok(cancel.includes('if (remainingWidgetCount > 0) return'),
  'The last-widget check must happen before cancelling the shared alarm');

const styleStart = primary.indexOf('public static void refreshStyle(');
const styleEnd = primary.indexOf('public static void refreshFlipClockWidgets(', styleStart);
assert.ok(styleStart >= 0 && styleEnd > styleStart, 'Scoped widget render method must exist');
const style = primary.slice(styleStart, styleEnd);
assert.ok(style.includes('refreshAll(context, manager, ids'),
  'Provider update must render the supplied widget IDs');
assert.ok(!style.includes('refreshFlipClockWidgets(context)'),
  'Scoped provider render must not trigger an unrelated flip-clock redraw');

for (const file of [
  'SplitGlassWeatherWidgetProvider.java',
  'HeroCenterWeatherWidgetProvider.java',
  'UltraClearWeatherWidgetProvider.java',
  'HorizonWeatherWidgetProvider.java',
]) {
  const source = read(file);
  const updateStart = source.indexOf('void onUpdate(');
  const enabledStart = source.indexOf('void onEnabled(', updateStart);
  const disabledStart = source.indexOf('void onDisabled(', enabledStart);
  assert.ok(updateStart >= 0 && enabledStart > updateStart && disabledStart > enabledStart,
    file + ' must retain its Android widget lifecycle callbacks');
  const update = source.slice(updateStart, enabledStart);
  const enabled = source.slice(enabledStart, disabledStart);
  assert.ok(update.includes('refreshStyle('), file + ' must render its own widget IDs');
  assert.ok(!update.includes('refreshWeather(context)'), file + ' must not redraw all widget families from onUpdate');
  assert.ok(!enabled.includes('refreshWeather(context)'), file + ' must not redraw every family from onEnabled');
}

console.log('Native weather widget lifecycle/scoped redraw: 20 assertions passed.');
