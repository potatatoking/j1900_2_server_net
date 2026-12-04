const activityViewState = {
  github: { year: '', day: '', scope: 'private' },
  luogu: { year: '', day: '', scope: 'solved' },
  leetcode: { year: '', day: '', scope: 'solved' }
};
const activityLabels = { github: 'GitHub', luogu: '洛谷', leetcode: '力扣' };
let practiceSource = 'luogu';
const otherPracticeSource = source => source === 'luogu' ? 'leetcode' : 'luogu';
const activityEsc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const activityToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
function activityYears(data) {
  return [...new Set([activityToday().slice(0, 4), ...(data?.daily || []).map(item => item.date.slice(0, 4))])].sort().reverse();
}
function activityCount(data, day, source, scope) {
  const row = (data?.daily || []).find(item => item.date === day);
  return Number(source === 'github' ? row?.[scope] || 0 : row?.count || 0);
}
function activityHeatmap(source, data, scope, label) {
  const selection = activityViewState[source], year = Number(selection.year);
  const today = activityToday(), start = new Date(Date.UTC(year, 0, 1)), end = new Date(Date.UTC(year + 1, 0, 1));
  const offset = (start.getUTCDay() + 6) % 7;
  const cells = Array.from({ length: offset }, () => '<span class="activity-cell is-padding" aria-hidden="true"></span>');
  const rows = data.daily || [], max = Math.max(1, ...rows.filter(row => row.date.startsWith(String(year))).map(row => source === 'github' ? row[scope] || 0 : row.count));
  const activeDay = selection.day || (today.startsWith(String(year)) ? today : `${year}-12-31`);
  for (let time = start.getTime(); time < end.getTime(); time += 86400_000) {
    const day = new Date(time).toISOString().slice(0, 10), count = activityCount(data, day, source, scope);
    if (day > today) { cells.push('<span class="activity-cell is-future" aria-hidden="true"></span>'); continue; }
    const level = count === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil(count / max * 4)));
    const unit = source === 'github' ? '次提交' : '道已记录题目';
    cells.push(`<button type="button" class="activity-cell level-${level}" data-activity-source="${source}" data-activity-scope="${scope}" data-activity-day="${day}" aria-label="${day}，${label}，${count}${unit}" aria-pressed="${selection.day === day && selection.scope === scope}" tabindex="${day === activeDay ? 0 : -1}" title="${day} · ${count}${unit}"></button>`);
  }
  return `<div class="activity-map-block"><h4>${label}</h4><div class="activity-map-scroll" role="group" aria-label="${label}热力图"><div class="activity-week-labels" aria-hidden="true"><span>一</span><span>三</span><span>五</span><span>日</span></div><div class="activity-map-inner"><div class="activity-months" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<span>${i + 1}月</span>`).join('')}</div><div class="activity-map" data-activity-map>${cells.join('')}</div></div></div></div>`;
}
function activityDetails(source, data) {
  const selection = activityViewState[source], day = selection.day || activityToday();
  if (source === 'github') {
    const row = (data.daily || []).find(item => item.date === day);
    return `<div class="activity-day-details" role="status"><strong>${activityEsc(day)}</strong><p>公开 ${Number(row?.public || 0)} 次 · 私密 ${Number(row?.private || 0)} 次 · 合计 ${Number(row?.total || 0)} 次</p></div>`;
  }
  const solved = (data.solved || []).filter(item => item.date === day);
  return `<div class="activity-day-details"><strong>${activityEsc(day)} · ${solved.length} 道已记录题目</strong>${solved.length ? `<ul>${solved.map(item => `<li><time datetime="${activityEsc(item.date)}">${activityEsc(item.date)}</time>${activityProblemLink(source, item)}${source === 'luogu' && item.recordId ? `<a class="activity-record-link" href="https://www.luogu.com.cn/record/${encodeURIComponent(item.recordId)}" target="_blank" rel="noopener noreferrer">通过记录 ↗</a>` : ''}</li>`).join('')}</ul>` : '<p>这一天没有已同步的通过记录。</p>'}</div>`;
}
function activityProblemLink(source, item) {
  const id = encodeURIComponent(item.pid);
  const url = source === 'leetcode' ? `https://leetcode.cn/problems/${id}/` : `https://www.luogu.com.cn/problem/${id}`;
  const title = source === 'leetcode' ? item.title : `${item.pid} · ${item.title}`;
  return `<a href="${url}" target="_blank" rel="noopener noreferrer">${activityEsc(title)}</a>`;
}
function activitySyncMessage(data) {
  const fallback = data?.updatedAt ? '本次同步未完成，继续显示上次保存的记录。' : '暂时无法读取记录，请稍后再来看看。';
  if (!state.admin) return fallback;
  const messages = { cache_invalid: '活动缓存暂不可用，请重新同步。', configuration_invalid: '活动读取配置无效，请检查服务器私有配置文件。', credentials_invalid: '读取凭据无效或已过期，请更新只读凭据后重新同步。', permission_denied: '读取权限不足，请检查仓库或记录的访问权限。', rate_limited: '上游请求频率受限，请稍后重试。', upstream_unavailable: '上游暂时不可用，请稍后重试。' };
  return Object.hasOwn(messages, data?.errorCode) ? messages[data.errorCode] + (data.updatedAt ? '继续显示上次保存的记录。' : '') : fallback;
}
function activitySyncButton() {
  return state.admin ? `<button class="quiet-button" type="button" data-activity-sync ${state.activity?.syncing ? 'disabled' : ''}>${state.activity?.syncing ? '正在同步…' : '同步记录 ↻'}</button>` : '';
}
function renderActivityPanel(source, inPractice = false) {
  const data = state.activity?.[source], isGithub = source === 'github', title = isGithub ? '代码在生长' : '刷题足迹';
  const label = activityLabels[source];
  const heading = `<span class="study-kicker">${isGithub ? 'GITHUB / COMMITS' : source === 'leetcode' ? '力扣 · LEETCODE' : '洛谷 · LUOGU'}</span>${inPractice ? '' : `<h3>${title}</h3>`}`;
  if (!data || data.status === 'unconfigured' || (data.status === 'error' && !data.updatedAt)) return `<section class="activity-panel" data-activity-panel="${source}" aria-label="${label}活动记录"><div class="activity-title"><div>${heading}</div></div><p class="activity-status">${data?.status === 'error' ? activityEsc(activitySyncMessage(data)) : isGithub ? 'GitHub 记录尚未同步。' : `${label}记录将在账号接入后展示。`}</p>${state.admin ? `<div class="activity-footer">${activitySyncButton()}</div>` : ''}</section>`;
  const years = activityYears(data), selection = activityViewState[source];
  if (!years.includes(selection.year)) Object.assign(selection, { year: years[0], day: '' });
  if (source === 'leetcode' && !selection.day) selection.day = data.daily?.findLast(item => item.date.startsWith(selection.year))?.date || '';
  const yearRows = (data.daily || []).filter(item => item.date.startsWith(selection.year));
  const yearTotal = yearRows.reduce((sum, item) => sum + (isGithub ? item.total : item.count), 0);
  const total = isGithub ? Number(data.totals?.total || 0) : Number(data.totalSolved || 0);
  const stats = isGithub ? [
    ['累计提交', total], ['公开提交', Number(data.totals?.public || 0)], ['私密提交', Number(data.totals?.private || 0)], [`${selection.year} 年`, yearTotal]
  ] : source === 'leetcode' ? [['力扣累计已解题', total], [`${selection.year} 年已同步`, yearTotal]] : [['累计已解题', total], [`${selection.year} 年已记录`, yearTotal], ['日期待补', Number(data.undatedCount || 0)]];
  const unknown = Number(data.unattributed?.public || 0) + Number(data.unattributed?.private || 0);
  return `<section class="activity-panel activity-${source}" data-activity-panel="${source}" aria-label="${label}活动记录"><div class="activity-title"><div>${heading}${isGithub ? '<p>每一次提交，都是把想法变成现实的一小步。</p>' : ''}</div><label class="activity-year-label">年份<select data-activity-year="${source}" aria-label="选择${label}统计年份">${years.map(year => `<option ${year === selection.year ? 'selected' : ''}>${year}</option>`).join('')}</select></label></div><div class="activity-stats">${stats.map(([name, value]) => `<div><strong>${value}</strong><span>${name}</span></div>`).join('')}</div>${data.status === 'error' ? `<p class="activity-error" role="status">${activityEsc(activitySyncMessage(data))}</p>` : ''}${isGithub ? activityHeatmap(source, data, 'public', '公开仓库提交') + activityHeatmap(source, data, 'private', '私密仓库提交') : activityHeatmap(source, data, 'solved', '已记录通过题目')}<div class="activity-legend"><span>少</span>${[0, 1, 2, 3, 4].map(level => `<i class="activity-cell level-${level}" aria-hidden="true"></i>`).join('')}<span>多</span><small>按北京时间记日 · 点击日期查看</small></div><div class="activity-details-slot">${activityDetails(source, data)}</div>${source === 'luogu' && data.undatedCount ? `<details class="activity-undated"><summary>${Number(data.undatedCount)} 道题暂未取得通过日期</summary><p>这些题计入累计已解题，不补造日期，也不点亮热力图。</p><ul>${(data.solved || []).filter(item => !item.date).map(item => `<li>${activityProblemLink(source, item)}</li>`).join('')}</ul></details>` : ''}<details class="activity-definition"><summary>统计说明</summary><p>${isGithub ? '统计本人拥有的仓库中可归属到本账号的 Commit，包含各分支，同一仓库内相同 SHA 只计一次。公开与私密分别统计；私密仓库只展示日期和数量。' : source === 'leetcode' ? '力扣主页公开最近提交，本站逐次保存其中通过的题目。每题按已同步的最早通过日期（北京时间）记入热力图。累计已解题来自力扣，包含更早的记录。' : activityEsc(data.dateDefinition || '按当前可读取记录中的最早通过日期记日，重复通过同一题不重复计入。')}${isGithub && unknown ? ` 另有 ${unknown} 条历史提交无法关联到账号，未计入个人提交。` : ''}</p></details><div class="activity-footer"><span>更新于 ${data.updatedAt ? activityEsc(new Date(data.updatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })) : '尚未同步'}</span>${activitySyncButton()}</div></section>`;
}
function practiceSwitchLabel(source) {
  return `切换到${activityLabels[otherPracticeSource(source)]}`;
}
function practiceAccountLinks() {
  return `<div class="practice-account-links" role="group" aria-label="刷题平台登录">
    <a class="btn secondary tiny" href="https://leetcode.cn/accounts/login/" target="_blank" rel="noopener noreferrer">登录力扣 <span aria-hidden="true">↗</span></a>
    <a class="btn secondary tiny" href="https://www.luogu.com.cn/auth/login" target="_blank" rel="noopener noreferrer">登录洛谷 <span aria-hidden="true">↗</span></a>
  </div>`;
}
function renderActivityPractice() {
  return `<section class="activity-panel activity-practice" data-activity-practice aria-labelledby="activity-practice-title">
    <div class="activity-practice-heading">
      <h3 id="activity-practice-title">刷题足迹</h3>
      <button type="button" data-activity-switch aria-controls="activity-practice-panel">${practiceSwitchLabel(practiceSource)}</button>
    </div>
    ${state.admin ? practiceAccountLinks() : ''}
    <div class="activity-practice-stage" id="activity-practice-panel">
      ${renderActivityPanel(practiceSource, true)}
      <div class="activity-wave" aria-hidden="true"><div class="activity-wave-band">
        <svg viewBox="0 0 1200 480" preserveAspectRatio="none" focusable="false">
          <path class="surf-deep" d="M0 480C136 228 292 306 421 250C550 192 607 53 781 38C961 19 1085 91 1127 191C1079 147 991 148 954 193C906 252 988 312 1071 329C1134 343 1174 424 1200 480Z"/>
          <path class="surf-face" d="M28 480C160 285 329 369 476 286C631 200 681 71 833 67C960 62 1051 118 1083 155C1036 136 970 144 941 182C875 272 984 338 1067 359C1124 374 1159 437 1190 480Z"/>
          <path class="surf-foam" d="M371 270C542 224 582 92 734 50C889 6 1054 66 1127 191C1075 155 1045 151 1010 159C973 168 949 191 942 211C935 183 949 158 973 144C906 110 821 103 736 139C603 183 549 271 371 270Z"/>
          <path class="surf-trails" d="M85 384C200 332 300 394 417 347S586 257 643 212M217 427C388 395 456 442 609 353S798 188 859 178M695 424C767 389 809 344 834 297M1016 393Q1111 427 1200 438"/>
          <g class="surf-spray"><circle cx="1097" cy="110" r="5"/><circle cx="1130" cy="147" r="7"/><circle cx="1157" cy="197" r="4"/><circle cx="1105" cy="203" r="6"/><circle cx="1045" cy="115" r="4"/></g>
        </svg>
      </div></div>
    </div>
  </section>`;
}
function showPracticeSource(practice, source) {
  practiceSource = source;
  practice.querySelector('[data-activity-switch]').textContent = practiceSwitchLabel(source);
  practice.querySelector('[data-activity-panel]').outerHTML = renderActivityPanel(source, true);
  positionActivityMaps();
}
async function switchPracticeSource(button) {
  if (button.hasAttribute('aria-disabled')) return;
  const practice = button.closest('[data-activity-practice]'), source = otherPracticeSource(practiceSource);
  const wave = practice.querySelector('.activity-wave-band');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !wave.animate) {
    showPracticeSource(practice, source);
    return;
  }
  const direction = source === 'leetcode' ? 1 : -1;
  wave.classList.toggle('is-reversed', direction < 0);
  button.setAttribute('aria-disabled', 'true');
  const stage = practice.querySelector('.activity-practice-stage');
  const oldPanel = practice.querySelector('[data-activity-panel]');
  const animatePanel = (panel, from, to, duration) => panel.animate([{ opacity: from }, { opacity: to }], { duration, easing: 'ease-in-out', fill: 'both' });
  const oldPanelFade = animatePanel(oldPanel, 1, .16, 350);
  oldPanelFade.finished.catch(() => {});
  const crest = { transform: 'translate(0, -16%) scaleY(1.2)', opacity: .88 };
  const incoming = wave.animate([
    { transform: `translate(${-90 * direction}%, 10%) scaleY(.96)`, opacity: 0 },
    { transform: `translate(${-52 * direction}%, -6%) scaleY(1.06)`, opacity: .63, offset: .55 },
    crest
  ], { duration: 350, easing: 'cubic-bezier(.35,.08,.76,.71)', fill: 'forwards' });
  let outgoing, panelReveal, resize;
  try {
    await incoming.finished;
    if (!practice.isConnected) return;
    const before = stage.getBoundingClientRect().height;
    showPracticeSource(practice, source);
    const after = stage.getBoundingClientRect().height;
    if (before !== after) resize = stage.animate([{ height: `${before}px` }, { height: `${after}px` }], { duration: 405, easing: 'ease-in-out' });
    panelReveal = animatePanel(practice.querySelector('[data-activity-panel]'), .16, 1, 405);
    outgoing = wave.animate([
      crest,
      { transform: `translate(${48 * direction}%, -5%) scaleY(1.07)`, opacity: .65, offset: .46 },
      { transform: `translate(${90 * direction}%, 12%) scaleY(.94)`, opacity: 0 }
    ], { duration: 435, easing: 'cubic-bezier(.23,.28,.7,1)' });
    incoming.cancel();
    await Promise.all([outgoing.finished, panelReveal.finished, resize?.finished]);
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  } finally {
    incoming.cancel();
    oldPanelFade.cancel();
    outgoing?.cancel();
    panelReveal?.cancel();
    resize?.cancel();
    button.removeAttribute('aria-disabled');
  }
}
function updateActivityPanel(source) {
  const panel = document.querySelector(`[data-activity-panel="${source}"]`);
  if (panel) { panel.outerHTML = renderActivityPanel(source, source !== 'github'); positionActivityMaps(); }
}
function positionActivityMaps() {
  for (const scroll of document.querySelectorAll('.activity-map-scroll')) {
    const active = scroll.querySelector('[data-activity-day][tabindex="0"]');
    if (active && scroll.scrollWidth > scroll.clientWidth) scroll.scrollLeft += active.getBoundingClientRect().left - scroll.getBoundingClientRect().left - scroll.clientWidth * .65;
  }
}
document.addEventListener('click', async event => {
  const toggle = event.target.closest('[data-activity-switch]');
  if (toggle) {
    await switchPracticeSource(toggle);
    return;
  }
  const cell = event.target.closest('[data-activity-day]');
  if (cell) {
    const { activitySource: source, activityDay: day, activityScope: scope } = cell.dataset;
    Object.assign(activityViewState[source], { day, scope });
    const panel = cell.closest('[data-activity-panel]');
    for (const item of panel.querySelectorAll('[data-activity-day]')) { const active = item === cell; item.setAttribute('aria-pressed', String(active)); if (item.closest('[data-activity-map]') === cell.closest('[data-activity-map]')) item.tabIndex = active ? 0 : -1; }
    panel.querySelector('.activity-details-slot').innerHTML = activityDetails(source, state.activity[source]);
  }
  if (event.target.closest('[data-activity-sync]') && state.admin) {
    try {
      await request('/api/activity/sync', { method: 'POST', body: '{}' });
      toast('已开始同步记录');
      state.activity = await request('/api/activity');
      updateActivityPanel('github'); updateActivityPanel(practiceSource);
      pollActivitySync();
    } catch (error) { toast(error.message); }
  }
});
document.addEventListener('change', event => {
  const source = event.target.dataset.activityYear;
  if (!activityViewState[source]) return;
  Object.assign(activityViewState[source], { year: event.target.value, day: '' });
  updateActivityPanel(source);
  document.querySelector(`[data-activity-year="${source}"]`)?.focus();
});
document.addEventListener('keydown', event => {
  const cell = event.target.closest('[data-activity-day]');
  if (!cell) return;
  const cells = [...cell.closest('[data-activity-map]').querySelectorAll('[data-activity-day]')], index = cells.indexOf(cell);
  const next = { ArrowUp: index - 1, ArrowDown: index + 1, ArrowLeft: index - 7, ArrowRight: index + 7, Home: 0, End: cells.length - 1 }[event.key];
  if (next == null) return;
  event.preventDefault();
  const target = cells[Math.max(0, Math.min(cells.length - 1, next))];
  for (const item of cells) item.tabIndex = item === target ? 0 : -1;
  target?.focus();
});
let activityPollTimer;
function openActivitySearchTarget(id) {
  const prefix = id.split('-', 1)[0];
  const source = { solved: 'luogu', leetcode: 'leetcode', commit: 'github' }[prefix];
  if (!source || (source === 'github' ? route() !== 'work' : route() !== 'study')) return null;
  const key = id.slice(prefix.length + 1);
  const problem = source === 'github' ? null : state.activity?.[source]?.solved?.find(item => item.pid === key);
  if (source !== 'github' && !problem) return null;
  const day = source === 'github' ? key : problem?.date;
  if (day) Object.assign(activityViewState[source], { year: day.slice(0, 4), day });
  const practice = document.querySelector('[data-activity-practice]');
  if (source !== 'github' && practice) showPracticeSource(practice, source);
  else updateActivityPanel(source);
  const panel = document.querySelector(`[data-activity-panel="${source}"]`);
  if (source === 'luogu' && problem && !day) { const undated = panel?.querySelector('.activity-undated'); if (undated) undated.open = true; }
  return panel;
}
function pollActivitySync(attempt = 0) {
  clearTimeout(activityPollTimer);
  if (!state.activity?.syncing || attempt >= 90) return;
  activityPollTimer = setTimeout(async () => {
    try {
      state.activity = await request('/api/activity');
      if (['study', 'work'].includes(route())) { updateActivityPanel('github'); updateActivityPanel(practiceSource); }
      pollActivitySync(attempt + 1);
    } catch { /* Keep the last complete page if the connection drops. */ }
  }, 2000);
}
