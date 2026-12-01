import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { validateFriendLinks, planFriendImports, createFriendPrSync, fetchApprovedFriendLinks } from '../friend-links.js';

const application = { id: 'new-blog', name: '新的小站', url: 'https://new.example/', description: '生活与学习', avatar: '', rss: 'https://new.example/atom.xml' };
const manual = { id: 'manual', name: '老朋友', url: 'https://old.example/', description: '保留手动记录', avatar: '/assets/uploads/local.webp', status: 'pending', createdAt: '2020-01-01T00:00:00Z' };

test('remote sync requests only the approved main file through GitHub API and rejects failed or oversized responses', async t => {
  let response = new Response(JSON.stringify([application]));
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).hostname, 'api.github.com');
    assert.equal(new URL(url).searchParams.get('ref'), 'main');
    assert.ok(new URL(url).pathname.endsWith('/contents/02_blog/source/friend-links.json'));
    assert.equal(options.headers.Accept, 'application/vnd.github.raw+json');
    return response;
  });
  assert.deepEqual(await fetchApprovedFriendLinks(), [application]);
  response = new Response('rate limited', { status: 403 });
  await assert.rejects(fetchApprovedFriendLinks(), /HTTP 403/);
  response = new Response('[]', { headers: { 'content-length': '2000000' } });
  await assert.rejects(fetchApprovedFriendLinks(), /1 MB/);
});

test('PR submissions reject unsafe URLs, hidden fields, duplicate IDs and normalized duplicate URLs', () => {
  assert.equal(validateFriendLinks([{ ...application, url: 'https://new.example#top' }])[0].url, 'https://new.example/');
  for (const entry of [
    { ...application, rss: 'javascript:alert(1)' }, { ...application, url: 'https://user:secret@example.com' },
    { ...application, avatar: '/local.png' }, { ...application, name: '' }, { ...application, description: 'x'.repeat(241) },
    { ...application, id: '__proto__' }, { ...application, status: 'published' },
  ]) assert.throws(() => validateFriendLinks([entry]));
  assert.throws(() => validateFriendLinks([application, { ...application, url: 'https://different.example/' }]));
  assert.throws(() => validateFriendLinks([application, { ...application, id: 'another', url: 'https://new.example#other' }]));
  assert.throws(() => validateFriendLinks({ friends: [application] }));
});

test('approved records import once without changing manual friends or unrelated content', () => {
  const db = { friends: [manual], posts: [{ title: '保留文章' }] }, original = structuredClone(db);
  const plan = planFriendImports(db, [application], '2026-12-01T00:00:00Z');
  assert.deepEqual(db, original);
  assert.equal(plan.added, 1); assert.equal(plan.friends[0].status, 'published');
  assert.deepEqual(plan.friends[1], manual);
  db.friends = plan.friends; db.friendPrImports = plan.imports;
  const again = planFriendImports(db, [application]);
  assert.equal(again.changed, false); assert.equal(again.added, 0);
  assert.deepEqual(db.posts, original.posts);
});

test('back-office edits, unpublishing and deletion survive repeated synchronization', () => {
  const plan = planFriendImports({ friends: [] }, [application]);
  const db = { friends: plan.friends, friendPrImports: plan.imports };
  db.friends[0].name = '后台修改'; db.friends[0].status = 'pending';
  assert.equal(planFriendImports(db, [application]).friends[0].name, '后台修改');
  const edited = planFriendImports(db, [{ ...application, name: 'PR 修改' }]);
  assert.equal(edited.updated, 1); assert.equal(edited.friends[0].status, 'pending');
  db.friends = []; db.friendPrImports = edited.imports;
  assert.equal(planFriendImports(db, [application]).friends.length, 0);
});

test('removing a PR record never removes an existing manual duplicate', () => {
  const plan = planFriendImports({ friends: [manual] }, [{ ...application, url: manual.url }]);
  assert.equal(plan.added, 0); assert.equal(plan.imports['new-blog'].managed, false);
  const removed = planFriendImports({ friends: plan.friends, friendPrImports: plan.imports }, []);
  assert.deepEqual(removed.friends, [manual]); assert.equal(removed.removed, 0);
  const imported = planFriendImports({ friends: [manual] }, [application]);
  const prRemoved = planFriendImports({ friends: imported.friends, friendPrImports: imported.imports }, []);
  assert.deepEqual(prRemoved.friends, [manual]); assert.equal(prRemoved.removed, 1);
  const readded = planFriendImports({ friends: prRemoved.friends, friendPrImports: prRemoved.imports }, [application]);
  assert.equal(readded.added, 1);
});

