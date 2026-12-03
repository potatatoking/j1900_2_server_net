import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { activityDay, blankActivity, collectGithub, collectLeetcode, collectLuogu, normalizeLuoguRecords, createActivityStore, sanitizeActivity } from '../activity.js';

test('LeetCode keeps earlier synced passes, filters failed submissions and uses the profile total', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-leetcode-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const settings = path.join(dir, 'activity-settings.json');
  await fs.writeFile(settings, JSON.stringify({ leetcode: { enabled: true, username: 'example-user' } }));
  const submission = (titleSlug, date, status = 'A_10') => ({ status, submitTime: Date.parse(date) / 1000, question: { titleSlug, title: titleSlug, translatedTitle: '中文题名' } });
  let recentSubmitted = [
    submission('two-sum', '2024-02-29T16:00:00Z'),
    submission('two-sum', '2024-02-29T15:59:00Z'),
    submission('failed-problem', '2024-02-29T15:59:00Z', 'A_20')
  ];
  let fail = false;
  const store = await createActivityStore({ dataDir: dir, intervalMs: 0,
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://leetcode.cn/graphql/');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Cookie, undefined);
      assert.equal(JSON.parse(options.body).variables.userSlug, 'example-user');
      return fail ? new Response('', { status: 403 }) : Response.json({ data: {
        recentSubmitted, userProfileUserQuestionProgress: { numAcceptedQuestions: [{ count: 5 }, { count: 4 }] }
      } });
    }
  });
  t.after(() => store.close());
  await store.sync();
  assert.deepEqual(store.snapshot().leetcode.solved, [{ pid: 'two-sum', title: '中文题名', date: '2024-02-29' }]);
  assert.equal(store.snapshot().leetcode.totalSolved, 9);
  recentSubmitted = [submission('climbing-stairs', '2024-03-01T06:00:00Z')];
  await store.sync();
  assert.deepEqual(store.snapshot().leetcode.daily, [{ date: '2024-02-29', count: 1 }, { date: '2024-03-01', count: 1 }]);
  fail = true;
  await store.sync();
  assert.equal(store.snapshot().leetcode.solved.length, 2);
  assert.equal(store.snapshot().leetcode.errorCode, undefined);
  assert.equal(store.settingsStatus().leetcode.errorCode, 'permission_denied');
  await fs.writeFile(settings, JSON.stringify({ leetcode: { enabled: true, username: 'bad user!' } }));
  await assert.rejects(store.sync(), { code: 'configuration_invalid' });
  assert.equal(store.snapshot().leetcode.solved.length, 0);
  assert.equal(store.settingsStatus().leetcode.errorCode, 'configuration_invalid');
  assert.ok(store.settingsStatus().leetcode.lastAttemptAt);
  await fs.writeFile(settings, JSON.stringify({ leetcode: { enabled: true, username: 'different-user' } }));
  await store.validateSettings();
  assert.equal(store.snapshot().leetcode.status, 'unconfigured');
  assert.equal(store.snapshot().leetcode.solved.length, 0);
});

test('LeetCode rejects partial upstream responses instead of recording zero activity', async () => {
  await assert.rejects(collectLeetcode({
    username: 'example-user',
    fetchImpl: async () => Response.json({ data: { recentSubmitted: [] }, errors: [{ message: 'profile unavailable' }] })
  }), /力扣记录暂不可读取/);
});

test('LeetCode keeps its last published snapshot when settings cannot be read at startup', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-leetcode-startup-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const settings = path.join(dir, 'activity-settings.json');
  await fs.writeFile(settings, '{broken');
  await fs.writeFile(path.join(dir, 'activity-public.json'), JSON.stringify({ leetcode: {
    status: 'ok', username: 'example-user', updatedAt: '2026-10-19T00:00:00Z', totalSolved: 5,
    solved: [{ pid: 'two-sum', title: '两数之和', date: '2026-10-19' }]
  } }));
  const store = await createActivityStore({ dataDir: dir, intervalMs: 0 });
  t.after(() => store.close());
  assert.equal(store.snapshot().leetcode.status, 'error');
  assert.equal(store.snapshot().leetcode.solved.length, 1);
  assert.equal(store.settingsStatus().leetcode.errorCode, 'configuration_invalid');
  await fs.writeFile(settings, JSON.stringify({ leetcode: { enabled: true, username: 'different-user' } }));
  await store.validateSettings();
  assert.equal(store.snapshot().leetcode.status, 'unconfigured');
  assert.equal(store.snapshot().leetcode.solved.length, 0);
});

