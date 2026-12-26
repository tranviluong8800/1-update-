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
assert.ok(cancel.includes('WeatherCalendarWidgetProvider.class'),
  'Alarm lifecycle must count the retained Classic 3D provider');
for (const retired of [
  'SplitGlassWeatherWidgetProvider',
  'HeroCenterWeatherWidgetProvider',
  'UltraClearWeatherWidgetProvider',
  'HorizonWeatherWidgetProvider',
]) {
  assert.ok(!cancel.includes(retired), 'Retired widget provider must not remain in alarm lifecycle: ' + retired);
}
assert.ok(cancel.includes('remainingWidgetCount += ids.length') || cancel.includes('remainingWidgetCount = ids == null ? 0 : ids.length'),
  'The shared alarm must remain scheduled while a Classic 3D widget exists');
assert.ok(cancel.includes('if (remainingWidgetCount > 0) return'),
  'The last-widget check must happen before cancelling the shared alarm');

assert.match(primary, /STYLE_COUNT = 1/, 'Only one weather widget design may remain selectable');
assert.match(primary, /R\.layout\.widget_lunar_weather/, 'The retained provider must render the repaired Classic 3D layout');
for (const retired of [
  'SplitGlassWeatherWidgetProvider',
  'HeroCenterWeatherWidgetProvider',
  'UltraClearWeatherWidgetProvider',
  'HorizonWeatherWidgetProvider',
  'widget_weather_calendar_split',
  'widget_weather_calendar_hero',
  'widget_weather_calendar_clear',
  'widget_weather_calendar_horizon',
]) {
  assert.ok(!primary.includes(retired), 'Retired widget variant must not be referenced: ' + retired);
}

const styleStart = primary.indexOf('public static void refreshStyle(');
const styleEnd = primary.indexOf('public static void refreshFlipClockWidgets(', styleStart);
assert.ok(styleStart >= 0 && styleEnd > styleStart, 'Scoped widget render method must exist');
const style = primary.slice(styleStart, styleEnd);
assert.ok(style.includes('refreshAll(context, manager, ids'),
  'Provider update must render the supplied widget IDs');
assert.ok(!style.includes('refreshFlipClockWidgets(context)'),
  'Scoped provider render must not trigger an unrelated flip-clock redraw');

console.log('Single Classic 3D weather widget lifecycle/scoped redraw: 20 assertions passed.');