test('a conflicting update rejects the complete document without changing saved friends', () => {
  const initial = planFriendImports({ friends: [manual] }, [application]);
  const db = { friends: initial.friends, friendPrImports: initial.imports }, original = structuredClone(db);
  assert.throws(() => planFriendImports(db, [{ ...application, id: 'second', url: 'https://second.example' }, { ...application, url: manual.url }]));
  assert.deepEqual(db, original);
});

test('polling coalesces concurrent requests, preserves data on failure and recovers', async () => {
  const db = { friends: [manual] }; let release, loads = 0, saves = 0;
  const gate = new Promise(resolve => { release = resolve; });
  let document = [application];
  const sync = createFriendPrSync({ db, save: async () => { saves++; }, load: async () => { loads++; await gate; return document; } });
  const first = sync.sync(), second = sync.sync(); assert.equal(first, second);
  release(); await first; assert.equal(loads, 1); assert.equal(saves, 1);
  const snapshot = structuredClone(db); document = [{ ...application, status: 'published' }];
  await assert.rejects(sync.sync()); assert.deepEqual(db, snapshot); assert.ok(sync.status().error);
  document = [application]; await sync.sync(); assert.equal(sync.status().error, null); assert.equal(saves, 1);
});

test('a failed persistence attempt is retried without importing a duplicate', async () => {
  const db = { friends: [] }; let saves = 0;
  const sync = createFriendPrSync({ db, load: async () => [application], save: async () => { if (++saves === 1) throw new Error('disk busy'); } });
  await assert.rejects(sync.sync(), /disk busy/); await sync.sync();
  assert.equal(saves, 2); assert.equal(db.friends.length, 1); assert.equal(sync.status().error, null);
});

test('a synchronous source error does not prevent later retries', async () => {
  let fails = true;
  const sync = createFriendPrSync({ db: { friends: [] }, save: async () => {}, load: () => { if (fails) throw new Error('source offline'); return [application]; } });
  await assert.rejects(sync.sync(), /source offline/); fails = false;
  assert.equal((await sync.sync()).added, 1);
});

test('server PR synchronization requires admin, persists imported records and respects back-office deletion after restart', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'friend-pr-'));
  for (const name of ['server.js', 'friend-links.js']) await fs.copyFile(new URL(`../${name}`, import.meta.url), path.join(dir, name));
  await fs.writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
  await fs.writeFile(path.join(dir, 'friend-links.json'), JSON.stringify([application]));
  const socket = net.createServer(); await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port; await new Promise(resolve => socket.close(resolve));
  let child;
  const stop = async () => { if (child && child.exitCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; } };
  t.after(async () => { await stop(); await fs.rm(dir, { force: true, recursive: true }); });
  const start = async () => {
    child = spawn(process.execPath, ['server.js'], { cwd: dir, env: { ...process.env, PORT: String(port), BLOG_ADMIN_PASSWORD: 'friend-pr-test-password', BLOG_FRIEND_PR_SOURCE: 'local', BLOG_FRIEND_PR_SYNC: '0' }, stdio: 'ignore' });
    for (let n = 0; n < 100; n++) {
      try { if ((await fetch(`http://127.0.0.1:${port}/api/session`)).ok) return; } catch {}
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error('test server failed to start');
  };
  const call = async (route, method = 'GET', body, cookie) => {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  await start();
  assert.equal((await call('/api/friends/github-sync', 'POST')).status, 401);
  assert.equal((await call('/api/friends/github-status')).status, 401);
  let cookie = (await call('/api/login', 'POST', { password: 'friend-pr-test-password' })).cookie;
  const imported = await call('/api/friends/github-sync', 'POST', undefined, cookie);
  assert.equal(imported.status, 200, JSON.stringify(imported.data));
  assert.equal(imported.data.added, 1);
  assert.equal((await call('/api/friends')).data[0].status, 'published');
  assert.equal((await call('/api/posts')).data.length, 4);
  await fs.writeFile(path.join(dir, 'friend-links.json'), '{bad json');
  assert.equal((await call('/api/friends/github-sync', 'POST', undefined, cookie)).status, 502);
  assert.equal((await call('/api/friends')).data.length, 1);
  await fs.writeFile(path.join(dir, 'friend-links.json'), JSON.stringify([application]));
  await stop(); await start();
  cookie = (await call('/api/login', 'POST', { password: 'friend-pr-test-password' })).cookie;
  assert.equal((await call('/api/friends')).data.length, 1);
  assert.equal((await call('/api/friends/pr-new-blog', 'DELETE', undefined, cookie)).status, 200);
  await stop(); await start();
  cookie = (await call('/api/login', 'POST', { password: 'friend-pr-test-password' })).cookie;
  assert.equal((await call('/api/friends/github-sync', 'POST', undefined, cookie)).data.added, 0);
  assert.deepEqual((await call('/api/friends')).data, []);
});
