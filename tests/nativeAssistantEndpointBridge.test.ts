import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const engine = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantEngine.kt',
  'utf8',
);
const guard = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantEndpointGuard.java',
  'utf8',
);
const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantPlugin.java',
  'utf8',
);
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');

assert.ok(engine.includes('NativeAssistantEndpointGuard.requireAllowed(normalizeChatEndpoint(base))'),
  'Every configured OpenAI-compatible endpoint must pass the native allowlist before credentials are attached.');
assert.ok(guard.includes('"https".equals(normalizedScheme)')
  && guard.includes('"http".equals(normalizedScheme) && isLoopbackHost(host)'),
  'Only HTTPS and exact local loopback HTTP endpoints may receive Native API credentials.');
assert.ok(guard.includes('uri.getUserInfo() != null')
  && guard.includes('uri.getFragment() != null'),
  'Endpoints containing embedded credentials or fragments must be rejected.');
assert.ok(guard.includes('"localhost".equals(normalized)')
  && guard.includes('"127.0.0.1".equals(normalized)')
  && guard.includes('"::1".equals(normalized)'),
  'Local development exceptions must match exact loopback hosts, not hostname prefixes.');
assert.ok(plugin.includes('@CapacitorPlugin(name = "NativeAssistant")')
  && plugin.includes('NativeAssistantEngine.completeConfiguredSlot(getContext(), request)'),
  'React must reach the same guarded Native transport through the existing Capacitor plugin.');
assert.ok(bridge.includes("registerPlugin<NativeAssistantPlugin>('NativeAssistant')"),
  'The TypeScript bridge and Android plugin names must remain aligned.');

console.log('Native AI endpoint bridge regression: 6 assertions passed.');
