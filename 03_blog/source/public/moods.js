/* The server retains every entry. Date controls only change the visible window. */
function recentMoods(entries, today = localDay()) {
  const first = new Date(`${today}T12:00:00`);
  first.setDate(first.getDate() - 6);
  const start = dateKey(first);
  return entries.filter(entry => entry.date >= start && entry.date <= today)
    .slice().sort((a, b) => b.date.localeCompare(a.date));
}

function moodCard(entry, archive = false) {
  const info = moodInfo(entry.mood);
  return `<article class="${archive ? 'mood-memory' : 'mood-history-item'}" id="mood-${esc(entry.date)}" data-mood="${esc(entry.mood)}">
    <time datetime="${esc(entry.date)}">${esc(entry.date)}</time>
    <strong><span aria-hidden="true">${info?.[1] || '✧'}</span> ${esc(info?.[2] || entry.mood)}</strong>
    ${entry.note ? `<p>${esc(entry.note)}</p>` : '<p class="mood-wordless">没有多写什么，也记住了这一天。</p>'}
    ${state.admin ? `<button type="button" data-action="edit-mood" data-date="${esc(entry.date)}" aria-label="编辑 ${esc(entry.date)} 的心情">编辑 ↗</button>` : ''}
  </article>`;
}

function moodHistory() {
  const entries = recentMoods(state.moods);
  return `<section class="mood-history" aria-labelledby="mood-history-title">
    <div class="mood-history-heading"><div><span class="journal-kicker">A LITTLE MOOD JOURNAL</span><h2 id="mood-history-title">心情手记</h2></div><a class="mood-archive-link" href="#moods">翻阅全部心情 <span aria-hidden="true">↗</span></a></div>
    <p class="mood-window-note">今天及前六天 · 更早的心情，收在心情手记里。</p>
    <div class="mood-history-list">${entries.length ? entries.map(entry => moodCard(entry)).join('') : '<p class="mood-history-empty">这七天还没有写下心情，旧日的天气仍在手记里。</p>'}</div>
  </section>`;
}

function validMoodDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number(value.slice(0, 4)) > 0 && dateKey(new Date(`${value}T12:00:00`)) === value;
}

function moodArchiveParams() {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const target = (params.get('item') || '').replace(/^mood-/, '');
  const day = validMoodDay(target) ? target : validMoodDay(params.get('day')) ? params.get('day') : '';
  const month = /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(params.get('month') || '') && Number(params.get('month').slice(0, 4)) > 0 ? params.get('month') : '';
  let year = /^[0-9]{4}$/.test(params.get('year') || '') && Number(params.get('year')) > 0 ? params.get('year') : '';
  if (month && year && !month.startsWith(year)) year = '';
  return {
    year, month, day,
    mood: moodInfo(params.get('mood')) ? params.get('mood') : '',
    q: (params.get('q') || '').trim().slice(0, 120),
    from: validMoodDay(params.get('from')) ? params.get('from') : '',
    to: validMoodDay(params.get('to')) ? params.get('to') : '',
    period: ['week', 'recent', 'month', 'year', 'anniversary'].includes(params.get('period')) ? params.get('period') : '',
    view: params.get('view') === 'timeline' ? 'timeline' : 'cards',
    order: params.get('order') === 'asc' ? 'asc' : 'desc',
    page: Math.max(1, Number.parseInt(params.get('page'), 10) || 1)
  };
}

function moodArchiveLink(values = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (!value || (key === 'page' && value <= 1) || (key === 'view' && value === 'cards') || (key === 'order' && value === 'desc')) continue;
    params.set(key, value);
  }
  return `#moods${params.size ? `?${params}` : ''}`;
}

function moodDateSelection(filters, values = {}) {
  return { ...filters, year: '', month: '', day: '', from: '', to: '', period: '', page: 1, ...values };
}

function moodMonthLabel(month) {
  const [year, number] = month.split('-');
  return `${Number(year)} 年 ${Number(number)} 月`;
}

function moodShiftMonth(month, step) {
  const value = new Date(`${month}-15T12:00:00`);
  value.setMonth(value.getMonth() + step);
  const shifted = dateKey(value).slice(0, 7);
  return /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(shifted) && Number(shifted.slice(0, 4)) > 0 ? shifted : '';
}

