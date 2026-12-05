import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const project = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('post images upload, validate, persist and can be removed', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pink-diary-test-'));
  const port = await freePort();
  await fs.copyFile(path.join(project, 'server.js'), path.join(dir, 'server.js'));
  await fs.writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
  await fs.mkdir(path.join(dir, 'public'));
  for (const file of ['index.html', 'admin.html', 'app.js']) await fs.copyFile(path.join(project, 'public', file), path.join(dir, 'public', file));
  const child = spawn(process.execPath, ['server.js'], { cwd: dir, env: { ...process.env, PORT: String(port), BLOG_ADMIN_PASSWORD: 'test-only-password' }, stdio: 'ignore' });
  t.after(async () => {
    child.kill();
    await new Promise(resolve => child.once('exit', resolve));
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try { await fetch(`${base}/api/session`); break; }
    catch { await new Promise(resolve => setTimeout(resolve, 50)); }
  }
  const call = async (route, method = 'GET', data, cookie) => {
    const response = await fetch(`${base}${route}`, { method, headers: { ...(data ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: data ? JSON.stringify(data) : undefined });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie') };
  };

  await t.test('script compression negotiates the format and refreshes after a file change', async () => {
    const script = path.join(dir, 'public', 'app.js');
    const original = await fs.readFile(script, 'utf8');
    const fetchScript = encoding => fetch(base + '/app.js', { headers: { 'Accept-Encoding': encoding } });
    const zipped = await fetchScript('gzip');
    assert.equal(zipped.headers.get('content-encoding'), 'gzip');
    assert.equal(zipped.headers.get('vary'), 'Accept-Encoding');
    assert.ok(Number(zipped.headers.get('content-length')) < Buffer.byteLength(original));
    assert.equal(await zipped.text(), original);
    const plain = await fetchScript('*;q=1, gzip;q=0');
    assert.equal(plain.headers.get('content-encoding'), null);
    assert.equal(await plain.text(), original);
    const cached = await fetch(base + '/app.js', { headers: { 'If-None-Match': zipped.headers.get('etag'), 'Accept-Encoding': 'gzip' } });
    assert.equal(cached.status, 304);
    assert.equal(cached.headers.get('vary'), 'Accept-Encoding');
    const updated = original + '\n// new revision';
    await fs.writeFile(script, updated);
    const fresh = await fetchScript('gzip');
    assert.notEqual(fresh.headers.get('etag'), zipped.headers.get('etag'));
    assert.equal(await fresh.text(), updated);
  });

  const login = await call('/api/login', 'POST', { password: 'test-only-password' });
  const cookie = login.cookie.split(';')[0];
  const samplePost = { type: 'life', title: '图片动态', content: '正文' };
  const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lQAAAABJRU5ErkJggg==';
  assert.equal((await call('/api/images', 'POST', { image: `data:image/png;base64,${tinyPng}` })).status, 401);
  assert.equal((await call('/api/images', 'POST', { image: 'data:image/png;base64,YWJj' }, cookie)).status, 400);
  const uploaded = await call('/api/images', 'POST', { image: `data:image/png;base64,${tinyPng}` }, cookie);
  assert.equal(uploaded.status, 201);
  const imageResponse = await fetch(`${base}${uploaded.data.url}`);
  assert.equal(imageResponse.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), Buffer.from(tinyPng, 'base64'));
  const previewBytes = Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA=', 'base64');
  const withPreview = await call('/api/writing/images', 'POST', {image:`data:image/png;base64,${tinyPng}`, imagePreview:'data:image/webp;base64,'+previewBytes.toString('base64')}, cookie);
  assert.equal(withPreview.status, 201);
  const previewResponse = await fetch(`${base}${withPreview.data.url}?preview=1`);
  assert.equal(previewResponse.headers.get('content-type'), 'image/webp');
  assert.deepEqual(Buffer.from(await previewResponse.arrayBuffer()), previewBytes);
  const originalResponse = await fetch(base + withPreview.data.url);
  assert.deepEqual(Buffer.from(await originalResponse.arrayBuffer()), Buffer.from(tinyPng,'base64'));
  const jpegPreview = Buffer.from('ffd8ffe000104a4649460001ffd9', 'hex');
  const withJpeg = await call('/api/images', 'POST', { image: `data:image/png;base64,${tinyPng}`, imagePreview: `data:image/jpeg;base64,${jpegPreview.toString('base64')}` }, cookie);
  assert.equal(withJpeg.status, 201);
  const jpegResponse = await fetch(base + withJpeg.data.url + '?preview=1');
  assert.equal(jpegResponse.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await jpegResponse.arrayBuffer()), jpegPreview);
  assert.deepEqual(Buffer.from(await (await fetch(base + withJpeg.data.url)).arrayBuffer()), Buffer.from(tinyPng, 'base64'));
  const previewHead = await fetch(`${base}${withPreview.data.url}?preview=1`, {method:'HEAD'});
  assert.equal(previewHead.headers.get('content-type'), 'image/webp');
  assert.equal((await previewHead.arrayBuffer()).byteLength, 0);
  const previewTag = previewResponse.headers.get('etag');
  assert.ok(previewTag);
  assert.equal(previewHead.headers.get('etag'), previewTag);
  assert.notEqual(originalResponse.headers.get('etag'), previewTag);
  const unchanged = await fetch(`${base}${withPreview.data.url}?preview=1`, { headers: { 'If-None-Match': previewTag } });
  assert.equal(unchanged.status, 304);
  assert.equal((await unchanged.arrayBuffer()).byteLength, 0);
  const missingPreview = await fetch(`${base}${uploaded.data.url}?preview=1`);
  assert.equal(missingPreview.headers.get('content-type'), 'image/svg+xml');
  assert.match(await missingPreview.text(), /点击查看原图/);
  const beforeInvalid = await fs.readdir(path.join(dir,'public/assets/uploads'));
  for (const imagePreview of ['data:image/webp;base64,YWJj','data:image/png;base64,'+tinyPng,'data:image/webp;base64,'+Buffer.alloc(255001).toString('base64')]) {
    assert.equal((await call('/api/images','POST',{image:`data:image/png;base64,${tinyPng}`,imagePreview},cookie)).status,400);
  }
  assert.deepEqual(await fs.readdir(path.join(dir,'public/assets/uploads')), beforeInvalid);
  // Exercise the binary limit through every upload route, including base64 request overhead.
  const boundary = Buffer.alloc(5_000_000);
  Buffer.from(tinyPng, 'base64').copy(boundary);
  const image = 'data:image/png;base64,' + boundary.toString('base64');
  const oversized = 'data:image/png;base64,' + Buffer.concat([boundary, Buffer.from([0])]).toString('base64');
  for (const [route, status] of [['/api/images', 201], ['/api/profile/avatar', 200], ['/api/writing/images', 201]]) {
    const accepted = await call(route, 'POST', { image }, cookie);
    assert.equal(accepted.status, status, route);
    const saved = await fetch(base + (accepted.data.url || accepted.data.avatar));
    assert.deepEqual(Buffer.from(await saved.arrayBuffer()), boundary);
    const rejected = await call(route, 'POST', { image: oversized }, cookie);
    assert.equal(rejected.status, 400, route);
    assert.equal(rejected.data.error, '图片不能超过 5 MB');
  }
  const illustrated = await call('/api/posts', 'POST', { ...samplePost, images: [uploaded.data.url] }, cookie);
  assert.equal(illustrated.status, 201);
  assert.deepEqual(illustrated.data.images, [uploaded.data.url]);
  const preserved = await call(`/api/posts/${illustrated.data.id}`, 'PUT', samplePost, cookie);
  assert.deepEqual(preserved.data.images, [uploaded.data.url]);
  for (const images of [['https://example.com/image.png'], ['/assets/uploads/missing.png'], Array(10).fill(uploaded.data.url), 'invalid']) {
    assert.equal((await call('/api/posts', 'POST', { ...samplePost, images }, cookie)).status, 400);
    assert.equal((await call(`/api/posts/${illustrated.data.id}`, 'PUT', { ...samplePost, images }, cookie)).status, 400);
  }
  assert.deepEqual((await call(`/api/posts/${illustrated.data.id}`, 'PUT', { ...samplePost, images: [] }, cookie)).data.images, []);
});
