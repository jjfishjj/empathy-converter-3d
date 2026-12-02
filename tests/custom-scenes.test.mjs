import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const htmlPath = fileURLToPath(new URL('../index.html', import.meta.url));
const html = readFileSync(htmlPath, 'utf8');
const moduleScript = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
assert.ok(moduleScript, 'app module exists');
const start = moduleScript.indexOf('    const CUSTOM_SCENES = {');
const end = moduleScript.indexOf('    function makeReframe(text)', start);
assert.ok(start >= 0 && end > start, 'custom scene functions exist');
const { classifyCustomText, makeCustomLevel } = new Function(
  `${moduleScript.slice(start, end)}; return { classifyCustomText, makeCustomLevel };`
)();

function sceneFor(text) {
  return makeCustomLevel(text);
}

test('work/manager/overtime text generates a distinct work room and related objects', () => {
  const level = sceneFor('主管臨時交辦專案，我連續加班到深夜，期限也快到了。');
  assert.deepEqual(level.sceneProfile.keys, ['work']);
  assert.match(level.roomTitle, /工作與期限/);
  assert.deepEqual(level.clues.map(({ type }) => type), ['laptop', 'clock', 'document']);
});

test('caregiving/family text generates a home-care scene', () => {
  const level = sceneFor('最近需要照顧父母，也要接送孩子，家裡的事情一下子變多。');
  assert.ok(level.sceneProfile.keys.includes('care'));
  assert.match(level.roomTitle, /照顧與家庭/);
  assert.ok(level.clues.some(({ type }) => type === 'family'));
  assert.ok(level.clues.some(({ type }) => type === 'care-kit'));
});

test('financial pressure generates money and bill objects', () => {
  const level = sceneFor('房租和帳單一起到期，最近有經濟壓力。');
  assert.deepEqual(level.sceneProfile.keys, ['finance']);
  assert.deepEqual(level.clues.map(({ type }) => type), ['wallet', 'coins', 'receipt']);
});

test('illness and fatigue generate a rest/health room', () => {
  const level = sceneFor('最近生病後很疲憊，晚上也睡不著，需要多休息。');
  assert.ok(level.sceneProfile.keys.includes('health'));
  assert.match(level.roomTitle, /健康與疲憊/);
  assert.ok(level.clues.some(({ type }) => type === 'bed'));
  assert.ok(level.clues.some(({ type }) => type === 'medicine' || type === 'thermometer'));
});

test('conflict and loneliness combine instead of falling back to a preset chapter', () => {
  const level = sceneFor('我們為了一件事爭吵，我後來覺得有點孤單。');
  assert.ok(level.sceneProfile.keys.includes('conflict'));
  assert.ok(level.sceneProfile.keys.includes('lonely'));
  assert.match(level.roomTitle, /爭執與溝通.*孤單與連結/);
  assert.ok(level.clues.some(({ type }) => type === 'two-chairs'));
  assert.ok(level.clues.some(({ type }) => type === 'empty-chair' || type === 'phone'));
  assert.equal(level.roomKey, 'custom');
});

test('multiple sentences preserve the full text and combine work, care and health clues', () => {
  const input = '最近同時照顧家人和工作。連續加班後很疲累，常常很晚才回訊息。';
  const level = sceneFor(input);
  assert.equal(level.surface, input);
  assert.equal(level.context, `你描述的情況：${input}`);
  assert.ok(level.sceneProfile.keys.includes('care'));
  assert.ok(level.sceneProfile.keys.includes('work'));
  assert.ok(level.sceneProfile.keys.includes('health'));
  assert.equal(level.clues.length, 3);
  assert.ok(level.clues.some(({ type }) => type === 'laptop'));
});

test('unmatched text uses an explicitly neutral room without inferred psychological facts', () => {
  const level = sceneFor('今天下班時看到一隻白色的貓坐在窗邊。');
  assert.deepEqual(classifyCustomText('今天下班時看到一隻白色的貓坐在窗邊。'), []);
  assert.deepEqual(level.sceneProfile.keys, ['neutral']);
  assert.match(level.roomTitle, /中性觀察室/);
  assert.match(level.subtitle, /未命中明確情境詞/);
  assert.ok(level.clues.every(({ text }) => /不替任何人推測|不需要急著替情況命名|不知道原因/.test(text)));
  assert.equal(level.roomKey, 'custom');
});

test('custom input remains capped at 300 characters and states that it is not uploaded', () => {
  assert.match(html, /maxLength:300/);
  assert.match(html, /文字僅暫存在本頁，不會上傳/);
  assert.match(html, /不會上傳或保存/);
});