function moodFilteredEntries(filters, today = localDay()) {
  const first = new Date(`${today}T12:00:00`);
  first.setDate(first.getDate() - (filters.period === 'week' ? 6 : 29));
  const recentStart = dateKey(first);
  const term = filters.q.toLocaleLowerCase();
  return state.moods.filter(entry => {
    if (filters.year && !entry.date.startsWith(filters.year)) return false;
    if (filters.month && !entry.date.startsWith(filters.month)) return false;
    if (filters.day && entry.date !== filters.day) return false;
    if (filters.mood && entry.mood !== filters.mood) return false;
    if (filters.from && entry.date < filters.from) return false;
    if (filters.to && entry.date > filters.to) return false;
    if (['week', 'recent'].includes(filters.period) && (entry.date < recentStart || entry.date > today)) return false;
    if (filters.period === 'month' && (entry.date.slice(0, 7) !== today.slice(0, 7) || entry.date > today)) return false;
    if (filters.period === 'year' && (entry.date.slice(0, 4) !== today.slice(0, 4) || entry.date > today)) return false;
    if (filters.period === 'anniversary' && (entry.date.slice(5) !== today.slice(5) || entry.date >= today)) return false;
    return !term || [entry.date, moodMonthLabel(entry.date.slice(0, 7)), moodInfo(entry.mood)?.[2], entry.note].join(' ').toLocaleLowerCase().includes(term);
  }).sort((a, b) => filters.order === 'asc' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date));
}

function moodDateFields(prefix, legend, value = '', required = false) {
  const [year = '', month = '', day = ''] = value.split('-');
  return `<fieldset class="mood-date-fields"><legend>${legend}</legend><div>
    ${[['year','年',year,4],['month','月',month,2],['day','日',day,2]].map(([part,label,selected,length]) => `<label for="${prefix}-${part}"><span>${label}</span><input class="field" id="${prefix}-${part}" name="${prefix}_${part}" type="text" inputmode="numeric" maxlength="${length}" pattern="[0-9]{${part === 'year' ? '4' : '1,2'}}" value="${esc(selected)}" ${required ? 'required' : ''} autocomplete="off"></label>`).join('')}
  </div></fieldset>`;
}

// Empty optional date -> ''; incomplete or impossible date -> null.
function moodDateFromParts(values, prefix) {
  const parts = ['year', 'month', 'day'].map(part => String(values[`${prefix}_${part}`] || '').trim());
  if (parts.every(part => !part)) return '';
  if (!/^[0-9]{4}$/.test(parts[0]) || !parts.slice(1).every(part => /^[0-9]{1,2}$/.test(part))) return null;
  const value = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
  return validMoodDay(value) ? value : null;
}

function moodArchiveIndex(filters, all) {
  const selectedYear = filters.year || filters.month.slice(0, 4) || filters.day.slice(0, 4) || (['month', 'year'].includes(filters.period) ? localDay().slice(0, 4) : '');
  const years = [...new Set([...all.map(entry => entry.date.slice(0, 4)), ...(selectedYear ? [selectedYear] : [])])].sort().reverse();
  return `<aside class="mood-archive-side"><section class="mood-year-index" aria-labelledby="mood-year-title">
    <span class="journal-kicker">CHOOSE A CHAPTER</span><h2 id="mood-year-title">沿着年份，翻一翻</h2><p>每一年，都是一册自己的天气。</p>
    <nav aria-label="按年份翻阅"><a class="mood-year-link ${!selectedYear ? 'is-active' : ''}" href="${moodArchiveLink(moodDateSelection(filters))}" ${!selectedYear ? 'aria-current="true"' : ''}><span>全部年份</span><small>${all.length} 则</small></a>
    ${years.map(year => `<a class="mood-year-link ${selectedYear === year ? 'is-active' : ''}" href="${moodArchiveLink(moodDateSelection(filters, { year }))}" ${selectedYear === year ? 'aria-current="true"' : ''}><span>${year}<em>年</em></span><small>${all.filter(entry => entry.date.startsWith(year)).length} 则</small></a>`).join('')}</nav>
  </section><details class="mood-palette"><summary>也可以，按心情翻阅 <span>＋</span></summary><div class="mood-palette-grid">
    ${homeMoods.map(([key, icon, label]) => `<a href="${moodArchiveLink({ ...filters, mood: filters.mood === key ? '' : key, page: 1 })}" data-palette-mood="${key}" class="${filters.mood === key ? 'is-active' : ''}" ${filters.mood === key ? 'aria-current="true"' : ''}><span aria-hidden="true">${icon}</span><strong>${label}</strong><small>${all.filter(entry => entry.mood === key).length}</small></a>`).join('')}
  </div></details><div class="mood-margin-note"><span aria-hidden="true">✧</span><p>不必每天都晴朗，<br>每一种心情都有它的位置。</p><small>留下来，日后再读。</small></div></aside>`;
}

