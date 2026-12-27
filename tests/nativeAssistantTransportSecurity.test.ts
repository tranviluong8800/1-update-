import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const engine = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantEngine.kt',
  'utf8',
);

assert.ok(
  engine.includes('instanceFollowRedirects = false'),
  'Native AI transport must not automatically follow redirects while API credentials are attached.',
);
assert.ok(
  engine.includes('if (status in 300..399)'),
  'Native AI transport must reject every HTTP redirect response.',
);
assert.ok(
  engine.includes('đã chặn để bảo vệ API Key'),
  'Blocked redirects must report a clear credential-protection error.',
);
assert.ok(
  engine.indexOf('instanceFollowRedirects = false') < engine.indexOf('connection.outputStream.use'),
  'Redirect protection must be configured before sending the request body or credentials.',
);

console.log('Native Assistant API credential redirect protection: 4 assertions passed.');
