import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const bridge = readFileSync(join(root, 'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java'), 'utf8');
const tabWeb = readFileSync(join(root, 'src/components/TabWeb.tsx'), 'utf8');

// The YouTube video filter must be URL-encoded exactly once.
assert.ok(bridge.includes('&sp=EgIQAQ%3D%3D'));
assert.ok(!bridge.includes('&sp=EgIQAQ%253D%253D'));

// Failed continuation requests expose the reason and retain a manual retry path.
assert.ok(tabWeb.includes('{relatedVideosLoadError}'));
assert.ok(tabWeb.includes('Thử tải video tiếp theo'));
assert.ok(tabWeb.includes('onClick={() => void loadMoreRelatedVideos(true)}'));