function moodDateNavigation(filters, all) {
  const activeMonth = filters.month || filters.day.slice(0, 7) || `${filters.year || localDay().slice(0, 4)}-${localDay().slice(5, 7)}`;
  const year = activeMonth.slice(0, 4);
  const previous = moodShiftMonth(activeMonth, -1), next = moodShiftMonth(activeMonth, 1);
  const dates = all.map(entry => entry.date).sort();
  const exactDays = [...new Set(all.filter(entry => entry.date.startsWith(activeMonth)).map(entry => entry.date))].sort().reverse();
  const adjacent = (month, label, symbol) => month ? `<a href="${moodArchiveLink(moodDateSelection(filters, { month }))}" aria-label="${label}：${moodMonthLabel(month)}">${symbol}</a>` : `<span aria-hidden="true">${symbol}</span>`;
  return `<section class="mood-date-navigation" aria-label="切换心情日期">
    <div class="mood-month-heading"><div><span class="journal-kicker">TURN THE MONTHS</span><h3>${filters.month || filters.day ? moodMonthLabel(activeMonth) : `${year} · 月份书签`}</h3></div><nav aria-label="逐月翻阅">${adjacent(previous, '上一月', '←')}<a href="${moodArchiveLink(moodDateSelection(filters, { period: 'month' }))}">回到本月</a>${adjacent(next, '下一月', '→')}</nav></div>
    <nav class="mood-month-strip" aria-label="${year} 年的月份">${Array.from({length:12}, (_, index) => {
      const month = `${year}-${String(index + 1).padStart(2, '0')}`;
      const count = all.filter(entry => entry.date.startsWith(month)).length;
      const selected = filters.month === month || filters.day.startsWith(month) || (filters.period === 'month' && month === localDay().slice(0, 7));
      return `<a href="${moodArchiveLink(moodDateSelection(filters, { month }))}" class="${selected ? 'is-active' : ''}" ${selected ? 'aria-current="true"' : ''} aria-label="${moodMonthLabel(month)}，${count} 则心情"><span>${String(index+1).padStart(2, '0')}</span><small>${count ? `${count} 则` : '留白'}</small></a>`;
    }).join('')}</nav>
    ${filters.day || filters.month || filters.period === 'month' ? `<nav class="mood-day-bookmarks" aria-label="本月有记录的日期"><span>日子书签</span>${exactDays.length ? exactDays.map(day => `<a href="${moodArchiveLink(moodDateSelection(filters, { day }))}" ${filters.day === day ? 'aria-current="true"' : ''}>${Number(day.slice(-2))} 日</a>`).join('') : '<small>本月还没有写下心情</small>'}</nav>` : ''}
    <div class="mood-time-shortcuts" aria-label="快速切换时间"><a href="${moodArchiveLink(moodDateSelection(filters))}">全部日子</a>${[['week','最近 7 天'],['recent','近 30 天'],['month','本月'],['year','今年'],['anniversary','往年今日']].map(([period,label]) => `<a class="${filters.period === period ? 'is-active' : ''}" href="${moodArchiveLink(moodDateSelection(filters, { period }))}" ${filters.period === period ? 'aria-current="true"' : ''}>${label}</a>`).join('')}</div>
    <details class="mood-exact-date" ${filters.from || filters.to ? 'open' : ''}><summary>记得具体的日子？ <span>直接跳转 / 选择一段时间 ↗</span></summary>
      <form id="mood-jump-form">${moodDateFields('jump', '跳到某一天', filters.day, true)}<button type="submit">去那一天 ↗</button><p class="mood-date-error" data-mood-date-error role="alert" hidden></p></form>
      <form id="mood-range-form"><div class="mood-range-inputs">${moodDateFields('from', '从这一天', filters.from)}${moodDateFields('to', '到这一天', filters.to)}</div><button type="submit">翻阅这一段 ↗</button><p class="mood-date-error" data-mood-date-error role="alert" hidden></p></form>
    </details>
    ${dates.length ? `<div class="mood-time-endpoints"><a href="${moodArchiveLink({ day: dates[0], view: filters.view })}">最初的那一页 <span>${dates[0]}</span> ↗</a><a href="${moodArchiveLink({ day: dates.at(-1), view: filters.view })}">最近的记录 ↗</a></div>` : ''}
  </section>`;
}

