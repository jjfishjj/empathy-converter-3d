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

test('work with overtime/deadline cues gets a distinct room, open screen, and active task light', () => {
  const level = sceneFor('主管臨時交辦專案，我連續加班到深夜，期限也快到了。');
  assert.deepEqual(level.sceneProfile.keys, ['work']);
  assert.match(level.roomTitle, /工作與期限/);
  assert.deepEqual(level.clues.map(({ type }) => type), ['laptop', 'clock', 'document']);
  assert.equal(level.sceneProfile.workScreenState, 'open');
  assert.equal(level.clues[0].state, 'open');
  assert.match(level.clues[0].title, /仍亮著/);
  assert.ok(level.sceneProfile.lighting.accentIntensity > 0.6);
  assert.match(moduleScript, /profile\?\.workScreenState === 'open'/);
});

test('ordinary work without overtime cues keeps the laptop closed and does not claim a lit screen', () => {
  const level = sceneFor('同事今天分享了公司專案進度。');
  assert.deepEqual(level.sceneProfile.keys, ['work']);
  assert.equal(level.sceneProfile.workScreenState, 'closed');
  assert.equal(level.clues.find(({ type }) => type === 'laptop').state, 'closed');
  assert.match(level.clues[0].title, /闔上/);
});

test('caregiving/family text creates only care-related clues and a warm home palette', () => {
  const level = sceneFor('最近需要照顧父母，也要接送孩子，家裡的事情一下子變多。');
  assert.ok(level.sceneProfile.keys.includes('care'));
  assert.match(level.roomTitle, /照顧與家庭/);
  assert.ok(level.clues.some(({ type }) => type === 'family'));
  assert.ok(level.clues.some(({ type }) => type === 'care-kit'));
  assert.ok(level.clues.every(({ type }) => !['laptop', 'clock', 'document'].includes(type)));
  assert.equal(level.sceneProfile.workScreenState, null);
  assert.notEqual(level.sceneProfile.lighting.ambientColor, sceneFor('生病後很疲憊，需要休息。').sceneProfile.lighting.ambientColor);
});

test('financial pressure generates money objects without a work desk or laptop clue', () => {
  const level = sceneFor('房租和帳單一起到期，最近有經濟壓力。');
  assert.deepEqual(level.sceneProfile.keys, ['finance']);
  assert.deepEqual(level.clues.map(({ type }) => type), ['wallet', 'coins', 'receipt']);
  assert.equal(level.sceneProfile.workScreenState, null);
  assert.ok(level.sceneProfile.lighting.ambientIntensity < 0.8);
  assert.match(moduleScript, /if \(primary === 'finance'\)[\s\S]*?args:\[1\.9,\.14,\.88\]/);
});

test('illness/fatigue generates a restful room with health objects and distinct cool light', () => {
  const level = sceneFor('最近生病後很疲憊，晚上也睡不著，需要多休息。');
  assert.ok(level.sceneProfile.keys.includes('health'));
  assert.match(level.roomTitle, /健康與疲憊/);
  assert.ok(level.clues.some(({ type }) => type === 'bed'));
  assert.ok(level.clues.some(({ type }) => type === 'medicine' || type === 'thermometer'));
  assert.ok(level.clues.every(({ type }) => type !== 'laptop'));
  assert.notEqual(level.sceneProfile.lighting.keyColor, sceneFor('同事今天分享了公司專案進度。').sceneProfile.lighting.keyColor);
});

test('conflict and loneliness combine only matching clue types', () => {
  const level = sceneFor('我們為了一件事爭吵，我後來覺得有點孤單。');
  assert.ok(level.sceneProfile.keys.includes('conflict'));
  assert.ok(level.sceneProfile.keys.includes('lonely'));
  assert.match(level.roomTitle, /爭執與溝通.*孤單與連結/);
  assert.deepEqual(level.clues.map(({ type }) => type), ['two-chairs', 'empty-chair', 'cracked-glass']);
  assert.ok(level.clues.every(({ type }) => ['two-chairs', 'cracked-glass', 'letter', 'empty-chair', 'phone', 'window'].includes(type)));
  assert.equal(level.roomKey, 'custom');
  assert.notEqual(level.sceneProfile.lighting.accentColor, level.sceneProfile.palette.light);
});

