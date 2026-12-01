import crypto from 'node:crypto';

export const friendPrRepository = 'potatatoking/j1900_2_server_net';
export const friendPrPath = '03_blog/source/friend-links.json';
export const friendPrSource = `https://api.github.com/repos/${friendPrRepository}/contents/${friendPrPath}?ref=main`;
const fields = new Set(['id', 'name', 'url', 'description', 'avatar', 'rss']);

function text(value, label, max, optional = false) {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string' || (!optional && !value.trim()) || value.length > max) throw new Error(`${label}格式不正确（最多 ${max} 字）`);
  return value.trim();
}
function webUrl(value, label, optional = false) {
  const input = text(value, label, 1000, optional);
  if (!input && optional) return '';
  let url;
  try { url = new URL(input); } catch { throw new Error(`${label}需填写完整的 http 或 https 网址`); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error(`${label}不支持此网址`);
  url.hash = '';
  return url.href;
}
function urlKey(value) { return webUrl(value, '站点网址').replace(/\/$/, ''); }

export function validateFriendLinks(value) {
  if (!Array.isArray(value) || value.length > 1000) throw new Error('友链资料必须是最多 1000 条记录的 JSON 数组');
  const ids = new Set(), urls = new Set();
  return value.map((item, index) => {
    const label = `第 ${index + 1} 条友链：`;
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(key => !fields.has(key))) throw new Error(`${label}包含不支持的字段`);
    const id = text(item.id, `${label}id`, 64);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || ids.has(id)) throw new Error(`${label}id 需使用唯一的小写字母、数字和短横线`);
    const result = { id, name: text(item.name, `${label}名称`, 60), url: webUrl(item.url, `${label}站点网址`), description: text(item.description, `${label}简介`, 240), avatar: webUrl(item.avatar, `${label}头像`, true), rss: webUrl(item.rss, `${label}RSS`, true) };
    const key = urlKey(result.url);
    if (urls.has(key)) throw new Error(`${label}站点网址重复`);
    ids.add(id); urls.add(key);
    return result;
  });
}

// Work on copies so a conflict never leaves a partly imported document.
export function planFriendImports(db, entries, now = new Date().toISOString()) {
  const friends = structuredClone(db.friends || []);
  const imports = structuredClone(db.friendPrImports || {});
  const seen = new Set();
  const result = { added: 0, updated: 0, removed: 0, skipped: 0 };
  for (const entry of validateFriendLinks(entries)) {
    seen.add(entry.id);
    const hash = crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex');
    const previous = Object.hasOwn(imports, entry.id) ? imports[entry.id] : null;
    if (previous?.hash === hash && !previous.removed) { result.skipped++; continue; }
    const ownedIndex = previous?.managed ? friends.findIndex(friend => friend.id === previous.friendId) : -1;
    const duplicate = friends.findIndex((friend, index) => index !== ownedIndex && urlKey(friend.url) === urlKey(entry.url));
    let friendId = previous?.friendId || `pr-${entry.id}`, managed = previous?.managed ?? true;
    const { id: submissionId, ...profile } = entry;
    if (duplicate >= 0) {
      if (ownedIndex >= 0) throw new Error(`友链 ${submissionId} 与后台现有站点重复，请先处理后重试`);
      friendId = friends[duplicate].id; managed = false; result.skipped++;
    } else if (ownedIndex >= 0) {
      Object.assign(friends[ownedIndex], profile, { updatedAt: now });
      result.updated++;
    } else if (previous && !previous.removed) {
      // An administrator deleted the imported record; polling must not restore it.
      result.skipped++;
    } else {
      if (friends.some(friend => friend.id === friendId)) throw new Error(`友链 ${submissionId} 的编号与现有记录冲突`);
      managed = true;
      friends.unshift({ ...profile, id: friendId, status: 'published', createdAt: now, updatedAt: now });
      result.added++;
    }
    imports[entry.id] = { hash, friendId, managed, removed: false };
  }
  for (const [id, receipt] of Object.entries(imports)) {
    if (seen.has(id) || receipt.removed) continue;
    if (receipt.managed) {
      const index = friends.findIndex(friend => friend.id === receipt.friendId);
      if (index >= 0) { friends.splice(index, 1); result.removed++; }
    }
    receipt.removed = true;
  }
  const changed = JSON.stringify(friends) !== JSON.stringify(db.friends || []) || JSON.stringify(imports) !== JSON.stringify(db.friendPrImports || {});
  return { friends, imports, changed, ...result };
}

export async function fetchApprovedFriendLinks() {
  const response = await fetch(friendPrSource, { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/vnd.github.raw+json', 'User-Agent': 'potato-blog-friend-links' }, cache: 'no-store' });
  if (!response.ok) throw new Error(`GitHub 友链资料暂不可读（HTTP ${response.status}）`);
  if (Number(response.headers.get('content-length')) > 1024 * 1024) throw new Error('GitHub 友链资料超过 1 MB');
  const content = await response.text();
  if (Buffer.byteLength(content) > 1024 * 1024) throw new Error('GitHub 友链资料超过 1 MB');
  return JSON.parse(content);
}

export function createFriendPrSync({ db, save, load = fetchApprovedFriendLinks }) {
  let inFlight = null, dirty = false;
  let status = { repository: friendPrRepository, intervalSeconds: 300, lastSuccessAt: null, error: null };
  function sync() {
    if (inFlight) return inFlight;
    inFlight = Promise.resolve().then(async () => {
      try {
        const entries = await load();
        const plan = planFriendImports(db, entries);
        if (plan.changed) { db.friends = plan.friends; db.friendPrImports = plan.imports; dirty = true; }
        if (dirty) { await save(); dirty = false; }
        const result = { added: plan.added, updated: plan.updated, removed: plan.removed, skipped: plan.skipped };
        status = { ...status, lastSuccessAt: new Date().toISOString(), error: null, result };
        return result;
      } catch (error) {
        status = { ...status, error: error.message };
        throw error;
      }
    }).finally(() => { inFlight = null; });
    return inFlight;
  }
  return { sync, status: () => ({ ...status, syncing: Boolean(inFlight) }) };
}