function moodsPage() {
  const filters = moodArchiveParams();
  const all = state.moods.slice().sort((a, b) => b.date.localeCompare(a.date));
  const filtered = moodFilteredEntries(filters);
  const pages = Math.max(1, Math.ceil(filtered.length / 24));
  filters.page = Math.min(filters.page, pages);
  const visible = filtered.slice((filters.page - 1) * 24, filters.page * 24);
  const groups = [...new Set(visible.map(entry => entry.date.slice(0, 7)))];
  const today = state.moods.find(entry => entry.date === localDay());
  const periods = { week: '最近 7 天', recent: '近 30 天', month: '本月', year: '今年', anniversary: '往年今日' };
  const description = [filters.day, filters.year && `${filters.year} 年`, filters.month && moodMonthLabel(filters.month), periods[filters.period], filters.from && `从 ${filters.from}`, filters.to && `至 ${filters.to}`, filters.mood && moodInfo(filters.mood)?.[2], filters.q && `“${filters.q}”`].filter(Boolean).join(' · ');
  return `<div class="container page-moods"><a class="back-to-directory" href="#home">← 回到首页</a>
    <header class="mood-archive-hero"><div><span class="journal-kicker">THE WEATHER WITHIN · 心情手记</span><h1>把心情，<br>慢慢<span>收藏。</span></h1><p>晴天、阴天，还有说不清的那些天。<br>把每一天的自己，轻轻夹进书页里。</p><div class="mood-hero-actions">
      ${state.admin ? `<button class="btn mood-write" type="button" data-action="edit-mood">${today ? '编辑今日心情' : '写下今日心情'} <span aria-hidden="true">↗</span></button>` : '<a class="mood-hero-link" href="#moods?item=mood-archive-records">翻一翻旧日的天气 ↓</a>'}
      <button class="mood-random" type="button" data-mood-random ${filtered.length ? '' : 'disabled'}><span aria-hidden="true">⤨</span> 随机翻一页</button>
    </div></div><div class="mood-keepsake" aria-hidden="true"><span class="mood-keepsake-top">A SMALL COLLECTION OF DAYS</span><span class="mood-keepsake-flower">✳</span><span class="mood-keepsake-count">${all.length.toString().padStart(2, '0')}</span><span>个被珍藏的日子</span><small>every feeling has a place here</small></div></header>
    <div class="mood-archive-layout">${moodArchiveIndex(filters, all)}<section class="mood-archive-records" id="mood-archive-records" aria-labelledby="mood-records-title">
      <div class="mood-records-heading"><div><span class="journal-kicker">COLLECTED MOMENTS</span><h2 id="mood-records-title">${filters.day ? esc(filters.day) : '旧日的天气'}</h2></div><span>${filtered.length} / ${all.length} 则心情</span></div>
      ${moodDateNavigation(filters, all)}
      <form class="mood-keyword-search" id="mood-search-form" role="search"><label class="mood-sr-only" for="mood-query">搜索心情、日期或记忆中的一句话</label><span aria-hidden="true">⌕</span><input id="mood-query" name="q" type="search" maxlength="120" value="${esc(filters.q)}" placeholder="找回记忆中的一句话…"><button type="submit">寻找 ↗</button></form>
      <div class="mood-results-tools"><label>翻阅顺序 <select data-mood-filter="order"><option value="desc" ${filters.order === 'desc' ? 'selected' : ''}>从新到旧</option><option value="asc" ${filters.order === 'asc' ? 'selected' : ''}>从旧到新</option></select></label><nav class="mood-view-switch" aria-label="展示方式"><a href="${moodArchiveLink({ ...filters, view: 'cards' })}" ${filters.view === 'cards' ? 'aria-current="true"' : ''}>▦ 卡片</a><a href="${moodArchiveLink({ ...filters, view: 'timeline' })}" ${filters.view === 'timeline' ? 'aria-current="true"' : ''}>☷ 时间线</a></nav></div>
      ${description ? `<div class="mood-active-filters"><span>${esc(description)}</span><a href="${moodArchiveLink({ view: filters.view, order: filters.order })}">清除筛选 ×</a></div>` : ''}
      ${visible.length ? groups.map(month => `<section class="mood-month-group" aria-label="${moodMonthLabel(month)}"><h3><span>${moodMonthLabel(month)}</span><small>THE LITTLE DAYS</small></h3><div class="mood-timeline mood-display-${filters.view}">${visible.filter(entry => entry.date.startsWith(month)).map(entry => moodCard(entry, true)).join('')}</div></section>`).join('') : `<div class="mood-archive-empty"><span aria-hidden="true">☁</span><h3>${all.length ? '这一页，暂时留白' : '故事从第一种心情开始'}</h3><p>${filters.period === 'anniversary' ? '往年的今天还没有留下心情，去其他日子看看吧。' : all.length ? '翻到相邻月份，或换一段时间看看。' : '等土豆写下第一笔，这里就有了自己的天气。'}</p>${state.admin ? `<button class="quiet-button" type="button" data-action="edit-mood" data-date="${esc(filters.day || localDay())}">写下一则心情 ↗</button>` : ''}</div>`}
      ${pages > 1 ? `<nav class="mood-pagination" aria-label="心情历史分页">${filters.page > 1 ? `<a href="${moodArchiveLink({ ...filters, page: filters.page - 1 })}">← 上一页</a>` : '<span></span>'}<span>${filters.page} / ${pages}</span>${filters.page < pages ? `<a href="${moodArchiveLink({ ...filters, page: filters.page + 1 })}">下一页 →</a>` : '<span></span>'}</nav>` : ''}
    </section></div><div class="mood-archive-signoff"><span>晴雨都是日常，落笔就成了收藏。</span><small>WITH A LITTLE TENDERNESS · 土豆的心情手记</small></div>
  </div>`;
}

