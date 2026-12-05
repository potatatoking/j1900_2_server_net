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
  const month = /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(params.get('month') || '') ? params.get('month') : '';
  const year = /^[0-9]{4}$/.test(params.get('year') || '') ? params.get('year') : '';
  return {day, month, year};
}

function moodArchiveLink(values = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (!value || (key === 'page' && value <= 1) || (key === 'view' && value === 'cards') || (key === 'order' && value === 'desc')) continue;
    params.set(key, value);
  }
  return `#moods${params.size ? `?${params}` : ''}`;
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

function moodRecordedSelection() {
  const all = state.moods.slice().sort((a,b) => b.date.localeCompare(a.date));
  const filters = moodArchiveParams();
  const requested = filters.day || filters.month || filters.year;
  const selected = all.find(entry => requested && entry.date.startsWith(requested)) || all[0];
  return { all, selected, year: selected?.date.slice(0,4) || '', month: selected?.date.slice(0,7) || '' };
}

function moodArchiveContent() {
  const {all, selected, year, month} = moodRecordedSelection();
  const years = [...new Set(all.map(entry => entry.date.slice(0,4)))];
  const months = [...new Set(all.filter(entry=>entry.date.startsWith(year)).map(entry=>entry.date.slice(0,7)))];
  const days = all.filter(entry=>entry.date.startsWith(month));
  const links = (items, level, label, current) => `<section class="mood-date-list"><h3>${label}</h3><nav aria-label="按${label}翻阅" data-mood-period="${level === 'day' ? month : level === 'month' ? year : ''}">${items.map(value => {
    const date = level === 'year' ? value : level === 'month' ? value : value.date;
    const text = level === 'year' ? `${value} 年` : level === 'month' ? `${Number(value.slice(5))} 月` : `${Number(value.date.slice(8))} 日`;
    return `<a class="mood-year-link ${date === current ? 'is-active' : ''}" href="${moodArchiveLink({[level]:date})}" ${date===current ? 'aria-current="true"' : ''}><span>${esc(text)}</span>${level==='day' ? `<small>${esc(moodInfo(value.mood)?.[2] || '')}</small>` : `<small>${all.filter(entry=>entry.date.startsWith(date)).length} 则</small>`}</a>`;
  }).join('')}</nav></section>`;
  return all.length ? `<div class="mood-basic-browser"><div class="mood-recorded-dates">${links(years,'year','年',year)}${links(months,'month','月',month)}${links(days,'day','日',selected.date)}</div><section class="mood-day-reading" aria-label="当天心情"><span class="journal-kicker">A DAY TO KEEP</span>${moodCard(selected,true)}</section></div>` : '<div class="mood-archive-empty"><h2>还没有心情记录</h2><p>等第一篇心情，慢慢写下。</p></div>';
}

function moodsPage() {
  return `<div class="container page-moods mood-simple"><div class="module-nav-links"><a class="back-to-directory module-back-link" href="#life">← 返回生活日记</a><a class="back-to-directory back-to-directory-secondary" href="#home?item=home-chapters">← 返回目录</a></div><header class="mood-simple-heading"><div><span class="journal-kicker">THE WEATHER WITHIN</span><h1>心情手记</h1><p>选一个日子，读一读那天的心情。</p></div>${state.admin ? '<button class="btn mood-write" type="button" data-action="edit-mood">记录心情 ↗</button>' : ''}</header><div id="mood-archive">${moodArchiveContent()}</div></div>`;
}

let moodReadingAnimation;
function updateMoodDayView() {
  const archive = app.querySelector('#mood-archive');
  if (!archive) return false;
  const template = document.createElement('template');
  template.innerHTML = moodArchiveContent();
  const reading = archive.querySelector('.mood-day-reading');
  const nextReading = template.content.querySelector('.mood-day-reading');
  moodReadingAnimation?.cancel();
  if (!reading || !nextReading) {
    archive.replaceChildren(template.content);
    return true;
  }
  const lists = archive.querySelectorAll('.mood-date-list nav');
  template.content.querySelectorAll('.mood-date-list nav').forEach((next, index) => {
    const current = lists[index];
    if (!current) return;
    const oldLinks = [...current.querySelectorAll('a')];
    const newLinks = [...next.querySelectorAll('a')];
    if (oldLinks.length !== newLinks.length || oldLinks.some((link, index) => link.getAttribute('href') !== newLinks[index].getAttribute('href'))) {
      const scroll = current.dataset.moodPeriod === next.dataset.moodPeriod ? current.scrollTop : 0;
      const focused = current.contains(document.activeElement);
      current.innerHTML = next.innerHTML;
      current.scrollTop = scroll;
      if (focused) current.querySelector('[aria-current]')?.focus({ preventScroll: true });
    } else newLinks.forEach((link, index) => {
      const previous = oldLinks[index];
      previous.className = link.className;
      if (previous.innerHTML !== link.innerHTML) previous.innerHTML = link.innerHTML;
      if (link.hasAttribute('aria-current')) previous.setAttribute('aria-current', 'true');
      else previous.removeAttribute('aria-current');
    });
    current.dataset.moodPeriod = next.dataset.moodPeriod;
  });
  const restoreEditFocus = reading.contains(document.activeElement);
  reading.innerHTML = nextReading.innerHTML;
  if (restoreEditFocus) reading.querySelector('[data-action="edit-mood"]')?.focus({ preventScroll: true });
  if (reading.animate && !motionReduced()) moodReadingAnimation = reading.animate([{opacity:.4,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{duration:135,easing:'ease-out'});
  return true;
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
  window.BlogForms?.resize(modal.querySelector('#mood-note'));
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

});
document.addEventListener('click', async event => {
  const historyLink = event.target.closest('[data-mood-open-history]');
  if (historyLink && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    if (await requestModalClose()) location.hash = historyLink.hash;
    return;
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
