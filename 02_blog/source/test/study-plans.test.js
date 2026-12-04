import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('study plans enforce admin auth, validate stage ownership, persist across restart and delete without orphans', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-study-plans-'));
  await fs.copyFile(new URL('../server.js', import.meta.url), path.join(dir, 'server.js'));
  await fs.writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
  await fs.mkdir(path.join(dir, 'public'));
  await fs.mkdir(path.join(dir, 'data'), { recursive: true });
  // Seed legacy data/blog.json lacking studyPlans and planId fields to verify backward compatibility.
  await fs.writeFile(path.join(dir, 'data/blog.json'), JSON.stringify({
    profile: { name: '土豆', handle: 'sakura', intro: 'hi', bio: '', location: '', interests: '' },
    posts: [{ id: 'legacy-study', type: 'study', title: '老随手笔记', content: '兼容旧数据结构', tag: '笔记', createdAt: '2026-10-01T00:00:00Z' }],
    topics: []
  }, null, 2));

  const socket = net.createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  let child;
  const stop = async () => { if (child?.exitCode === null) { const exit = once(child, 'exit'); child.kill(); await exit; } };
  t.after(async () => { await stop(); await fs.rm(dir, { recursive: true, force: true }); });
  const start = async () => {
    child = spawn(process.execPath, ['server.js'], { cwd: dir, env: { ...process.env, PORT: String(port), BLOG_ADMIN_PASSWORD: 'plans-test-password' }, stdio: 'ignore' });
    for (let i = 0; i < 80; i++) { try { if ((await fetch(`${base}/api/session`)).ok) return; } catch {} await new Promise(r => setTimeout(r, 30)); }
    throw new Error('server did not start');
  };
  const call = async (route, method = 'GET', body, cookie = '') => {
    const res = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
  };

  await start();
  assert.deepEqual((await call('/api/study-plans')).data, []);
  const legacyPost = (await call('/api/posts')).data.find(p => p.id === 'legacy-study');
  assert.equal(legacyPost.planId, undefined);

  // Visitors cannot create, edit, or delete study plans.
  assert.equal((await call('/api/study-plans', 'POST', { title: '未授权阶段', goal: 'x', status: 'active', order: 1 })).status, 401);
  assert.equal((await call('/api/study-plans/any', 'PUT', { title: '未授权', status: 'active', order: 1 })).status, 401);
  assert.equal((await call('/api/study-plans/any', 'DELETE')).status, 401);

  const cookie = (await call('/api/login', 'POST', { password: 'plans-test-password' })).cookie;
  for (const invalid of [{ title: '' }, { title: 'x', status: 'bad' }, { title: 'x', order: 0 }, { title: 'x', order: 1.5 }]) {
    assert.equal((await call('/api/study-plans', 'POST', invalid, cookie)).status, 400);
  }

  const planA = await call('/api/study-plans', 'POST', { title: '阶段一：底层基础', goal: '掌握网络与存储', status: 'active', order: 2 }, cookie);
  const planB = await call('/api/study-plans', 'POST', { title: '阶段二：工程进阶', goal: '完成集成测试', status: 'planned', order: 1 }, cookie);
  assert.equal(planA.status, 201);
  assert.equal(planB.status, 201);
  assert.deepEqual((await call('/api/study-plans')).data.map(p => p.id), [planB.data.id, planA.data.id]);

  // Validation rejects non-existent planId or binding planId to work/life/casual learning scope.
  assert.equal((await call('/api/posts', 'POST', { type: 'study', section: 'learning', planId: 'missing-plan', title: 't', content: 'c' }, cookie)).status, 400);
  assert.equal((await call('/api/posts', 'POST', { type: 'study', section: 'work', planId: planA.data.id, title: 't', content: 'c' }, cookie)).status, 400);
  assert.equal((await call('/api/posts', 'POST', { type: 'life', planId: planA.data.id, title: 't', content: 'c' }, cookie)).status, 400);
  assert.equal((await call(`/api/drafts/wrong-scope?scope=learning`, 'PUT', { type: 'study', section: 'learning', planId: planA.data.id, title: 'd', content: 'c' }, cookie)).status, 400);

  // Draft save + isolation between stages + publish + edit draft preserves planId.
  const draftA = await call(`/api/drafts/draft-a?scope=study-plan&planId=${planA.data.id}`, 'PUT', {
    type: 'study', section: 'learning', planId: planA.data.id, title: '第一篇阶段笔记', content: '阶段 A 正文', date: '2026-12-03'
  }, cookie);
  assert.equal(draftA.status, 200);
  assert.equal(draftA.body ? draftA.body.planId : draftA.data.planId, planA.data.id);

  const draftsForA = await call(`/api/drafts?scope=study-plan&planId=${planA.data.id}`, 'GET', undefined, cookie);
  const draftsForB = await call(`/api/drafts?scope=study-plan&planId=${planB.data.id}`, 'GET', undefined, cookie);
  assert.deepEqual(draftsForA.data.map(d => d.id), ['draft-a']);
  assert.deepEqual(draftsForB.data, []);
  assert.equal((await call(`/api/drafts/draft-a?scope=study-plan&planId=${planB.data.id}`, 'PUT', {
    type: 'study', section: 'learning', planId: planB.data.id, title: '越界', content: 'x', revision: 1
  }, cookie)).status, 404);

  const publishedA = await call(`/api/drafts/draft-a/publish?scope=study-plan&planId=${planA.data.id}`, 'POST', { revision: 1 }, cookie);
  assert.equal(publishedA.status, 200);
  assert.equal(publishedA.data.planId, planA.data.id);
  assert.equal(publishedA.data.section, 'learning');

  // Create another edit draft and another unpublished draft inside planA, plus a casual note in learning.
  await call(`/api/drafts/draft-a-keep?scope=study-plan&planId=${planA.data.id}`, 'PUT', {
    type: 'study', section: 'learning', planId: planA.data.id, title: '未发布草稿', content: '应保留阶段并在删阶段时清理'
  }, cookie);
  const editDraft = await call(`/api/drafts/draft-edit?scope=study-plan&planId=${planA.data.id}`, 'PUT', {
    type: 'study', section: 'learning', planId: planA.data.id, postId: publishedA.data.id, title: '第一篇阶段笔记（修订）', content: '补充内容', date: '2026-12-03'
  }, cookie);
  assert.equal(editDraft.data.planId, planA.data.id);

  // Persist across full server restart.
  await stop(); await start();
  assert.equal((await call('/api/study-plans')).data.length, 2);
  assert.equal((await call('/api/posts')).data.find(p => p.id === publishedA.data.id).planId, planA.data.id);
  const freshCookie = (await call('/api/login', 'POST', { password: 'plans-test-password' })).cookie;
  const resumed = await call(`/api/drafts?scope=study-plan&planId=${planA.data.id}`, 'GET', undefined, freshCookie);
  assert.equal(resumed.data.length, 2);
  assert.equal(resumed.data.every(d => d.planId === planA.data.id), true);

  // Edit stage details and publish edit draft.
  const editedPlan = await call(`/api/study-plans/${planA.data.id}`, 'PUT', { title: '阶段一：已完成', goal: '达成目标', status: 'completed', order: 1 }, freshCookie);
  assert.equal(editedPlan.status, 200);
  assert.equal(editedPlan.data.status, 'completed');
  const editedPost = await call(`/api/drafts/draft-edit/publish?scope=study-plan&planId=${planA.data.id}`, 'POST', { revision: 1 }, freshCookie);
  assert.equal(editedPost.status, 200);
  assert.equal(editedPost.data.planId, planA.data.id);
  assert.equal(editedPost.data.title, '第一篇阶段笔记（修订）');

  // Deleting planA removes its child posts AND remaining child drafts cleanly with zero orphans.
  const removed = await call(`/api/study-plans/${planA.data.id}`, 'DELETE', undefined, freshCookie);
  assert.equal(removed.status, 200);
  assert.equal(removed.data.deletedPosts, 1);
  assert.equal(removed.data.deletedDrafts, 1);
  assert.equal((await call('/api/posts')).data.some(p => p.planId === planA.data.id), false);
  assert.equal((await call('/api/posts')).data.some(p => p.id === 'legacy-study'), true);
  assert.equal((await call('/api/drafts?scope=study-plan', 'GET', undefined, freshCookie)).data.length, 0);
  assert.deepEqual((await call('/api/study-plans')).data.map(p => p.id), [planB.data.id]);

  // Concurrent delete + post/edit races fail safely without creating orphans or partial writes.
  const planRace = await call('/api/study-plans', 'POST', { title: '并发竞态阶段', goal: '竞态检测', status: 'active', order: 3 }, freshCookie);
  const [delRes, editRes, postRes] = await Promise.all([
    call(`/api/study-plans/${planRace.data.id}`, 'DELETE', undefined, freshCookie),
    call(`/api/study-plans/${planRace.data.id}`, 'PUT', { title: '晚到的修改', status: 'completed', order: 4 }, freshCookie),
    call('/api/posts', 'POST', { type: 'study', section: 'learning', planId: planRace.data.id, title: '竞态更新', content: 'body' }, freshCookie)
  ]);
  assert.equal(delRes.status, 200);
  assert.ok([200, 404].includes(editRes.status));
  assert.ok([201, 400].includes(postRes.status));
  const plansAfterRace = (await call('/api/study-plans')).data.map(p => p.id);
  const postsAfterRace = (await call('/api/posts')).data;
  assert.equal(plansAfterRace.includes(planRace.data.id), false);
  assert.equal(postsAfterRace.some(p => p.planId === planRace.data.id), false);
});
