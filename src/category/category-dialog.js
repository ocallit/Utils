/* Category dialog. Independent of CatalogDialog. All writes are confirmed by the server first. */
(function () {
  'use strict';
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
  }
  const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const validSortOrder = value => (typeof value === 'number' || typeof value === 'string') && /^\d+$/.test(String(value)) && Number(value) <= 65535;
  const compareCategories = (a, b) => Number(a.sort_order) - Number(b.sort_order) || nameCollator.compare(a.category, b.category) || (a.category_id < b.category_id ? -1 : a.category_id > b.category_id ? 1 : 0);
  const normalizeRow = row => {
    if ('sort_order' in row && !validSortOrder(row.sort_order)) throw new Error('invalid sort order');
    return 'sort_order' in row ? { ...row, sort_order: Number(row.sort_order) } : row;
  };
  const FIELD_TYPES = ['bool', 'select', 'text', 'date', 'datetime', 'number'];
  const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  class CategoryDialog {
    static count = 0;
    static locks = 0;
    constructor(options) {
      this.o = { mode: 'R/O', reorder: true, timeoutMs: 15000, ...options };
      this.o.mode = this.o.mode === 'R/W' ? 'R/W' : 'R/O';
      this.uid = `category-${++CategoryDialog.count}`;
      this.listeners = new AbortController(); this.modalLocks = new Set();
      this.fields = []; this.items = []; this.collapsed = new Set(); this.selected = null;
      this.busy = false; this.destroyed = false; this.started = false; this.canWrite = false;
      this.build();
    }
    on(target, type, fn, options = {}) { target.addEventListener(type, fn, { ...options, signal: this.listeners.signal }); }
    get active() { return !this.destroyed && this.dlg.open; }
    show(dlg) {
      dlg.showModal();
      if (CategoryDialog.locks++ === 0) {
        document.documentElement.style.setProperty('--cat-scrollbar', `${window.innerWidth - document.documentElement.clientWidth}px`);
        document.documentElement.classList.add('cat-lock');
      }
      const release = () => {
        if (this.modalLocks.delete(release) && --CategoryDialog.locks === 0) document.documentElement.classList.remove('cat-lock');
      };
      this.modalLocks.add(release);
      dlg.categoryUnlock = () => { dlg.removeEventListener('close', release); release(); };
      this.on(dlg, 'close', release, { once: true });
    }
    build() {
      const id = this.uid;
      this.search = el('input', { type: 'search', placeholder: 'Search categories…', 'aria-label': 'Search categories', autocomplete: 'off' });
      this.status = el('p', { className: 'cat-status', role: 'status', textContent: 'Loading categories…' });
      this.list = el('ul', { className: 'cat-list', 'aria-label': 'Categories' });
      this.details = el('p', { className: 'cat-details', role: 'status', textContent: 'Select a category to see its details.' });
      this.metadata = el('p', { className: 'cat-details cat-metadata', role: 'status', hidden: true });
      this.add = el('button', { type: 'button', className: 'cat-primary', textContent: '+ New root category', dataset: { act: 'add-root' }, hidden: true });
      this.badge = el('span', { className: 'cat-badge', textContent: 'View only', hidden: true });
      this.body = el('div', { className: 'cat-body' }, this.status, this.list, this.details, this.metadata, el('div', { className: 'cat-add' }, this.add));
      this.dlg = el('dialog', { className: 'cat', 'aria-labelledby': `${id}-title` },
        el('div', { className: 'cat-head' }, el('h2', { id: `${id}-title`, textContent: 'Categories' }), this.badge,
          el('button', { type: 'button', className: 'cat-icon', 'aria-label': 'Close', textContent: '✕', dataset: { act: 'close' } })),
        el('div', { className: 'cat-searchbar' }, this.search), this.body,
        el('div', { className: 'cat-foot' }, el('button', { type: 'button', textContent: 'Close', dataset: { act: 'close' } })));
      this.formTitle = el('h2', { id: `${id}-form-title` });
      this.formText = el('p');
      this.nameInput = el('input', { type: 'text', id: `${id}-name`, maxLength: 32, autocomplete: 'off', required: true });
      this.parentInput = el('select', { id: `${id}-parent` });
      this.activeInput = el('input', { type: 'checkbox', id: `${id}-active`, checked: true });
      this.iconInput = el('input', { type: 'text', id: `${id}-icon`, autocomplete: 'off', maxLength: 64, placeholder: 'e.g. 📁' });
      this.classInput = el('input', { type: 'text', id: `${id}-class`, autocomplete: 'off', maxLength: 128, placeholder: 'e.g. category-blue' });
      this.formFields = el('div', { className: 'cat-form-fields' }, el('label', { htmlFor: `${id}-name`, textContent: 'Category' }), this.nameInput,
        el('label', { htmlFor: `${id}-parent`, textContent: 'Parent' }), this.parentInput,
        el('label', { className: 'cat-active-label', htmlFor: `${id}-active` }, this.activeInput, ' Active'),
        el('label', { htmlFor: `${id}-icon`, textContent: 'Icon (text or emoji)' }), this.iconInput,
        el('label', { htmlFor: `${id}-class`, textContent: 'CSS class' }), this.classInput);
      this.cancelButton = el('button', { type: 'button', textContent: 'Cancel' });
      this.okButton = el('button', { type: 'submit', className: 'cat-primary', textContent: 'Save' });
      this.form = el('form', {}, this.formTitle, this.formText, this.formFields, el('menu', {}, this.cancelButton, this.okButton));
      this.msg = el('dialog', { className: 'cat-msg', 'aria-labelledby': `${id}-form-title` }, this.form);
      document.body.append(this.dlg, this.msg);
      this.on(this.dlg, 'close', () => this.destroy(), { once: true });
      this.on(this.dlg, 'cancel', e => { e.preventDefault(); this.destroy(); });
      this.on(this.msg, 'cancel', e => { e.preventDefault(); this.finishMessage(false); });
      this.on(this.cancelButton, 'click', () => this.finishMessage(false));
      this.on(this.form, 'submit', e => { e.preventDefault(); this.finishMessage(true); });
      this.on(this.search, 'input', () => this.render());
      this.on(this.dlg, 'click', e => {
        const button = e.target.closest('button[data-act]');
        const row = e.target.closest('[data-id]');
        if (row && !this.busy) { this.selected = row.dataset.id; this.renderDetails(); }
        if (!button) return;
        const act = button.dataset.act;
        if (act === 'close') return this.destroy();
        if (this.busy) return;
        if (act === 'add-root') return this.edit(null, null);
        const item = this.items.find(x => x.category_id === row?.dataset.id);
        if (!item) return;
        if (act === 'toggle') { this.collapsed.has(item.category_id) ? this.collapsed.delete(item.category_id) : this.collapsed.add(item.category_id); this.render(); }
        if (act === 'add') this.edit(null, item.category_id);
        if (act === 'edit') this.edit(item, item.parent_id);
        if (act === 'delete') this.remove(item);
        if (act === 'up' || act === 'down') this.reorder(item, act === 'up' ? -1 : 1);
      });
      this.on(this.list, 'focusin', e => { const row = e.target.closest('[data-id]'); if (row) { this.selected = row.dataset.id; this.renderDetails(); } });
      this.on(this.list, 'dblclick', e => { const row = e.target.closest('[data-id]'); if (row && this.canWrite && !this.busy) this.edit(this.items.find(x => x.category_id === row.dataset.id), null); });
      this.on(this.list, 'change', e => {
        if (e.target.matches('.cat-check')) this.setActive(e.target.closest('[data-id]').dataset.id, e.target.checked ? 'Yes' : 'No');
      });
      this.bindMove();
    }
    bindMove() {
      const head = this.dlg.querySelector('.cat-head');
      const place = () => {
        if (!this.dlg.classList.contains('cat-placed')) { this.dlg.style.left = `${this.dlg.offsetLeft}px`; this.dlg.style.top = `${this.dlg.offsetTop}px`; this.dlg.classList.add('cat-placed'); }
      };
      const move = (x, y) => { this.dlg.style.left = `${Math.min(Math.max(x, 80 - this.dlg.offsetWidth), window.innerWidth - 80)}px`; this.dlg.style.top = `${Math.min(Math.max(y, 0), window.innerHeight - 48)}px`; };
      this.on(head, 'pointerdown', e => {
        if (e.button !== 0 || e.target.closest('button')) return;
        place(); const dx = e.clientX - this.dlg.offsetLeft, dy = e.clientY - this.dlg.offsetTop;
        const drag = ev => move(ev.clientX - dx, ev.clientY - dy);
        const stop = () => { head.removeEventListener('pointermove', drag); head.removeEventListener('pointerup', stop); head.removeEventListener('pointercancel', stop); };
        head.setPointerCapture(e.pointerId); head.addEventListener('pointermove', drag); head.addEventListener('pointerup', stop); head.addEventListener('pointercancel', stop); e.preventDefault();
      });
      this.on(window, 'resize', () => { if (this.active) { place(); move(this.dlg.offsetLeft, this.dlg.offsetTop); } });
    }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      if (this.resolveMessage) this.finishMessage(false);
      if (this.msg.open) this.msg.close();
      if (this.dlg.open) this.dlg.close();
      for (const release of this.modalLocks) release();
      this.listeners.abort(); this.dlg.remove(); this.msg.remove();
    }
    async open() {
      if (this.started || this.destroyed) return;
      this.started = true; this.show(this.dlg);
      try {
        const reply = await this.request('list', { mode: this.o.mode });
        if (!this.active) return;
        if (!reply || !Array.isArray(reply.category) || !this.validTree(reply.category)) throw new Error('unexpected reply');
        this.items = reply.category.map(normalizeRow); this.fields = CategoryDialog.normalizeFields(reply.meta?.fields).filter(field => !field.inRow); this.canWrite = this.o.mode === 'R/W' && reply.permission === 'R/W';
        this.add.hidden = !this.canWrite; this.badge.hidden = this.canWrite; this.render(); this.search.focus();
      } catch (err) {
        console.error('CategoryDialog: failed to load categories', err);
        if (this.active) { await this.message('Connection error', `Categories could not be loaded (${err.message}).`); this.destroy(); }
      }
    }
    static normalizeFields(list) {
      return (Array.isArray(list) ? list : [])
          .filter(f => f && typeof f.key === 'string' && /^[A-Za-z_]\w*$/.test(f.key) && FIELD_TYPES.includes(f.type) && (f.type !== 'select' || Array.isArray(f.options)))
          .map(f => ({ ...f, label: f.label || f.key, inRow: Boolean(f.editable) && (f.type === 'bool' || f.type === 'select') }));
    }

    /** Value -> display text (dates in the user's locale; plain YYYY-MM-DD is treated as a calendar date). */
    static formatValue(f, v) {
      if (v === null || v === undefined || v === '') return '';
      if (f.type === 'bool') return v ? 'Yes' : 'No';
      if (f.type === 'select') { const o = f.options.find(x => String(x.value) === String(v)); return o ? o.label : String(v); }
      if (f.type === 'number') {
        const text = String(v);
        const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text);
        if (!match) return text;
        const exponent = Number(match[4] || 0);
        if (Math.abs(exponent) > 1000) return text;
        const digits = match[2] + (match[3] || '');
        const point = match[2].length + exponent;
        const whole = point <= 0 ? '0' : digits.slice(0, point).padEnd(point, '0');
        const fraction = point < 0 ? '0'.repeat(-point) + digits : digits.slice(point);
        return match[1] + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
      }
      if (f.type === 'date' || f.type === 'datetime') {
        const d = new Date(v);
        if (Number.isNaN(d.getTime())) return String(v);
        const plainDate = /^\d{4}-\d{2}-\d{2}$/.test(v);
        return f.type === 'date' || plainDate
            ? d.toLocaleDateString(undefined, { dateStyle: 'medium', ...(plainDate ? { timeZone: 'UTC' } : {}) })
            : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      }
      return String(v);
    }

    validTree(rows) {
      const ids = new Set();
      for (const row of rows) {
        if (!row || typeof row.category_id !== 'string' || !row.category_id || ids.has(row.category_id) || typeof row.category !== 'string' || !(row.parent_id === null || typeof row.parent_id === 'string') || typeof row.since !== 'string' || !validSortOrder(row.sort_order) || !['Yes', 'No'].includes(row.active) || typeof row.icon !== 'string' || typeof row.class !== 'string') return false;
        ids.add(row.category_id);
      }
      const byId = new Map(rows.map(row => [row.category_id, row]));
      for (const row of rows) {
        const seen = new Set([row.category_id]); let id = row.parent_id;
        while (id !== null) { if (seen.has(id) || !byId.has(id)) return false; seen.add(id); id = byId.get(id).parent_id; }
      }
      return true;
    }
    async request(action, body) {
      const url = new URL(this.o.api, location.href); url.searchParams.set('action', action);
      const res = await fetch(url.href, { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...(action === 'list' ? { signal: AbortSignal.timeout(this.o.timeoutMs) } : {}) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }
    async write(action, body, apply) {
      if (this.busy || !this.active || !this.canWrite) return;
      this.busy = true; this.body.inert = true; this.body.setAttribute('aria-busy', 'true');
      let reply, problem;
      try {
        reply = await this.request(action, body);
        if (!reply || reply.result !== true) problem = { title: 'Not allowed', text: reply?.message || 'The server refused this action.' };
      } catch (err) {
        console.error(`CategoryDialog: ${action} request failed`, err);
        problem = { title: 'Connection error', text: `The write result is unknown (${err.message}). Reopen the dialog before retrying.` };
      } finally { this.busy = false; if (this.active) { this.body.inert = false; this.body.setAttribute('aria-busy', 'false'); } }
      if (problem) {
        document.dispatchEvent(new CustomEvent('categoryerror', { detail: { api: this.o.api, action, message: problem.text } }));
        if (this.active) await this.message(problem.title, problem.text);
        return;
      }
      if (this.active) {
        try { apply(reply); this.render(); }
        catch (err) { console.error('CategoryDialog: invalid write reply', err); await this.message('Unexpected reply', 'The change was accepted, but the response was incomplete. Reopen the dialog.'); this.destroy(); }
      }
      document.dispatchEvent(new CustomEvent('categorychange', { detail: { api: this.o.api, action } }));
      if (typeof this.o.onChange === 'function') this.o.onChange(action);
    }
    finishMessage(value) { if (this.msg.open) { this.msg.close(); this.msg.categoryUnlock(); } const resolve = this.resolveMessage; this.resolveMessage = null; if (resolve) resolve(value); }
    message(title, text, fields = false, confirm = false) {
      this.formTitle.textContent = title; this.formText.textContent = text; this.formText.hidden = !text;
      this.formFields.hidden = !fields; this.nameInput.required = fields;
      this.cancelButton.hidden = !fields && !confirm; this.okButton.textContent = fields ? 'Save' : confirm ? 'Delete' : 'OK';
      this.show(this.msg); if (fields) this.nameInput.focus(); else this.okButton.focus();
      return new Promise(resolve => { this.resolveMessage = resolve; });
    }
    descendants(id) {
      const found = new Set([id]); let changed = true;
      while (changed) { changed = false; for (const item of this.items) if (found.has(item.parent_id) && !found.has(item.category_id)) { found.add(item.category_id); changed = true; } }
      return found;
    }
    path(item) {
      const names = []; let current = item;
      while (current) { names.unshift(current.category); current = this.items.find(x => x.category_id === current.parent_id); }
      return names.join(' / ');
    }
    async edit(item, parent) {
      if (!this.canWrite || !this.active) return;
      const excluded = item ? this.descendants(item.category_id) : new Set();
      this.nameInput.value = item?.category || '';
      this.activeInput.checked = item ? item.active === 'Yes' : true;
      this.iconInput.value = item?.icon || ''; this.classInput.value = item?.class || '';
      const candidates = this.items.filter(x => !excluded.has(x.category_id)).sort((a, b) => this.path(a).localeCompare(this.path(b)));
      this.parentInput.replaceChildren(el('option', { value: '', textContent: 'Root (no parent)' }), ...candidates.map(x => el('option', { value: x.category_id, textContent: this.path(x) })));
      this.parentInput.value = item ? (item.parent_id || '') : (parent || '');
      let name, parentId, active, icon, cssClass;
      for (;;) {
        if (!await this.message(item ? 'Edit category' : 'New category', '', true) || !this.active) return;
        name = this.nameInput.value.trim(); parentId = this.parentInput.value || null;
        active = this.activeInput.checked ? 'Yes' : 'No'; icon = this.iconInput.value.trim(); cssClass = this.classInput.value.trim();
        let problem = '';
        if (!name) problem = 'Please enter a category name.';
        else if (cssClass && !/^[A-Za-z_][A-Za-z0-9_-]*(?:\s+[A-Za-z_][A-Za-z0-9_-]*)*$/.test(cssClass)) problem = 'CSS class must contain valid class names separated by spaces.';
        else if (this.items.some(x => x.category_id !== item?.category_id && x.parent_id === parentId && fold(x.category) === fold(name))) problem = `“${name}” already exists under this parent.`;
        if (!problem) break;
        await this.message('Not allowed', problem);
        if (!this.active) return;
      }
      if (item && name === item.category && parentId === item.parent_id && active === item.active && icon === item.icon && cssClass === item.class) return;
      const body = { category: name, parent_id: parentId, active, icon, class: cssClass, ...(item ? { category_id: item.category_id } : {}) };
      const moved = item && parentId !== item.parent_id;
      await this.write(item ? 'update' : 'insert', body, reply => {
        if ((moved || !item) && !Array.isArray(reply.positions)) throw new Error('missing sibling positions');
        if (item) { Object.assign(item, { category: name, parent_id: parentId, active, icon, class: cssClass }, normalizeRow(reply.row || {})); this.selected = item.category_id; }
        else {
          const row = reply.row;
          if (!row || !this.validTree([...this.items, row])) throw new Error('invalid inserted row');
          this.items.push(normalizeRow(row)); this.selected = row.category_id;
        }
        if (moved || !item) this.applyPositions(reply.positions, parentId);
        if (parentId) this.collapsed.delete(parentId);
      });
    }
    async setActive(id, active) {
      const item = this.items.find(x => x.category_id === id);
      if (!item) return;
      // Restore immediately; the row only changes after the server accepts the write.
      this.render();
      await this.write('update', { category_id: id, category: item.category, parent_id: item.parent_id, active, icon: item.icon, class: item.class }, reply => { item.active = active; if (reply.row) Object.assign(item, normalizeRow(reply.row)); });
    }
    compare(a, b) {
      return compareCategories(a, b);
    }
    siblings(parentId) { return this.items.filter(item => item.parent_id === parentId).sort((a, b) => this.compare(a, b)); }
    applyPositions(positions, parentId) {
      const siblings = this.items.filter(item => item.parent_id === parentId);
      if (!Array.isArray(positions) || positions.length !== siblings.length || new Set(positions.map(x => x.category_id)).size !== siblings.length || positions.some(x => !siblings.some(item => item.category_id === x.category_id) || !validSortOrder(x.sort_order))) throw new Error('invalid sibling positions');
      for (const position of positions) siblings.find(item => item.category_id === position.category_id).sort_order = Number(position.sort_order);
    }
    async reorder(item, delta) {
      if (!this.canWrite || this.o.reorder === false || this.search.value.trim()) return;
      const siblings = this.siblings(item.parent_id), from = siblings.indexOf(item), to = from + delta;
      if (from < 0 || to < 0 || to >= siblings.length) return;
      const expected = siblings.map(x => ({ category_id: x.category_id, sort_order: x.sort_order }));
      [siblings[from], siblings[to]] = [siblings[to], siblings[from]];
      const order = siblings.map(x => x.category_id);
      await this.write('reorder', { parent_id: item.parent_id, expected, order }, reply => {
        this.applyPositions(reply.positions, item.parent_id); this.selected = item.category_id;
      });
      if (this.active) {
        const row = [...this.list.querySelectorAll('[data-id]')].find(element => element.dataset.id === item.category_id);
        (row?.querySelector(`[data-act="${delta < 0 ? 'up' : 'down'}"]:not(:disabled)`) || row?.querySelector('[data-act="edit"]'))?.focus();
      }
    }
    async remove(item) {
      const count = this.items.filter(x => x.parent_id === item.category_id).length;
      const note = count ? ` Its ${count} direct ${count === 1 ? 'child will' : 'children will'} become root categories.` : '';
      if (!await this.message('Delete category', `Delete “${item.category}”?${note}`, false, true) || !this.active) return;
      await this.write('delete', { category_id: item.category_id }, reply => {
        this.items = this.items.filter(x => x.category_id !== item.category_id);
        this.items.forEach(x => { if (x.parent_id === item.category_id) x.parent_id = null; });
        if (count) this.applyPositions(reply.positions, null);
        this.collapsed.delete(item.category_id); if (this.selected === item.category_id) this.selected = null;
      });
    }
    renderDetails() {
      const item = this.items.find(x => x.category_id === this.selected);
      this.details.textContent = item ? `${this.path(item)} · ${item.active === 'Yes' ? 'Active' : 'Inactive'}${item.class ? ` · Class: ${item.class}` : ''}` : 'Select a category to see its details.';
      this.metadata.hidden = this.fields.length === 0;
      if (!this.metadata.hidden) this.metadata.textContent = !item ? 'Select a category to see its metadata.' : this.fields.map(field => {
        const value = CategoryDialog.formatValue(field, item[field.key]);
        return value === '' ? '' : `${field.label}: ${value}`;
      }).filter(Boolean).join(' · ');
      this.list.querySelectorAll('[data-id]').forEach(row => row.classList.toggle('cat-selected', row.dataset.id === this.selected));
    }
    render() {
      const query = fold(this.search.value.trim());
      const included = new Set();
      if (query) for (const item of this.items) if (fold(item.category).includes(query)) {
        let current = item; while (current) { included.add(current.category_id); current = this.items.find(x => x.category_id === current.parent_id); }
      }
      const children = new Map();
      for (const item of this.items) { if (!children.has(item.parent_id)) children.set(item.parent_id, []); children.get(item.parent_id).push(item); }
      for (const group of children.values()) group.sort((a, b) => this.compare(a, b));
      const rows = [];
      const append = (parent, depth) => {
        const group = children.get(parent) || [];
        for (const [index, item] of group.entries()) {
          if (query && !included.has(item.category_id)) continue;
          const hasChildren = (children.get(item.category_id) || []).length > 0;
          const expanded = query || !this.collapsed.has(item.category_id);
          const toggle = hasChildren ? el('button', { type: 'button', className: 'cat-icon cat-toggle', dataset: { act: 'toggle' }, 'aria-label': `${expanded ? 'Collapse' : 'Expand'} ${item.category}`, 'aria-expanded': String(Boolean(expanded)), textContent: expanded ? '▾' : '▸' }) : el('span', { className: 'cat-toggle' });
          const actions = el('span', { className: 'cat-actions' });
          if (this.canWrite) for (const [act, symbol, label] of [['add', '+', 'Add child'], ['edit', '✎', 'Edit'], ['delete', '✕', 'Delete']]) actions.append(el('button', { type: 'button', className: `cat-icon${act === 'delete' ? ' cat-danger' : ''}`, dataset: { act }, 'aria-label': `${label} ${item.category}`, title: label, textContent: symbol }));
          if (this.canWrite && this.o.reorder !== false) {
            for (const [act, text, label, disabled] of [['down', '▼', 'Move down', index === group.length - 1], ['up', '▲', 'Move up', index === 0]]) {
              actions.prepend(el('button', { type: 'button', className: 'cat-icon', dataset: { act }, 'aria-label': `${label} ${item.category}`, title: label, textContent: text, disabled: disabled || Boolean(query) }));
            }
          }
          const icon = el('span', { className: 'cat-category-icon', textContent: item.icon, 'aria-hidden': 'true' });
          for (const token of item.class.split(/\s+/)) if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(token)) icon.classList.add(token);
          const active = el('input', { type: 'checkbox', className: 'cat-check', checked: item.active === 'Yes', disabled: !this.canWrite, 'aria-label': `Active: ${this.path(item)}`, title: 'Active' });
          const row = el('li', { className: 'cat-row', dataset: { id: item.category_id, active: item.active } }, toggle, icon, el('span', { className: 'cat-name', textContent: item.category }), active, actions);
          row.style.marginLeft = `${Math.min(depth, 12) * 1.2}rem`; rows.push(row);
          if (expanded) append(item.category_id, depth + 1);
        }
      };
      append(null, 0);
      this.list.replaceChildren(...rows);
      this.status.textContent = query ? `${rows.length} shown (including ancestors)` : `${this.items.length} ${this.items.length === 1 ? 'category' : 'categories'}`;
      if (!rows.length) this.list.append(el('li', { className: 'cat-empty', textContent: query ? 'No matching categories.' : 'No categories yet.' }));
      this.renderDetails();
    }
  }
  window.CategoryDialog = CategoryDialog;
  document.addEventListener('click', e => {
    const button = e.target.closest('[data-category]');
    if (button) new CategoryDialog({ api: button.dataset.category, mode: button.dataset.mode, reorder: !['false', 'no', 'off', '0'].includes(String(button.dataset.reorder).toLowerCase()) }).open();
  });
})();
