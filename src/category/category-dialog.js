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
  const CSS_CLASS_RE = /^[A-Za-z_][A-Za-z0-9_-]*(?:\s+[A-Za-z_][A-Za-z0-9_-]*)*$/;
  const CSS_TOKEN_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;
  const FIELD_TYPES = ['bool', 'select', 'text', 'date', 'datetime', 'number'];

  const validSortOrder = value =>
    (typeof value === 'number' || typeof value === 'string') &&
    /^\d+$/.test(String(value)) &&
    Number(value) <= 65535;

  const validActive = value => value === 'Yes' || value === 'No';

  const compareCategories = (a, b) =>
    Number(a.sort_order) - Number(b.sort_order) ||
    nameCollator.compare(a.category, b.category) ||
    (a.category_id < b.category_id ? -1 : a.category_id > b.category_id ? 1 : 0);

  const normalizeRow = row => {
    if ('active' in row && !validActive(row.active)) throw new Error('invalid active value');
    if ('sort_order' in row && !validSortOrder(row.sort_order)) throw new Error('invalid sort order');
    return 'sort_order' in row ? { ...row, sort_order: Number(row.sort_order) } : row;
  };

  const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  class CategoryDialog {
    static count = 0;
    static locks = 0;

    constructor(options) {
      this.o = { mode: 'R/O', reorder: true, timeoutMs: 15000, ...options };
      this.o.mode = this.o.mode === 'R/W' ? 'R/W' : 'R/O';
      if (this.o.writeTimeoutMs === undefined) this.o.writeTimeoutMs = this.o.timeoutMs;
      this.uid = `category-${++CategoryDialog.count}`;
      this.listeners = new AbortController();
      this.modalLocks = new Set();
      this.listController = null;
      this.opener = null;
      this.fields = [];
      this.items = [];
      this.byId = new Map();
      this.collapsed = new Set();
      this.selected = null;
      this.busy = false;
      this.destroyed = false;
      this.started = false;
      this.canWrite = false;
      this.build();
    }

    on(target, type, fn, options = {}) {
      target.addEventListener(type, fn, { ...options, signal: this.listeners.signal });
    }

    get active() {
      return !this.destroyed && this.dlg.open;
    }

    show(dlg) {
      dlg.showModal();
      if (CategoryDialog.locks++ === 0) {
        const scrollbar = window.innerWidth - document.documentElement.clientWidth;
        document.documentElement.style.setProperty('--cat-scrollbar', `${scrollbar}px`);
        document.documentElement.classList.add('cat-lock');
      }
      const release = () => {
        if (this.modalLocks.delete(release) && --CategoryDialog.locks === 0) {
          document.documentElement.classList.remove('cat-lock');
        }
      };
      this.modalLocks.add(release);
      dlg.categoryUnlock = () => {
        dlg.removeEventListener('close', release);
        release();
      };
      this.on(dlg, 'close', release, { once: true });
    }

    build() {
      const id = this.uid;
      this.search = el('input', {
        type: 'search',
        placeholder: 'Search categories…',
        'aria-label': 'Search categories',
        autocomplete: 'off'
      });
      this.expandAllBtn = el('button', {
        type: 'button',
        className: 'cat-icon',
        dataset: { act: 'expand-all' },
        'aria-label': 'Expand all categories',
        title: 'Expand all',
        textContent: '⊞',
        hidden: true
      });
      this.collapseAllBtn = el('button', {
        type: 'button',
        className: 'cat-icon',
        dataset: { act: 'collapse-all' },
        'aria-label': 'Collapse all categories',
        title: 'Collapse all',
        textContent: '⊟',
        hidden: true
      });
      this.reloadBtn = el('button', {
        type: 'button',
        className: 'cat-icon',
        dataset: { act: 'reload' },
        'aria-label': 'Reload categories',
        title: 'Reload',
        textContent: '↻'
      });
      this.status = el('p', { className: 'cat-status', role: 'status', textContent: 'Loading categories…' });
      this.list = el('ul', { className: 'cat-list', role: 'tree', 'aria-label': 'Categories' });
      this.details = el('p', { className: 'cat-details', textContent: 'Select a category to see its details.' });
      this.metadata = el('p', { className: 'cat-details cat-metadata', hidden: true });
      this.badge = el('span', { className: 'cat-badge', textContent: 'View only', hidden: true });

      this.add = null;
      this.addBar = null;
      this.formFields = null;
      this.formError = null;
      this.nameInput = null;
      this.parentInput = null;
      this.activeInput = null;
      this.iconInput = null;
      this.classInput = null;

      this.body = el('div', { className: 'cat-body' }, this.status, this.list, this.details, this.metadata);
      this.dlg = el(
        'dialog',
        { className: 'cat', 'aria-labelledby': `${id}-title` },
        el(
          'div',
          { className: 'cat-head' },
          el('h2', { id: `${id}-title`, textContent: 'Categories' }),
          this.badge,
          this.reloadBtn,
          el('button', { type: 'button', className: 'cat-icon', 'aria-label': 'Close', title: 'Close', textContent: '✕', dataset: { act: 'close' } })
        ),
        el('div', { className: 'cat-searchbar' }, this.search, this.expandAllBtn, this.collapseAllBtn),
        this.body,
        el('div', { className: 'cat-foot' }, el('button', { type: 'button', textContent: 'Close', dataset: { act: 'close' } }))
      );

      this.formTitle = el('h2', { id: `${id}-form-title` });
      this.formText = el('p');
      this.cancelButton = el('button', { type: 'button', textContent: 'Cancel' });
      this.okButton = el('button', { type: 'submit', className: 'cat-primary', textContent: 'OK' });
      this.formMenu = el('menu', {}, this.cancelButton, this.okButton);
      this.form = el('form', { noValidate: true }, this.formTitle, this.formText, this.formMenu);
      this.msg = el('dialog', { className: 'cat-msg', 'aria-labelledby': `${id}-form-title` }, this.form);
      document.body.append(this.dlg, this.msg);

      this.on(this.dlg, 'close', () => this.destroy(), { once: true });
      this.on(this.dlg, 'cancel', e => { e.preventDefault(); this.destroy(); });
      this.on(this.msg, 'cancel', e => { e.preventDefault(); this.finishMessage(false); });
      this.on(this.cancelButton, 'click', () => this.finishMessage(false));
      this.on(this.form, 'submit', e => { e.preventDefault(); this.finishMessage(true); });
      this.on(this.search, 'input', () => {
        if (!this.busy) this.render();
      });

      this.on(this.dlg, 'click', e => {
        const button = e.target.closest('button[data-act]');
        const row = e.target.closest('[data-id]');
        if (row && !this.busy) {
          this.selected = row.dataset.id;
          this.renderDetails();
        }
        if (!button) return;
        const act = button.dataset.act;
        if (act === 'close') return this.destroy();
        if (this.busy) return;
        if (act === 'reload') return this.reload();
        if (act === 'expand-all') {
          this.collapsed.clear();
          this.render();
          return;
        }
        if (act === 'collapse-all') {
          this.collapseAll();
          return;
        }
        if (act === 'add-root') return this.edit(null, null);
        const item = row ? this.byId.get(row.dataset.id) : null;
        if (!item) return;
        if (act === 'toggle') {
          if (this.collapsed.has(item.category_id)) this.collapsed.delete(item.category_id);
          else this.collapsed.add(item.category_id);
          this.render();
        }
        if (act === 'add') this.edit(null, item.category_id);
        if (act === 'edit') this.edit(item, item.parent_id);
        if (act === 'delete') this.remove(item);
        if (act === 'up' || act === 'down') this.reorder(item, act === 'up' ? -1 : 1);
      });

      this.on(this.list, 'focusin', e => {
        const row = e.target.closest('[data-id]');
        if (row) {
          this.selected = row.dataset.id;
          this.renderDetails();
        }
      });

      this.on(this.list, 'keydown', e => this.handleListKeydown(e));

      this.on(this.list, 'dblclick', e => {
        if (e.target.closest('button, input')) return;
        const row = e.target.closest('[data-id]');
        const item = row ? this.byId.get(row.dataset.id) : null;
        if (item && this.canWrite && !this.busy) this.edit(item, item.parent_id);
      });

      this.on(this.list, 'change', e => {
        if (e.target.matches('.cat-check')) {
          this.setActive(e.target.closest('[data-id]').dataset.id, e.target.checked ? 'Yes' : 'No');
        }
      });

      this.bindMove();
    }

    syncWriteControls() {
      if (this.canWrite) {
        if (!this.addBar) {
          this.add = el('button', {
            type: 'button',
            className: 'cat-primary',
            textContent: '+ New root category',
            dataset: { act: 'add-root' }
          });
          this.addBar = el('div', { className: 'cat-add' }, this.add);
          this.body.append(this.addBar);
        }
        if (!this.formFields) {
          const id = this.uid;
          this.formError = el('p', { className: 'cat-form-error', role: 'alert', hidden: true });
          this.nameInput = el('input', { type: 'text', id: `${id}-name`, autocomplete: 'off', required: true });
          this.parentInput = el('select', { id: `${id}-parent` });
          this.activeInput = el('input', { type: 'checkbox', id: `${id}-active`, checked: true });
          this.iconInput = el('input', { type: 'text', id: `${id}-icon`, autocomplete: 'off', placeholder: 'e.g. 📁' });
          this.classInput = el('input', { type: 'text', id: `${id}-class`, autocomplete: 'off', maxLength: 128, placeholder: 'e.g. category-blue' });
          this.formFields = el(
            'div',
            { className: 'cat-form-fields', hidden: true },
            this.formError,
            el('label', { htmlFor: `${id}-name`, textContent: 'Category' }),
            this.nameInput,
            el('label', { htmlFor: `${id}-parent`, textContent: 'Parent' }),
            this.parentInput,
            el('label', { className: 'cat-active-label', htmlFor: `${id}-active` }, this.activeInput, ' Active'),
            el('label', { htmlFor: `${id}-icon`, textContent: 'Icon (text or emoji)' }),
            this.iconInput,
            el('label', { htmlFor: `${id}-class`, textContent: 'CSS class' }),
            this.classInput
          );
          const clearError = () => this.setFormError('');
          this.on(this.nameInput, 'input', clearError);
          this.on(this.parentInput, 'change', clearError);
          this.on(this.iconInput, 'input', clearError);
          this.on(this.classInput, 'input', clearError);
          this.form.insertBefore(this.formFields, this.formMenu);
        }
      } else {
        if (this.addBar) {
          this.addBar.remove();
          this.addBar = null;
          this.add = null;
        }
        if (this.formFields) {
          this.formFields.remove();
          this.formFields = null;
          this.formError = null;
          this.nameInput = null;
          this.parentInput = null;
          this.activeInput = null;
          this.iconInput = null;
          this.classInput = null;
        }
      }
    }

    setFormError(message, invalidInput = null) {
      if (!this.formError) return;
      this.formError.textContent = message;
      this.formError.hidden = !message;
      for (const input of [this.nameInput, this.iconInput, this.classInput]) {
        if (!input) continue;
        if (input === invalidInput && message) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
      }
    }

    setBusy(busy) {
      this.busy = busy;
      if (!this.active) return;
      this.body.inert = busy;
      this.body.setAttribute('aria-busy', String(busy));
      this.search.disabled = busy;
      this.reloadBtn.disabled = busy;
      this.expandAllBtn.disabled = busy;
      this.collapseAllBtn.disabled = busy;
    }

    reindex() {
      this.byId = new Map(this.items.map(item => [item.category_id, item]));
    }

    collapseAll() {
      const parentIds = new Set();
      for (const item of this.items) {
        if (item.parent_id !== null) parentIds.add(item.parent_id);
      }
      this.collapsed = parentIds;
      this.render();
    }

    handleListKeydown(e) {
      if (this.busy) return;
      const row = e.target.closest('.cat-row[data-id]');
      if (!row) return;
      const rows = [...this.list.querySelectorAll('.cat-row[data-id]')];
      const index = rows.indexOf(row);
      if (index < 0) return;

      const focusRow = target => {
        if (!target) return;
        this.selected = target.dataset.id;
        this.renderDetails();
        target.focus();
      };

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        focusRow(rows[Math.min(index + 1, rows.length - 1)]);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        focusRow(rows[Math.max(index - 1, 0)]);
      } else if (e.key === 'Home') {
        e.preventDefault();
        focusRow(rows[0]);
      } else if (e.key === 'End') {
        e.preventDefault();
        focusRow(rows[rows.length - 1]);
      } else if (e.key === 'ArrowRight') {
        const id = row.dataset.id;
        const expanded = row.getAttribute('aria-expanded');
        if (expanded === 'false') {
          e.preventDefault();
          this.collapsed.delete(id);
          this.render();
        } else if (expanded === 'true' && index + 1 < rows.length) {
          e.preventDefault();
          focusRow(rows[index + 1]);
        }
      } else if (e.key === 'ArrowLeft') {
        const id = row.dataset.id;
        const item = this.byId.get(id);
        const expanded = row.getAttribute('aria-expanded');
        if (expanded === 'true' && !this.search.value.trim()) {
          e.preventDefault();
          this.collapsed.add(id);
          this.render();
        } else if (item && item.parent_id !== null) {
          e.preventDefault();
          focusRow(rows.find(candidate => candidate.dataset.id === item.parent_id));
        }
      } else if ((e.key === 'Enter' || e.key === ' ') && e.target === row) {
        e.preventDefault();
        this.selected = row.dataset.id;
        this.renderDetails();
      }
    }

    bindMove() {
      const head = this.dlg.querySelector('.cat-head');
      const place = () => {
        if (!this.dlg.classList.contains('cat-placed')) {
          this.dlg.style.left = `${this.dlg.offsetLeft}px`;
          this.dlg.style.top = `${this.dlg.offsetTop}px`;
          this.dlg.classList.add('cat-placed');
        }
      };
      const move = (x, y) => {
        this.dlg.style.left = `${Math.min(Math.max(x, 80 - this.dlg.offsetWidth), window.innerWidth - 80)}px`;
        this.dlg.style.top = `${Math.min(Math.max(y, 0), window.innerHeight - 48)}px`;
      };
      this.on(head, 'pointerdown', e => {
        if (e.button !== 0 || e.target.closest('button')) return;
        place();
        const dx = e.clientX - this.dlg.offsetLeft;
        const dy = e.clientY - this.dlg.offsetTop;
        const drag = ev => move(ev.clientX - dx, ev.clientY - dy);
        const stop = () => {
          head.removeEventListener('pointermove', drag);
          head.removeEventListener('pointerup', stop);
          head.removeEventListener('pointercancel', stop);
        };
        head.setPointerCapture(e.pointerId);
        head.addEventListener('pointermove', drag);
        head.addEventListener('pointerup', stop);
        head.addEventListener('pointercancel', stop);
        e.preventDefault();
      });
      this.on(window, 'resize', () => {
        if (this.active && this.dlg.classList.contains('cat-placed')) {
          move(this.dlg.offsetLeft, this.dlg.offsetTop);
        }
      });
    }

    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      if (this.listController) {
        this.listController.abort();
        this.listController = null;
      }
      if (this.resolveMessage) this.finishMessage(false);
      if (this.msg.open) this.msg.close();
      if (this.dlg.open) this.dlg.close();
      for (const release of this.modalLocks) release();
      this.listeners.abort();
      this.dlg.remove();
      this.msg.remove();
      if (this.opener && this.opener.isConnected) {
        try { this.opener.focus(); } catch {}
      }
      this.opener = null;
    }

    async open() {
      if (this.started || this.destroyed || CategoryDialog.locks > 0) return;
      this.started = true;
      this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.show(this.dlg);
      const ok = await this.load(true);
      if (ok && this.active) this.search.focus();
    }

    async reload() {
      if (this.busy || !this.active) return;
      await this.load(false);
    }

    async load(initial) {
      if (this.listController) this.listController.abort();
      const controller = new AbortController();
      this.listController = controller;
      if (!initial) this.setBusy(true);
      try {
        const reply = await this.request('list', { mode: this.o.mode }, controller);
        if (!this.active || this.listController !== controller) return false;
        if (!reply || !Array.isArray(reply.category) || !this.validTree(reply.category)) {
          throw new Error('unexpected reply');
        }
        this.items = reply.category.map(normalizeRow);
        this.reindex();
        this.fields = CategoryDialog.normalizeFields(reply.meta?.fields).filter(field => !field.inRow);
        this.canWrite = this.o.mode === 'R/W' && reply.permission === 'R/W';
        this.badge.hidden = this.canWrite;
        this.syncWriteControls();
        for (const id of [...this.collapsed]) {
          if (!this.byId.has(id)) this.collapsed.delete(id);
        }
        if (this.selected && !this.byId.has(this.selected)) this.selected = null;
        this.render();
        return true;
      } catch (err) {
        if (controller.signal.aborted && !this.active) return false;
        console.error('CategoryDialog: failed to load categories', err);
        if (this.active) {
          await this.message('Connection error', `Categories could not be loaded (${err.message}).`);
          if (initial) this.destroy();
        }
        return false;
      } finally {
        if (this.listController === controller) this.listController = null;
        if (!initial) this.setBusy(false);
      }
    }

    static normalizeFields(list) {
      return (Array.isArray(list) ? list : [])
        .filter(
          f =>
            f &&
            typeof f.key === 'string' &&
            /^[A-Za-z_]\w*$/.test(f.key) &&
            FIELD_TYPES.includes(f.type) &&
            (f.type !== 'select' || Array.isArray(f.options))
        )
        .map(f => ({
          ...f,
          label: f.label || f.key,
          inRow: Boolean(f.editable) && (f.type === 'bool' || f.type === 'select')
        }));
    }

    /** Value -> display text (dates in the user's locale; plain YYYY-MM-DD is treated as a calendar date). */
    static formatValue(f, v) {
      if (v === null || v === undefined || v === '') return '';
      if (f.type === 'bool') {
        if (typeof v === 'string') {
          const lowered = v.trim().toLowerCase();
          if (lowered === 'yes' || lowered === 'true' || lowered === '1') return 'Yes';
          if (lowered === 'no' || lowered === 'false' || lowered === '0') return 'No';
        }
        return v ? 'Yes' : 'No';
      }
      if (f.type === 'select') {
        const option = f.options.find(x => String(x.value) === String(v));
        return option ? option.label : String(v);
      }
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
        if (
          !row ||
          typeof row.category_id !== 'string' ||
          !row.category_id ||
          ids.has(row.category_id) ||
          typeof row.category !== 'string' ||
          !(row.parent_id === null || typeof row.parent_id === 'string') ||
          typeof row.since !== 'string' ||
          !validSortOrder(row.sort_order) ||
          !validActive(row.active) ||
          typeof row.icon !== 'string' ||
          typeof row.class !== 'string'
        ) {
          return false;
        }
        ids.add(row.category_id);
      }
      const byId = new Map(rows.map(row => [row.category_id, row]));
      for (const row of rows) {
        const seen = new Set([row.category_id]);
        let id = row.parent_id;
        while (id !== null) {
          if (seen.has(id) || !byId.has(id)) return false;
          seen.add(id);
          id = byId.get(id).parent_id;
        }
      }
      return true;
    }

    async request(action, body, externalController = null) {
      const url = new URL(this.o.api, location.href);
      url.searchParams.set('action', action);
      const timeoutMs = action === 'list' ? this.o.timeoutMs : this.o.writeTimeoutMs;
      const controller = externalController || new AbortController();
      let timedOut = false;
      const timer = timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;
      try {
        const res = await fetch(url.href, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (err) {
        if (timedOut) throw new Error('request timed out');
        throw err;
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
    }

    async write(action, body, apply, options = {}) {
      if (this.busy || !this.active || !this.canWrite) return { ok: false, rejected: false };
      this.setBusy(true);
      let reply;
      let problem;
      let rejected = false;
      try {
        reply = await this.request(action, body);
        if (!reply || reply.result !== true) {
          rejected = true;
          problem = { title: 'Not allowed', text: reply?.message || 'The server refused this action.' };
        }
      } catch (err) {
        console.error(`CategoryDialog: ${action} request failed`, err);
        problem = {
          title: 'Connection error',
          text: `The write result is unknown (${err.message}). Reopen or reload the dialog before retrying.`
        };
      } finally {
        this.setBusy(false);
      }
      if (problem) {
        document.dispatchEvent(new CustomEvent('categoryerror', { detail: { api: this.o.api, action, message: problem.text } }));
        if (this.active && !(rejected && options.inlineRejection)) {
          await this.message(problem.title, problem.text);
        }
        return { ok: false, rejected, message: problem.text };
      }
      if (this.active) {
        try {
          apply(reply);
          this.reindex();
          this.render();
        } catch (err) {
          console.error('CategoryDialog: invalid write reply', err);
          await this.message('Unexpected reply', 'The change was accepted, but the response was incomplete. Reopen the dialog.');
          this.destroy();
        }
      }
      document.dispatchEvent(new CustomEvent('categorychange', { detail: { api: this.o.api, action } }));
      if (typeof this.o.onChange === 'function') this.o.onChange(action);
      return { ok: true, rejected: false };
    }

    finishMessage(value) {
      if (this.msg.open) {
        this.msg.close();
        this.msg.categoryUnlock();
      }
      const resolve = this.resolveMessage;
      this.resolveMessage = null;
      if (resolve) resolve(value);
    }

    message(title, text, fields = false, confirm = false, focusTarget = null) {
      this.formTitle.textContent = title;
      this.formText.textContent = text;
      this.formText.hidden = !text;
      if (this.formFields) {
        this.formFields.hidden = !fields;
        this.nameInput.required = fields;
      }
      this.cancelButton.hidden = !fields && !confirm;
      this.okButton.textContent = fields ? 'Save' : confirm ? 'Delete' : 'OK';
      this.show(this.msg);
      if (focusTarget) focusTarget.focus();
      else if (fields && this.nameInput) this.nameInput.focus();
      else this.okButton.focus();
      return new Promise(resolve => {
        this.resolveMessage = resolve;
      });
    }

    descendants(id) {
      const childrenByParent = new Map();
      for (const item of this.items) {
        if (!childrenByParent.has(item.parent_id)) childrenByParent.set(item.parent_id, []);
        childrenByParent.get(item.parent_id).push(item.category_id);
      }
      const found = new Set([id]);
      const queue = [id];
      for (let i = 0; i < queue.length; i++) {
        for (const childId of childrenByParent.get(queue[i]) || []) {
          if (!found.has(childId)) {
            found.add(childId);
            queue.push(childId);
          }
        }
      }
      return found;
    }

    path(item) {
      const names = [];
      const seen = new Set();
      let current = item;
      while (current && !seen.has(current.category_id)) {
        seen.add(current.category_id);
        names.unshift(current.category);
        current = current.parent_id !== null ? this.byId.get(current.parent_id) : null;
      }
      return names.join(' / ');
    }

    async edit(item, parent) {
      if (!this.canWrite || !this.active || !this.formFields) return;
      const excluded = item ? this.descendants(item.category_id) : new Set();
      this.nameInput.value = item?.category || '';
      this.activeInput.checked = item ? item.active === 'Yes' : true;
      this.iconInput.value = item?.icon || '';
      this.classInput.value = item?.class || '';

      const candidates = this.items.filter(x => !excluded.has(x.category_id));
      const candidatePaths = new Map(candidates.map(x => [x.category_id, this.path(x)]));
      candidates.sort(
        (a, b) =>
          nameCollator.compare(candidatePaths.get(a.category_id), candidatePaths.get(b.category_id)) ||
          (a.category_id < b.category_id ? -1 : a.category_id > b.category_id ? 1 : 0)
      );
      this.parentInput.replaceChildren(
        el('option', { value: '', textContent: 'Root (no parent)' }),
        ...candidates.map(x => el('option', { value: x.category_id, textContent: candidatePaths.get(x.category_id) }))
      );
      this.parentInput.value = item ? (item.parent_id || '') : (parent || '');
      this.setFormError('');

      let focusTarget = this.nameInput;
      for (;;) {
        if (!(await this.message(item ? 'Edit category' : 'New category', '', true, false, focusTarget)) || !this.active) {
          this.setFormError('');
          return;
        }
        const name = this.nameInput.value.trim();
        const parentId = this.parentInput.value || null;
        const active = this.activeInput.checked ? 'Yes' : 'No';
        const icon = this.iconInput.value.trim();
        const cssClass = this.classInput.value.trim();

        let problem = '';
        let invalidInput = null;
        if (!name) {
          problem = 'Please enter a category name.';
          invalidInput = this.nameInput;
        } else if (Array.from(name).length > 32) {
          problem = 'Category name must be at most 32 characters.';
          invalidInput = this.nameInput;
        } else if (Array.from(icon).length > 64) {
          problem = 'Icon must be at most 64 characters.';
          invalidInput = this.iconInput;
        } else if (cssClass.length > 128) {
          problem = 'CSS class must be at most 128 characters.';
          invalidInput = this.classInput;
        } else if (cssClass && !CSS_CLASS_RE.test(cssClass)) {
          problem = 'CSS class must contain valid class names separated by spaces.';
          invalidInput = this.classInput;
        } else if (
          this.items.some(
            x => x.category_id !== item?.category_id && x.parent_id === parentId && fold(x.category) === fold(name)
          )
        ) {
          problem = `“${name}” already exists under this parent.`;
          invalidInput = this.nameInput;
        }

        if (problem) {
          this.setFormError(problem, invalidInput);
          focusTarget = invalidInput || this.nameInput;
          continue;
        }

        this.setFormError('');
        if (
          item &&
          name === item.category &&
          parentId === item.parent_id &&
          active === item.active &&
          icon === item.icon &&
          cssClass === item.class
        ) {
          return;
        }

        const body = {
          category: name,
          parent_id: parentId,
          active,
          icon,
          class: cssClass,
          ...(item ? { category_id: item.category_id } : {})
        };
        const moved = Boolean(item && parentId !== item.parent_id);
        const outcome = await this.write(
          item ? 'update' : 'insert',
          body,
          reply => {
            if ((moved || !item) && !Array.isArray(reply.positions)) throw new Error('missing sibling positions');
            if (item) {
              Object.assign(
                item,
                { category: name, parent_id: parentId, active, icon, class: cssClass },
                normalizeRow(reply.row || {})
              );
              this.selected = item.category_id;
            } else {
              const row = reply.row;
              if (!row || !this.validTree([...this.items, row])) throw new Error('invalid inserted row');
              this.items.push(normalizeRow(row));
              this.selected = row.category_id;
            }
            if (moved || !item) this.applyPositions(reply.positions, parentId);
            if (parentId) this.collapsed.delete(parentId);
          },
          { inlineRejection: true }
        );

        if (outcome.rejected && this.active) {
          this.setFormError(outcome.message, this.nameInput);
          focusTarget = this.nameInput;
          continue;
        }
        return;
      }
    }

    async setActive(id, active) {
      const item = this.byId.get(id);
      if (!item || !this.canWrite || !validActive(active)) return;
      // Restore immediately; the row only changes after the server accepts the write.
      this.render();
      await this.write(
        'update',
        {
          category_id: id,
          category: item.category,
          parent_id: item.parent_id,
          active,
          icon: item.icon,
          class: item.class
        },
        reply => {
          item.active = active;
          if (reply.row) Object.assign(item, normalizeRow(reply.row));
        }
      );
    }

    compare(a, b) {
      return compareCategories(a, b);
    }

    siblings(parentId) {
      return this.items.filter(item => item.parent_id === parentId).sort((a, b) => this.compare(a, b));
    }

    applyPositions(positions, parentId) {
      const siblings = this.items.filter(item => item.parent_id === parentId);
      const siblingById = new Map(siblings.map(item => [item.category_id, item]));
      if (!Array.isArray(positions) || positions.length !== siblingById.size) {
        throw new Error('invalid sibling positions');
      }
      const seen = new Set();
      for (const position of positions) {
        if (
          !position ||
          typeof position.category_id !== 'string' ||
          seen.has(position.category_id) ||
          !siblingById.has(position.category_id) ||
          !validSortOrder(position.sort_order)
        ) {
          throw new Error('invalid sibling positions');
        }
        seen.add(position.category_id);
      }
      for (const position of positions) {
        siblingById.get(position.category_id).sort_order = Number(position.sort_order);
      }
    }

    async reorder(item, delta) {
      if (!this.canWrite || this.o.reorder === false || this.search.value.trim()) return;
      const siblings = this.siblings(item.parent_id);
      const from = siblings.indexOf(item);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= siblings.length) return;
      const expected = siblings.map(x => ({ category_id: x.category_id, sort_order: x.sort_order }));
      [siblings[from], siblings[to]] = [siblings[to], siblings[from]];
      const order = siblings.map(x => x.category_id);
      await this.write('reorder', { parent_id: item.parent_id, expected, order }, reply => {
        this.applyPositions(reply.positions, item.parent_id);
        this.selected = item.category_id;
      });
      if (this.active) {
        const row = [...this.list.querySelectorAll('[data-id]')].find(element => element.dataset.id === item.category_id);
        (row?.querySelector(`[data-act="${delta < 0 ? 'up' : 'down'}"]:not(:disabled)`) || row?.querySelector('[data-act="edit"]') || row)?.focus();
      }
    }

    async remove(item) {
      const count = this.items.filter(x => x.parent_id === item.category_id).length;
      const note = count ? ` Its ${count} direct ${count === 1 ? 'child will' : 'children will'} become root categories.` : '';
      if (!(await this.message('Delete category', `Delete “${item.category}”?${note}`, false, true)) || !this.active) return;
      await this.write('delete', { category_id: item.category_id }, reply => {
        this.items = this.items.filter(x => x.category_id !== item.category_id);
        for (const x of this.items) {
          if (x.parent_id === item.category_id) x.parent_id = null;
        }
        if (count) this.applyPositions(reply.positions, null);
        this.collapsed.delete(item.category_id);
        if (this.selected === item.category_id) this.selected = null;
      });
    }

    renderDetails() {
      const item = this.selected ? this.byId.get(this.selected) : null;
      this.details.textContent = item
        ? `${this.path(item)} · ${item.active === 'Yes' ? 'Active' : 'Inactive'}${item.class ? ` · Class: ${item.class}` : ''}`
        : 'Select a category to see its details.';
      this.metadata.hidden = this.fields.length === 0;
      if (!this.metadata.hidden) {
        this.metadata.textContent = !item
          ? 'Select a category to see its metadata.'
          : this.fields
              .map(field => {
                const value = CategoryDialog.formatValue(field, item[field.key]);
                return value === '' ? '' : `${field.label}: ${value}`;
              })
              .filter(Boolean)
              .join(' · ');
      }
      const rows = [...this.list.querySelectorAll('.cat-row[data-id]')];
      let hasTabbable = false;
      for (const row of rows) {
        const isSelected = row.dataset.id === this.selected;
        row.classList.toggle('cat-selected', isSelected);
        row.setAttribute('aria-selected', String(isSelected));
        row.tabIndex = isSelected ? 0 : -1;
        if (isSelected) hasTabbable = true;
      }
      if (!hasTabbable && rows.length > 0) rows[0].tabIndex = 0;
    }

    captureListFocus() {
      const activeEl = document.activeElement;
      if (!activeEl || !this.list.contains(activeEl)) return null;
      const row = activeEl.closest('.cat-row[data-id]');
      if (!row) return null;
      return {
        id: row.dataset.id,
        act: activeEl.dataset?.act || null,
        isCheck: activeEl.classList.contains('cat-check'),
        isRow: activeEl === row
      };
    }

    restoreListFocus(saved) {
      if (!saved || !this.active) return;
      const row = [...this.list.querySelectorAll('.cat-row[data-id]')].find(el => el.dataset.id === saved.id);
      if (!row) return;
      if (saved.isRow) {
        row.focus();
        return;
      }
      if (saved.isCheck) {
        const check = row.querySelector('.cat-check:not(:disabled)');
        (check || row).focus();
        return;
      }
      if (saved.act) {
        const btn = row.querySelector(`[data-act="${saved.act}"]:not(:disabled)`);
        (btn || row).focus();
      }
    }

    render() {
      const savedFocus = this.captureListFocus();
      const query = fold(this.search.value.trim());
      const included = new Set();
      if (query) {
        for (const item of this.items) {
          if (fold(item.category).includes(query)) {
            let current = item;
            while (current && !included.has(current.category_id)) {
              included.add(current.category_id);
              current = current.parent_id !== null ? this.byId.get(current.parent_id) : null;
            }
          }
        }
      }

      const children = new Map();
      for (const item of this.items) {
        if (!children.has(item.parent_id)) children.set(item.parent_id, []);
        children.get(item.parent_id).push(item);
      }
      for (const group of children.values()) group.sort((a, b) => this.compare(a, b));

      const hasParents = [...children.keys()].some(parentId => parentId !== null);
      this.expandAllBtn.hidden = !hasParents || Boolean(query);
      this.collapseAllBtn.hidden = !hasParents || Boolean(query);

      const rows = [];
      const append = (parent, depth, parentPath) => {
        const group = children.get(parent) || [];
        for (const [index, item] of group.entries()) {
          if (query && !included.has(item.category_id)) continue;
          const itemPath = parentPath ? `${parentPath} / ${item.category}` : item.category;
          const hasChildren = (children.get(item.category_id) || []).length > 0;
          const expanded = Boolean(query) || !this.collapsed.has(item.category_id);
          const toggle = hasChildren
            ? el('button', {
                type: 'button',
                className: 'cat-icon cat-toggle',
                dataset: { act: 'toggle' },
                'aria-label': `${expanded ? 'Collapse' : 'Expand'} ${item.category}`,
                'aria-expanded': String(expanded),
                textContent: expanded ? '▾' : '▸'
              })
            : el('span', { className: 'cat-toggle', 'aria-hidden': 'true' });

          const icon = el('span', { className: 'cat-category-icon', textContent: item.icon, 'aria-hidden': 'true' });
          for (const token of item.class.split(/\s+/)) {
            if (CSS_TOKEN_RE.test(token)) icon.classList.add(token);
          }

          const active = el('input', {
            type: 'checkbox',
            className: 'cat-check',
            checked: item.active === 'Yes',
            disabled: !this.canWrite,
            'aria-label': `Active: ${itemPath}`,
            title: 'Active'
          });

          const rowChildren = [toggle, icon, el('span', { className: 'cat-name', textContent: item.category }), active];

          if (this.canWrite) {
            const actions = el('span', { className: 'cat-actions' });
            for (const [act, symbol, label] of [
              ['add', '+', 'Add child'],
              ['edit', '✎', 'Edit'],
              ['delete', '✕', 'Delete']
            ]) {
              actions.append(
                el('button', {
                  type: 'button',
                  className: `cat-icon${act === 'delete' ? ' cat-danger' : ''}`,
                  dataset: { act },
                  'aria-label': `${label} ${item.category}`,
                  title: label,
                  textContent: symbol
                })
              );
            }
            if (this.o.reorder !== false) {
              for (const [act, text, label, disabled] of [
                ['down', '▼', 'Move down', index === group.length - 1],
                ['up', '▲', 'Move up', index === 0]
              ]) {
                actions.prepend(
                  el('button', {
                    type: 'button',
                    className: 'cat-icon',
                    dataset: { act },
                    'aria-label': `${label} ${item.category}`,
                    title: label,
                    textContent: text,
                    disabled: disabled || Boolean(query)
                  })
                );
              }
            }
            rowChildren.push(actions);
          }

          const rowProps = {
            className: 'cat-row',
            role: 'treeitem',
            tabIndex: -1,
            'aria-level': String(depth + 1),
            'aria-selected': 'false',
            dataset: { id: item.category_id, active: item.active }
          };
          if (hasChildren) rowProps['aria-expanded'] = String(expanded);

          const row = el('li', rowProps, ...rowChildren);
          row.style.marginLeft = `${Math.min(depth, 12) * 1.2}rem`;
          rows.push(row);
          if (expanded) append(item.category_id, depth + 1, itemPath);
        }
      };

      append(null, 0, '');
      this.list.replaceChildren(...rows);
      this.status.textContent = query
        ? `${rows.length} shown (including ancestors)`
        : `${this.items.length} ${this.items.length === 1 ? 'category' : 'categories'}`;
      if (!rows.length) {
        this.list.append(el('li', { className: 'cat-empty', textContent: query ? 'No matching categories.' : 'No categories yet.' }));
      }
      this.renderDetails();
      this.restoreListFocus(savedFocus);
    }
  }

  window.CategoryDialog = CategoryDialog;

  document.addEventListener('click', e => {
    const button = e.target.closest('[data-category]');
    if (!button || CategoryDialog.locks > 0) return;
    new CategoryDialog({
      api: button.dataset.category,
      mode: button.dataset.mode,
      reorder: !['false', 'no', 'off', '0'].includes(String(button.dataset.reorder).toLowerCase())
    }).open();
  });
})();
