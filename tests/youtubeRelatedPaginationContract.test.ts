import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const bridge = readFileSync(join(root, 'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java'), 'utf8');
const tabWeb = readFileSync(join(root, 'src/components/TabWeb.tsx'), 'utf8');
const mediaSearch = readFileSync(join(root, 'src/services/mediaSearchService.ts'), 'utf8');

// The YouTube video filter must be URL-encoded exactly once.
assert.ok(bridge.includes('&sp=EgIQAQ%3D%3D'));
assert.ok(!bridge.includes('&sp=EgIQAQ%253D%253D'));

// Support multiple ytInitialData assignment variants.
assert.ok(bridge.includes('window.ytInitialData = ')
  && bridge.includes('ytInitialData = ')
  && bridge.includes('findBalancedJsonEnd(html, jsonStart)'));

// The first page now has an InnerTube POST fallback with the query and video
// filter; subsequent pages continue using the opaque token returned by YouTube.
assert.ok(bridge.includes('fetchYouTubeInitialInnerTubeSearchPage')
  && bridge.includes('payload.put("query", query)')
  && bridge.includes('payload.put("params", "EgIQAQ==")')
  && bridge.includes('fetchYouTubeInitialRelatedPage(query, limit)')
  && bridge.includes('fetchYouTubeContinuationPage(continuationToken, query, limit)')
  && bridge.includes('findYouTubeContinuationToken(response)'));
 
// Current YouTube responses can expire continuation state or return alternate
// renderer layouts. Refresh the session once, then let the queue dedupe page one.
assert.ok(bridge.includes('refreshYouTubeContinuationSession(query, limit, out.errorMsg)')
  && bridge.includes('fetchYouTubeInitialRelatedPage(query, limit)'),
  'An empty/stale continuation response must refresh its YouTube search context.');
assert.ok(bridge.includes('continuationItemViewModel')
  && bridge.includes('innertubeCommand')
  && bridge.includes('X-Goog-Api-Format-Version')
  && bridge.includes('x-origin'),
  'WEB continuation parsing and request headers must follow the current InnerTube response shape.');
const initialSearchStart = bridge.indexOf('private static YouTubeSearchOutcome fetchYouTubeInitialRelatedPage(');
const initialSearchEnd = bridge.indexOf('private static YouTubeSearchOutcome fetchYouTubeInitialInnerTubeSearchPage(', initialSearchStart);
const initialSearchBlock = bridge.slice(initialSearchStart, initialSearchEnd);
const webClientUserAgent = 'Chrome/131.0.0.0 Safari/537.36';
assert.ok(initialSearchBlock.includes(webClientUserAgent)
  && bridge.includes(webClientUserAgent)
  && !initialSearchBlock.includes('Android 14; Mobile'),
  'The initial ytInitialData fetch and InnerTube continuation must use the same WEB client identity.');

assert.ok(['compactVideoRenderer', 'gridVideoRenderer', 'videoCardRenderer', 'videoLockupRenderer']
  .every((key) => bridge.includes(key)),
  'Related-video parsing must support compact, grid and card renderer variants.');
assert.ok(mediaSearch.includes('const relatedQuery = cleanQuery;')
  && !mediaSearch.includes('${cleanQuery} phim'),
  'Related search must not force a movie keyword onto music, OST or other video titles.');

// Failed continuation requests expose the reason and retain a manual retry path.
assert.ok(tabWeb.includes('{relatedVideosLoadError}'));
assert.ok(tabWeb.includes('Thử tải video tiếp theo'));
assert.ok(tabWeb.includes('onClick={() => void loadMoreRelatedVideos(true)}'));
assert.ok(tabWeb.includes('setRelatedVideosHasMore(true)')
  && tabWeb.includes('setRelatedVideosLoadError(page.error)')
  && tabWeb.includes('relatedVideosSeenTokensRef.current.delete(currentRequestKey)'),
  'A partial page without a continuation token must remain visible and retryable.');

assert.ok(tabWeb.includes('const MAX_EMPTY_CONTINUATION_PAGES = 4')
  && tabWeb.includes('const addedThisPage = appendVideoQueue(page.items)')
  && tabWeb.includes('if (nextToken) {\n          // Skip empty/duplicate-only pages')
  && tabWeb.includes('addedItemsTotal === 0')
  && tabWeb.includes('page: pageIndex + 1'),
  'A single load-more action must walk a bounded number of empty/duplicate continuation pages and report a retryable result.');
