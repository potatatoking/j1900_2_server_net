import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

async function setup() {
  const handlers = {};
  const context = vm.createContext({
    document: { addEventListener(name, callback) { handlers[name] = callback; } },
    state: { admin: false, activity: {
      github: { status: 'ok', username: 'example-user', updatedAt: '2026-10-19T00:00:00Z', totals: { public: 2, private: 3, total: 5 }, unattributed: { public: 0, private: 1 }, daily: [{ date: '2024-02-29', public: 2, private: 3, total: 5 }], repository: 'private-secret-name', token: 'private-secret-token' },
      luogu: { status: 'ok', uid: '123', updatedAt: '2026-10-19T00:00:00Z', totalSolved: 2, undatedCount: 1, daily: [{ date: '2024-02-29', count: 1 }], solved: [{ pid: 'P1001', title: '<script>alert(1)</script>', date: '2024-02-29', recordId: '1234' }, { pid: 'P1002', title: 'Unknown date', date: null }] }
    } }
  });
  vm.runInContext(await fs.readFile(new URL('../public/activity.js', import.meta.url), 'utf8'), context);
  return { context, run: code => vm.runInContext(code, context) };
}

test('GitHub renders separate public and private maps with leap days and no private repository details', async () => {
  const { run } = await setup();
  const html = run("activityViewState.github.year = '2024'; renderActivityPanel('github')");
  assert.match(html, /公开仓库提交/);
  assert.match(html, /私密仓库提交/);
  assert.doesNotMatch(html, /private-secret-name|private-secret-token/);
  assert.equal((html.match(/data-activity-day="2024-02-29"/g) || []).length, 2);
  assert.equal((html.match(/data-activity-day=/g) || []).length, 366 * 2);
  assert.match(html, /公开 0 次 · 私密 0 次 · 合计 0 次/);
});

test('dated solved problems show the chosen date while unknown dates remain outside the heatmap', async () => {
  const { run } = await setup();
  const html = run("Object.assign(activityViewState.luogu, {year:'2024',day:'2024-02-29'}); renderActivityPanel('luogu')");
  assert.match(html, /2024-02-29 · 1 道已记录题目/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /1 道题暂未取得通过日期/);
  assert.match(html, /https:\/\/www.luogu.com.cn\/record\/1234/);
  assert.match(html, /data-activity-day="2024-02-29"[^>]+1道已记录题目/);
});

test('LeetCode practice resets the selected date when the previous year is unavailable', async () => {
  const { run } = await setup();
  const day = run("activityToday().slice(0, 4) + '-01-01'");
  const previousYear = String(Number(day.slice(0, 4)) - 1);
  const html = run(`
    practiceSource = 'leetcode';
    Object.assign(activityViewState.leetcode, { year: '${previousYear}', day: '${previousYear}-03-01' });
    state.activity.leetcode = {
      status: 'ok', updatedAt: '2026-10-19T00:00:00Z', totalSolved: 5,
      daily: [{ date: '${day}', count: 1 }],
      solved: [{ pid: 'two-sum', title: '两数之和', date: '${day}' }]
    };
    renderActivityPractice()
  `);
  assert.match(html, /切换到洛谷/);
  assert.match(html, new RegExp(`${day} · 1 道已记录题目`));
  assert.match(html, /https:\/\/leetcode\.cn\/problems\/two-sum\//);
  assert.doesNotMatch(html, new RegExp(`${previousYear}-03-01`));
});

test('practice links to the official platform logins only for site administrators', async () => {
  const { run } = await setup();
  assert.doesNotMatch(run('renderActivityPractice()'), /practice-account-links/);
  const html = run('state.admin = true; renderActivityPractice()');
  assert.match(html, /href="https:\/\/leetcode\.cn\/accounts\/login\/"/);
  assert.match(html, /href="https:\/\/www\.luogu\.com\.cn\/auth\/login"/);
});

test('unconfigured sources and failed first reads do not invent empty statistics', async () => {
  const { run } = await setup();
  let html = run("state.activity.luogu = {status:'unconfigured'}; renderActivityPanel('luogu')");
  assert.match(html, /账号接入后展示/);
  assert.doesNotMatch(html, /data-activity-day|累计已解题/);
  html = run("state.activity.luogu = {status:'error',updatedAt:null}; renderActivityPanel('luogu')");
  assert.match(html, /暂时无法读取/);
  assert.doesNotMatch(html, /data-activity-day|累计已解题/);
});

test('administrators see safe recovery guidance while visitors keep the cached-record message', async () => {
  const { run } = await setup();
  run("Object.assign(state.activity.github, {status:'error',errorCode:'credentials_invalid'})");
  assert.doesNotMatch(run("renderActivityPanel('github')"), /凭据/);
  run('state.admin = true');
  assert.match(run("renderActivityPanel('github')"), /请更新只读凭据后重新同步/);
  run("state.activity.github.updatedAt = null");
  assert.match(run("renderActivityPanel('github')"), /请更新只读凭据后重新同步/);
  assert.match(run("renderActivityPanel('github')"), /data-activity-sync/);
  assert.doesNotMatch(run("renderActivityPanel('github')"), /累计提交/);
  run("state.activity.github.status = 'unconfigured'");
  assert.match(run("renderActivityPanel('github')"), /data-activity-sync/);
  run("state.admin = false");
  assert.doesNotMatch(run("renderActivityPanel('github')"), /data-activity-sync/);
  run("state.activity.github.status = 'error'; state.admin = true");
  run("state.activity.github.errorCode = '<script>secret</script>'");
  assert.doesNotMatch(run("renderActivityPanel('github')"), /<script>|secret/);
});
