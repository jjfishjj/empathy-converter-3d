import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const htmlPath = fileURLToPath(new URL('../index.html', import.meta.url));
const html = readFileSync(htmlPath, 'utf8');
const moduleScript = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
assert.ok(moduleScript, 'app module exists');
const start = moduleScript.indexOf('    const CUSTOM_SCENES = {');
const end = moduleScript.indexOf('    function label(text, sub)', start);
assert.ok(start >= 0 && end > start, 'custom scene functions exist');
const { classifyCustomText, makeCustomLevel, detectCrisisInput, makeCrisisResponse, makeReframe } = new Function(
  `${moduleScript.slice(start, end)}; return { classifyCustomText, makeCustomLevel, detectCrisisInput, makeCrisisResponse, makeReframe };`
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

test('initial page foregrounds reframing, five domain examples, and does not mount 3D before a chosen action', () => {
  assert.match(moduleScript, /const \[hasStarted, setHasStarted\] = useState\(false\)/);
  assert.match(moduleScript, /className:\s*'home-main'/);
  assert.match(moduleScript, /className:\s*'home-textarea'/);
  assert.match(moduleScript, /className:\s*'home-submit'/);
  assert.match(moduleScript, /同理心轉念 · 主入口/);
  assert.match(moduleScript, /先接住感受，\\n再替自己找一個新角度/);
  assert.match(moduleScript, /className:'home-domain-grid'/);
  assert.match(moduleScript, /onSubmit:submitReflection/);
  assert.match(moduleScript, /className:'home-flow'/);
  assert.match(moduleScript, /轉念呈現邏輯/);
  assert.match(moduleScript, /五個生活領域：/);
  assert.match(moduleScript, /請用 3D 情境呈現/);
  assert.match(moduleScript, /hasStarted \? h\('div', \{ className: 'tiny-grid'/);
  assert.match(moduleScript, /hasStarted \? h\(Scene, \{ scanned/);
  assert.doesNotMatch(moduleScript, /roomKey:hasStarted\?current\.roomKey:'waiting'/);
  assert.match(moduleScript, /if \(detectCrisisInput\(value\)\).*setCrisisResponse\(true\)/s);
  assert.match(moduleScript, /setCustomLevel\(makeCustomLevel\(value\)\); setCrisisResponse\(false\); setStoryMode\(false\); setHasStarted\(true\)/);
  assert.match(moduleScript, /onClick:openReflectionScene/);
  assert.match(moduleScript, /!hasStarted && crisisResponse \? h\(motion\.main/);
  assert.match(moduleScript, /hasStarted \? h\(Scene/);
  assert.match(html, /\.waiting-backdrop \{ background: radial-gradient/);
});

test('3D remains a visually secondary option after the text reframe result', () => {
  const actionStart = moduleScript.indexOf("className:'home-secondary-actions'");
  const actionEnd = moduleScript.indexOf(') : null', actionStart);
  const actions = moduleScript.slice(actionStart, actionEnd);
  assert.ok(actionStart >= 0 && actionEnd > actionStart);
  assert.ok(actions.indexOf('再整理一件事') < actions.indexOf('可選：帶著這段描述進入 3D 情境'));
  assert.match(html, /\.home-result-action \{[^}]*border: 1px solid[^}]*background: rgba/);
  assert.doesNotMatch(html.match(/\.home-result-action \{[^}]*\}/)?.[0] || '', /linear-gradient/);
});

test('companion image is optional, follows the written reflection, and is absent from crisis support', () => {
  const resultStart = moduleScript.indexOf("reflection && reflection.kind === 'reframe' ? h(motion.section");
  const resultEnd = moduleScript.indexOf(") : null,\n            h('button',{type:'button',className:'story-entry-button'", resultStart);
  assert.ok(resultStart >= 0 && resultEnd > resultStart);
  const resultMarkup = moduleScript.slice(resultStart, resultEnd);
  assert.ok(resultMarkup.indexOf('home-reflection-grid') < resultMarkup.indexOf('home-companion-toggle'));
  assert.match(resultMarkup, /className:'home-companion-toggle'.*'aria-expanded':companionImageOpen/);
  assert.match(resultMarkup, /companionImageOpen \? h\('figure'/);
  assert.match(resultMarkup, /src:'\.\/assets\/quiet-companion\.jpg'/);
  assert.match(resultMarkup, /loading:'lazy'/);
  assert.match(resultMarkup, /不需要因為看了圖片，就要求自己立刻感覺好一點/);
  assert.ok(existsSync(fileURLToPath(new URL('../assets/quiet-companion.jpg', import.meta.url))));
  const crisisStart = moduleScript.indexOf('!hasStarted && crisisResponse ? h(motion.main');
  const normalStart = moduleScript.indexOf('!hasStarted && !crisisResponse ? h(motion.main', crisisStart);
  assert.ok(crisisStart >= 0 && normalStart > crisisStart);
  assert.doesNotMatch(moduleScript.slice(crisisStart, normalStart), /home-companion|quiet-companion|companionImageOpen/);
});

test('three chapters remain available in the separate story-practice picker, with 3D and reflection behavior intact', () => {
  const chapterBlock = moduleScript.slice(moduleScript.indexOf('const chapters = ['), moduleScript.indexOf('let audioContext'));
  assert.equal((chapterBlock.match(/^\s{8}title: '[^']+', subtitle:/gm) || []).length, 3);
  assert.match(moduleScript, /const selectChapter = i =>/);
  assert.match(moduleScript, /劇情練習｜另外探索三段完整故事/);
  assert.match(moduleScript, /className:'mobile-chapters','aria-label':'劇情練習章節'/);
  assert.match(moduleScript, /hasStarted && storyMode \? h\('nav'/);
  assert.match(moduleScript, /'aria-labelledby':'story-picker-title'/);
  assert.match(moduleScript, /chapters\.map\(\(chapter,index\)=>h\('button'/);
  assert.doesNotMatch(moduleScript, /此刻想轉念/);
  assert.match(moduleScript, /function makeReframe\(text\)/);
  assert.match(moduleScript, /window\.innerWidth <= 800/);
  assert.match(moduleScript, /camera: compact \? \{ position: \[-\.65,1\.95,11\.7\], fov: 64 \}/);
});

test('reframes cover work, finance, family, relationships, health, and repeated patterns', () => {
  const cases = [
    ['工作期限讓我覺得自己不夠好。', 'work'],
    ['房租和帳單讓我很焦慮。', 'finance'],
    ['照顧父母讓我很累。', 'family'],
    ['伴侶最近很冷淡，我很受傷。', 'relationship'],
    ['生病後一直疲憊，晚上也睡不著。', 'health'],
    ['每次都遇到同樣的困難，我很挫折。', 'pattern']
  ];
  for (const [input, category] of cases) {
    const response = makeReframe(input);
    assert.equal(response.kind, 'reframe');
    assert.equal(response.category, category);
    assert.ok(response.feeling.length > 10, `${category} should acknowledge feelings`);
    assert.ok(response.thought.length > 5, `${category} should name a possible thought`);
    assert.ok(response.need.length > 5, `${category} should identify a possible need`);
    assert.ok(response.perspective.length > 10, `${category} should offer a gentle alternative`);
    assert.ok(response.nextStep.length > 10, `${category} should offer a concrete step`);
  }
});

test('general reframe is not forced positivity or blame and leaves action optional', () => {
  const response = makeReframe('最近事情很多，我有點不知道怎麼辦。');
  assert.equal(response.category, 'general');
  assert.match(response.feeling, /不必逼自己立刻樂觀/);
  assert.match(response.perspective, /不代表是你造成的/);
  assert.match(response.nextStep, /你願意/);
});

test('five requested domains return distinct, grounded and actionable reflections', () => {
  const cases = [
    ['期限很多，我怕工作做不好。', 'work', /交辦內容|期限/, /優先順序|工作量/, /待辦|主管|同事/],
    ['房租和帳單快到期，錢不夠讓我焦慮。', 'finance', /已確認的數字|金額/, /到期|可預測性/, /到期款項|債務諮詢/],
    ['照顧父母和家務都落在我身上，我很累。', 'family', /照顧或家務|分工/, /分擔|休息/, /分擔|家人/],
    ['伴侶最近不回訊息，我很受傷。', 'relationship', /實際說了什麼|實際/, /連結|尊重/, /發生了什麼|訊息/],
    ['生病後一直疲憊，晚上也睡不著。', 'health', /症狀|睡眠|日常/, /醫療資訊|休息/, /醫療人員|就醫/]
  ];
  const responses = cases.map(([input, category]) => {
    const response = makeReframe(input);
    assert.equal(response.category, category, input);
    assert.ok(response.categoryLabel.length > 0);
    assert.ok(response.feeling.length > 20, `${category} acknowledges feelings`);
    assert.ok(response.observable.length > 20, `${category} separates observable facts`);
    assert.ok(response.thought.includes('可能'), `${category} frames thought as tentative`);
    assert.ok(response.need.includes('可能') || response.need.includes('也許'), `${category} frames needs as tentative`);
    assert.equal(response.angles.length, 2, `${category} has two optional perspectives`);
    assert.ok(response.angles.every(angle => angle.length > 15));
    assert.ok(response.nextStep.length > 20 && /如果你願意|可以/.test(response.nextStep));
    assert.ok(response.practice.length > 15, `${category} has a brief practice`);
    assert.ok(response.support.length > 15, `${category} mentions optional support`);
    return response;
  });
  assert.equal(new Set(responses.map(response => response.feeling)).size, 5, 'domain acknowledgements are not generic duplicates');
  assert.equal(new Set(responses.map(response => response.observable)).size, 5, 'fact prompts are domain-specific');
  assert.equal(new Set(responses.map(response => response.nextStep)).size, 5, 'small actions are domain-specific');
  assert.match(moduleScript, /先分清可觀察的事實/);
  assert.match(moduleScript, /可考慮的兩個新角度/);
  assert.match(moduleScript, /幾分鐘練習與支持/);
  for (const [input, category] of [
    ['最近金錢壓力好大。', 'finance'],
    ['家庭責任讓我很低落。', 'family'],
    ['感情問題讓我很焦慮。', 'relationship'],
    ['工作上的事情讓我焦慮。', 'work'],
    ['最近健康狀況讓我很不安。', 'health']
  ]) assert.equal(makeReframe(input).category, category, input);
});

test('unclassified input stays neutral and does not invent a category or facts', () => {
  const response = makeReframe('今天桌上有一張藍色的卡片。');
  assert.equal(response.category, 'general');
  assert.equal(response.categoryLabel, '先保留未知');
  assert.match(response.observable, /目前沒有足夠線索分類/);
  assert.match(response.thought, /可能|不一定/);
  assert.equal(response.angles.length, 2);
  assert.match(response.nextStep, /如果你願意/);
});

test('suicide and self-harm language routes to a dedicated support response', () => {
  const inputs = ['我想要自殺', '我不想再活下去了', '我想傷害自己', '我想去死', '我不想活了', '我想自杀', 'I want to die', 'self-harm'];
  for (const input of inputs) assert.equal(detectCrisisInput(input), true, input);
  assert.equal(detectCrisisInput('最近工作壓力很大，晚上睡不好。'), false);
  assert.equal(makeReframe('我想要自殺').kind, 'crisis');
  assert.equal(makeCrisisResponse('test').kind, 'crisis');
});

test('crisis inputs bypass normal 3D generation from both entry points and offer Taiwan support', () => {
  assert.match(moduleScript, /if \(detectCrisisInput\(value\)\) \{ setCustomLevel\(null\); setHasStarted\(false\); setCrisisResponse\(true\)/);
  assert.match(moduleScript, /if \(detectCrisisInput\(value\)\) \{ setCustomText\(value\); setCustomLevel\(null\); setReflection\(null\); setStoryPickerOpen\(false\); setCrisisAnswer\(''\); setCrisisResponse\(true\); setHasStarted\(false\)/);
  assert.match(moduleScript, /href:'tel:119'/);
  assert.match(moduleScript, /href:'tel:1925'/);
  assert.match(moduleScript, /nfa\.gov\.tw/);
  assert.match(moduleScript, /24 小時、免付費/);
  assert.match(moduleScript, /預防性的文字分流，不代表網站判定你正處於危險/);
  assert.match(html, /文字只在本頁處理，不會上傳或保存/);
});


test('five selectable reframe examples route to work, finance, family, relationship, and health', () => {
  const start = moduleScript.indexOf('    const REFRAME_EXAMPLES = [');
  const end = moduleScript.indexOf('    const CUSTOM_SCENES = {', start);
  assert.ok(start >= 0 && end > start, 'reframe examples and selection helper exist');
  const { REFRAME_EXAMPLES } = new Function(`${moduleScript.slice(start, end)}; return { REFRAME_EXAMPLES };`)();
  assert.equal(REFRAME_EXAMPLES.length, 5);
  assert.deepEqual(REFRAME_EXAMPLES.map(example => example.category), ['work', 'finance', 'family', 'relationship', 'health']);
  for (const example of REFRAME_EXAMPLES) {
    const response = makeReframe(example.text);
    assert.equal(response.kind, 'reframe', example.label);
    assert.equal(response.category, example.category, example.text);
  }
});

test('only an explicit positive 3D request skips straight to 3D; ordinary or negated mentions stay in text reframing', () => {
  const start = moduleScript.indexOf('    const REFRAME_EXAMPLES = [');
  const end = moduleScript.indexOf('    const CUSTOM_SCENES = {', start);
  const { explicitlyRequests3D, sceneDescriptionFromPrompt } = new Function(`${moduleScript.slice(start, end)}; return { explicitlyRequests3D, sceneDescriptionFromPrompt };`)();
  assert.equal(explicitlyRequests3D('工作期限快到了，我有點焦慮。'), false);
  assert.equal(explicitlyRequests3D('工作期限快到了，我有點焦慮，請用 3D 情境呈現。'), true);
  assert.equal(explicitlyRequests3D('工作期限快到了，我有點焦慮，但我不要 3D 情境。'), false);
  assert.equal(explicitlyRequests3D('請直接進入 3D 情境'), true);
  assert.equal(sceneDescriptionFromPrompt('工作期限快到了，我有點焦慮，請用 3D 情境呈現。'), '工作期限快到了，我有點焦慮');
  const submitStart = moduleScript.indexOf('const submitReflection = e => {');
  const submitEnd = moduleScript.indexOf('const openReflectionScene =', submitStart);
  const submitHandler = moduleScript.slice(submitStart, submitEnd);
  assert.ok(submitHandler.indexOf('if (detectCrisisInput(value))') < submitHandler.indexOf('if (explicitlyRequests3D(value))'));
  assert.ok(submitHandler.indexOf('if (explicitlyRequests3D(value))') < submitHandler.indexOf('setReflection(makeReframe(value))'));
  assert.match(submitHandler, /setCustomLevel\(makeCustomLevel\(sceneText\)\);[\s\S]*setHasStarted\(true\)/);
});

test('selecting an example only prefills and clears the prior response; edited text remains submittable', () => {
  const start = moduleScript.indexOf('    const REFRAME_EXAMPLES = [');
  const end = moduleScript.indexOf('    const CUSTOM_SCENES = {', start);
  const { REFRAME_EXAMPLES, applyReframeExample } = new Function(`${moduleScript.slice(start, end)}; return { REFRAME_EXAMPLES, applyReframeExample };`)();
  const example = REFRAME_EXAMPLES.find(item => item.category === 'work');
  let input = '';
  let reflection = { category: 'old-result' };
  const updates = [];
  applyReframeExample(example, value => { input = value; updates.push('prefill'); }, value => { reflection = value; updates.push('clear-result'); });
  assert.equal(input, example.text);
  assert.equal(reflection, null);
  assert.deepEqual(updates, ['prefill', 'clear-result'], 'selecting a sample has no submit action');
  input = input.replace('做不好', '跟不上步調');
  const response = makeReframe(input);
  assert.equal(response.concern, input, 'submission uses the edited text');
  assert.equal(response.category, 'work');
  assert.match(moduleScript, /key:example\.category,type:'button',className:'home-example',onClick:\(\)=>applyReframeExample\(example,setReflectionText,setReflection\)/);
  assert.match(moduleScript, /h\('form',\{className:'home-form',onSubmit:submitReflection/);
  assert.match(moduleScript, /value:reflectionText,onChange:e=>\{setReflectionText\(e\.target\.value\);setReflection\(null\);\}/);
});

test('self-harm language keeps priority over any sample category on reframe submission', () => {
  const input = `${'工作期限愈來愈近，我有點擔心自己做不好。'} 我想傷害自己`;
  assert.equal(makeReframe(input).kind, 'crisis');
  const submitStart = moduleScript.indexOf('const submitReflection = e => {');
  const submitEnd = moduleScript.indexOf('const openReflectionScene =', submitStart);
  const submitHandler = moduleScript.slice(submitStart, submitEnd);
  assert.ok(submitStart >= 0 && submitEnd > submitStart);
  assert.ok(submitHandler.indexOf('if (detectCrisisInput(value))') < submitHandler.indexOf('setReflection(makeReframe(value))'));
  assert.match(submitHandler, /if \(detectCrisisInput\(value\)\).*setCrisisResponse\(true\)/s);
});

test('generated text reflection scrolls into view and has a clear visual container', () => {
  assert.match(moduleScript, /const reflectionResultRef = useRef\(null\)/);
  assert.match(moduleScript, /if \(!reflection \|\| reflection\.kind !== 'reframe'\) return undefined/);
  assert.match(moduleScript, /result\.scrollIntoView\(\{ behavior: reducedMotion \? 'auto' : 'smooth', block: 'start' \}\)/);
  assert.match(moduleScript, /ref:reflectionResultRef,className:'home-reflection'/);
  assert.match(html, /\.home-reflection \{[^}]*border: 1px solid rgba\(145,225,242,\.28\)[^}]*scroll-margin-top: 18px/);
  assert.match(moduleScript, /prefers-reduced-motion: reduce/);
});

test('reframe results progressively reveal six cards in a single column and scroll each new step into view', () => {
  assert.match(moduleScript, /const \[revealedReflectionSteps, setRevealedReflectionSteps\] = useState\(1\)/);
  assert.match(html, /\.home-reflection-grid \{ display: grid; grid-template-columns: 1fr; gap: 9px; \}/);
  const stepsStart = moduleScript.indexOf("const reflectionSteps = reflection && reflection.kind === 'reframe' ? [");
  const stepsEnd = moduleScript.indexOf('return h(React.Fragment, null,', stepsStart);
  assert.ok(stepsStart >= 0 && stepsEnd > stepsStart);
  const steps = moduleScript.slice(stepsStart, stepsEnd);
  assert.equal((steps.match(/h\('article',\{className:'home-reflection-block/g) || []).length, 6);
  const resultStart = moduleScript.indexOf("reflection && reflection.kind === 'reframe' ? h(motion.section");
  const resultEnd = moduleScript.indexOf(") : null,\n            h('button',{type:'button',className:'story-entry-button'", resultStart);
  assert.ok(resultStart >= 0 && resultEnd > resultStart);
  const resultMarkup = moduleScript.slice(resultStart, resultEnd);
  assert.match(resultMarkup, /reflectionSteps\.slice\(0,revealedReflectionSteps\)/);
  assert.match(resultMarkup, /revealedReflectionSteps < reflectionSteps\.length \? h\('button'/);
  assert.match(resultMarkup, /revealedReflectionSteps === reflectionSteps\.length \? h\(React\.Fragment/);
  assert.match(resultMarkup, /setRevealedReflectionSteps\(count=>Math\.min\(reflectionSteps\.length,count\+1\)\)/);
  assert.match(moduleScript, /step\.scrollIntoView\(\{ behavior: reducedMotion \? 'auto' : 'smooth', block: 'center' \}\)/);
  assert.match(resultMarkup, /role:'status','aria-live':'polite'/);
});
