import fs from 'node:fs/promises';
import path from 'node:path';

export const ACTIVITY_TIMEZONE = 'Asia/Shanghai';
const leetcodeUsername = /^[a-z\d_-]{1,64}$/i;
const leetcodeProblem = /^[a-z\d-]{1,200}$/i;
const activitySources = ['github', 'luogu', 'leetcode'];
export function activityDay(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('上游记录的日期无效');
  return new Intl.DateTimeFormat('sv-SE', { timeZone: ACTIVITY_TIMEZONE }).format(date);
}
export function blankActivity() {
  return {
    timezone: ACTIVITY_TIMEZONE,
    github: { status: 'unconfigured', username: '', updatedAt: null, daily: [], totals: { public: 0, private: 0, total: 0 }, unattributed: { public: 0, private: 0 } },
    luogu: { status: 'unconfigured', uid: '', updatedAt: null, solved: [], daily: [], totalSolved: 0, undatedCount: 0 },
    leetcode: { status: 'unconfigured', username: '', updatedAt: null, solved: [], daily: [], totalSolved: 0 }
  };
}
async function fetchJson(url, { fetchImpl = fetch, headers = {}, allowLuoguHtml = false, allowEmptyGithub = false, body } = {}) {
  const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(20_000), redirect: 'error', ...(body ? { method: 'POST', body } : {}) });
  if (allowEmptyGithub && response.status === 409 && new URL(url).hostname === 'api.github.com') {
    try { if ((await response.json()).message === 'Git Repository is empty.') return []; } catch {}
  }
  if (!response.ok) {
    const error = new Error(response.status === 401 ? '读取凭据无效或已过期' : response.status === 403 ? '读取权限不足或上游暂时限制访问' : response.status === 429 ? '上游请求频率受限，请稍后重试' : `上游读取失败（${response.status}）`);
    error.status = response.status;
    if (response.status === 403 && (response.headers?.get('x-ratelimit-remaining') === '0' || response.headers?.has('retry-after'))) error.status = 429;
    throw error;
  }
  const text = await response.text();
  if (Buffer.byteLength(text) > 12_000_000) throw new Error('上游响应过大，已停止同步');
  try { return JSON.parse(text); } catch {
    if (allowLuoguHtml && new URL(url).hostname === 'www.luogu.com.cn') {
      const context = text.match(/<script\b[^>]*\bid=["']lentille-context["'][^>]*>([\s\S]*?)<\/script>/i);
      if (context) { try { return JSON.parse(context[1]); } catch {} }
    }
    throw new Error('上游未返回有效数据，可能需要开放读取权限');
  }
}
export async function collectGithub({ username, token, includePrivate = true, fetchImpl = fetch, now = new Date() }) {
  if (!/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(username || '')) throw new Error('请填写有效的 GitHub 账号');
  if (includePrivate && !token) throw new Error('统计私密提交需要配置 GitHub 只读凭据');
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'potato-notebook-activity', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  let requestCount = 0;
  const read = async (route, allowEmptyGithub = false) => {
    if (++requestCount > 1500) throw new Error('本次同步达到请求上限，保留上次完整结果');
    return fetchJson(`https://api.github.com${route}`, { fetchImpl, headers, allowEmptyGithub });
  };
  const paginate = async (route, allowEmptyGithub = false) => {
    const all = [];
    for (let page = 1; page <= 100; page++) {
      const items = await read(`${route}${route.includes('?') ? '&' : '?'}per_page=100&page=${page}`, allowEmptyGithub);
      if (!Array.isArray(items)) throw new Error('GitHub 返回的数据格式不正确');
      all.push(...items);
      if (items.length < 100) return all;
    }
    throw new Error('记录分页超出范围，保留上次完整结果');
  };
  if (includePrivate) {
    const viewer = await read('/user');
    if (viewer.login?.toLowerCase() !== username.toLowerCase()) throw new Error('GitHub 凭据与指定账号不匹配');
  }
  const repositories = await paginate(includePrivate ? '/user/repos?affiliation=owner' : `/users/${encodeURIComponent(username)}/repos?type=owner`);
  const days = new Map(), seen = new Set(), unattributed = { public: 0, private: 0 };
  for (const repository of repositories) {
    if (repository.owner?.login?.toLowerCase() !== username.toLowerCase() || (repository.private && !includePrivate)) continue;
    const scope = repository.private ? 'private' : 'public';
    const repoPath = `/repos/${encodeURIComponent(username)}/${encodeURIComponent(repository.name)}`;
    const branches = await paginate(`${repoPath}/branches`, true);
    for (const branch of branches) {
      const commits = await paginate(`${repoPath}/commits?sha=${encodeURIComponent(branch.name)}`, true);
      for (const commit of commits) {
        if (!/^[a-f\d]{40,64}$/i.test(commit.sha || '')) throw new Error('GitHub 返回的提交标识无效');
        const key = `${repository.id}:${commit.sha}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!commit.author?.login) { unattributed[scope]++; continue; }
        if (commit.author.login.toLowerCase() !== username.toLowerCase()) continue;
        const day = activityDay(commit.commit?.author?.date);
        if (!days.has(day)) days.set(day, { date: day, public: 0, private: 0, total: 0 });
        const entry = days.get(day); entry[scope]++; entry.total++;
      }
    }
  }
  const daily = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  const totals = daily.reduce((all, day) => ({ public: all.public + day.public, private: all.private + day.private, total: all.total + day.total }), { public: 0, private: 0, total: 0 });
  return { status: 'ok', username, updatedAt: now.toISOString(), daily, totals, unattributed, includePrivate, definition: '本人拥有的仓库、所有分支、账号可归属作者、同仓库 SHA 去重；日期按北京时间' };
}

// Keep only verified Accepted metadata. Repeated accepted attempts count as one solved problem.
export function normalizeLuoguRecords(records, { uid, passedProblems = [], now = new Date(), completeHistory = false } = {}) {
  const solved = new Map();
  for (const item of passedProblems) {
    const pid = typeof item === 'string' ? item : item.pid;
    if (/^[A-Za-z\d_]+$/.test(pid || '')) solved.set(pid, { pid, title: typeof item === 'string' ? pid : String(item.title || item.name || pid).slice(0, 200), date: null, recordId: null });
  }
  for (const record of records) {
    if (![12, 'AC', 'Accepted'].includes(record.status)) continue;
    if (record.user?.uid != null && String(record.user.uid) !== String(uid)) continue;
    const problem = record.problem || {}, pid = String(problem.pid || record.pid || '');
    if (!/^[A-Za-z\d_]+$/.test(pid)) continue;
    const rawTime = record.submitTime ?? record.time;
    if (rawTime == null || rawTime === '' || rawTime === 0) { if (!solved.has(pid)) solved.set(pid, { pid, title: String(problem.title || problem.name || pid).slice(0, 200), date: null, recordId: null }); continue; }
    const timestamp = typeof rawTime === 'number' ? rawTime * (rawTime < 100_000_000_000 ? 1000 : 1) : rawTime;
    const date = activityDay(timestamp);
    const current = solved.get(pid);
    if (!current?.date || date < current.date) solved.set(pid, { pid, title: String(problem.title || problem.name || pid).slice(0, 200), date, recordId: /^\d+$/.test(String(record.id || '')) ? String(record.id) : null });
  }
  const rows = [...solved.values()].sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.pid.localeCompare(b.pid));
  const byDay = new Map();
  for (const problem of rows) if (problem.date) {
    if (!byDay.has(problem.date)) byDay.set(problem.date, { date: problem.date, count: 0 });
    byDay.get(problem.date).count++;
  }
  const complete = completeHistory && rows.every(item => item.date);
  return { status: 'ok', uid: String(uid), updatedAt: now.toISOString(), solved: rows, daily: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)), totalSolved: rows.length, undatedCount: rows.filter(item => !item.date).length, completeHistory: complete, dateDefinition: complete ? '可读取历史中的首次通过日期（北京时间）' : '当前可读取记录中的最早通过日期；不补造未知日期' };
}

export async function collectLuogu({ uid, cookie = '', fetchImpl = fetch, now = new Date(), pause = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (!/^[1-9]\d{0,11}$/.test(String(uid || ''))) throw new Error('请填写有效的洛谷 UID');
  const headers = { Accept: 'application/json', 'x-lentille-request': 'content-only', 'User-Agent': 'potato-notebook-activity/1.0', Referer: `https://www.luogu.com.cn/user/${uid}`, ...(cookie ? { Cookie: cookie } : {}) };
  let passedProblems = [];
  try {
    const profile = await fetchJson(`https://www.luogu.com.cn/user/${uid}/practice`, { fetchImpl, headers, allowLuoguHtml: true });
    const data = profile.currentData || profile.data?.currentData || profile.data || profile;
    const passed = data.passed || data.passedProblems || data.user?.passedProblems;
    if (Array.isArray(passed)) passedProblems = passed;
  } catch { /* Dated public records can still be usable when the profile list is hidden. */ }
  const records = [];
  for (let page = 1; page <= 500; page++) {
    const body = await fetchJson(`https://www.luogu.com.cn/record/list?user=${uid}&status=12&page=${page}`, { fetchImpl, headers, allowLuoguHtml: true });
    const data = body.currentData || body.data?.currentData || body.data || body;
    const collection = data.records;
    const items = Array.isArray(collection) ? collection : collection?.result;
    if (!Array.isArray(items)) throw new Error('洛谷提交记录暂不可读取，请检查记录可见性');
    records.push(...items);
    const total = !Array.isArray(collection) && Number.isInteger(collection?.count) ? collection.count : null;
    if (items.length === 0 || (total !== null && records.length >= total)) return normalizeLuoguRecords(records, { uid, passedProblems, now, completeHistory: true });
    await pause(700);
  }
  throw new Error('洛谷记录分页超出本次范围，保留上次完整结果');
}

export async function collectLeetcode({ username, previous, fetchImpl = fetch, now = new Date() }) {
  if (typeof username !== 'string' || !leetcodeUsername.test(username)) throw new Error('请填写有效的力扣中国站用户名');
  const data = await fetchJson('https://leetcode.cn/graphql/', {
    fetchImpl,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Referer: `https://leetcode.cn/u/${encodeURIComponent(username)}/` },
    body: JSON.stringify({
      query: `query BlogLeetcodeActivity($userSlug: String!) {
        recentSubmitted(userSlug: $userSlug) { status submitTime question { title translatedTitle titleSlug } }
        userProfileUserQuestionProgress(userSlug: $userSlug) { numAcceptedQuestions { count } }
      }`,
      variables: { userSlug: username }
    })
  });
  const recent = data?.data?.recentSubmitted, counts = data?.data?.userProfileUserQuestionProgress?.numAcceptedQuestions;
  if (data?.errors?.length || !Array.isArray(recent) || !Array.isArray(counts) || !counts.length || counts.some(item => !Number.isSafeInteger(item?.count) || item.count < 0)) {
    throw new Error('力扣记录暂不可读取，请检查用户名和主页可见性');
  }
  const solved = new Map(previous?.username === username ? previous.solved.map(item => [item.pid, item]) : []);
  for (const submission of recent) {
    // A_10 is the accepted status on LeetCode China.
    if (submission?.status !== 'A_10') continue;
    const { question, submitTime } = submission, pid = question?.titleSlug;
    const timestamp = Number(submitTime) * 1000;
    if (typeof pid !== 'string' || !leetcodeProblem.test(pid) || !Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > now.getTime()) continue;
    const date = activityDay(timestamp);
    if (!solved.has(pid) || date <= solved.get(pid).date) solved.set(pid, { pid, title: question.translatedTitle || question.title, date });
  }
  return sanitizeActivity({ leetcode: {
    status: 'ok', username, updatedAt: now.toISOString(), solved: [...solved.values()], totalSolved: counts.reduce((sum, item) => sum + item.count, 0)
  } }).leetcode;
}

function validIso(value) { return typeof value === 'string' && Number.isFinite(new Date(value).getTime()) ? value : null; }
const syncErrorCodes = ['configuration_invalid', 'cache_invalid', 'credentials_invalid', 'permission_denied', 'rate_limited', 'upstream_unavailable', 'sync_failed'];
function syncErrorCode(error) {
  if (error?.code === 'configuration_invalid') return 'configuration_invalid';
  if (error?.status === 401) return 'credentials_invalid';
  if (error?.status === 403) return 'permission_denied';
  if (error?.status === 429) return 'rate_limited';
  if (error?.status >= 500 || ['TimeoutError', 'AbortError', 'TypeError'].includes(error?.name)) return 'upstream_unavailable';
  return 'sync_failed';
}
const safeCount = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
function safeDay(value) { return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(new Date(`${value}T00:00:00Z`).getTime()) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value; }
function solvedDays(solved) {
  const days = new Map();
  for (const item of solved) if (item.date) days.set(item.date, (days.get(item.date) || 0) + 1);
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count }));
}
export function sanitizeActivity(value) {
  const result = blankActivity(), github = value?.github, luogu = value?.luogu, leetcode = value?.leetcode;
  if (github) {
    const daily = Array.isArray(github.daily) ? github.daily.filter(item => safeDay(item.date)).map(item => ({ date: item.date, public: safeCount(item.public), private: safeCount(item.private), total: safeCount(item.public) + safeCount(item.private) })) : [];
    result.github = { status: ['ok', 'error'].includes(github.status) ? github.status : 'unconfigured', username: /^[a-z\d-]{1,39}$/i.test(github.username || '') ? github.username : '', updatedAt: validIso(github.updatedAt), daily, totals: daily.reduce((sum, day) => ({ public: sum.public + day.public, private: sum.private + day.private, total: sum.total + day.total }), { public: 0, private: 0, total: 0 }), unattributed: { public: safeCount(github.unattributed?.public), private: safeCount(github.unattributed?.private) }, definition: '本人拥有的仓库、所有分支、账号可归属作者、同仓库 SHA 去重；日期按北京时间' };
  }
  if (luogu) {
    const solved = Array.isArray(luogu.solved) ? luogu.solved.filter(item => /^[a-z\d_]+$/i.test(item.pid || '')).map(item => ({ pid: item.pid, title: String(item.title || item.pid).slice(0, 200), date: safeDay(item.date) ? item.date : null, recordId: /^\d+$/.test(String(item.recordId || '')) ? String(item.recordId) : null })) : [];
    result.luogu = { status: ['ok', 'error'].includes(luogu.status) ? luogu.status : 'unconfigured', uid: /^[1-9]\d{0,11}$/.test(String(luogu.uid || '')) ? String(luogu.uid) : '', updatedAt: validIso(luogu.updatedAt), solved, daily: solvedDays(solved), totalSolved: solved.length, undatedCount: solved.filter(item => !item.date).length, completeHistory: luogu.completeHistory === true, dateDefinition: luogu.completeHistory === true ? '可读取历史中的首次通过日期（北京时间）' : '当前可读取记录中的最早通过日期；不补造未知日期' };
  }
  if (leetcode) {
    const solved = (Array.isArray(leetcode.solved) ? leetcode.solved : [])
      .filter(item => typeof item?.pid === 'string' && leetcodeProblem.test(item.pid) && safeDay(item.date))
      .map(item => ({ pid: item.pid, title: String(item.title || item.pid).slice(0, 200), date: item.date }));
    result.leetcode = {
      status: ['ok', 'error'].includes(leetcode.status) ? leetcode.status : 'unconfigured',
      username: typeof leetcode.username === 'string' && leetcodeUsername.test(leetcode.username) ? leetcode.username : '',
      updatedAt: validIso(leetcode.updatedAt), solved, daily: solvedDays(solved), totalSolved: safeCount(leetcode.totalSolved)
    };
  }
  for (const source of activitySources) {
    result[source].lastAttemptAt = validIso(value?.[source]?.lastAttemptAt);
    result[source].errorCode = result[source].status === 'error' && syncErrorCodes.includes(value?.[source]?.errorCode) ? value[source].errorCode : null;
  }
  return result;
}