test('GitHub counts all branches once per repository, separates visibility and publishes no private metadata', async () => {
  const sha = n => String(n).padStart(40, 'a');
  const own = (n, timestamp = '2026-10-18T17:00:00Z') => ({ sha: sha(n), author: { login: 'example-user' }, commit: { author: { date: timestamp }, message: 'do not publish this private message' } });
  const repository = (id, name, isPrivate) => ({ id, name, private: isPrivate, owner: { login: 'example-user' } });
  const seenHeaders = [];
  const fetchImpl = async (url, options) => {
    seenHeaders.push(options.headers);
    const u = new URL(url), p = u.pathname;
    let body;
    if (p === '/user') body = { login: 'example-user' };
    else if (p === '/user/repos') body = [repository(1, 'public-repo', false), repository(2, 'private-secret-name', true)];
    else if (p.endsWith('/branches')) body = [{ name: 'main' }, { name: 'feature' }];
    else if (p.includes('/public-repo/commits')) body = u.searchParams.get('sha') === 'main' ? [own(1)] : [own(1), own(2, '2026-10-18T01:00:00Z')];
    else body = [own(3), { ...own(4), author: { login: 'other-person' } }, { ...own(5), author: null }];
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const result = await collectGithub({ username: 'example-user', token: 'secret-token', fetchImpl, now: new Date('2026-10-19T00:00:00Z') });
  assert.deepEqual(result.totals, { public: 2, private: 1, total: 3 });
  assert.deepEqual(result.unattributed, { public: 0, private: 1 });
  assert.deepEqual(result.daily, [{ date: '2026-10-18', public: 1, private: 0, total: 1 }, { date: '2026-10-19', public: 1, private: 1, total: 2 }]);
  assert.doesNotMatch(JSON.stringify(result), /secret-token|private-secret-name|public-repo|private message|other-person/);
  assert.ok(seenHeaders.every(headers => headers.Authorization === 'Bearer secret-token'));
});

test('GitHub rejects mismatched credentials and does not silently turn upstream errors into zero totals', async () => {
  await assert.rejects(collectGithub({ username: 'example-user' }), /只读凭据/);
  await assert.rejects(collectGithub({ username: 'example-user', token: 'secret', fetchImpl: async () => new Response('{"login":"different"}') }), /不匹配/);
  await assert.rejects(collectGithub({ username: 'example-user', token: 'secret', fetchImpl: async () => new Response('private-secret-name', { status: 403 }) }), error => /权限不足/.test(error.message) && !error.message.includes('private-secret'));
});

test('Luogu accepted records deduplicate problems by earliest readable day and preserve unknown dates', () => {
  const data = normalizeLuoguRecords([
    { id: 10, user: { uid: 123 }, status: 12, problem: { pid: 'P1001', title: 'A+B' }, submitTime: 1792429200 },
    { id: 11, user: { uid: 123 }, status: 12, problem: { pid: 'P1001', title: 'A+B' }, submitTime: '2026-10-18T01:00:00Z' },
    { id: 12, user: { uid: 123 }, status: 1, problem: { pid: 'P1002' }, submitTime: '2026-10-18T01:00:00Z' },
    { id: 13, user: { uid: 999 }, status: 12, problem: { pid: 'P1003' }, submitTime: '2026-10-18T01:00:00Z' }
  ], { uid: 123, passedProblems: ['P1001', 'P1004'] });
  assert.equal(data.totalSolved, 2);
  assert.equal(data.undatedCount, 1);
  assert.deepEqual(data.daily, [{ date: '2026-10-18', count: 1 }]);
  assert.equal(data.solved.find(item => item.pid === 'P1004').date, null);
  assert.equal(data.solved.find(item => item.pid === 'P1001').recordId, '11');
  assert.equal(activityDay('2026-10-18T17:00:00Z'), '2026-10-19');
});

test('Luogu collector reads all accepted pages and never requests submission source code', async () => {
  const urls = [];
  const result = await collectLuogu({ uid: 123, pause: async () => {}, fetchImpl: async url => {
    urls.push(url);
    if (url.includes('/user/')) return new Response(JSON.stringify({ currentData: { passedProblems: ['P1001','P1002','P1003'] } }));
    const page = new URL(url).searchParams.get('page');
    return new Response(JSON.stringify({ currentData: { records: { count: 2, result: page === '1' ? [{ id: 1, status: 12, problem: { pid: 'P1001', title: 'A+B' }, submitTime: '2026-10-18T00:00:00Z' }] : [{ id: 2, status: 12, problem: { pid: 'P1002', title: 'Another problem' }, submitTime: '2026-10-19T00:00:00Z' }] } } }));
  } });
  assert.equal(result.totalSolved, 3);
  assert.equal(result.undatedCount, 1);
  assert.equal(result.completeHistory, false);
  assert.equal(urls.length, 3);
  assert.ok(urls.every(url => url.includes('/record/list?') || url.includes('/user/')));
});

test('public serialization whitelists aggregate fields and drops credentials, repository names and messages', () => {
  const input = blankActivity();
  Object.assign(input.github, { token: 'secret-token', repository: 'private-secret-repository', message: 'private-message', username: 'example-user', daily: [{ date: '2026-10-18', public: 2, private: 3 }], status: 'ok' });
  input.luogu.cookie = 'secret-cookie';
  const safe = sanitizeActivity(input), serialized = JSON.stringify(safe);
  assert.doesNotMatch(serialized, /secret|private-message|token|cookie|repository/);
  assert.deepEqual(safe.github.totals, { public: 2, private: 3, total: 5 });
});

test('current Luogu content-only schema and HTML context preserve actual problem names and dates', async () => {
  const result = await collectLuogu({ uid: 1234567, fetchImpl: async (url, options) => {
    assert.equal(options.headers['x-lentille-request'], 'content-only');
    const data = url.includes('/user/') ? { passed: [{ pid: 'P1914', name: '小书童——凯撒密码' }] } : { records: { count: 1, result: [{ id: 304123876, status: 12, user: { uid: 1234567 }, problem: { pid: 'P1914', name: '小书童——凯撒密码' }, submitTime: 1792382019 }] } };
    return new Response(`<html><script id="lentille-context" type="application/json">${JSON.stringify({ template: 'record.list', data })}</script></html>`);
  } });
  assert.equal(result.solved[0].title, '小书童——凯撒密码');
  assert.equal(result.solved[0].date, '2026-10-19');
  assert.equal(result.undatedCount, 0);
  assert.equal(result.completeHistory, true);
});

test('concurrent activity refreshes coalesce and a failed upstream preserves the last complete counts', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-activity-store-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const initial = blankActivity();
  Object.assign(initial.github, { status: 'ok', username: 'example-user', updatedAt: '2026-10-18T00:00:00Z', daily: [{ date: '2026-10-18', public: 0, private: 8, total: 8 }] });
  await fs.writeFile(path.join(dir, 'activity-public.json'), JSON.stringify(initial));
  await fs.writeFile(path.join(dir, 'activity-settings.json'), JSON.stringify({ github: { enabled: true, username: 'example-user', includePrivate: true, token: 'test-secret-token' } }));
  let calls = 0, rejectRequest;
  const store = await createActivityStore({ dataDir: dir, intervalMs: 0, collectGithubImpl: async () => { calls++; await new Promise((resolve, reject) => { rejectRequest = reject; }); } });
  t.after(() => store.close());
  const first = store.sync(), second = store.sync();
  assert.equal(first, second);
  for (let attempt = 0; !rejectRequest && attempt < 100; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(rejectRequest, 'collector starts within one second');
  assert.equal(calls, 1);
  assert.equal(store.snapshot().syncing, true);
  rejectRequest(new Error('upstream denied test-secret-token'));
  await first;
  const result = store.snapshot();
  assert.equal(result.github.status, 'error');
  assert.equal(result.github.totals.private, 8);
  assert.equal(result.github.updatedAt, '2026-10-18T00:00:00Z');
  assert.equal(result.syncing, false);
  assert.doesNotMatch(JSON.stringify(result), /secret-token|upstream denied/);
  assert.equal(store.settingsStatus().github.tokenConfigured, true);
  assert.doesNotMatch(JSON.stringify(store.settingsStatus()), /test-secret-token/);
  const saved = JSON.parse(await fs.readFile(path.join(dir, 'activity-public.json'), 'utf8'));
  assert.equal(saved.github.totals.private, 8);
  if (process.platform !== 'win32') assert.equal((await fs.stat(path.join(dir, 'activity-public.json'))).mode & 0o777, 0o600);
});

test('updated credentials are read on the next sync, and recovery clears the safe error code', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-activity-rotation-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const settingsFile = path.join(dir, 'activity-settings.json');
  const save = token => fs.writeFile(settingsFile, JSON.stringify({ github: { enabled: true, username: 'example-user', token } }));
  await save('old-private-token');
  const tokens = [];
  const store = await createActivityStore({ dataDir: dir, intervalMs: 0, collectGithubImpl: async options => {
    tokens.push(options.token);
    assert.equal(options.includePrivate, true);
    if (options.token.startsWith('old')) throw Object.assign(new Error('secret upstream metadata'), { status: 401 });
    return { ...blankActivity().github, status: 'ok', username: options.username, updatedAt: new Date().toISOString(), daily: [{ date: '2026-11-27', public: 2, private: 3 }] };
  } });
  t.after(() => store.close());
  await store.sync();
  assert.equal(store.settingsStatus().github.errorCode, 'credentials_invalid');
  assert.ok(store.settingsStatus().github.lastAttemptAt);
  assert.equal(store.snapshot().github.errorCode, undefined);
  assert.equal(store.snapshot().github.lastAttemptAt, undefined);
  await save('new-private-token');
  await store.sync();
  assert.deepEqual(tokens, ['old-private-token', 'new-private-token']);
  assert.equal(store.snapshot().github.status, 'ok');
  assert.equal(store.settingsStatus().github.errorCode, null);
  assert.equal(store.snapshot().github.totals.private, 3);
  assert.doesNotMatch(JSON.stringify(store.snapshot()), /private-token|secret upstream/);
  await fs.writeFile(settingsFile, '{broken');
  await assert.rejects(store.sync(), /配置无效/);
  assert.equal(store.snapshot().syncing, false);
  assert.equal(store.snapshot().github.totals.private, 3);
  assert.equal(store.settingsStatus().github.errorCode, 'configuration_invalid');
});

