import fs from 'node:fs/promises';
import path from 'node:path';

// Check the files actually served or packaged, rather than another checkout.
const local = process.argv[2] === '--dir';
const target = local ? process.argv[3] : process.argv[2] || 'http://localhost:3000';
if (!target) throw new Error('请提供 public 目录：npm run verify:deployment -- --dir /path/to/public');
const base = local ? null : new URL(target);
const directory = local ? path.resolve(target) : null;
const cache = new Map();
async function read(asset) {
  if (!cache.has(asset)) cache.set(asset, (async () => {
    if (local) return fs.readFile(path.join(directory, new URL(asset, 'http://local/').pathname.slice(1)), 'utf8');
    const url = new URL(asset, base);
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`${url.pathname} 返回 ${response.status}`);
    return response.text();
  })());
  return cache.get(asset);
}
function requireCheck(condition, message) {
  if (!condition) throw new Error(message);
}
async function checkPage(name) {
  const html = await read(name === 'admin' ? local ? 'admin.html' : '/admin?route=global' : local ? 'index.html' : '/?route=global');
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(match => match[1]);
  const isAsset = (value, name) => new URL(value, 'http://local/').pathname.endsWith(`/${name}`);
  const moodIndex = scripts.findIndex(src => isAsset(src, 'moods.js'));
  const appIndex = scripts.findIndex(src => isAsset(src, 'app.js'));
  requireCheck(moodIndex >= 0, `${name}：未加载 moods.js，心情历史功能没有接入`);
  requireCheck(appIndex > moodIndex, `${name}：moods.js 必须在 app.js 前加载`);
  const styles = [...html.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)].map(match => match[1]);
  const moodStyle = styles.find(src => isAsset(src, 'moods.css'));
  requireCheck(moodStyle, `${name}：未加载 moods.css`);
  const [app, moods, css] = await Promise.all([read(scripts[appIndex]), read(scripts[moodIndex]), read(moodStyle)]);
  requireCheck(/moods\s*:\s*moodsPage/.test(app), `${name}：app.js 未注册心情历史页面`);
  const routes = app.match(/const page\s*=\s*(\[[^\]]+\])\.includes\(name\)/)?.[1] || '';
  requireCheck(/['"]moods['"]/.test(routes), `${name}：路由不接受 #moods`);
  requireCheck(!/function moodHistory\(/.test(app), `${name}：旧版首页心情函数会覆盖新的七天筛选`);
  requireCheck(/function moodsPage\(/.test(moods) && /function recentMoods\(/.test(moods), `${name}：心情模块不完整`);
  requireCheck(css.includes('.mood-month-strip'), `${name}：心情样式缺少月份书签`);
  if (name === 'admin') requireCheck(/href=["']#moods["']>心情管理/.test(html), '后台心情管理入口没有指向历史页');
}

try {
  await Promise.all([checkPage('home'), checkPage('admin')]);
  let historyRecords;
  if (!local) {
    const history = JSON.parse(await read('/api/moods'));
    requireCheck(Array.isArray(history), '心情接口没有返回历史记录数组');
    historyRecords = history.length;
  }
  console.log(JSON.stringify({ ok: true, target: local ? directory : base.origin, pages: ['home', 'admin'], historyRecords }));
} catch (error) {
  console.error(`上线检查失败：${error.message}`);
  process.exitCode = 1;
}
