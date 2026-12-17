(function () {
  'use strict';
  /* =====================================================================
   * CatalogDialog – generic CRUD dialog for any catalog (id + name table). V2
   * Vanilla JS, native <dialog>. No storage. All truth lives on the server:
   * every write is sent first; the UI changes only after the server accepts it.
   *
   * USAGE (per page; the server owns the schema, the page only says what it needs)
   *   new CatalogDialog({ api: './api/tag', mode: 'R/W' }).open();       // or mode: 'R/O'
   *   <button data-catalog="./api/tag" data-mode="R/O">Tags</button>      // auto-wired, no JS needed
   *   <button data-catalog="./api/tag" data-mode="R/W" data-reorder="off">   // no reordering (also: reorder:false)
   *   The dialog is draggable by its header and resizable from its bottom-right corner.
   *   Listen for writes accepted by the server:  document.addEventListener('catalogchange', e => e.detail)
   *
   * API CONTRACT  (url = options.api, e.g. './api/tag')
   *
   * All actions: POST url?action=<list|insert|update|delete|reorder>, JSON body, JSON reply.
   * One endpoint per catalog; the server dispatches on the `action` query param.
   *
   * LIST     POST url?action=list      body { mode: 'R/W' | 'R/O' }     (what THIS page wants)
   *   reply  { permission: 'R/W' | 'R/O',     // effective = R/W only if the page asked for R/W AND the user may write
   *            meta: { idField: 'tag_id', nameField: 'tag', listKey: 'tag',      // required: the schema, owned by the server
   *                    itemLabel: 'tag', itemLabelPlural: 'tags',                // optional (plural defaults to itemLabel + 's')
   *                    title: 'Tags', maxLength: 50 },                           // optional (defaults: 'Catalog', 100)
   *            [listKey]: [ { [idField]: 7, [nameField]: 'urgent', active: true, ... }, ... ] }   // display order
   *
   * OPTIONAL EXTRA FIELDS (all optional; a catalog without them is just id + name)
   *   meta.fields = [
   *     { key:'active', type:'bool',   label:'Active', editable:true, filter:true },   // checkbox in the row (+ Active/Not active filter)
   *     { key:'css',    type:'select', label:'Style',  editable:true,                  // dropdown in the row
   *       options:[ { value:'red', label:'Red', icon:'🔴' }, ... ] },                  // option.icon is shown before the name
   *     { key:'since',  type:'date',   label:'Registered' },                           // read-only => status bar when the row is selected
   *     { key:'used',   type:'number', label:'Used by' } ]                             // types: bool select text date datetime number
   *   meta.versionField = 'version'   // optional optimistic locking: sent back on update/delete; server refuses if stale
   *   Field keys must start with a letter or underscore and contain only letters, digits, or underscores.
   *   Each row's values sit next to the id and name, and also become data-<key> attributes on the row for CSS.
   *   update body: { [idField]: 7, <only what changed>, [versionField]: 3 }   e.g. { tag_id: 7, active: false, version: 3 }
   *          e.g. { permission:'R/W', meta:{...}, tag:[ {tag_id:7, tag:'urgent'} ] }
   *
   * WRITES   POST url?action=...   Content-Type: application/json
   *   insert   body { [nameField]: 'new name' }
   *   update   body { [idField]: 7, [nameField]: 'new name' }
   *   delete   body { [idField]: 7 }
   *   reorder  body { order: [ { [idField]: 7, position: 1 }, { [idField]: 3, position: 2 }, ... ] }
   *            (ALL rows, position is 1-based)
   *   reply    { result: true }                      -> done  (insert: { result: true, id: 12 [, position: 4] })
   *            any reply may add  row: { key: value, ... }  = server-controlled values to merge into that row
   *            (e.g. the new `version`, the `since` date, the default `active`)
   *            { result: false, message: 'why' }     -> nothing done, message shown to the user
   *            (a bare `true` is also accepted as success)
   *   After an accepted write NO list is sent back: the widget changes only that row.
   *   insert  : the reply MUST carry the new `id`; the row is added LAST, or at `position` (1-based) if given.
   *   update/delete/reorder: `{result:true}` is enough; the widget applies the change it just sent.
   *   The server checks the USER's permission on every write, and rejects stale ones (message shown). `mode` is only the page's UI intent.
   * ===================================================================== */

  /* ---------- tiny DOM helper (text only, never innerHTML => no XSS from data) ---------- */
  function el(tag, props = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    }
    node.append(...kids);
    return node;
  }

  const META_DEFAULTS = { idField: '', nameField: '', listKey: '', itemLabel: 'item', itemLabelPlural: '', title: 'Catalog', maxLength: 100, fields: [], versionField: '' };
  const FIELD_TYPES = ['bool', 'select', 'text', 'date', 'datetime', 'number'];

  class CatalogDialog {
    static count = 0;
    static locks = 0;

    /** Freeze the host page behind a modal; compensates the scrollbar so the page does not shift. */
    static lockPage() {
      if (CatalogDialog.locks++ > 0) return;
      const root = document.documentElement;
      root.style.setProperty('--cd-scrollbar', `${window.innerWidth - root.clientWidth}px`);
      root.classList.add('cd-lock');
    }
    static unlockPage() {
      if (--CatalogDialog.locks === 0) document.documentElement.classList.remove('cd-lock');
    }
    showModal(dlg) {
      dlg.showModal();                                                   // throws if already open => no lock taken
      CatalogDialog.lockPage();
      this.modalLocks.add(dlg);
      this.on(dlg, 'close', () => this.unlockModal(dlg), { once: true });
    }

    unlockModal(dlg) {
      if (this.modalLocks.delete(dlg)) CatalogDialog.unlockPage();
    }

    on(target, type, listener, options = {}) {
      target.addEventListener(type, listener, { ...options, signal: this.listeners.signal });
    }

    /**
     * @param {object}   options
     * @param {string}   options.api        base url, e.g. './api/tag'
     * @param {string}   [options.mode]     'R/W' or 'R/O' = what this page needs (default 'R/O')
     * @param {boolean}  [options.reorder]  false hides the drag handle and ▲▼ (default true)
     * @param {number}   [options.timeoutMs] list request timeout (default 15000)
     * @param {function} [options.onChange] called after the server accepted a write
     * Schema (idField, nameField, listKey, labels) comes from the server in the list reply `meta`.
     */
    constructor(options) {
      this.o = Object.assign({ mode: 'R/O', timeoutMs: 15000 }, options);
      this.o.mode = this.o.mode === 'R/W' ? 'R/W' : 'R/O';
      this.o.reorder = this.o.reorder !== false;                         // default: reordering on
      this.listeners = new AbortController();
      this.modalLocks = new Set();
      this.destroyed = false;
      this.started = false;
      this.resolveMessage = null;
      this.meta = { ...META_DEFAULTS };                                  // replaced by the server's meta on every load
      this.uid = `cd-${++CatalogDialog.count}`;
      this.items = [];            // [{ id, name }] exactly as last received from the server
      this.canWrite = false;
      this.loaded = false;
      this.busy = false;
      this.editingId = null;      // string id of the row being edited
      this.filter = '';           // current search text
      this.boolFilter = '';       // '' | 'yes' | 'no' for the field flagged filter:true
      this.selectedId = null;     // string id of the selected row (details shown in the status bar)
      this.fields = [];           // normalized meta.fields
      this.filterField = null;
      this.dragId = null;         // string id of the row being dragged
      this.build();
    }

    /** Reordering needs write access AND the page not turning it off. */
    get canReorder() { return this.canWrite && this.o.reorder; }

    get active() { return !this.destroyed && this.dlg.open; }

    /* ================= pure deciders (no I/O) ================= */

    /** Server reply -> { code, reason } */
    static decideReply(reply) {
      if (reply === true || (reply && reply.result === true)) return { code: 'OK', reason: '' };
      const reason = (reply && typeof reply.message === 'string' && reply.message) || 'The server refused this action.';
      return { code: 'DENIED', reason };
    }

    /** Client-side courtesy check; the server stays the authority. */
    decideName(name, exceptId = null) {
      if (!name) return { code: 'EMPTY', reason: `Please enter a ${this.meta.itemLabel} name.` };
      const lower = name.toLowerCase();
      const isDuplicate = this.items.some(it => String(it.id) !== exceptId && it.name.toLowerCase() === lower);
      if (isDuplicate) return { code: 'DUPLICATE', reason: `“${name}” already exists.` };
      return { code: 'OK', reason: '' };
    }

    /** Accent/case-insensitive text for searching. */
    static fold(text) { return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); }

    /** Valid fields only; `inRow` = editable bool/select (a control in the row), the rest are read-only info. */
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

    filterFieldOf() { return this.fields.find(f => f.type === 'bool' && f.filter) || null; }

    isFiltered() { return this.filter.trim() !== '' || this.boolFilter !== ''; }

    /** Items matching the search text and the yes/no filter (all items when neither is set). */
    visibleItems() {
      const q = CatalogDialog.fold(this.filter.trim());
      const f = this.filterField;
      const want = this.boolFilter;
      if (!q && !(f && want)) return this.items;
      return this.items.filter(it =>
          (!q || CatalogDialog.fold(it.name).includes(q)) && (!f || !want || Boolean(it.f[f.key]) === (want === 'yes')));
    }

    /** Server-controlled values from a reply (new version, since, defaults...) are merged into the row. */
    mergeRow(item, reply) {
      if (reply && reply.row && typeof reply.row === 'object') Object.assign(item.f, reply.row);
    }

    /** Optimistic-locking token of a row, if the catalog uses one. */
    versionPart(item) {
      const v = this.meta.versionField;
      return v ? { [v]: item.f[v] } : {};
    }

    /** Payload builders = the only place that knows the wire field names. */
    payload(action, data) {
      const { idField, nameField } = this.meta;
      switch (action) {
        case 'insert':  return { [nameField]: data.name };
        case 'update':  return { [idField]: data.item.id, ...data.changes, ...this.versionPart(data.item) };   // only what changed
        case 'delete':  return { [idField]: data.item.id, ...this.versionPart(data.item) };
        case 'reorder': return { order: data.items.map((it, i) => ({ [idField]: it.id, position: i + 1 })) };
        default:        return null;
      }
    }

    /* ================= build DOM (once) ================= */

    build() {
      const { uid } = this;
      this.elTitle  = el('h2', { id: `${uid}-title`, textContent: this.meta.title });
      this.elBadge  = el('span', { className: 'cd-badge', textContent: 'View only', hidden: true });
      this.elClose  = el('button', { type: 'button', className: 'cd-icon', 'aria-label': 'Close', textContent: '✕', dataset: { act: 'close' } });
      this.elSearch = el('input', { type: 'search', autocomplete: 'off', });
      this.elFilter = el('select', { className: 'cd-filter', hidden: true });
      this.elSearchBar = el('div', { className: 'cd-searchbar', hidden: true }, this.elSearch, this.elFilter);
      this.elAddLabel = el('label', { htmlFor: `${uid}-new` });
      this.elInput  = el('input', { type: 'text', id: `${uid}-new`, autocomplete: 'off' });
      this.elAdd    = el('form', { className: 'cd-add' },
          this.elAddLabel, this.elInput,
          el('button', { type: 'submit', className: 'cd-primary', textContent: 'Add' }));
      this.elStatus = el('p', { className: 'cd-status', role: 'status' });
      this.elList   = el('ul', { className: 'cd-list' });
      this.elDetails = el('p', { className: 'cd-details', role: 'status', hidden: true });
      this.elBody   = el('div', { className: 'cd-body' }, this.elStatus, this.elList, this.elDetails, this.elAdd);
      this.dlg = el('dialog', { className: 'cd', 'aria-labelledby': `${uid}-title` },
          el('div', { className: 'cd-head' }, this.elTitle, this.elBadge, this.elClose),
          this.elSearchBar,
          this.elBody,
          el('div', { className: 'cd-foot' }, el('button', { type: 'button', textContent: 'Close', dataset: { act: 'close' } }))
      );

      // message / confirm dialog (second dialog)
      this.msgTitle   = el('h2', { id: `${uid}-mt` });
      this.msgText    = el('p', { id: `${uid}-mx` });
      this.msgCancel  = el('button', { type: 'submit', value: 'cancel', textContent: 'Cancel' });
      this.msgOk      = el('button', { type: 'submit', value: 'ok', className: 'cd-primary', textContent: 'OK' });
      this.msgDlg = el('dialog', { className: 'cd-msg', 'aria-labelledby': `${uid}-mt`, 'aria-describedby': `${uid}-mx`, role: 'alertdialog' },
          el('form', { method: 'dialog' }, this.msgTitle, this.msgText, el('menu', {}, this.msgCancel, this.msgOk))
      );

      document.body.append(this.dlg, this.msgDlg);
      this.on(this.dlg, 'close', () => this.destroy(), { once: true });
      this.applyMeta();
      this.bind();
      this.bindMove();
    }

    /** Texts that depend on the server's meta. */
    applyMeta() {
      const { title, itemLabel, maxLength } = this.meta;
      const plural = this.meta.itemLabelPlural || `${itemLabel}s`;
      this.elTitle.textContent = title;
      this.elSearch.placeholder = `Search ${plural}…`;
      this.elSearch.setAttribute('aria-label', `Search ${plural}`);
      this.elAddLabel.textContent = `+ New ${itemLabel}`;
      this.elInput.placeholder = `Name of new ${itemLabel}`;
      this.elInput.maxLength = maxLength;

      this.filterField = this.filterFieldOf();
      this.elFilter.hidden = !this.filterField;
      if (this.filterField) {
        const label = this.filterField.label;
        this.elFilter.setAttribute('aria-label', `Filter by ${label}`);
        this.elFilter.replaceChildren(
            el('option', { value: '', textContent: 'All' }),
            el('option', { value: 'yes', textContent: label }),
            el('option', { value: 'no', textContent: `Not ${label.toLowerCase()}` }));
        this.elFilter.value = this.boolFilter;
      }
    }

    bind() {
      // Backdrop click closes, but only if the press AND the release were outside the dialog:
      // resizing/dragging often ends with the pointer over the backdrop and must not close it.
      const isOutside = e => {
        const r = this.dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      this.on(this.dlg, 'pointerdown', e => { pressedOutside = e.target === this.dlg && isOutside(e); });
      this.on(this.dlg, 'click', e => {
        if (e.target === this.dlg) return pressedOutside && isOutside(e) ? this.destroy() : undefined;
        const rowEl = e.target.closest('li[data-id]');
        if (rowEl && !this.busy) this.select(rowEl.dataset.id);          // click selects: details go to the status bar
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        if (btn.dataset.act === 'close') return this.destroy();
        if (this.busy) return;
        const row = btn.closest('li');
        if (row) this.rowAction(btn.dataset.act, row.dataset.id);
      });

      this.on(this.elList, 'dblclick', e => {
        const name = e.target.closest('.cd-name');
        if (name && this.canWrite && !this.busy) this.rowAction('edit', name.closest('li').dataset.id);
      });
      this.on(this.elAdd, 'submit', e => { e.preventDefault(); this.add(); });
      this.on(this.elSearch, 'input', () => this.setFilter(this.elSearch.value));
      this.on(this.elFilter, 'change', () => { this.boolFilter = this.elFilter.value; this.render(); });
      this.on(this.elList, 'focusin', e => {                     // keyboard users select by focusing anything in the row
        const rowEl = e.target.closest('li[data-id]');
        if (rowEl) this.select(rowEl.dataset.id);
      });
      this.on(this.elList, 'change', e => {                      // checkbox / dropdown in a row
        const control = e.target.closest('[data-field]');
        if (!control || this.busy) return;
        this.setField(control.closest('li').dataset.id, control.dataset.field, control.type === 'checkbox' ? control.checked : control.value);
      });

      this.on(this.elList, 'keydown', e => {
        if (e.key === 'Enter' && e.target.matches('.cd-edit')) { e.preventDefault(); this.rowAction('save', e.target.closest('li').dataset.id); }
      });

      // Esc while editing cancels the edit instead of closing the dialog
      // Esc inside a non-empty search clears the search instead of closing
      this.on(this.dlg, 'cancel', e => {
        if (this.busy) { e.preventDefault(); this.destroy(); return; }
        if (this.editingId !== null) {
          e.preventDefault();
          const item = this.items.find(it => String(it.id) === this.editingId);
          this.editingId = null;
          if (item) { this.paintRow(item); this.focusRow(item.id, 'edit'); }
          return;
        }
        if (document.activeElement === this.elSearch && this.filter) { e.preventDefault(); this.setFilter(''); return; }
        e.preventDefault();
        this.destroy();
      });

      // drag & drop reorder
      this.on(this.elList, 'dragstart', e => {
        const row = e.target.closest('li');
        if (!row || !this.canReorder || this.busy || this.editingId !== null || this.isFiltered()) return e.preventDefault();
        this.dragId = row.dataset.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', this.dragId);              // Firefox needs data
        row.classList.add('cd-dragging');
      });
      this.on(this.elList, 'dragover', e => {
        if (this.dragId === null) return;
        const row = e.target.closest('li');
        if (!row) return;
        e.preventDefault();
        this.clearMarks();
        row.classList.add(this.isAfter(e, row) ? 'cd-after' : 'cd-before');
      });
      this.on(this.elList, 'drop', e => {
        const row = e.target.closest('li');
        if (this.dragId === null || !row) return;
        e.preventDefault();
        const fromId = this.dragId;
        const next = this.moved(fromId, row.dataset.id, this.isAfter(e, row));
        this.endDrag();
        if (next) this.commitMove(fromId, next);
      });
      this.on(this.elList, 'dragend', () => this.endDrag());
    }

    /* ================= move (drag the header) ================= */

    /** Switch from centered to explicit coordinates once, so resizing grows from the pointer. */
    place() {
      if (!this.dlg.classList.contains('cd-placed')) {
        this.dlg.style.left = `${this.dlg.offsetLeft}px`;                // offset*, not getBoundingClientRect: ignores the open animation
        this.dlg.style.top = `${this.dlg.offsetTop}px`;
        this.dlg.classList.add('cd-placed');
      }
      this.moveTo(this.dlg.offsetLeft, this.dlg.offsetTop);              // re-clamp (viewport may have changed since last open)
    }

    /** Keep at least part of the header on screen so the dialog can always be grabbed. */
    moveTo(left, top) {
      const keep = 80;
      this.dlg.style.left = `${Math.min(Math.max(left, keep - this.dlg.offsetWidth), window.innerWidth - keep)}px`;
      this.dlg.style.top = `${Math.min(Math.max(top, 0), window.innerHeight - 48)}px`;
    }

    bindMove() {
      const head = this.dlg.querySelector('.cd-head');
      this.on(head, 'pointerdown', e => {
        if (e.button !== 0 || e.target.closest('button')) return;
        this.place();
        const dx = e.clientX - this.dlg.offsetLeft;
        const dy = e.clientY - this.dlg.offsetTop;
        const move = ev => this.moveTo(ev.clientX - dx, ev.clientY - dy);
        const stop = () => ['pointermove', 'pointerup', 'pointercancel'].forEach((t, i) => head.removeEventListener(t, i ? stop : move));
        head.setPointerCapture(e.pointerId);
        this.on(head, 'pointermove', move);
        this.on(head, 'pointerup', stop);
        this.on(head, 'pointercancel', stop);
        e.preventDefault();                                              // no text selection while dragging
      });
      this.on(window, 'resize', () => { if (this.dlg.open) this.place(); });
    }

    /* ================= public API ================= */

    /** Remove this one-use dialog and its listeners; in-flight writes continue. */
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      if (this.dlg.open) this.dlg.close();
      if (this.msgDlg.open) this.msgDlg.close();
      if (this.resolveMessage) { this.resolveMessage(false); this.resolveMessage = null; }
      this.listeners.abort();
      for (const dlg of this.modalLocks) this.unlockModal(dlg);
      this.dlg.remove();
      this.msgDlg.remove();
    }

    async open() {
      if (this.started || this.destroyed) return;
      this.started = true;
      this.loaded = false;
      this.editingId = null;
      this.elInput.value = '';
      this.selectedId = null;
      this.setFilter('');
      this.showModal(this.dlg);
      this.place();
      try {
        await this.load();
        if (!this.active) return;
        this.render();
        this.elSearch.focus();
      } catch (err) {
        console.error('CatalogDialog: failed to load the list', err);
        if (!this.active) return;
        const message = err.name === 'TimeoutError' ? 'request timed out' : err.message;
        await this.notify(`The ${this.meta.itemLabelPlural || this.meta.itemLabel} list could not be loaded (${message}).`, 'Connection error');
        this.destroy();
      }
    }

    /* ================= server I/O ================= */

    async request(action, body) {
      const res = await fetch(`${this.o.api}?action=${encodeURIComponent(action)}`, {
        method: 'POST',                                                // POST => never cached
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        ...(action === 'list' ? { signal: AbortSignal.timeout(this.o.timeoutMs) } : {})
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }

    /** Replace local state with the server's. Does not render. */
    async load() {
      const reply = await this.request('list', { mode: this.o.mode === 'R/W' ? 'R/W' : 'R/O' });
      if (!this.active) return;
      const meta = reply && reply.meta;
      const hasMeta = meta && ['idField', 'nameField', 'listKey'].every(k => typeof meta[k] === 'string' && meta[k] !== '');
      const rows = hasMeta && reply[meta.listKey];
      if (!Array.isArray(rows)) throw new Error('unexpected reply');
      this.meta = { ...META_DEFAULTS, ...meta };                         // each reply fully replaces the schema (no stale fields)
      this.fields = CatalogDialog.normalizeFields(this.meta.fields);
      const { idField, nameField } = this.meta;
      this.items = rows.map(r => {
        const { [idField]: id, [nameField]: name, ...f } = r;            // everything else (fields, version) rides in item.f
        return { id, name: String(name), f };
      });
      this.canWrite = reply.permission === 'R/W';                       // anything else => read only
      this.boolFilter = this.filterFieldOf() && !this.canWrite ? 'yes' : '';   // viewers see active items first, editors see all
      this.applyMeta();
      this.loaded = true;
    }

    /** Send a write. The server answers OK or refuses; nothing changes locally until it says OK.
     *  On OK, `apply(reply)` paints ONLY what changed (no list is ever sent back or rebuilt).
     *  `busy` only spans the network call (released in finally); messages are shown after. */
    async execute(action, body, apply) {
      if (this.busy || !this.active) return false;
      this.setBusy(true);
      let reply = null;
      let problem = null;                                                // { title, text } to show once idle
      try {
        const res = await this.request(action, body);
        const verdict = CatalogDialog.decideReply(res);
        if (verdict.code === 'OK') reply = res === true ? {} : res;
        else problem = { title: 'Not allowed', text: verdict.reason };
      } catch (err) {
        console.error(`CatalogDialog: ${action} request failed`, err);
        problem = { title: 'Connection error', text: `The write result is unknown (${err.message}). Refresh the list before retrying.` };
      } finally {
        if (this.active) this.setBusy(false);
      }
      if (!reply) {
        document.dispatchEvent(new CustomEvent('catalogerror', { detail: { api: this.o.api, action, message: problem.text } }));
        if (this.active) await this.notify(problem.text, problem.title);
        return false;
      }
      try {
        if (this.active) await apply(reply);
      } finally {
        document.dispatchEvent(new CustomEvent('catalogchange', { detail: { api: this.o.api, action } }));
        if (typeof this.o.onChange === 'function') this.o.onChange(action);
      }
      return true;
    }

    setBusy(isBusy) {
      this.busy = isBusy;
      this.elBody.inert = isBusy;                                        // blocks clicks and focus while a request runs
      this.elBody.setAttribute('aria-busy', String(isBusy));
    }

    /* ================= actions ================= */

    async add() {
      if (!this.canWrite || this.busy) return;
      const name = this.elInput.value.trim();
      const verdict = this.decideName(name);
      if (verdict.code !== 'OK') { await this.notify(verdict.reason, 'Cannot add'); return this.elInput.focus(); }
      const done = await this.execute('insert', this.payload('insert', { name }), async reply => {
        if (reply.id === undefined || reply.id === null) {              // no id => cannot paint a usable row: one fallback reload
          try { await this.load(); if (this.active) this.render(); }
          catch (err) {
            console.error('CatalogDialog: failed to refresh the list after insert', err);
            const message = err.name === 'TimeoutError' ? 'request timed out' : err.message;
            if (this.active) await this.notify(`Done, but the list could not be refreshed (${message}). Please reopen this dialog.`, 'Connection error');
          }
          return;
        }
        const item = { id: reply.id, name, f: {} };
        this.mergeRow(item, reply);                                      // server defaults: active, since, version...
        const at = Number.isInteger(reply.position) ? Math.min(Math.max(reply.position - 1, 0), this.items.length) : this.items.length;
        this.items.splice(at, 0, item);                                  // server-chosen position, default: last
        if (this.visibleItems().includes(item)) this.paintRow(item);
        else this.clearFilters();                                        // hidden by the filters => show everything
        this.focusRow(item.id);
      });
      if (!this.active) return;
      if (done) this.elInput.value = '';
      this.elInput.focus();
    }

    async rowAction(act, id) {
      if (!this.canWrite) return;
      const idx = this.items.findIndex(it => String(it.id) === id);
      if (idx < 0) return;
      const item = this.items[idx];

      if (act === 'edit') {
        const previous = this.items.find(it => String(it.id) === this.editingId);
        this.editingId = id;
        if (previous) this.paintRow(previous);
        this.paintRow(item);
        return this.focusEdit();
      }
      if (act === 'cancel') { this.editingId = null; this.paintRow(item); return this.focusRow(id, 'edit'); }

      if (act === 'save') {
        const name = this.elList.querySelector('.cd-edit').value.trim();
        if (name === item.name) { this.editingId = null; this.paintRow(item); return this.focusRow(id, 'edit'); }
        const verdict = this.decideName(name, id);
        if (verdict.code !== 'OK') { await this.notify(verdict.reason, 'Cannot save'); return this.focusEdit(); }
        const saved = await this.execute('update', this.payload('update', { item, changes: { [this.meta.nameField]: name } }), reply => {
          item.name = name;
          this.mergeRow(item, reply);
          this.editingId = null;
          this.paintRow(item);
        });
        if (!this.active) return;
        if (saved) this.focusRow(id, 'edit'); else this.focusEdit();
        return;
      }

      if (act === 'delete') {
        if (!(await this.confirm(`Delete “${item.name}”?`, 'Delete')) || !this.active) return;
        const shownAt = this.visibleItems().indexOf(item);
        const deleted = await this.execute('delete', this.payload('delete', { item }), () => {
          this.items.splice(this.items.indexOf(item), 1);
          if (this.selectedId === id) this.selectedId = null;
          this.elList.querySelector(`li[data-id="${CSS.escape(id)}"]`)?.remove();
          this.syncList();
        });
        if (!deleted || !this.active) return;
        const shown = this.visibleItems();
        const near = shown[Math.min(shownAt, shown.length - 1)];         // the row that took its place
        if (near) this.focusRow(near.id, 'edit'); else this.elInput.focus();
        return;
      }

      if ((act === 'up' || act === 'down') && this.canReorder) {
        const target = this.items[idx + (act === 'up' ? -1 : 1)];
        if (!target) return;
        const next = this.moved(id, String(target.id), act === 'down');
        if (next && await this.commitMove(id, next) && this.active) this.focusRow(id, act, act === 'up' ? 'down' : 'up', 'edit');
      }
    }

    /** A checkbox / dropdown in a row changed: send only that field. */
    async setField(id, key, raw) {
      const item = this.items.find(it => String(it.id) === id);
      const field = this.fields.find(f => f.key === key);
      if (!item || !field) return;
      const value = field.type === 'bool' ? Boolean(raw) : (field.options.find(o => String(o.value) === raw) || {}).value;
      if (value === undefined) return this.paintRow(item);
      const done = await this.execute('update', this.payload('update', { item, changes: { [key]: value } }), reply => {
        item.f[key] = value;
        this.mergeRow(item, reply);
        this.paintRow(item);
      });
      if (!this.active) return;
      if (!done) this.paintRow(item);                                    // refused: put the control back as it was
      this.focusRow(id, `[data-field="${key}"]`);
    }

    /** Send the new order; on OK adopt it and move only the one row. */
    commitMove(id, next) {
      const item = this.items.find(it => String(it.id) === id);
      return this.execute('reorder', this.payload('reorder', { items: next }), () => {
        this.items = next;
        this.paintRow(item);
      });
    }

    /** New order (copy) after moving `fromId` before/after `toId`; null if nothing changes. */
    moved(fromId, toId, placeAfter) {
      const from = this.items.findIndex(it => String(it.id) === fromId);
      const to = this.items.findIndex(it => String(it.id) === toId);
      if (from < 0 || to < 0) return null;
      let insertAt = placeAfter ? to + 1 : to;
      if (from < insertAt) insertAt--;
      if (insertAt === from) return null;
      const next = this.items.slice();
      next.splice(insertAt, 0, next.splice(from, 1)[0]);
      return next;
    }

    /* ================= dialogs for messages ================= */

    showMessage(title, message, isConfirm) {
      return new Promise(resolve => {
        if (!this.active) return resolve(false);
        this.resolveMessage = resolve;
        this.msgTitle.textContent = title;
        this.msgText.textContent = message;
        this.msgCancel.hidden = !isConfirm;
        this.msgDlg.returnValue = '';
        this.on(this.msgDlg, 'close', () => {
          this.resolveMessage = null;
          resolve(this.msgDlg.returnValue === 'ok');
        }, { once: true });
        this.showModal(this.msgDlg);
        (isConfirm ? this.msgCancel : this.msgOk).focus();               // safe default for destructive confirm
      });
    }
    notify(message, title = 'Not allowed') { return this.showMessage(title, message, false); }
    confirm(message, title = 'Please confirm') { return this.showMessage(title, message, true); }

    /* ================= render ================= */

    clearFilters() {
      this.filter = '';
      this.elSearch.value = '';
      this.boolFilter = '';
      this.elFilter.value = '';
      this.render();
    }

    select(id) {
      if (this.selectedId === id) return;
      this.elList.querySelector('.cd-selected')?.classList.remove('cd-selected');
      this.selectedId = id;
      this.elList.querySelector(`li[data-id="${CSS.escape(id)}"]`)?.classList.add('cd-selected');
      this.syncDetails();
    }

    /** Read-only fields of the selected row go to the status bar (only if the catalog has any). */
    syncDetails() {
      const info = this.fields.filter(f => !f.inRow);
      this.elDetails.hidden = !this.loaded || info.length === 0;
      if (this.elDetails.hidden) return;
      const item = this.items.find(it => String(it.id) === this.selectedId);
      this.elDetails.textContent = !item ? 'Select a row to see its details.'
          : [item.name, ...info.map(f => {
            const text = CatalogDialog.formatValue(f, item.f[f.key]);
            return text === '' ? '' : `${f.label}: ${text}`;
          }).filter(Boolean)].join(' · ');
    }

    setFilter(text) {
      this.filter = text;
      this.elSearch.value = text;
      this.render();
    }

    /** Full rebuild: only for opening and for changing the search view. Writes never call this. */
    render() {
      const { canWrite } = this;
      this.elSearchBar.hidden = !this.loaded;
      this.elAdd.hidden = !canWrite || !this.loaded;
      this.elBadge.hidden = canWrite || !this.loaded;
      const scrollTop = this.elList.scrollTop;
      this.elList.replaceChildren(...(this.loaded ? this.visibleItems().map(it => this.renderRow(it)) : []));
      this.elList.scrollTop = scrollTop;
      this.syncList();
    }

    /** Cheap refresh after a write: status text, "no match" line, ▲▼ enabled state. Touches no row. */
    syncList() {
      const { canWrite, items } = this;
      const visible = this.visibleItems();
      const isFiltered = this.isFiltered();
      const label = this.meta.itemLabel;
      const plural = this.meta.itemLabelPlural || `${label}s`;
      this.elList.classList.toggle('cd-filtered', isFiltered);
      this.elStatus.textContent = !this.loaded ? 'Loading…'
          : items.length === 0 ? `No ${plural} yet.`
              : isFiltered ? `${visible.length} of ${items.length}${visible.length && this.canReorder ? ' · clear the filters to reorder' : ''}`
                  : `${items.length} ${items.length === 1 ? label : plural}`;

      this.elList.querySelectorAll('.cd-empty').forEach(n => n.remove());
      if (this.loaded && items.length > 0 && visible.length === 0) {
        this.elList.append(el('li', { className: 'cd-empty', textContent: this.filter.trim() ? `No match for “${this.filter.trim()}”.` : 'Nothing matches the filter.' }));
      }

      const position = new Map(items.map((it, i) => [String(it.id), i]));
      this.elList.querySelectorAll('li[data-id]').forEach(row => {
        const i = position.get(row.dataset.id);
        const up = row.querySelector('[data-act="up"]');
        const down = row.querySelector('[data-act="down"]');
        if (up) up.disabled = isFiltered || i === 0;                     // partial list => positions ambiguous
        if (down) down.disabled = isFiltered || i === items.length - 1;
      });
      this.syncDetails();
    }

    /** (Re)paint ONE row at its correct place; every other row stays untouched. */
    paintRow(item) {
      const old = this.elList.querySelector(`li[data-id="${CSS.escape(String(item.id))}"]`);
      if (old) old.remove();
      const visible = this.visibleItems();
      const at = visible.indexOf(item);
      if (at >= 0) {
        const after = visible[at + 1];
        const before = after && this.elList.querySelector(`li[data-id="${CSS.escape(String(after.id))}"]`);
        this.elList.insertBefore(this.renderRow(item), before || null);
      }
      this.syncList();
    }

    renderRow(item) {
      const id = String(item.id);
      const canWrite = this.canWrite;
      const isEditing = canWrite && id === this.editingId;
      const row = el('li', { className: `cd-row${id === this.selectedId ? ' cd-selected' : ''}`, dataset: { id }, draggable: this.canReorder && !isEditing && !this.isFiltered() });
      for (const f of this.fields) {                                     // data-<key> hooks, e.g. li[data-active="false"], li[data-css="red"]
        const v = item.f[f.key];
        if (v !== undefined && v !== null) row.dataset[f.key] = String(v);
      }
      const btn = (act, text, label, extra = '') =>
          el('button', { type: 'button', className: `cd-icon ${extra}`.trim(), textContent: text, 'aria-label': `${label} ${item.name}`, title: label, dataset: { act } });

      if (isEditing) {
        row.append(
            el('input', { type: 'text', className: 'cd-edit', value: item.name, maxLength: this.meta.maxLength, autocomplete: 'off', 'aria-label': `Rename ${item.name}` }),
            el('span', { className: 'cd-actions' },
                el('button', { type: 'button', className: 'cd-primary', textContent: 'Save', dataset: { act: 'save' } }),
                el('button', { type: 'button', textContent: 'Cancel', dataset: { act: 'cancel' } }))
        );
        return row;
      }

      const icons = this.fields.filter(f => f.type === 'select' && f.inRow)
          .map(f => (f.options.find(o => String(o.value) === String(item.f[f.key])) || {}).icon).filter(Boolean);
      if (icons.length) row.append(el('span', { className: 'cd-fieldicon', 'aria-hidden': 'true', textContent: icons.join(' ') }));
      row.append(el('span', { className: 'cd-name', textContent: item.name }));
      const controls = this.fields.filter(f => f.inRow).map(f => this.renderControl(item, f, canWrite));
      if (controls.length) row.append(el('span', { className: 'cd-fields' }, ...controls));
      if (canWrite) {
        const moves = this.canReorder ? [btn('up', '▲', 'Move up'), btn('down', '▼', 'Move down')] : [];
        if (this.canReorder) row.prepend(el('span', { className: 'cd-handle', 'aria-hidden': 'true', textContent: '⠿' }));
        row.append(el('span', { className: 'cd-actions' }, ...moves, btn('edit', '✎', 'Edit'), btn('delete', '🗑', 'Delete', 'cd-danger')));
      }
      return row;
    }

    /** Checkbox or dropdown for an editable field. Disabled (view only) when the user cannot write. */
    renderControl(item, f, canWrite) {
      const common = { disabled: !canWrite, title: f.label, 'aria-label': `${f.label}: ${item.name}`, dataset: { field: f.key } };
      const value = item.f[f.key];
      if (f.type === 'bool') return el('input', { ...common, type: 'checkbox', className: 'cd-check', checked: Boolean(value) });
      const known = f.options.some(o => String(o.value) === String(value));
      return el('select', { ...common, className: 'cd-select' },
          ...(known ? [] : [el('option', { value: '', textContent: '—', disabled: true, selected: true })]),
          ...f.options.map(o => el('option', { value: String(o.value), selected: String(o.value) === String(value), textContent: `${o.icon ? `${o.icon} ` : ''}${o.label}` })));
    }

    /** The repainted row has new buttons: put focus back where the user was and keep the row in view. */
    focusRow(id, ...acts) {
      const row = this.elList.querySelector(`li[data-id="${CSS.escape(String(id))}"]`);
      if (!row) return;
      const btn = acts.map(a => row.querySelector(`${a.startsWith('[') ? a : `[data-act="${a}"]`}:not(:disabled)`)).find(Boolean);
      if (btn) btn.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'nearest' });
    }

    focusEdit() {
      const input = this.elList.querySelector('.cd-edit');
      if (input) { input.focus(); input.select(); }
    }

    /* ================= drag helpers ================= */

    isAfter(e, row) {
      const r = row.getBoundingClientRect();
      return e.clientY > r.top + r.height / 2;
    }
    clearMarks() {
      this.elList.querySelectorAll('.cd-before,.cd-after').forEach(n => n.classList.remove('cd-before', 'cd-after'));
    }
    endDrag() {
      this.dragId = null;
      this.clearMarks();
      this.elList.querySelectorAll('.cd-dragging').forEach(n => n.classList.remove('cd-dragging'));
    }
  }

  /* Auto-wire: each click creates a one-use instance. */
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-catalog]');
    if (!btn) return;
    const reorder = !['false', 'no', 'off', '0'].includes(String(btn.dataset.reorder).toLowerCase());   // absent => on
    const dialog = new CatalogDialog({ api: btn.dataset.catalog, mode: btn.dataset.mode, reorder });
    dialog.open();
  });

  window.CatalogDialog = CatalogDialog;
})();