test('GitHub accepts an explicitly empty repository but rejects other conflicts without publishing zero counts', async () => {
  const collect = (status, message, failedPath = '/commits') => collectGithub({ username: 'example-user', includePrivate: false, fetchImpl: async url => {
    const pathname = new URL(url).pathname;
    if (pathname.endsWith(failedPath)) return new Response(JSON.stringify({ message }), { status });
    if (pathname.endsWith('/repos')) return new Response(JSON.stringify([{ id: 1, name: 'repo', owner: { login: 'example-user' } }]));
    return new Response(JSON.stringify([{ name: 'main' }]));
  } });
  assert.equal((await collect(409, 'Git Repository is empty.')).totals.total, 0);
  assert.equal((await collect(409, 'Git Repository is empty.', '/branches')).totals.total, 0);
  await assert.rejects(collect(409, 'Some other conflict'), /409/);
  await assert.rejects(collect(409, 'Git Repository is empty.', '/repos'), /409/);
});

test('one failed provider preserves its last snapshot while the other provider still updates', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-activity-isolation-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const initial = blankActivity();
  Object.assign(initial.github, { status: 'ok', updatedAt: '2026-11-18T00:00:00Z', daily: [{ date: '2026-11-18', public: 5, private: 8 }] });
  await fs.writeFile(path.join(dir, 'activity-public.json'), JSON.stringify(initial));
  await fs.writeFile(path.join(dir, 'activity-settings.json'), JSON.stringify({ github: { enabled: true, username: 'example-user', token: 'secret' }, luogu: { enabled: true, uid: '123' } }));
  const store = await createActivityStore({ dataDir: dir, intervalMs: 0,
    collectGithubImpl: async () => { throw Object.assign(new Error('secret detail'), { status: 401 }); },
    collectLuoguImpl: async () => normalizeLuoguRecords([], { uid: '123', passedProblems: ['P1001'] }) });
  t.after(() => store.close());
  await store.sync();
  assert.equal(store.snapshot().github.totals.total, 13);
  assert.equal(store.snapshot().github.updatedAt, initial.github.updatedAt);
  assert.equal(store.settingsStatus().github.errorCode, 'credentials_invalid');
  assert.equal(store.snapshot().luogu.status, 'ok');
  assert.equal(store.snapshot().luogu.totalSolved, 1);
  assert.doesNotMatch(JSON.stringify(store.snapshot()), /secret/);
});