function moodModal(day = localDay()) {
  const entry = state.moods.find(item => item.date === day);
  openModal(`<div class="mood-composer"><span class="journal-kicker">A NOTE TO MYSELF</span><h2 id="mood-composer-title">今天，心里是什么天气？</h2><p>挑一种心情，再为这一天留下一点文字。</p><form id="mood-form">
    <input type="hidden" id="mood-date" name="date" value="${esc(day)}">
    ${moodDateFields('record', '这一页的日期', day, true)}<div class="mood-compose-shortcuts"><button type="button" data-mood-compose-shift="-1">← 前一天</button><button type="button" data-mood-compose-today>今天</button><button type="button" data-mood-compose-shift="1">后一天 →</button></div><p class="mood-date-error" data-mood-date-error role="alert" hidden></p>
    <fieldset class="mood-choice-grid"><legend>选择心情</legend>${homeMoods.map(([key, icon, label]) => `<label class="mood-choice"><input type="radio" name="mood" value="${key}" ${entry?.mood === key ? 'checked' : ''} required><span><b aria-hidden="true">${icon}</b>${label}</span></label>`).join('')}</fieldset>
    <div class="mood-note-heading"><label for="mood-note">留一句给这一天 <small>选填</small></label><span id="mood-note-count">${entry?.note?.length || 0} / 120</span></div><textarea class="field" id="mood-note" name="note" maxlength="120" placeholder="此刻想记住的小事、心里飘过的一朵云……">${esc(entry?.note)}</textarea>
    <p class="mood-save-hint" id="mood-save-hint">${entry ? '这一天已有记录，保存将更新原来的心情。' : '心情会长期保存在手记里，访客也可以看到。'}</p><button class="btn" type="submit">收藏这一天 <span aria-hidden="true">↗</span></button><a class="mood-composer-history" href="#moods" data-mood-open-history>翻阅心情手记 →</a>
  </form></div>`);
  modal.setAttribute('aria-labelledby', 'mood-composer-title');
}

