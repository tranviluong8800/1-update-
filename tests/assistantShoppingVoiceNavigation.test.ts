import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const intentEngine = readFileSync('src/utils/assistantEngine.ts', 'utf8');

const helperStart = assistant.indexOf('const openShoppingSearchInWeb = async');
const helperEnd = assistant.indexOf('const handleSend = async', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'Voice shopping must use a shared Web navigation helper.');
const helper = assistant.slice(helperStart, helperEnd);
assert.ok(helper.includes("onNavigateTab('web')"), 'A product search must navigate to the Web tab.');
assert.ok(helper.includes("source: 'all'"), 'A product search must select the all-marketplaces source.');
assert.ok(helper.includes('requestAnimationFrame'), 'The helper must wait for the lazy-mounted browser ref.');
assert.ok(helper.includes('attempt < 24'), 'The helper must retry until the browser is ready.');
assert.ok(helper.includes('result.ok'), 'The helper must verify that the browser accepted the search.');
assert.ok(helper.includes("title: 'Chưa mở được tìm kiếm đa sàn'"), 'A failed navigation must be reported instead of silently dropping the command.');

const localShoppingStart = assistant.indexOf("if (localIntent?.kind === 'shopping')");
const localShoppingEnd = assistant.indexOf("if (localIntent?.kind === 'play_music')", localShoppingStart);
assert.ok(localShoppingStart >= 0 && localShoppingEnd > localShoppingStart, 'Local voice shopping intent branch must exist.');
assert.ok(assistant.slice(localShoppingStart, localShoppingEnd).includes('await openShoppingSearchInWeb('), 'Local shopping voice intent must use reliable Web navigation.');
assert.ok(assistant.includes('await openShoppingSearchInWeb(pq, shopAction.speechReply)'), 'Gemini shopping action must use the same reliable Web navigation.');

assert.ok(browser.includes('{src.label}'), 'The marketplace category bar must render its source labels.');
assert.ok(browser.includes("const active = activeTab.source === src.id"), 'The selected marketplace must be visibly highlighted.');
assert.ok(web.includes('<AssistantMiniBrowser'), 'The marketplace browser must be hosted inside TabWeb.');
assert.ok(intentEngine.includes('goi y\\\\s+(?:tim san pham|noi ban|cho ban|shop|mua)'), 'The exact phrase “gợi ý tìm sản phẩm” must be classified as shopping intent.');
assert.ok(intentEngine.includes('gợi\\\\s*ý\\\\s*(?:tìm\\\\s*sản\\\\s*phẩm|nơi\\\\s*bán|chỗ\\\\s*bán|shop|mua)?'), 'The spoken suggestion prefix must be stripped before searching the product name.');

console.log('Assistant voice shopping → Web marketplace navigation: 11 assertions passed.');
