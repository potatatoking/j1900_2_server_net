/* Structured document editor and durable drafts; no third-party runtime. */
(() => {
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const tags = new Set(['p','h2','h3','blockquote','ul','ol','li','strong','em','u','a','br','img']);
  const files = new Map();
  let active = null;
  const local = {
    get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
    remove(key) { try { localStorage.removeItem(key); } catch { /* Storage may be disabled. */ } }
  };
  function forgetDraft(id, postId) {
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith('blog-writing:post:')) continue;
        if (local.get(key)?.draftId === id || key === `blog-writing:post:${id}` || (postId && key === `blog-writing:post:${postId}`)) local.remove(key);
      }
    } catch { /* Storage may be disabled. */ }
  }
  function url(value) { try { const u = new URL(value); return ['http:','https:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { return ''; } }
  function renderNodes(nodes = [], previews = false) {
    return nodes.map(n => {
      if (n.type === 'text') return escape(n.text);
      if (!tags.has(n.type)) return '';
      if (n.type === 'br') return '<br>';
      if (n.type === 'img') {
        if (!/^\/assets\/uploads\/[\w-]+\.(png|jpg|webp)$/.test(n.src || '')) return '';
        const src = escape(window.BlogImages.source(n.src));
        return previews ? `<img class="document-image-original" src="${src}" alt="${escape(n.alt)}" loading="lazy" decoding="async" data-image-original="${escape(n.src)}" role="button" tabindex="0" aria-label="查看原图：${escape(n.alt || '正文配图')}">` : `<img src="${src}" alt="${escape(n.alt)}" loading="lazy">`;
      }
      const inner = renderNodes(n.children || [], previews);
      if (n.type === 'a') return url(n.href) ? `<a href="${escape(url(n.href))}" target="_blank" rel="noopener noreferrer nofollow ugc">${inner}</a>` : inner;
      return `<${n.type}>${inner}</${n.type}>`;
    }).join('');
  }
  function render(post) {
    const text = post.document ? renderNodes(post.document, true) : escape(post.content).replace(/\n/g, '<br>');
    return `<div class="document-body">${text}</div>${post.sourceUrl && url(post.sourceUrl) ? `<p class="document-source"><a href="${escape(url(post.sourceUrl))}" target="_blank" rel="noopener noreferrer nofollow ugc">关联链接 ↗</a></p>` : ''}${post.attachments?.length ? `<ul class="document-attachments">${post.attachments.map((id,i) => /^[\w-]+$/.test(id) ? `<li><a href="/api/documents/${escape(id)}" target="_blank" rel="noopener">📎 ${escape(files.get(id)?.name || `文档 ${i+1}`)} · 下载</a></li>` : '').join('')}</ul>` : ''}`;
  }
  function serialize(parent) {
    return [...parent.childNodes].flatMap(n => {
      if (n.nodeType === 3) return n.textContent ? [{type:'text',text:n.textContent}] : [];
      if (n.nodeType !== 1 || ['SCRIPT','STYLE','IFRAME','OBJECT','SVG','MATH'].includes(n.tagName)) return [];
      let type = n.tagName.toLowerCase();
      type = ({div:'p',b:'strong',i:'em'})[type] || type;
      if (type === 'img') {
        const src = (n.getAttribute('src') || '').replace(/\?preview=1$/, '');
        return /^\/assets\/uploads\/[\w-]+\.(png|jpg|webp)$/.test(src) ? [{type,src,alt:n.alt || ''}] : [];
      }
      if (type === 'br') return [{type}];
      const children = serialize(n);
      if (type === 'a') return url(n.getAttribute('href')) ? [{type,href:url(n.getAttribute('href')),children}] : children;
      return tags.has(type) ? [{type,children}] : children;
    });
  }
  async function api(route, method = 'GET', data) {
    if (data && window.BlogImages) data = await window.BlogImages.prepare(data);
    const r = await fetch(route, {method, headers: data ? {'Content-Type':'application/json'} : {}, body:data ? JSON.stringify(data) : undefined});
    const value = await r.json();
    if (!r.ok) throw new Error(value.error || '保存失败，请稍后再试');
    return value;
  }
  function dataUrl(file) { return new Promise((resolve,reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('文件读取失败')); r.readAsDataURL(file); }); }
  function enhance(form, initial = {}, key, onChange = () => {}) {
    const textarea = form.querySelector('textarea[name="content"]');
    if (!textarea || form._writing) return form._writing;
    const saved = local.get(key);
    if (saved) {
      for (const [name,value] of Object.entries(saved.fields || {})) { const field = form.elements.namedItem(name); if (field && field.type !== 'hidden' && typeof value === 'string') field.value = value; }
      initial = {...initial,...saved};
    }
    const container = document.createElement('section'); container.className = 'writing-editor';
    container.innerHTML = `<div class="writing-toolbar" role="toolbar" aria-label="文档格式"><span class="writing-tool-group"><button type="button" data-command="bold" aria-label="加粗" title="加粗（Ctrl / ⌘ + B）" aria-pressed="false"><b>粗体</b></button><button type="button" data-command="italic" title="斜体（Ctrl / ⌘ + I）" aria-pressed="false">斜体</button><button type="button" data-command="formatBlock" data-value="h2">标题</button><button type="button" data-command="formatBlock" data-value="p">正文</button></span><span class="writing-tool-group"><button type="button" data-command="insertUnorderedList">列表</button><button type="button" data-command="insertOrderedList">编号</button><button type="button" data-command="formatBlock" data-value="blockquote">引用</button><button type="button" data-link>链接</button><button type="button" data-image>插图</button><button type="button" data-document>文档</button></span><span class="writing-tool-group writing-view-tools"><button type="button" data-command="undo" title="撤销（Ctrl / ⌘ + Z）">↶<span class="sr-only">撤销</span></button><button type="button" data-command="redo" title="重做">↷<span class="sr-only">重做</span></button><button type="button" data-writing-preview aria-pressed="false">预览</button><button type="button" data-writing-focus aria-pressed="false">专注</button></span></div><div class="writing-link-panel" role="group" aria-label="插入文字链接" hidden><label>链接地址<input class="field" type="url" data-link-address disabled placeholder="https://example.com" aria-label="链接地址"></label><div><button type="button" data-apply-link>插入链接</button><button type="button" data-cancel-link>取消</button></div><p data-link-error role="alert"></p></div><div class="writing-page document-body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="正文编辑区" data-placeholder="从这一刻的想法开始，慢慢写。" spellcheck="false"></div><div class="writing-preview document-body" aria-label="正文预览" hidden></div><div class="writing-footnote"><span data-writing-count>0 字</span><span>Ctrl / ⌘ + S 保存草稿</span></div><details class="writing-extras" ${initial.sourceUrl || initial.attachments?.length ? 'open' : ''}><summary>关联链接与附件 <span>选填</span></summary><label>关联链接<input class="field writing-source" type="url" placeholder="https://…" value="${escape(initial.sourceUrl)}"></label><div class="writing-attachments"></div><small>图片可裁剪；文档支持 PDF、Word、TXT、Markdown、ODT，单个最多 10 MB。</small></details><input type="file" class="writing-image-file" accept="image/png,image/jpeg,image/webp" multiple hidden><input type="file" class="writing-document-file" accept=".pdf,.doc,.docx,.txt,.md,.odt" multiple hidden><p class="writing-status" role="status" aria-live="polite"></p><p class="writing-error" role="alert"></p>`;
    if (textarea.parentElement.tagName === 'LABEL') textarea.parentElement.after(container);
    else textarea.after(container);
    textarea.hidden = true; textarea.required = false;
    const page = container.querySelector('.writing-page'), source = container.querySelector('.writing-source');
    page.innerHTML = initial.document ? renderNodes(initial.document) : `<p>${escape(textarea.value).replace(/\n/g,'<br>')}</p>`;
    const model = {attachments:initial.attachments || [], page, key, busy:false, range:null, changed:false, completed:false, composing:false, pending:false, preview:false};
    let localTimer;
    form._writing = model;
    const error = message => { container.querySelector('.writing-error').textContent = message; };
    const status = message => { container.querySelector('.writing-status').textContent = message; };
    const collect = () => {
      textarea.value = model.preview ? model.previewText : page.innerText;
      return {content:textarea.value, document:serialize(page), sourceUrl:source.value, attachments:[...model.attachments]};
    };
    function stash() {
      clearTimeout(localTimer); model.pending = false;
      if (model.completed) return;
      collect();
      const fields = {};
      for (const field of form.elements) if (field.name && !['password','file','hidden'].includes(field.type) && !/password/i.test(field.name)) fields[field.name] = field.value;
      fields.content = textarea.value;
      const ok = local.set(model.key,{...collect(),fields,...(model.draftId ? {draftId:model.draftId} : {}),updatedAt:new Date().toISOString()});
      status(ok ? '已保存到当前浏览器' : '浏览器无法保存草稿，请手动保存或保持页面打开');
      model.changed = true; onChange();
    }
    function schedule(event) {
      if (event?.target.closest('.writing-link-panel')) return;
      model.changed = true; model.pending = true; clearTimeout(localTimer);
      if (!model.composing && !event?.isComposing) localTimer = setTimeout(stash, 250);
      updateCount();
    }
    function updateCount() {
      const count = (model.preview ? model.previewText : page.textContent).trim().length;
      const meter = container.querySelector('[data-writing-count]');
      meter.textContent = textarea.maxLength > 0 ? `${count} / ${textarea.maxLength} 字` : `${count} 字`;
      meter.classList.toggle('is-near-limit', textarea.maxLength > 0 && count >= textarea.maxLength * .9);
      page.dataset.empty = String(!count && !page.querySelector('img'));
    }
    model.collect = collect; model.stash = stash; model.status = status; model.error = error;
    model.flush = () => { if (model.pending) stash(); };
    model.dispose = () => clearTimeout(localTimer);
    function remember() {
      const sel = getSelection();
      if (sel?.rangeCount && page.contains(sel.anchorNode)) {
        model.range = sel.getRangeAt(0).cloneRange();
        for (const button of container.querySelectorAll('[data-command="bold"], [data-command="italic"]')) button.setAttribute('aria-pressed', String(document.queryCommandState(button.dataset.command)));
      }
    }
    function restore() { page.focus(); const sel = getSelection(); if (model.range && page.contains(model.range.startContainer)) { sel.removeAllRanges(); sel.addRange(model.range); } else { const r = document.createRange(); r.selectNodeContents(page); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); } }
    model.remember = remember; model.restore = restore;
    function insert(html) { restore(); document.execCommand('insertHTML',false,html); remember(); stash(); }
    function attachmentList() { container.querySelector('.writing-attachments').innerHTML = model.attachments.map((id,i) => `<div><a href="/api/documents/${escape(id)}" target="_blank" rel="noopener">📎 ${escape(files.get(id)?.name || `文档 ${i+1}`)}</a><button type="button" data-remove-file="${escape(id)}" aria-label="移除附件">移除</button></div>`).join(''); }
    attachmentList();
    page.addEventListener('keyup',remember); page.addEventListener('mouseup',remember); page.addEventListener('focusout',remember);
    form.addEventListener('input',schedule);
    form.addEventListener('compositionstart', event => { if (event.target.closest('.writing-link-panel')) return; model.composing = true; clearTimeout(localTimer); });
    form.addEventListener('compositionend', event => { model.composing = false; schedule(event); });
    form.addEventListener('keydown', event => {
      if (event.isComposing || model.composing || event.keyCode === 229) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (model.busy || model.publishing) return;
        model.flush();
        if (active?.form === form) active.save().catch(problem => error(problem.message));
        else stash();
      }
    });
    const linkPanel = container.querySelector('.writing-link-panel');
    const linkField = container.querySelector('[data-link-address]');
    function closeLink() { linkPanel.hidden = true; linkField.disabled = true; linkField.value = ''; restore(); }
    function applyLink() {
      const href = url(linkField.value.trim());
      if (!href) { container.querySelector('[data-link-error]').textContent = '请填写完整的 http 或 https 链接'; linkField.focus(); return; }
      closeLink();
      if (getSelection().isCollapsed) insert(`<a href="${escape(href)}">${escape(href)}</a>`);
      else { document.execCommand('createLink',false,href); remember(); stash(); }
    }
    linkField.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); applyLink(); }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeLink(); }
    });
    container.querySelector('.writing-toolbar').addEventListener('mousedown',e => { if (e.target.closest('button')) e.preventDefault(); });
    container.addEventListener('click', e => {
      const button = e.target.closest('button'); if (!button || model.busy) return;
      error('');
      if (button.dataset.command) { restore(); document.execCommand(button.dataset.command,false,button.dataset.value || null); remember(); stash(); }
      if (button.hasAttribute('data-link')) { remember(); linkPanel.hidden = false; linkField.disabled = false; container.querySelector('[data-link-error]').textContent = ''; linkField.value = ''; linkField.focus(); }
      if (button.hasAttribute('data-apply-link')) applyLink();
      if (button.hasAttribute('data-cancel-link')) closeLink();
      if (button.hasAttribute('data-writing-preview')) {
        model.flush(); model.preview = !model.preview;
        if (model.preview) {
          model.previewText = page.innerText;
          container.querySelector('.writing-preview').innerHTML = render({document:serialize(page)});
        }
        page.hidden = model.preview; container.querySelector('.writing-preview').hidden = !model.preview;
        button.setAttribute('aria-pressed', String(model.preview)); button.textContent = model.preview ? '继续编辑' : '预览';
        for (const tool of container.querySelectorAll('[data-command], [data-link], [data-image], [data-document]')) tool.disabled = model.preview;
        linkPanel.hidden = true; linkField.disabled = true; linkField.value = '';
        if (!model.preview) restore();
      }
      if (button.hasAttribute('data-writing-focus')) {
        const dialog = form.closest('dialog');
        if (dialog) { const focused = dialog.classList.toggle('is-writing-focused'); button.setAttribute('aria-pressed', String(focused)); button.textContent = focused ? '退出专注' : '专注'; }
      }
      if (button.hasAttribute('data-image')) { remember(); container.querySelector('.writing-image-file').click(); }
      if (button.hasAttribute('data-document')) { remember(); container.querySelector('.writing-document-file').click(); }
      if (button.dataset.removeFile) { model.attachments = model.attachments.filter(id => id !== button.dataset.removeFile); attachmentList(); stash(); }
    });
    async function upload(selected, image) {
      if (model.busy || model.publishing || model.completed) return;
      model.busy = true; error(''); status('正在处理文件，请稍候…');
      let changed = false;
      const submits = [...form.querySelectorAll('[type="submit"], [data-save-draft]')];
      submits.forEach(b => b.disabled = true);
      try {
        for (const file of selected) {
          if (file.size > (image ? 5000000 : 10000000)) throw new Error(image ? '图片不能超过 5 MB' : '文档不能超过 10 MB');
          if (!image && model.attachments.length >= 10) throw new Error('最多添加 10 个文档');
          const data = await dataUrl(file);
          if (image) {
            status('请选择裁剪范围，或使用原图。');
            const cropped = await cropImage(data);
            if (!form.isConnected) break;
            if (!cropped) continue;
            status('正在上传图片，请稍候…');
            const value = await api('/api/writing/images','POST',cropped);
            if (form.isConnected) {
              insert(`<p>${renderNodes([{ type: 'img', src: value.url, alt: file.name }])}</p><p><br></p>`);
              changed = true;
            }
          }
          else { const value = await api('/api/documents','POST',{name:file.name,data:data.split(',')[1]}); files.set(value.id,value); model.attachments.push(value.id); changed = true; attachmentList(); if (/\.(txt|md)$/i.test(file.name) && !page.innerText.trim() && !page.querySelector('img')) { const text = await file.text(); if (text.length > 100000) throw new Error('文档已作为附件上传，正文导入最多 10 万字'); page.innerHTML = `<p>${escape(text).replace(/\n/g,'<br>')}</p>`; } }
        }
      } catch (problem) { error(problem.message); }
      finally {
        model.busy = false;
        submits.forEach(b => b.disabled = false);
        if (form.isConnected) {
          if (changed || model.changed) stash();
          else status('');
        }
      }
    }
    container.querySelector('.writing-image-file').addEventListener('change',e => { const list = [...e.target.files]; e.target.value=''; upload(list,true); });
    container.querySelector('.writing-document-file').addEventListener('change',e => { const list = [...e.target.files]; e.target.value=''; upload(list,false); });
    page.addEventListener('paste',e => {
      e.preventDefault(); const images = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
      if (images.length) { remember(); upload(images,true); return; }
      const html = e.clipboardData.getData('text/html');
      if (html) { const parsed = new DOMParser().parseFromString(html,'text/html'); insert(renderNodes(serialize(parsed.body))); }
      else insert(escape(e.clipboardData.getData('text/plain')).replace(/\n/g,'<br>'));
    });
    page.addEventListener('dragover',event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); });
    page.addEventListener('drop',async e => {
      e.preventDefault();
      if (model.busy || model.publishing || model.completed) return;
      if (e.dataTransfer.files.length) {
        remember(); const list=[...e.dataTransfer.files];
        const images=list.filter(file=>file.type.startsWith('image/')), documents=list.filter(file=>!file.type.startsWith('image/'));
        if (images.length) await upload(images,true);
        if (form.isConnected && documents.length) await upload(documents,false);
      }
    });
    source.addEventListener('change', () => model.flush());
    updateCount();
    return model;
  }
  const draftLabels = {life:'生活日记', learning:'随手学习记录', 'study-plan':'阶段学习更新', work:'工作记录', article:'个人文章', update:'更新日志'};
  const draftScope = ({type, section, planId, post}) => type === 'study' ? section === 'work' ? 'work' : (planId || post?.planId) ? 'study-plan' : 'learning' : type;
  function draftUrl(scope, id = '', suffix = '', planId = '') {
    return `/api/drafts${id ? '/' + encodeURIComponent(id) + suffix : ''}?scope=${encodeURIComponent(scope)}${scope === 'study-plan' && planId ? `&planId=${encodeURIComponent(planId)}` : ''}`;
  }
  function calendarDate(value) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const day = new Date(value);
    return `${String(day.getFullYear()).padStart(4, '0')}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  }
  function enhanceDate(form, fallback) {
    const root = form.querySelector('.writer-date');
    const field = form.elements.namedItem('date');
    const toggle = root.querySelector('[data-date-toggle]');
    const panel = root.querySelector('.writer-date-picker');
    const calendar = root.querySelector('[data-date-calendar]');
    if (!field.value || !field.checkValidity()) field.value = fallback;
    let month = field.value.slice(0, 7);
    const valid = () => field.value && field.checkValidity();
    function summary() {
      if (!valid()) return;
      const day = field.value;
      root.querySelector('[data-date-number]').textContent = day.slice(8);
      root.querySelector('[data-date-month]').textContent = `${Number(day.slice(5, 7))} 月`;
      root.querySelector('[data-date-label]').textContent = `${day.slice(0, 4)} 年 ${Number(day.slice(5, 7))} 月 ${Number(day.slice(8))} 日`;
      root.querySelector('[data-date-weekday]').textContent = new Intl.DateTimeFormat('zh-CN', {weekday:'long'}).format(new Date(`${day}T12:00:00`));
    }
    function render() {
      const first = new Date(`${month}-01T12:00:00`);
      const last = new Date(first); last.setMonth(last.getMonth() + 1, 0);
      const offset = (first.getDay() + 6) % 7;
      const serial = (Number(month.slice(0, 4)) - 1) * 12 + Number(month.slice(5)) - 1;
      const adjacent = delta => {
        const value = serial + delta;
        return value < 0 || value >= 9999 * 12 ? '' : `${String(Math.floor(value / 12) + 1).padStart(4, '0')}-${String(value % 12 + 1).padStart(2, '0')}`;
      };
      const cells = Array.from({length:offset}, () => '<span aria-hidden="true"></span>');
      for (let number = 1; number <= last.getDate(); number++) {
        const key = `${month}-${String(number).padStart(2, '0')}`;
        cells.push(`<button type="button" class="day-calendar-date" data-date-choice="${key}" aria-label="${key}" aria-pressed="${key === field.value}"${key === calendarDate(new Date()) ? ' aria-current="date"' : ''}>${number}</button>`);
      }
      calendar.innerHTML = `<div class="day-calendar-nav"><button type="button" data-date-shift="${adjacent(-1)}" aria-label="上个月" ${adjacent(-1) ? '' : 'disabled'}>‹</button><h3 aria-live="polite">${month.slice(0, 4)}<span>年</span> ${Number(month.slice(5))}<span>月</span></h3><button type="button" data-date-shift="${adjacent(1)}" aria-label="下个月" ${adjacent(1) ? '' : 'disabled'}>›</button></div><div class="day-calendar-week" aria-hidden="true">${['一','二','三','四','五','六','日'].map(day=>`<span>${day}</span>`).join('')}</div><div class="day-calendar-grid" role="group" aria-label="${month} 月历">${cells.join('')}</div>`;
    }
    function show(open, focus = true) {
      if (!open && !valid()) { field.reportValidity(); return; }
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (open) {
        month = field.value.slice(0, 7); render();
        panel.querySelector('.day-calendar-date[aria-pressed="true"]')?.focus({preventScroll:true});
      } else if (focus) toggle.focus({preventScroll:true});
    }
    function choose(day) {
      field.value = day;
      field.dispatchEvent(new Event('input', {bubbles:true}));
      field.dispatchEvent(new Event('change', {bubbles:true}));
      show(false);
    }
    toggle.addEventListener('click', () => show(panel.hidden));
    field.addEventListener('input', () => { if (valid()) { summary(); month = field.value.slice(0, 7); render(); } });
    field.addEventListener('change', () => { if (valid()) { summary(); month = field.value.slice(0, 7); render(); } });
    root.addEventListener('click', event => {
      const button = event.target.closest('[data-date-choice], [data-date-shift], [data-date-today], [data-date-done]');
      if (!button || button.disabled) return;
      if (button.hasAttribute('data-date-shift')) {
        month = button.dataset.dateShift; render();
        const next = calendar.querySelector(`[aria-label="${button.getAttribute('aria-label')}"]:not(:disabled)`) || calendar.querySelector('.day-calendar-date');
        next?.focus({preventScroll:true});
      } else if (button.dataset.dateChoice) choose(button.dataset.dateChoice);
      else if (button.hasAttribute('data-date-today')) choose(calendarDate(new Date()));
      else show(false);
    });
    form.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); event.stopPropagation(); show(false); }
    });
    form.addEventListener('click', event => { if (!panel.hidden && !event.composedPath().includes(root)) show(false, false); });
    field.addEventListener('invalid', () => { panel.hidden = false; toggle.setAttribute('aria-expanded','true'); });
    summary();
  }
  function newDraftId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  async function open(options, context) {
    if (active && !await beforeClose()) return;
    const {type,draft:provided} = options;
    const post = options.post || (provided?.postId && context.getPost?.(provided.postId));
    const planId = options.planId || provided?.planId || post?.planId || '';
    const scope = draftScope({type, section: options.section || provided?.section || post?.section, planId});
    if (!Object.hasOwn(draftLabels, scope)) return;
    const section = scope === 'work' ? 'work' : 'learning';
    const scopeKey = scope === 'study-plan' && planId ? `${scope}:${planId}` : scope;
    const planTitle = options.planTitle || (planId ? context.planTitle?.(planId) : '') || '';
    const prefix = 'blog-writing:post:';
    let pendingKey = prefix + 'pending:' + scopeKey + ':' + (post?.id || (options.date ? 'new:' + options.date : 'new'));
    if (options.date && !post && !provided && !local.get(pendingKey)) {
      try {
        const moved = Object.keys(localStorage).find(key => key.startsWith(prefix + 'pending:' + scopeKey + ':new') && local.get(key)?.fields?.date === options.date);
        if (moved) pendingKey = moved;
      } catch { /* Storage may be disabled. */ }
    }
    let draft = provided;
    if (!draft && !options.date && !local.get(pendingKey)) {
      const legacyKey = prefix + (post?.id || type + ':' + section);
      const legacyKeys = [legacyKey];
      if (!post && type === 'study' && scope !== 'study-plan') legacyKeys.push(prefix + type + ':' + (section === 'work' ? 'learning' : 'work'));
      for (const candidate of legacyKeys) {
        const legacy = local.get(candidate);
        const legacySection = legacy?.fields?.section || (candidate === legacyKey ? section : '');
        if (!legacy || (type === 'study' && legacySection !== section) || (legacy?.fields?.planId || '') !== planId) continue;
        if (local.set(pendingKey, legacy)) local.remove(candidate);
        break;
      }
    }
    const pending = !draft && local.get(pendingKey);
    if (!draft && (post || pending?.draftId || (options.date && !pending))) {
      const list = await api(draftUrl(scope, '', '', planId));
      draft = list.find(d => post ? d.postId === post.id : pending?.draftId ? d.id === pending.draftId : !d.postId && d.date === options.date);
    }
    const value = draft || post || {type,section,...(planId ? {planId} : {})};
    const selectedDate = value.date || post?.date || calendarDate(post?.createdAt || options.date || new Date());
    const id = draft?.id || pending?.draftId || newDraftId();
    const savedKey = prefix + id;
    if (draft && pending && (!pending.draftId || pending.draftId === id)) {
      if (!local.get(savedKey)) local.set(savedKey, pending);
      if (local.get(savedKey)) local.remove(pendingKey);
    }
    const key = draft ? savedKey : pendingKey;
    const recovered = draft || pending ? local.get(key) : null;
    context.openModal(`<section class="writer-heading"><span class="journal-kicker">MY WRITING DESK</span><h2>${post || draft?.postId ? '编辑' : '写下'}${draftLabels[scope]}</h2>${planTitle ? `<p class="writer-plan-badge">所属阶段：${escape(planTitle)}</p>` : ''}<p>慢慢写，草稿会自动保存。发布后访客才能看到。</p></section><form id="writer-form"><input type="hidden" name="type" value="${type}">${type === 'study' ? `<input type="hidden" name="section" value="${section}">` : ''}${scope === 'study-plan' && planId ? `<input type="hidden" name="planId" value="${escape(planId)}">` : ''}<section class="writer-date"><div class="writer-date-card"><div class="writer-date-stamp" aria-hidden="true"><span data-date-month></span><strong data-date-number></strong></div><div class="writer-date-copy"><span>记录日期</span><strong data-date-label></strong><small data-date-weekday></small></div><button type="button" class="writer-date-toggle" data-date-toggle aria-expanded="false" aria-controls="writer-date-picker">修改日期 <span aria-hidden="true">⌄</span></button></div><p class="writer-date-help">内容将归入这一天，实际创建时间会保留。</p><div class="writer-date-picker" id="writer-date-picker" role="group" aria-label="修改记录日期" hidden><div class="writer-date-picker-top"><span>为这篇内容选择日期</span><button type="button" data-date-done aria-label="收起日期选择"><span class="close-mark" aria-hidden="true"></span></button></div><div data-date-calendar></div><div class="writer-date-shortcuts"><button type="button" data-date-today>设为今天 ↗</button><span>选中日期后自动收起</span></div><label class="day-picker-jump" for="writer-record-date">快速跳转<input class="field" type="date" name="date" id="writer-record-date" min="0001-01-01" max="9999-12-31" required value="${escape(selectedDate)}"></label><button type="button" class="writer-date-done" data-date-done>完成日期选择</button></div></section><label>标题<input class="field" name="title" maxlength="100" value="${escape(value.title)}"></label><label>标签<input class="field" name="tag" maxlength="30" value="${escape(value.tag)}"></label><label>正文<textarea name="content" class="field">${escape(value.content)}</textarea></label><div class="writing-actions"><button type="button" class="quiet-button" data-save-draft>保存草稿</button><button type="button" class="quiet-button" data-open-drafts>草稿箱</button><button type="submit" class="btn">${post || draft?.postId ? '发布修改' : '发布'}</button></div></form>`);
    const form = document.querySelector('#writer-form');
    let timer, chain = Promise.resolve(), revision = draft?.revision, savedFingerprint = '', conflict = false;
    const collect = () => ({...Object.fromEntries(new FormData(form)), ...model.collect(), images:value.images || [], postId:draft?.postId || post?.id});
    const save = () => {
      clearTimeout(timer);
      chain = chain.catch(()=>{}).then(async () => {
        if (model.completed || model.busy || model.composing || !form.isConnected) return;
        if (conflict) throw new Error('草稿已在其他窗口更新，请保留本地内容并重新打开草稿');
        const fields=collect(), fingerprint=JSON.stringify(fields);
        if (fingerprint === savedFingerprint) return;
        model.status('正在保存到服务器…');
        try {
          const result = await api(draftUrl(scope, id, '', planId),'PUT',{...fields,revision});
          revision = result.revision; savedFingerprint = fingerprint;
          if (model.key !== savedKey) {
            const stored = local.get(model.key);
            if (!stored || stored.draftId !== id) {
              model.key = savedKey;
            } else if (local.set(savedKey, stored)) {
              local.remove(model.key);
              model.key = savedKey;
            }
          }
          model.status('草稿已保存到服务器'); model.error('');
        } catch(e) { if (/其他窗口/.test(e.message)) conflict = true; model.error(e.message); throw e; }
      });
      return chain;
    };
    const model = enhance(form,value,key,()=> { clearTimeout(timer); timer=setTimeout(()=>save().catch(()=>{}),1200); });
    model.draftId = id;
    enhanceDate(form, selectedDate);
    active = {form,model,save,context};
    form.querySelector('[data-save-draft]').onclick = () => save().then(()=>context.toast('草稿已保存')).catch(e=>model.error(e.message));
    form.querySelector('[data-open-drafts]').onclick = () => drafts({type,section,planId,planTitle}, context);
    form.addEventListener('submit',async e => {
      e.preventDefault(); e.stopPropagation(); if(model.busy || model.publishing || form.querySelector('[type="submit"]').disabled || model.composing)return;
      const previousFocus = document.activeElement;
      model.remember();
      const button=form.querySelector('[type="submit"]'); button.disabled=true;
      const controls = [...form.querySelectorAll('input, textarea, button')].map(field => ({field, disabled:field.disabled, readOnly:field.readOnly}));
      model.publishing = true;
      for (const {field} of controls) { if (field.tagName === 'BUTTON') field.disabled = true; else field.readOnly = true; }
      model.page.contentEditable = 'false';
      try {
        model.flush();
        await save();
        const result=await api(draftUrl(scope, id, '/publish', planId),'POST',{revision});
        model.completed=true; model.dispose(); local.remove(model.key); forgetDraft(id,draft?.postId || post?.id); active=null;
        await context.published(result); context.toast('已发布，草稿已移出草稿箱');
      } catch(problem) {
        model.error(problem.message); model.publishing = false;
        for (const {field, disabled, readOnly} of controls) { field.disabled = disabled; if (readOnly !== undefined) field.readOnly = readOnly; }
        model.page.contentEditable = 'true'; button.disabled=false;
        if (previousFocus === model.page || model.page.contains(previousFocus)) model.restore();
        else previousFocus?.focus({preventScroll:true});
      }
    });
    if (recovered) { model.status('已恢复当前浏览器中尚未发布的内容'); timer=setTimeout(()=>save().catch(()=>{}),1200); }
    form.elements.title.focus();
  }
  async function beforeClose() {
    if (!active) return true;
    if (active.model.busy || active.model.publishing) { active.model.error(active.model.publishing ? '正在发布，请稍候…' : '文件正在上传，请等待上传结束'); return false; }
    const {model,save}=active;
    model.flush();
    if (model.completed) {active=null;return true;}
    try { if(model.changed)await save(); model.dispose(); active=null;return true; }
    catch { model.error('服务器保存失败，内容仍保留在当前浏览器，请重试保存'); return false; }
  }
  async function drafts(options, context) {
    const planId = options.planId || '';
    const scope = draftScope({...options, planId});
    const planTitle = options.planTitle || (planId ? context.planTitle?.(planId) : '') || '';
    if (!Object.hasOwn(draftLabels, scope)) return;
    if (!await beforeClose()) return;
    try {
      const list=await api(draftUrl(scope, '', '', planId));
      context.openModal(`<h2>${draftLabels[scope]}草稿箱${planTitle ? ` · ${escape(planTitle)}` : ''}</h2><p>这里只显示${scope === 'study-plan' ? '当前阶段' : '本栏目'}的草稿，发布后自动移出。</p><div class="writing-draft-list">${list.map(d=>`<article><h3>${escape(d.title || '未命名草稿')}</h3><p>${escape(d.content.slice(0,80))}</p><small>${d.date ? `记录日期：${escape(d.date)} · ` : ''}${new Date(d.updatedAt).toLocaleString('zh-CN')}</small><div><button type="button" class="btn tiny" data-resume="${escape(d.id)}">继续编辑</button><button type="button" class="quiet-button" data-delete-draft="${escape(d.id)}">删除草稿</button></div></article>`).join('') || '<p>还没有草稿，开始写下第一段内容吧。</p>'}</div>`);
      document.querySelectorAll('[data-resume]').forEach(b=>b.onclick=()=>{const draft=list.find(d=>d.id===b.dataset.resume);open({...options,planId,planTitle,draft},context).catch(e=>context.toast(e.message));});
      document.querySelectorAll('[data-delete-draft]').forEach(b=>b.onclick=async()=>{if(!confirm('确定删除这份草稿？'))return;try{await api(draftUrl(scope, b.dataset.deleteDraft, '', planId),'DELETE');forgetDraft(b.dataset.deleteDraft);await drafts(options, context);}catch(e){context.toast(e.message);}});
    } catch(e) {context.toast(e.message);}
  }
  function enhanceComments() {
    for (const form of document.querySelectorAll('#topic-form, #topic-edit-form, .reply-form')) {
      const key=`blog-writing:comment:${form.id || 'reply'}:${form.dataset.topic || form.dataset.id || 'new'}`;
      const model=enhance(form,form._initialWriting || {},key);
      if (model && !form.querySelector('[data-comment-save]')) {
        const button=document.createElement('button'); button.type='button';button.className='quiet-button';button.dataset.commentSave='';button.textContent='保存草稿';
        button.addEventListener('click',()=>model.stash());form.querySelector('[type="submit"]').before(button);
      }
    }
  }
  function values(form) {
    if (!form._writing) return {};
    form._writing.flush();
    const result = form._writing.collect(), limit = form.querySelector('textarea[name="content"]').maxLength;
    if (limit > 0 && result.content.length > limit) throw new Error(`正文最多 ${limit} 个字符，请精简后再提交；草稿已保留。`);
    return result;
  }
  function completed(form) { if(form._writing){ form._writing.completed=true;form._writing.dispose();local.remove(form._writing.key); } }
  const observer=new MutationObserver(enhanceComments);
  observer.observe(document.documentElement,{childList:true,subtree:true});
  window.addEventListener('beforeunload',e=>{
    for (const form of document.querySelectorAll('form')) form._writing?.flush();
    if(active?.model.busy || active?.model.publishing){e.preventDefault();e.returnValue='';}
  });
  window.BlogWriter={open,drafts,beforeClose,isActive:()=>Boolean(active),render,values,completed,enhanceComments,renderNodes};
  api('/api/documents/metadata').then(list=>list.forEach(file=>files.set(file.id,file))).catch(()=>{});
})();