test('mixed work, care, and health input preserves text and includes only matched scene clues', () => {
  const input = '最近同時照顧家人和工作。連續加班後很疲累，常常很晚才回訊息。';
  const level = sceneFor(input);
  assert.equal(level.surface, input);
  assert.equal(level.context, `你描述的情況：${input}`);
  assert.deepEqual(level.sceneProfile.keys, ['work', 'care', 'health']);
  assert.deepEqual(level.clues.map(({ type }) => type), ['laptop', 'family', 'bed']);
  assert.equal(level.sceneProfile.workScreenState, 'open');
  assert.equal(level.clues.find(({ type }) => type === 'laptop').state, 'open');
  assert.equal(level.clues.length, 3);
});

test('unmatched text uses a calm, empty neutral space with abstract markers only', () => {
  const level = sceneFor('今天下班時看到一隻白色的貓坐在窗邊。');
  assert.deepEqual(classifyCustomText('今天下班時看到一隻白色的貓坐在窗邊。'), []);
  assert.deepEqual(level.sceneProfile.keys, ['neutral']);
  assert.match(level.roomTitle, /中性觀察室/);
  assert.match(level.subtitle, /未命中明確情境詞/);
  assert.deepEqual(level.clues.map(({ type }) => type), ['neutral-mark', 'neutral-space', 'neutral-point']);
  assert.ok(level.clues.every(({ text }) => /不替任何人推測|不需要急著替情況命名|不知道原因/.test(text)));
  assert.equal(level.sceneProfile.workScreenState, null);
  assert.ok(level.sceneProfile.lighting.ambientIntensity >= 0.7);
  assert.equal(level.roomKey, 'custom');
});

test('custom input remains capped at 300 characters and says text is not uploaded or saved', () => {
  assert.match(html, /maxLength:300/);
  assert.match(html, /文字僅暫存在本頁，不會上傳/);
  assert.match(html, /不會上傳或保存/);
});

test('initial page foregrounds the scenario form and does not mount 3D before input submission', () => {
  assert.match(moduleScript, /const \[hasStarted, setHasStarted\] = useState\(false\)/);
  assert.match(moduleScript, /className:\s*'home-main'/);
  assert.match(moduleScript, /className:\s*'home-textarea'/);
  assert.match(moduleScript, /className:\s*'home-submit'/);
  assert.match(moduleScript, /先寫下情境，\\n再看見另一種可能/);
  assert.match(moduleScript, /hasStarted \? h\('div', \{ className: 'tiny-grid'/);
  assert.match(moduleScript, /hasStarted \? h\(Scene, \{ scanned/);
  assert.doesNotMatch(moduleScript, /roomKey:hasStarted\?current\.roomKey:'waiting'/);
  assert.match(moduleScript, /setCustomLevel\(makeCustomLevel\(customText\)\); setHasStarted\(true\)/);
  assert.match(html, /\.waiting-backdrop \{ background: radial-gradient/);
});

test('three chapters, navigation, reflection flow, and mobile camera remain in place', () => {
  const chapterBlock = moduleScript.slice(moduleScript.indexOf('const chapters = ['), moduleScript.indexOf('let audioContext'));
  assert.equal((chapterBlock.match(/^\s{8}title: '[^']+', subtitle:/gm) || []).length, 3);
  assert.match(moduleScript, /const selectChapter = i =>/);
  assert.match(moduleScript, /此刻想轉念/);
  assert.match(moduleScript, /function makeReframe\(text\)/);
  assert.match(moduleScript, /window\.innerWidth <= 800/);
  assert.match(moduleScript, /camera: compact \? \{ position: \[-\.65,1\.95,11\.7\], fov: 64 \}/);
});
