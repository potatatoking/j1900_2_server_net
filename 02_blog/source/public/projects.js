const projectSectionLabels = {
  description: '项目简介',
  techStack: '技术栈',
  learnings: '学到了什么'
};

function projectSections(project = {}) {
  const sections = (project.sections || []).map(section => section.field
    ? { ...section, title: projectSectionLabels[section.field], content: project[section.field] }
    : section);
  for (const [field, title] of Object.entries(projectSectionLabels)) {
    if (!sections.some(section => section.field === field)) sections.push({ field, title, content: project[field] });
  }
  return sections;
}

function projectEntry(item) {
  const id = esc(item.id);
  const sections = projectSections(item).filter(section => section.title && section.content?.trim());
  return `<article class="project-row" id="project-${id}" tabindex="-1" aria-labelledby="project-title-${id}">
    <header class="project-row-header">
      <div class="project-row-title">
        <span class="project-status" data-status="${item.status === 'completed' ? 'completed' : 'active'}">${item.status === 'completed' ? '已完成' : '进行中'}</span>
        <h1 id="project-title-${id}">${esc(item.title)}</h1>
      </div>
      ${item.url ? `<a class="project-external" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">打开项目 <span aria-hidden="true">↗</span></a>` : ''}
    </header>
    ${sections.map(({ title, content }) => `<section class="project-detail-section"><h2>${esc(title)}</h2><p class="project-description">${esc(content)}</p></section>`).join('')}
    ${state.admin ? `<footer class="project-detail-actions"><button class="quiet-button" type="button" data-action="edit-project" data-id="${id}">编辑项目</button><button class="quiet-button" type="button" data-action="toggle-project" data-id="${id}">${item.status === 'active' ? '标记为已完成 ✓' : '移回进行中 ↻'}</button><button class="quiet-button" type="button" data-action="delete-project" data-id="${id}">删除项目</button></footer>` : ''}
  </article>`;
}

function projectDirectoryHref() {
  return `#work?module=projects${projectFromAbout() ? '&from=about' : ''}`;
}

function projectGroup(status) {
  const projects = (state.projects || []).filter(item => item.status === status)
    .sort((a, b) => (a.displayOrder ?? Infinity) - (b.displayOrder ?? Infinity) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || a.id.localeCompare(b.id));
  if (!projects.length) return '';
  const title = status === 'completed' ? '已完成' : '进行中';
  const directory = projectDirectoryHref();
  return `<section class="project-group" data-status="${status}" aria-labelledby="projects-${status}-title">
    <header class="project-group-heading"><h2 id="projects-${status}-title">${title}</h2><span>${projects.length} 个项目</span></header>
    <ul class="project-list">${projects.map(item => `<li><a class="project-directory-entry" href="${directory}&amp;item=project-${encodeURIComponent(item.id)}"><strong>${esc(item.title)}</strong><span aria-hidden="true">→</span></a></li>`).join('')}</ul>
  </section>`;
}

function renderProjects() {
  return `<section class="work-projects" id="work-projects" tabindex="-1" aria-label="项目记录">
    ${state.admin ? '<div class="work-projects-heading"><button class="btn tiny" type="button" data-action="new-project">＋ 添加项目</button></div>' : ''}
    ${projectGroup('active') + projectGroup('completed') || '<p class="project-empty">还没有发布项目。</p>'}
  </section>`;
}

function projectEditorSection({ field, title, content }) {
  return `<fieldset class="project-editor-section" data-project-field="${esc(field)}">
    ${field ? `<legend>${esc(title)}</legend>` : `<legend>自定义分区</legend><label>分区标题<input class="field" data-section-title maxlength="40" value="${esc(title)}" placeholder="例如：实现过程、成果与链接" required></label>`}
    <label>内容<textarea class="field" ${field ? `name="${field}"` : ''} data-section-content rows="3" ${field === 'description' ? '' : `maxlength="${field === 'techStack' ? 2000 : 10000}"`}>${esc(content)}</textarea></label>
    <div class="project-editor-actions">
      <button class="quiet-button" type="button" data-section-command="up">上移</button>
      <button class="quiet-button" type="button" data-section-command="down">下移</button>
      ${field ? '' : '<button class="quiet-button" type="button" data-section-command="remove">移除分区</button>'}
    </div>
  </fieldset>`;
}