test('GitHub diagnostic codes distinguish permissions, rate limits and upstream failures', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-activity-errors-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, 'activity-settings.json'), JSON.stringify({ github: { enabled: true, username: 'example-user', token: 'secret' } }));
  const cases = [
    [403, {}, 'permission_denied'], [403, { 'x-ratelimit-remaining': '0' }, 'rate_limited'],
    [403, { 'retry-after': '60' }, 'rate_limited'], [429, {}, 'rate_limited'], [503, {}, 'upstream_unavailable'],
    [new DOMException('secret details', 'TimeoutError'), {}, 'upstream_unavailable']
  ];
  for (const [status, headers, code] of cases) {
    const store = await createActivityStore({ dataDir: dir, intervalMs: 0, fetchImpl: async () => {
      if (status instanceof Error) throw status;
      return new Response('secret upstream response', { status, headers });
    } });
    await store.sync();
    assert.equal(store.settingsStatus().github.errorCode, code);
    assert.equal(store.snapshot({ diagnostics: true }).github.errorCode, code);
    assert.doesNotMatch(JSON.stringify(store.snapshot()), /errorCode|lastAttemptAt|secret/);
    store.close();
  }
});

test('configuration validation rejects invalid structures and an automatic sync sees newly enabled settings', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-activity-settings-'));
  let store;
  t.after(async () => {
    if (store) {
      store.close();
      await store.sync(); // Finish the cache write before removing its directory.
    }
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  const settingsFile = path.join(dir, 'activity-settings.json');
  store = await createActivityStore({ dataDir: dir, intervalMs: 20, collectGithubImpl: async () => ({ ...blankActivity().github, status: 'ok', updatedAt: new Date().toISOString() }) });
  await assert.rejects(store.validateSettings(), /请先/);
  for (const invalid of [[], 'invalid', { github: [] }]) {
    await fs.writeFile(settingsFile, JSON.stringify(invalid));
    await assert.rejects(store.validateSettings(), /配置无效/);
  }
  await fs.writeFile(settingsFile, JSON.stringify({ github: { enabled: true, username: 'example-user', token: 'new-token' } }));
  for (let attempt = 0; !store.snapshot().github.updatedAt && attempt < 100; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(store.snapshot().github.status, 'ok');
  assert.ok(store.settingsStatus().github.lastAttemptAt);
});

test('invalid activity files at startup preserve the blog and recover after repair', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-activity-startup-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const settingsFile = path.join(dir, 'activity-settings.json');
  await fs.writeFile(settingsFile, '{broken');
  await fs.writeFile(path.join(dir, 'activity-public.json'), '{broken');
  const store = await createActivityStore({ dataDir: dir, intervalMs: 0, collectGithubImpl: async () => ({ ...blankActivity().github, status: 'ok', updatedAt: new Date().toISOString() }) });
  t.after(() => store.close());
  assert.equal(store.settingsStatus().github.errorCode, 'configuration_invalid');
  await fs.writeFile(settingsFile, JSON.stringify({ github: { enabled: true, username: 'example-user', token: 'new-token' } }));
  await store.sync();
  assert.equal(store.snapshot().github.status, 'ok');
  assert.equal(store.settingsStatus().github.errorCode, null);
});

test('disabling the last provider keeps its complete snapshot and skips cache writes', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-activity-disabled-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const settingsFile = path.join(dir, 'activity-settings.json'), cache = path.join(dir, 'activity-public.json');
  await fs.writeFile(settingsFile, JSON.stringify({ github: { enabled: true, username: 'example-user', token: 'token' } }));
  let calls = 0;
  const store = await createActivityStore({ dataDir: dir, intervalMs: 0, collectGithubImpl: async () => { calls++; return { ...blankActivity().github, status: 'ok', updatedAt: new Date().toISOString(), daily: [{ date: '2026-11-27', public: 3, private: 2 }] }; } });
  t.after(() => store.close());
  await store.sync();
  const saved = await fs.readFile(cache, 'utf8');
  await fs.writeFile(settingsFile, JSON.stringify({ github: { enabled: false } }));
  await store.sync();
  await fs.unlink(settingsFile);
  await store.sync();
  assert.equal(calls, 1);
  assert.equal(store.snapshot().github.status, 'ok');
  assert.equal(store.snapshot().github.totals.total, 5);
  assert.equal(store.snapshot().githubAutoSync, false);
  assert.equal(await fs.readFile(cache, 'utf8'), saved);
});
