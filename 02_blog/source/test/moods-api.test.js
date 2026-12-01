import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

test('moods persist across a server restart and editing one date preserves the full history', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-moods-'));
  const socket = net.createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  await fs.copyFile(new URL('../server.js', import.meta.url), path.join(dir, 'server.js'));
  await fs.writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
  let child;
  const stop = async () => {
    if (!child || child.exitCode !== null) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  };
  t.after(async () => { await stop(); await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }); });
  const base = `http://127.0.0.1:${port}`;
  const start = async () => {
    child = spawn(process.execPath, ['server.js'], { cwd: dir, env: { ...process.env, PORT: String(port), BLOG_ADMIN_PASSWORD: 'mood-test-password', BLOG_SECURE_COOKIE: '0' }, stdio: 'ignore' });
    for (let attempt = 0; attempt < 100; attempt++) {
      try { if ((await fetch(`${base}/api/session`)).ok) return; } catch {}
      await delay(40);
    }
    throw new Error('Mood test server did not start');
  };
  const login = async () => {
    const response = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'mood-test-password' }) });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const write = (day, value, cookie = '') => fetch(`${base}/api/moods/${day}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(value) });
  await start();
  assert.equal((await write('2020-01-01', { mood: 'calm' })).status, 401);
  let cookie = await login();
  for (const day of ['2020-01-01', '2024-02-29', '2026-11-24', '2026-11-30']) assert.equal((await write(day, { mood: 'calm', note: `记住 ${day}` }, cookie)).status, 200);
  assert.equal((await write('2026-02-30', { mood: 'calm' }, cookie)).status, 400);
  assert.equal((await write('0000-01-01', { mood: 'calm' }, cookie)).status, 400);
  assert.equal((await write('2026-11-30', { mood: 'invalid' }, cookie)).status, 400);
  await stop();
  await start();
  let history = await (await fetch(`${base}/api/moods`)).json();
  assert.equal(history.length, 4);
  assert.equal(history[3].note, '记住 2020-01-01');
  cookie = await login();
  assert.equal((await write('2020-01-01', { mood: 'happy', note: '重新读到的旧日子' }, cookie)).status, 200);
  history = await (await fetch(`${base}/api/moods`)).json();
  assert.equal(history.length, 4);
  assert.equal(history.find(entry => entry.date === '2020-01-01').mood, 'happy');
  const disk = JSON.parse(await fs.readFile(path.join(dir, 'data/blog.json'), 'utf8'));
  assert.equal(disk.moods.length, 4);
  assert.equal(disk.moods.find(entry => entry.date === '2020-01-01').note, '重新读到的旧日子');
});
