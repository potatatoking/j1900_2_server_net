/* Shared field behavior for every editing form, without storing personal fields. */
(() => {
  const fields = new WeakMap();
  const buttons = new WeakMap();
  let serial = 0;
  const eligible = field => field.matches('textarea, input[type="text"], input:not([type]), input[type="url"], input[type="email"], input[type="tel"]');
  function resize(field) {
    if (field.tagName !== 'TEXTAREA' || field.hidden || !field.getClientRects().length) return;
    const top = field.closest('dialog')?.scrollTop;
    field.style.height = 'auto';
    field.style.height = `${Math.min(420, Math.max(108, field.scrollHeight + 2))}px`;
    if (top !== undefined) field.closest('dialog').scrollTop = top;
  }
  function update(field) {
    const meter = fields.get(field);
    if (meter) {
      const count = field.value.length, limit = field.maxLength;
      meter.textContent = `${count} / ${limit}`;
      meter.classList.toggle('is-near-limit', count >= limit * .9);
    }
    if (field.getAttribute('aria-invalid') === 'true' && field.validity.valid) field.removeAttribute('aria-invalid');
    resize(field);
  }
  function enhance(root = document) {
    for (const form of root.querySelectorAll('form')) {
      if (!form.querySelector('input, textarea, [contenteditable]')) continue;
      form.classList.add('text-form');
      for (const field of form.querySelectorAll('input, textarea')) {
        if (!eligible(field) || field.hidden) continue;
        if (!fields.has(field)) {
          fields.set(field, null);
          if (field.maxLength > 0 && field.id !== 'mood-note' && field.inputMode !== 'numeric' && !/^(record|filter)_(year|month|day)$/.test(field.name)) {
            const meter = document.createElement('small');
            meter.className = 'field-meter'; meter.id = `field-meter-${++serial}`;
            if (field.parentElement.tagName === 'LABEL') field.parentElement.after(meter);
            else field.after(meter);
            fields.set(field, meter);
            field.setAttribute('aria-describedby', `${field.getAttribute('aria-describedby') || ''} ${meter.id}`.trim());
          }
          field.addEventListener('input', event => { if (!event.isComposing) update(field); });
          field.addEventListener('compositionend', () => update(field));
          update(field);
        }
      }
      const button = form.querySelector('button[type="submit"]');
      if (!button || buttons.has(button)) continue;
      buttons.set(button, {html:button.innerHTML, changed:false});
      if (form.id !== 'writer-form' && !button.closest('.writing-actions')) {
        const row = document.createElement('div'); row.className = 'form-submit-row';
        button.before(row); row.append(button);
        const hint = document.createElement('small'); hint.className = 'form-shortcut';
        hint.textContent = 'Ctrl / ⌘ + Enter 提交'; row.append(hint);
      }
    }
  }
  function pending(button) {
    const saved = buttons.get(button);
    if (!saved) return;
    const form = button.form;
    form?.setAttribute('aria-busy', String(button.disabled));
    button.classList.toggle('is-pending', button.disabled);
    if (button.disabled && !saved.changed && !/正在|处理中/.test(button.textContent)) {
      saved.html = button.innerHTML; saved.changed = true;
      button.textContent = '正在处理…';
    } else if (!button.disabled && saved.changed) {
      if (button.textContent === '正在处理…') button.innerHTML = saved.html;
      saved.changed = false;
    }
  }
  document.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey)) return;
    const form = event.target.closest('form');
    if (!form?.classList.contains('text-form') || event.target.closest('.writing-link-panel')) return;
    const button = form.querySelector('[type="submit"]');
    if (!button || button.disabled || form._writing?.busy || form._writing?.publishing || form._writing?.composing) return;
    event.preventDefault(); form.requestSubmit(button);
  });
  document.addEventListener('invalid', event => {
    const field = event.target;
    if (field.closest('.text-form')) {
      field.setAttribute('aria-invalid', 'true');
      const details = field.closest('details');
      if (details) details.open = true;
    }
  }, true);
  document.addEventListener('reset', event => {
    setTimeout(() => event.target.querySelectorAll('input, textarea').forEach(update), 0);
  });
  const observer = new MutationObserver(records => {
    let added = false;
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.attributeName === 'disabled') pending(record.target);
        else { const meter = fields.get(record.target); if (meter) meter.hidden = record.target.hidden; }
      }
      else if ([...record.addedNodes].some(node => node.nodeType === 1)) added = true;
    }
    if (added) enhance();
  });
  observer.observe(document.documentElement, {childList:true, subtree:true, attributes:true, attributeFilter:['disabled','hidden']});
  window.addEventListener('resize', () => document.querySelectorAll('.text-form textarea').forEach(resize));
  window.BlogForms = { enhance, resize };
  enhance();
})();