function populateMoodForm(day) {
  const entry = state.moods.find(item => item.date === day);
  modal.querySelectorAll('[name="mood"]').forEach(input => { input.checked = input.value === entry?.mood; });
  modal.querySelector('#mood-note').value = entry?.note || '';
  modal.querySelector('#mood-note-count').textContent = `${entry?.note?.length || 0} / 120`;
  modal.querySelector('#mood-save-hint').textContent = entry ? '这一天已有记录，保存将更新原来的心情。' : '心情会长期保存在手记里，访客也可以看到。';
}

function moodDateError(form, message) {
  const node = form.querySelector('[data-mood-date-error]');
  node.textContent = message;
  node.hidden = !message;
}

function updateMoodComposerDate(form) {
  const day = moodDateFromParts(Object.fromEntries(new FormData(form).entries()), 'record');
  if (!day) { moodDateError(form, '请填写有效的年、月、日，例如 2024 / 2 / 29。'); return false; }
  moodDateError(form, '');
  const hidden = form.querySelector('#mood-date');
  if (hidden.value !== day) { hidden.value = day; populateMoodForm(day); }
  return true;
}

document.addEventListener('change', event => {
  const key = event.target.dataset?.moodFilter;
  if (key === 'order') location.hash = moodArchiveLink({ ...moodArchiveParams(), order: event.target.value, page: 1 });
  if (event.target.name?.startsWith('record_')) updateMoodComposerDate(event.target.form);
});
document.addEventListener('input', event => {
  if (event.target.id === 'mood-note') document.querySelector('#mood-note-count').textContent = `${event.target.value.length} / 120`;
});
document.addEventListener('submit', event => {
  const form = event.target;
  if (form.id === 'mood-form') {
    if (!updateMoodComposerDate(form)) { event.preventDefault(); event.stopImmediatePropagation(); }
    return;
  }
  if (!['mood-search-form', 'mood-jump-form', 'mood-range-form'].includes(form.id)) return;
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form).entries());
  const filters = moodArchiveParams();
  if (form.id === 'mood-search-form') { location.hash = moodArchiveLink({ ...filters, q: values.q.trim(), page: 1 }); return; }
  const day = form.id === 'mood-jump-form' ? moodDateFromParts(values, 'jump') : '';
  const from = form.id === 'mood-range-form' ? moodDateFromParts(values, 'from') : '';
  const to = form.id === 'mood-range-form' ? moodDateFromParts(values, 'to') : '';
  if (day === null || from === null || to === null || (form.id === 'mood-jump-form' && !day)) { moodDateError(form, '请完整填写有效的年、月、日。'); return; }
  if (from && to && from > to) { moodDateError(form, '开始日期应早于或等于结束日期。'); return; }
  moodDateError(form, '');
  location.hash = moodArchiveLink(moodDateSelection(filters, { day, from, to }));
});
document.addEventListener('click', event => {
  if (event.target.closest('[data-mood-open-history]')) requestModalClose();
  if (event.target.closest('[data-mood-random]')) {
    const entries = moodFilteredEntries(moodArchiveParams());
    const entry = entries[Math.floor(Math.random() * entries.length)];
    if (entry) location.hash = moodArchiveLink({ day: entry.date, view: moodArchiveParams().view });
  }
  const dateButton = event.target.closest('[data-mood-compose-shift], [data-mood-compose-today]');
  if (dateButton) {
    const form = dateButton.closest('form');
    let day = localDay();
    if (!dateButton.hasAttribute('data-mood-compose-today')) {
      const date = new Date(`${form.querySelector('#mood-date').value}T12:00:00`);
      date.setDate(date.getDate() + Number(dateButton.dataset.moodComposeShift));
      day = dateKey(date);
    }
    if (!validMoodDay(day)) return;
    ['year','month','day'].forEach((part,index) => { form.elements[`record_${part}`].value = day.split('-')[index]; });
    updateMoodComposerDate(form);
  }
});
