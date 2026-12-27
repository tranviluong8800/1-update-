import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const router = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantNavigationCommands.kt',
  'utf8',
);
const shell = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViluongNativeShell.kt',
  'utf8',
);
const assistant = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);

for (const target of [
  '"sales_create"',
  '"sales_customers"',
  '"sales_inventory"',
  '"sales_invoice"',
  '"overview"',
  '"web"',
  '"notifications"',
  '"history"',
  '"settings"',
  '"assistant"',
]) {
  assert.ok(router.includes(target), `Native assistant must route ${target} locally.`);
  assert.ok(shell.includes(target), `Native Compose shell must handle ${target} locally.`);
}
assert.ok(assistant.includes('NativeAssistantNavigationCommands.match(command)')
  && assistant.includes('NativeShellNavigation.navigate(route.destination)'),
  'Native assistant navigation commands must be handled without a remote AI request.');
assert.ok(assistant.includes('NativeSettingsStore.put(context, "vl_chat_messages"'),
  'Native assistant must persist the user command and native navigation response.');
assert.ok(!assistant.includes('NativeWakeRouter.launch('),
  'Opening a sales screen from chat must not create or activate a second microphone session.');

console.log('Native assistant local navigation command contracts passed.');

const nativePlugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantPlugin.java',
  'utf8',
);
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const tabAssistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
assert.ok(nativePlugin.includes('matchNavigationCommand')
  && nativePlugin.includes('NativeAssistantNavigationCommands.INSTANCE.match(command)'),
  'Capacitor must delegate navigation intent matching to Kotlin.');
assert.ok(bridge.includes('nativeMatchAssistantNavigation')
  && bridge.includes('NativeAssistant.matchNavigationCommand'),
  'React must call the native intent router through the typed Bridge.');
assert.ok(tabAssistant.includes('await nativeMatchAssistantNavigation(text)')
  && tabAssistant.includes('onNavigateTab(nativeRoute.tab as TabId)'),
  'Assistant tab navigation must use the Native result and preserve the React UI.');
