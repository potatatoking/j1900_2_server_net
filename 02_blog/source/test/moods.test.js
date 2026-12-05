import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

async function setup() {
  const handlers = {};
  const node = { addEventListener() {}, setAttribute() {}, removeAttribute() {}, classList: { add() {}, remove() {} } };
  const context = vm.createContext({
    document: { querySelector: () => node, addEventListener(type, callback) { (handlers[type] ??= []).push(callback); } },
    window: { addEventListener() {} }, URLSearchParams,
    FormData: class { constructor(form) { this.values = form.values; } entries() { return Object.entries(this.values); } },
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : ['2026-11-30T12:00:00'])); } },
    location: { protocol: 'file:', pathname: '/', hash: '#moods' }
  });
  for (const name of ['moods.js', 'app.js']) {
    vm.runInContext((await fs.readFile(new URL(`../public/${name}`, import.meta.url), 'utf8')).replace(/\nload\(\);\s*$/, ''), context);
  }
  const run = code => vm.runInContext(code, context);
  run('Object.assign(state, previewData);');
  return { run, context, handlers, node };
}

test('homepage shows today and the prior six calendar days without deleting older or future records', async () => {
  const { run } = await setup();
  run(`state.moods = ['2026-11-01','2026-11-23','2026-11-24','2026-11-29','2026-11-30','2026-12-01'].map(date => ({date,mood:'calm',note:date}));`);
  assert.equal(run('recentMoods(state.moods).map(entry => entry.date).join(",")'), '2026-11-30,2026-11-29,2026-11-24');
  const html = run('moodHistory()');
  assert.match(html, /今天及前六天/);
  assert.match(html, /href="#moods"/);
  assert.doesNotMatch(html, /2026-11-23|2026-11-01|2026-12-01/);
  assert.equal(run('state.moods.length'), 6);
  assert.match(run('moodsPage()'), /day=2026-12-01/);
  assert.equal(run("recentMoods([{date:'2024-02-24'},{date:'2024-02-23'},{date:'2024-02-29'},{date:'2024-03-01'}], '2024-03-01').map(e=>e.date).join(',')"), '2024-03-01,2024-02-29,2024-02-24');
  assert.equal(run("recentMoods([{date:'2025-12-26'},{date:'2025-12-25'}], '2026-01-01')[0].date"), '2025-12-26');
});

test('date lists show only recorded years, months and days and select one existing record', async () => {
  const {run, context} = await setup();
  run(`state.moods=[{date:'2026-11-30',mood:'calm',note:'最新'},{date:'2026-10-10',mood:'happy',note:'十月'},{date:'2024-02-29',mood:'sunny',note:'闰日'}];`);
  let html=run('moodsPage()');
  assert.equal((html.match(/class="mood-memory"/g)||[]).length,1);
  assert.match(html,/最新/);
  assert.doesNotMatch(html,/留白|随机|寻找|时间线|往年今日|近 30 天|mood-search-form|mood-month-strip/);
  assert.match(html,/按年翻阅/);assert.match(html,/按月翻阅/);assert.match(html,/按日翻阅/);
  assert.doesNotMatch(html,/month=2026-03/);
  context.location.hash='#moods?year=2024';html=run('moodsPage()');assert.match(html,/闰日/);
  context.location.hash='#moods?month=2026-10';html=run('moodsPage()');assert.match(html,/id="mood-2026-10-10"/);
  context.location.hash='#moods?item=mood-2024-02-29';assert.match(run('moodsPage()'),/闰日/);
  context.location.hash='#moods?month=2026-03';assert.match(run('moodsPage()'),/最新/);
});

test('switching dates keeps the scroll position and avoids the full page transition', async () => {
 const {run,context,node}=await setup();
 node.querySelector=()=>null;
 context.document.body={dataset:{page:'moods'}};
 context.window.scrollY=380;
 const positions=[];context.window.scrollTo=value=>positions.push(value.top);
 run('globalThis.partialUpdates=0; updateMoodDayView=()=>{partialUpdates++;return true;};render=()=>{throw new Error("Full page render must not run")};changePage()');
 assert.deepEqual(positions,[]);
 assert.equal(run('partialUpdates'),1);
});

test('saving a mood closes the composer and updates the selected archive in place', async () => {
  const { run, context, handlers } = await setup();
  context.location.hash = '#moods?day=2026-11-29';
  run(`state.moods = [{date:'2026-11-29',mood:'sunny',note:'旧内容'}];
    globalThis.actions = [];
    request = async (url, options) => ({ date: url.split('/').at(-1), ...JSON.parse(options.body) });
    requestModalClose = async () => { actions.push('close'); return true; };
    updateMoodDayView = () => { actions.push('archive'); return true; };
    render = () => { throw new Error('Mood save must not render the full page'); };
    toast = () => {};`);
  const button = { disabled: false, textContent: '保存' };
  const form = { id: 'mood-form', isConnected: true, values: { date: '2026-11-29', mood: 'calm', note: '新内容' }, matches: () => false, querySelector: selector => selector === 'button[type="submit"]' ? button : null };
  await handlers.submit.at(-1)({ target: form, preventDefault() {} });
  assert.equal(run('actions.join()'), 'close,archive');
  assert.equal(run("state.moods.find(entry => entry.date === '2026-11-29').note"), '新内容');
  assert.equal(context.location.hash, '#moods?day=2026-11-29');
});

test('repeated modal close requests share the same draft save and close once', async () => {
  const { run, context, node } = await setup();
  node.open = true;
  context.window.matchMedia = () => ({ matches: true });
  run(`globalThis.operations = [];
    window.BlogWriter = { isActive: () => true, beforeClose: () => new Promise(resolve => { operations.push('draft'); globalThis.finishDraft = resolve; }) };
    closeModal = () => { operations.push('close'); modal.open = false; };
    globalThis.firstClose = requestModalClose();
    globalThis.secondClose = requestModalClose();`);
  assert.equal(run('firstClose === secondClose'), true);
  run('finishDraft(true)');
  assert.equal(await run('firstClose'), true);
  assert.equal(run('operations.join()'), 'draft,close');
});

test('mood journal escapes notes, gives editing controls only to admins and offers all moods in the composer', async () => {
  const { run } = await setup();
  run(`state.moods = [{date:'2026-11-30',mood:'happy',note:'<img src=x onerror=alert(1)>'}];`);
  let html = run('moodsPage()');
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img src=x|data-action="edit-mood"/);
  run('state.admin = true');
  assert.match(run('moodsPage()'), /data-action="edit-mood"/);
  run('openModal = html => { globalThis.composer = html; }');
  run('moodModal()');
  html = run('composer');
  assert.equal((html.match(/type="radio"/g) || []).length, 11);
  assert.match(html, /value="happy" checked/);
  assert.match(html, /maxlength="120"/);
  assert.match(html, /这一天已有记录/);
  assert.doesNotMatch(html, /type="date"/);
  assert.match(html, /data-mood-compose-shift="-1"/);
  assert.doesNotMatch(html, /<img src=x/);
});

test('both public and admin entrypoints load mood assets before the app', async () => {
  for (const name of ['index.html', 'admin.html']) {
    const html = await fs.readFile(new URL(`../public/${name}`, import.meta.url), 'utf8');
    assert.match(html, /moods\.css\?v=/);
    assert.ok(html.indexOf('./moods.js?') < html.indexOf('./app.js?'));
    if (name === 'admin.html') assert.match(html, /href="#moods">心情管理/);
  }
});