export async function writeActivitySnapshot(dataDir, snapshot) {
  await fs.mkdir(dataDir, { recursive: true });
  const target = path.join(dataDir, 'activity-public.json'), temporary = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(sanitizeActivity(snapshot), null, 2), { mode: 0o600 });
  await fs.rename(temporary, target);
}

export async function createActivityStore({ dataDir, fetchImpl = fetch, intervalMs = 3600_000, collectGithubImpl = collectGithub, collectLuoguImpl = collectLuogu, collectLeetcodeImpl = collectLeetcode } = {}) {
  const settingsFile = path.join(dataDir, 'activity-settings.json');
  const defaults = { github: { enabled: false, username: '', includePrivate: true, token: '' }, luogu: { enabled: false, uid: '', cookie: '' }, leetcode: { enabled: false, username: '' } };
  const collectors = { github: collectGithubImpl, luogu: collectLuoguImpl, leetcode: collectLeetcodeImpl };
  const invalidSettings = () => Object.assign(new Error('活动读取配置无效，请检查服务器私有配置文件'), { code: 'configuration_invalid' });
  let settings = structuredClone(defaults);
  async function loadSettings() {
    let saved = {};
    try { saved = JSON.parse(await fs.readFile(settingsFile, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw invalidSettings(); }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw invalidSettings();
    return Object.fromEntries(activitySources.map(source => {
      const config = saved[source] ?? {};
      if (typeof config !== 'object' || Array.isArray(config)) throw invalidSettings();
      return [source, { ...defaults[source], ...config }];
    }));
  }
  let value = blankActivity(), pending = null;
  let settingsInvalid = false;
  try { settings = await loadSettings(); } catch { settingsInvalid = true; console.error('活动读取配置无效，博客继续运行'); }
  try { value = sanitizeActivity(JSON.parse(await fs.readFile(path.join(dataDir, 'activity-public.json'), 'utf8'))); } catch (error) {
    if (error.code !== 'ENOENT') {
      for (const source of activitySources) Object.assign(value[source], { status: 'error', errorCode: 'cache_invalid' });
      console.error('活动缓存文件无效，等待重新同步');
    }
  }
  if (settingsInvalid) for (const source of activitySources) Object.assign(value[source], { status: 'error', errorCode: 'configuration_invalid' });
  const configured = (source, config = settings) => {
    const entry = config[source];
    if (!entry.enabled) return false;
    if (source === 'github') return Boolean(entry.username && (entry.token || !entry.includePrivate));
    if (source === 'luogu') return Boolean(entry.uid);
    return typeof entry.username === 'string' && leetcodeUsername.test(entry.username);
  };
  async function validateSettings() {
    settings = await loadSettings();
    settingsInvalid = false;
    if (!activitySources.some(source => settings[source].enabled)) throw Object.assign(new Error('请先通过服务器私有文件配置活动读取权限'), { code: 'unconfigured' });
    if (!activitySources.some(source => configured(source))) throw invalidSettings();
  }
  const snapshot = ({ diagnostics = false } = {}) => {
    const result = structuredClone(value);
    const leetcode = result.leetcode, leetcodeConfigured = configured('leetcode');
    if (!settingsInvalid && leetcode.username && (!leetcodeConfigured || leetcode.username !== settings.leetcode.username)) {
      result.leetcode = blankActivity().leetcode;
    }
    if (settings.leetcode.enabled && !leetcodeConfigured) {
      Object.assign(result.leetcode, {
        status: 'error', errorCode: 'configuration_invalid',
        lastAttemptAt: leetcode.errorCode === 'configuration_invalid' ? leetcode.lastAttemptAt : null
      });
    }
    if (!diagnostics) for (const source of activitySources) { delete result[source].errorCode; delete result[source].lastAttemptAt; }
    return { ...result, syncing: Boolean(pending), githubAutoSync: configured('github'), luoguAutoSync: configured('luogu'), leetcodeAutoSync: leetcodeConfigured };
  };
  async function performSync() {
    try { await validateSettings(); } catch (error) {
      if (error.code === 'unconfigured') return snapshot();
      for (const source of activitySources) if (settings[source].enabled) {
        value[source] = { ...value[source], status: 'error', errorCode: 'configuration_invalid', lastAttemptAt: new Date().toISOString() };
      }
      await writeActivitySnapshot(dataDir, value);
      throw error;
    }
    const next = structuredClone(value), syncSettings = structuredClone(settings);
    for (const source of activitySources) {
      if (!configured(source, syncSettings)) continue;
      if (source === 'leetcode' && next.leetcode.username !== syncSettings.leetcode.username) {
        next.leetcode = { ...blankActivity().leetcode, username: syncSettings.leetcode.username };
      }
      try {
        const previous = source === 'leetcode' ? { previous: next.leetcode } : {};
        next[source] = await collectors[source]({ ...syncSettings[source], fetchImpl, ...previous });
      } catch (error) { next[source] = { ...next[source], status: 'error', errorCode: syncErrorCode(error) }; }
      next[source].lastAttemptAt = new Date().toISOString();
    }
    const safe = sanitizeActivity(next);
    await writeActivitySnapshot(dataDir, safe);
    value = safe;
    return snapshot();
  }
  function sync() {
    if (pending) return pending;
    pending = performSync().catch(error => { console.error(`活动同步未完成：${syncErrorCode(error)}`); throw error; }).finally(() => { pending = null; });
    return pending;
  }
  const timer = intervalMs > 0 ? setInterval(() => { sync().catch(() => {}); }, intervalMs) : null;
  timer?.unref();
  function settingsStatus() {
    const leetcode = snapshot({ diagnostics: true }).leetcode;
    return {
      github: { enabled: configured('github'), username: String(settings.github.username || ''), tokenConfigured: Boolean(settings.github.token), errorCode: value.github.errorCode ?? null, lastAttemptAt: value.github.lastAttemptAt ?? null },
      luogu: { enabled: configured('luogu'), uid: String(settings.luogu.uid || ''), credentialConfigured: Boolean(settings.luogu.cookie), errorCode: value.luogu.errorCode ?? null, lastAttemptAt: value.luogu.lastAttemptAt ?? null },
      leetcode: { enabled: configured('leetcode'), username: String(settings.leetcode.username || ''), errorCode: leetcode.errorCode ?? null, lastAttemptAt: leetcode.lastAttemptAt ?? null }
    };
  }
  return { snapshot, sync, validateSettings, settingsStatus, close() { clearInterval(timer); } };
}