function projectEditor(item = null, status = 'active') {
  if (!state.admin) return;
  openModal(`<h2>${item ? '编辑项目' : '添加项目'}</h2>
    <form id="project-form" ${item ? `data-id="${esc(item.id)}"` : ''}>
      <label for="project-title">项目名称</label>
      <input class="field" id="project-title" name="title" maxlength="60" value="${esc(item?.title)}" required>
      <div class="project-editor-meta">
        <label>项目状态<select class="field" name="status"><option value="active" ${(item?.status || status) === 'active' ? 'selected' : ''}>进行中</option><option value="completed" ${(item?.status || status) === 'completed' ? 'selected' : ''}>已完成</option></select></label>
        <label>列表顺序（数字小的排前）<input class="field" name="displayOrder" type="number" min="1" max="9999" value="${esc(item?.displayOrder)}"></label>
      </div>
      <label for="project-url">项目链接（可选）</label>
      <input class="field" id="project-url" name="url" type="url" maxlength="1000" value="${esc(item?.url)}" placeholder="https://">
      <div class="project-editor-sections">${projectSections(item || {}).map(projectEditorSection).join('')}</div>
      <button class="quiet-button" type="button" data-section-command="add">＋ 添加分区</button>
      <p class="form-error" role="alert"></p>
      <button class="btn" type="submit">保存项目</button>
    </form>`);
  document.querySelector('#project-title')?.focus();
}

function changeProjectSections(control) {
  const form = control.closest('#project-form');
  if (!form) return;
  const list = form.querySelector('.project-editor-sections');
  const command = control.dataset.sectionCommand;
  if (command === 'add') {
    list.insertAdjacentHTML('beforeend', projectEditorSection({}));
    list.lastElementChild.querySelector('[data-section-title]').focus();
    return;
  }
  const row = control.closest('[data-project-field]');
  if (command === 'remove' && !row.dataset.projectField) {
    row.remove();
    form.querySelector('[data-section-command=add]').focus();
  } else if (command === 'up' && row.previousElementSibling) {
    list.insertBefore(row, row.previousElementSibling);
    control.focus();
  } else if (command === 'down' && row.nextElementSibling) {
    list.insertBefore(row.nextElementSibling, row);
    control.focus();
  }
}

function focusProject(id = '') {
  const target = document.getElementById(id ? `project-${id}` : 'work-projects');
  target?.focus({ preventScroll: true });
}

document.addEventListener('click', async event => {
  const sectionButton = event.target.closest('[data-section-command]');
  if (sectionButton) return changeProjectSections(sectionButton);
  const button = event.target.closest('[data-action]');
  if (!button || !state.admin) return;
  const { action, id, status } = button.dataset;
  if (!['new-project', 'edit-project', 'delete-project', 'toggle-project'].includes(action)) return;
  const item = (state.projects || []).find(project => project.id === id);
  try {
    if (action === 'new-project') return projectEditor(null, status || 'active');
    if (!item) return;
    if (action === 'edit-project') return projectEditor(item);
    if (action === 'delete-project') {
      if (!confirm('确定删除这个项目吗？')) return;
      await request(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
      state.projects = state.projects.filter(project => project.id !== id);
      if (!closeRemovedDetail('project', id)) refreshAdminRegions('#work-projects, .section-entries');
      toast('项目已删除');
    }
    if (action === 'toggle-project') {
      button.disabled = true;
      const updated = await request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ status: item.status === 'active' ? 'completed' : 'active' }) });
      state.projects = state.projects.map(project => project.id === id ? updated : project);
      refreshAdminRegions('#work-projects, .section-entries'); focusProject(id); toast(updated.status === 'completed' ? '已收录到完成的项目' : '已移回进行中');
    }
  } catch (error) { button.disabled = false; toast(error.message); }
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (form.id !== 'project-form') return;
  event.preventDefault();
  if (!state.admin) return;
  const button = form.querySelector('[type=submit]');
  if (button.disabled) return;
  button.disabled = true; form.querySelector('.form-error').textContent = '';
  try {
    const id = form.dataset.id, values = Object.fromEntries(new FormData(form));
    values.sections = [...form.querySelectorAll('[data-project-field]')].map(row => row.dataset.projectField
      ? { field: row.dataset.projectField }
      : { title: row.querySelector('[data-section-title]').value, content: row.querySelector('[data-section-content]').value });
    const item = await request(id ? `/api/projects/${encodeURIComponent(id)}` : '/api/projects', { method: id ? 'PUT' : 'POST', body: JSON.stringify(values) });
    state.projects = (state.projects || []).filter(project => project.id !== item.id).concat(item);
    await requestModalClose();
    refreshAdminRegions('#work-projects, .section-entries');
    if (id) focusProject(item.id);
    toast('项目已保存');
  } catch (error) { form.querySelector('.form-error').textContent = error.message; button.disabled = false; }
});
