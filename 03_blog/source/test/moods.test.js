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
  return { run, context, handlers };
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
  assert.match(run('moodsPage()'), /id="mood-2026-11-01"/);
  assert.equal(run("recentMoods([{date:'2024-02-24'},{date:'2024-02-23'},{date:'2024-02-29'},{date:'2024-03-01'}], '2024-03-01').map(e=>e.date).join(',')"), '2024-03-01,2024-02-29,2024-02-24');
  assert.equal(run("recentMoods([{date:'2025-12-26'},{date:'2025-12-25'}], '2026-01-01')[0].date"), '2025-12-26');
});

test('archive filters, pagination and search links expose the requested historical day', async () => {
  const { run, context } = await setup();
  run(`state.moods = Array.from({length:28}, (_,i) => ({date:'2024-02-'+String(i+1).padStart(2,'0'),mood:i%2?'happy':'rainy',note:'回忆'+i}));`);
  let html = run('moodsPage()');
  assert.equal((html.match(/class="mood-memory"/g) || []).length, 24);
  assert.match(html, /下一页/);
  context.location.hash = '#moods?page=2';
  assert.equal((run('moodsPage()').match(/class="mood-memory"/g) || []).length, 4);
  context.location.hash = '#moods?month=2024-02&mood=happy';
  html = run('moodsPage()');
  assert.equal((html.match(/class="mood-memory"/g) || []).length, 14);
  assert.doesNotMatch(html, /data-mood="rainy"/);
  assert.doesNotMatch(html, /mood-calendar|type="date"/);
  assert.match(html, /aria-label="2024 年的月份"/);
  context.location.hash = '#moods?item=mood-2024-02-01';
  html = run('moodsPage()');
  assert.match(html, /id="mood-2024-02-01"/);
  assert.equal((html.match(/class="mood-memory"/g) || []).length, 1);
  assert.match(html, /class="mood-year-link is-active" href="#moods\?year=2024"/);
  assert.match(run("searchResults('回忆0')"), /mood-2024-02-01/);
  context.location.hash = '#moods?month=invalid&mood=unknown&day=2024-02-31&page=-3';
  assert.equal(run('JSON.stringify([moodArchiveParams().month,moodArchiveParams().day,moodArchiveParams().mood,moodArchiveParams().page])'), '["","","",1]');
  context.location.hash = '#moods?month=2025-12';
  assert.match(run('moodsPage()'), /这一页，暂时留白/);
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

test('date bookmarks move across years, keep non-date filters, and replace conflicting date selections', async () => {
  const { run, context } = await setup();
  run(`state.moods = [{date:'2024-02-29',mood:'happy',note:'闰日'},{date:'2025-11-30',mood:'calm',note:'往年'},{date:'2026-11-30',mood:'happy',note:'今天'}];`);
  context.location.hash = '#moods?year=2024&q=闰日&mood=happy&from=2024-01-01&page=4';
  const selection = JSON.parse(run("JSON.stringify(moodDateSelection(moodArchiveParams(),{month:'2025-01'}))"));
  assert.equal(selection.year, '');
  assert.equal(selection.from, '');
  assert.equal(selection.page, 1);
  assert.equal(selection.q, '闰日');
  assert.equal(selection.mood, 'happy');
  assert.equal(run("moodShiftMonth('2026-01',-1)"), '2025-12');
  assert.equal(run("moodShiftMonth('2026-12',1)"), '2027-01');
  assert.equal(run("moodShiftMonth('0001-01',-1)"), '');
  context.location.hash = '#moods?month=2024-02';
  const html = run('moodsPage()');
  assert.match(html, /日子书签/);
  assert.match(html, /day=2024-02-29/);
  assert.match(html, /上一月：2024 年 1 月/);
  assert.match(html, /下一月：2024 年 3 月/);
  assert.match(html, /最近 7 天|近 30 天|往年今日/);
  context.location.hash = '#moods?period=month';
  assert.match(run('moodsPage()'), /aria-label="本月有记录的日期"/);
});

test('quick date windows, exact days, inclusive ranges and anniversary keep their date meaning', async () => {
  const { run, context } = await setup();
  run(`state.moods = ['2024-11-30','2025-11-30','2026-01-01','2026-10-31','2026-11-01','2026-11-23','2026-11-24','2026-11-30','2026-12-01'].map(date=>({date,mood:'calm',note:date}));`);
  const found = hash => { context.location.hash = hash; return JSON.parse(run('JSON.stringify(moodFilteredEntries(moodArchiveParams()).map(entry=>entry.date))')); };
  assert.deepEqual(found('#moods?period=week'), ['2026-11-30','2026-11-24']);
  assert.deepEqual(found('#moods?period=recent'), ['2026-11-30','2026-11-24','2026-11-23','2026-11-01']);
  assert.deepEqual(found('#moods?period=month'), ['2026-11-30','2026-11-24','2026-11-23','2026-11-01']);
  assert.deepEqual(found('#moods?period=anniversary'), ['2025-11-30','2024-11-30']);
  assert.deepEqual(found('#moods?from=2026-10-31&to=2026-11-24&order=asc'), ['2026-10-31','2026-11-01','2026-11-23','2026-11-24']);
  assert.deepEqual(found('#moods?day=2026-11-23'), ['2026-11-23']);
  assert.deepEqual(found('#moods?year=2026&q=2026-01'), ['2026-01-01']);
});

test('typed date jump and range forms validate leap days, partial dates and reversed ranges', async () => {
  const { run, context, handlers } = await setup();
  assert.equal(run("moodDateFromParts({jump_year:'2024',jump_month:'2',jump_day:'29'},'jump')"), '2024-02-29');
  assert.equal(run("moodDateFromParts({jump_year:'2025',jump_month:'2',jump_day:'29'},'jump')"), null);
  assert.equal(run("moodDateFromParts({from_year:'2024'},'from')"), null);
  assert.equal(run("moodDateFromParts({},'from')"), '');
  const error = {};
  const submit = (id, values) => {
    const form = { id, values, querySelector: () => error };
    let prevented = false;
    handlers.submit[0]({ target: form, preventDefault() { prevented = true; } });
    assert.ok(prevented);
  };
  submit('mood-jump-form', { jump_year:'2024', jump_month:'2', jump_day:'29' });
  assert.equal(context.location.hash, '#moods?day=2024-02-29');
  submit('mood-jump-form', { jump_year:'2025', jump_month:'2', jump_day:'29' });
  assert.equal(context.location.hash, '#moods?day=2024-02-29');
  assert.match(error.textContent, /有效/);
  submit('mood-range-form', { from_year:'2026',from_month:'12',from_day:'1',to_year:'2026',to_month:'11',to_day:'1' });
  assert.match(error.textContent, /开始日期/);
  submit('mood-range-form', { from_year:'2024',from_month:'2',from_day:'29',to_year:'2024',to_month:'3',to_day:'1' });
  assert.equal(context.location.hash, '#moods?from=2024-02-29&to=2024-03-01');
});

test('both public and admin entrypoints load mood assets before the app', async () => {
  for (const name of ['index.html', 'admin.html']) {
    const html = await fs.readFile(new URL(`../public/${name}`, import.meta.url), 'utf8');
    assert.match(html, /moods\.css\?v=/);
    assert.ok(html.indexOf('./moods.js?') < html.indexOf('./app.js?'));
    if (name === 'admin.html') assert.match(html, /href="#moods">心情管理/);
  }
});
