(function () {
  'use strict';
  /* =====================================================================
   * CatalogDialog – generic CRUD dialog for any catalog (id + name table). V2
   * Vanilla JS, native <dialog>. No storage. All truth lives on the server:
   * every write is sent first; the UI changes only after the server accepts it.
   *
   * USAGE (per page; the server owns the schema, the page only says what it needs)
   *   new CatalogDialog({ api: './api/catalog', mode: 'R/W' }).open();       // or mode: 'R/O'
   *   <button data-catalog="./api/catalog" data-mode="R/O">Catalog</button>      // auto-wired, no JS needed
   *   <button data-catalog="./api/catalog" data-mode="R/W" data-reorder="off">   // no reordering (also: reorder:false)
   *   The dialog is draggable by its header and resizable from its bottom-right corner.
   *   Listen for writes accepted by the server:  document.addEventListener('catalogchange', e => e.detail)
   *
   * API CONTRACT  (url = options.api, e.g. './api/catalog')
   *
   * All actions: POST url?action=<list|insert|update|delete|reorder>, JSON body, JSON reply.
   * One endpoint per catalog; the server dispatches on the `action` query param.
   *
   * LIST     POST url?action=list      body { mode: 'R/W' | 'R/O' }     (what THIS page wants)
   *   reply  { permission: 'R/W' | 'R/O',     // effective = R/W only if the page asked for R/W AND the user may write
   *            meta: { idField: 'catalog_id', nameField: 'label',                          // required: the schema, owned by the server
   *                    itemLabel: 'entry', itemLabelPlural: 'entries',                // optional (plural defaults to itemLabel + 's')
   *                    title: 'Catalog', maxLength: 32,                             // optional (defaults: 'Catalog', 32)
   *                    sortable: true },                                            // optional (default true); false = always alphabetical, no reordering
   *            rows: [ { [idField]: 7, [nameField]: 'urgent', active: 'Yes', ... }, ... ] }        // display order (not sortable: the client sorts)
   *
   * OPTIONAL EXTRA FIELDS (all optional; a catalog without them is just id + name)
   *   meta.fields = [
   *     { key:'active', type:'bool',   label:'Active', editable:true, filter:true },   // checkbox in the row (+ Active/Not active filter)
   *     { key:'css',    type:'select', label:'Style',  editable:true,                  // dropdown in the row
   *       options:[ { value:'red', label:'Red', icon:'🔴' }, ... ] },                  // option.icon is shown before the name
   *     { key:'icon',   type:'select', label:'Icon',   editable:true,                  // special key: the icon before the name, chosen in a picker
   *       options:[ { value:'fire', label:'Fire', icon:'<i class="fa-solid fa-fire"></i>' }, ... ] },   // here (only) option.icon may be HTML
   *     { key:'since',  type:'date',   label:'Registered' },                           // read-only => status bar when the row is hovered or selected
   *     { key:'used',   type:'number', label:'Used by' } ]                             // types: bool select text date datetime number
   *   Field keys become lowercase HTML data-<key> attributes, so use lowercase snake_case (a-z, 0-9, _).
   *   A bool is the DB enum 'Yes' / 'No', in both directions; the checkbox is on only for 'Yes'.
   *   A declared field missing from a row, or a row value not declared here, is ignored (no error).
   *   Each row's values sit next to the id and name, and also become data-<key> attributes on the row for CSS.
   *   update body: { [idField]: 7, <only what changed> }   e.g. { catalog_id: 7, active: 'No' }
   *          e.g. { permission:'R/W', meta:{...}, rows: [ {catalog_id:7, label:'urgent'} ] }
   *
   * WRITES   POST url?action=...   Content-Type: application/json
   *   insert   body { [nameField]: 'new name', position: 6 }     (position only if sortable: 1-based, always last)
   *   update   body { [idField]: 7, [nameField]: 'new name' }
   *   delete   body { [idField]: 7 }
   *   reorder  body { order: [ { [idField]: 7, position: 1 }, { [idField]: 3, position: 2 }, ... ] }
   *            (ALL rows, position is 1-based)
   *   reply    { result: true }                      -> done  (insert: { result: true, id: 12, row: {...} })
   *            insert and update also send  row: { ... }  = the complete table row as stored (SELECT *), merged into that row
   *            { result: false, message: 'why' }     -> nothing done, message shown to the user
   *            (a bare `true` is also accepted as success, except on insert)
   *   After an accepted write NO list is sent back: the widget changes only that row.
   *   insert  : the reply MUST carry the new `id` (without it the widget reports a server error); the client places the row: last if sortable, else alphabetically.
   *   delete/reorder: `{result:true}` is enough; the widget applies the change it just sent.
   *   The server checks the USER's permission on every write. `mode` is only the page's UI intent.
   * ===================================================================== */

  /* ---------- tiny DOM helper (text only, never innerHTML => no XSS from data; the one HTML input is iconNodes()) ---------- */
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

  const META_DEFAULTS = { idField: '', nameField: '', itemLabel: 'item', itemLabelPlural: '', title: 'Catalog', maxLength: 32, sortable: true, fields: [], reservedNames: [] };
  const NAME_ORDER = new Intl.Collator(undefined, { sensitivity: 'base' });   // alphabetical, ignoring case and accents
  const ICON_TAGS = ['i', 'span', 'img', 'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'use'];
  const ICON_ATTRS = ['class', 'src', 'href', 'alt', 'width', 'height', 'viewbox', 'd', 'fill', 'fill-rule', 'clip-rule', 'stroke', 'stroke-width', 'stroke-linecap',
    'stroke-linejoin', 'opacity', 'transform', 'points', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry'];

  function isHttpUrl(url) {
    try { return /^https?:$/.test(new URL(url, location.href).protocol); } catch { return false; }
  }

  /** Icon HTML sent by the server -> safe nodes. Parsed in an inert document; anything not on the lists above (scripts, on* handlers...) is dropped. */
  function iconNodes(html) {
    const { body } = new DOMParser().parseFromString(String(html ?? ''), 'text/html');
    for (const node of body.querySelectorAll('*')) {
      if (!ICON_TAGS.includes(node.localName)) { node.remove(); continue; }
      const color = node.style ? node.style.color : '';                  // the only inline style kept
      for (const { name, value } of [...node.attributes]) {
        const isUnsafeUrl = (name === 'href' || name === 'src') && !isHttpUrl(value);
        if (!ICON_ATTRS.includes(name.toLowerCase()) || isUnsafeUrl) node.removeAttribute(name);
      }
      if (color) node.style.color = color;
    }
    return [...body.childNodes].map(node => document.importNode(node, true));
  }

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
     * @param {string}   options.api        base url, e.g. './api/catalog'
     * @param {string}   [options.mode]     'R/W' or 'R/O' = what this page needs (default 'R/O')
     * @param {boolean}  [options.reorder]  false hides the drag handle and ▲▼ (default true)
     * @param {number}   [options.timeoutMs] list request timeout (default 15000)
     * @param {function} [options.onChange] called after the server accepted a write
     * Schema (idField, nameField, labels) comes from the server in the list reply `meta`.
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
      this.resolvePick = null;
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
      this.hoverId = null;        // string id of the row under the mouse (previewed in the status bar, not selected)
      this.fields = [];           // normalized meta.fields
      this.reserved = new Set();  // folded meta.reservedNames for early client-side advice
      this.filterField = null;
      this.dragId = null;         // string id of the row being dragged
      this.build();
    }

    /** false = the catalog has no order of its own: always alphabetical. */
    get isSortable() { return this.meta.sortable !== false; }

    /** Reordering needs write access, a sortable catalog AND the page not turning it off. */
    get canReorder() { return this.canWrite && this.isSortable && this.o.reorder; }

    get active() { return !this.destroyed && this.dlg.open; }

    /* ================= pure deciders (no I/O) ================= */

    /** Server reply -> { code, reason }. An accepted insert must carry the new id. */
    static decideReply(reply, action) {
      const hasId = Boolean(reply) && reply.id !== undefined && reply.id !== null && reply.id !== '';
      if (reply === true || (reply && reply.result === true)) {
        return action !== 'insert' || hasId ? { code: 'OK', reason: '' }
            : { code: 'NO_ID', reason: 'The server accepted the new item but did not return its id. Refresh the list before retrying.' };
      }
      const reason = (reply && typeof reply.message === 'string' && reply.message) || 'The server refused this action.';
      return { code: 'DENIED', reason };
    }

    /** Client-side courtesy check; the server stays the authority. */
    decideName(name, exceptId = null) {
      if (!name) return { code: 'EMPTY', reason: `Please enter a ${this.meta.itemLabel} name.` };
      const folded = CatalogDialog.fold(name);
      if (this.reserved.has(folded)) return { code: 'RESERVED', reason: `“${name}” is a reserved name.` };
      const isDuplicate = this.items.some(it => String(it.id) !== exceptId && CatalogDialog.fold(it.name) === folded);
      if (isDuplicate) return { code: 'DUPLICATE', reason: `“${name}” already exists.` };
      return { code: 'OK', reason: '' };
    }

    /** Accent/case-insensitive text for searching. */
    static fold(text) { return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); }

    static boolValue(value) { return value === 'Yes'; }

    /** Valid fields only; `inRow` = editable bool/select (a control in the row), the rest are read-only info. */
    static normalizeFields(list) {
      return (Array.isArray(list) ? list : [])
          .filter(f => f && typeof f.key === 'string' && /^[a-z_][a-z0-9_]*$/.test(f.key) && FIELD_TYPES.includes(f.type) && (f.type !== 'select' || Array.isArray(f.options)))
          .map(f => ({ ...f, label: f.label || f.key, inRow: Boolean(f.editable) && (f.type === 'bool' || f.type === 'select') }));
    }

    /** Value -> display text (dates in the user's locale; plain YYYY-MM-DD is treated as a calendar date). */
    static formatValue(f, v) {
      if (v === null || v === undefined || v === '') return '';
      if (f.type === 'bool') return CatalogDialog.boolValue(v) ? 'Yes' : 'No';
      if (f.type === 'select') { const o = f.options.find(x => String(x.value) === String(v)); return o ? o.label : String(v); }
      if (f.type === 'number') {
        const text = String(v);
        if (/[eE]/.test(text)) return text;                                // scientific notation: display as string
        const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text);
        if (!match) return text;
        return match[1] + match[2].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (match[3] ? `.${match[3]}` : '');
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

    /** The catalog declares the bool field `active` and this item has it off (unchecked). Missing from the row = ignored. */
    isInactive(item) {
      return this.fields.some(f => f.key === 'active' && f.type === 'bool' && f.key in item.f) && !CatalogDialog.boolValue(item.f.active);
    }

    /** The special field `icon` (select = picker, text = shown as is) or null. When declared it is the only source of the icon. */
    iconField() { return this.fields.find(f => f.key === 'icon' && (f.type === 'select' || f.type === 'text')) || null; }

    static optionOf(f, value) { return f.options.find(o => String(o.value) === String(value ?? '')) || null; }

    /** What goes before the name: an array of nodes/strings, empty = no icon. */
    rowIcon(item) {
      const f = this.iconField();
      if (!f) {
        const icons = this.fields.filter(x => x.type === 'select' && x.inRow)
            .map(x => (x.options.find(o => String(o.value) === String(item.f[x.key])) || {}).icon).filter(Boolean);
        return icons.length ? [icons.join(' ')] : [];
      }
      if (f.type === 'text') return item.f.icon ? [String(item.f.icon)] : [];
      const option = CatalogDialog.optionOf(f, item.f.icon);
      return option && option.icon ? iconNodes(option.icon) : [];
    }

    isFiltered() { return this.filter.trim() !== '' || this.boolFilter !== ''; }

    /** Items matching the search text and the yes/no filter (all items when neither is set). A row without the filtered field is never hidden by it. */
    visibleItems() {
      const q = CatalogDialog.fold(this.filter.trim());
      const f = this.filterField;
      const want = this.boolFilter;
      if (!q && !(f && want)) return this.items;
      return this.items.filter(it =>
          (!q || CatalogDialog.fold(it.name).includes(q)) && (!f || !want || !(f.key in it.f) || CatalogDialog.boolValue(it.f[f.key]) === (want === 'yes')));
    }

    /** Not sortable => alphabetical. Sortable => the order is left as is. */
    sortItems() {
      if (!this.isSortable) this.items.sort((a, b) => NAME_ORDER.compare(a.name, b.name));
    }

    /** The complete row from a reply (since, defaults, the name as stored...) is merged into the item. */
    mergeRow(item, reply) {
      if (!reply || !reply.row || typeof reply.row !== 'object') return;
      const { [this.meta.idField]: id, [this.meta.nameField]: name, ...f } = reply.row;   // same split as load(); the id never changes
      if (typeof name === 'string' && name !== '') item.name = name;
      Object.assign(item.f, f);
    }

    /** Payload builders = the only place that knows the wire field names. */
    payload(action, data) {
      const { idField, nameField } = this.meta;
      switch (action) {
        case 'insert':  return { [nameField]: data.name, ...(this.isSortable ? { position: this.items.length + 1 } : {}) };   // new items go last
        case 'update':  return { [idField]: data.item.id, ...data.changes };   // only what changed
        case 'delete':  return { [idField]: data.item.id };
        case 'reorder': return { order: data.items.map((it, i) => ({ [idField]: it.id, position: i + 1 })) };
        default:        return null;
      }
    }

    /* ================= build DOM (once) ================= */

    build() {
      const { uid } = this;
      this.elTitle  = el('h2', { id: `${uid}-title`, textContent: this.meta.title });
      this.elBadge  = el('span', { className: 'cd-badge', textContent: 'View only', hidden: true });
      this.elRefresh = el('button', { type: 'button', className: 'cd-icon', 'aria-label': 'Refresh', title: 'Refresh', textContent: '↻', dataset: { act: 'refresh' }, disabled: true });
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
      this.dlg = el('dialog', { className: 'cd', 'aria-labelledby': `${uid}-title`, closedby: 'none' },
          el('div', { className: 'cd-head' }, this.elTitle, this.elBadge, this.elRefresh, this.elClose),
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

      // icon picker (third dialog): a native <select> cannot show HTML icons
      this.pickTitle = el('h2', { id: `${uid}-pt` });
      this.pickGrid  = el('div', { className: 'cd-pick-grid' });
      this.pickNone  = el('button', { type: 'button', textContent: 'No icon', dataset: { pick: '' } });
      this.pickDlg = el('dialog', { className: 'cd-msg cd-pick', 'aria-labelledby': `${uid}-pt` },
          el('div', { className: 'cd-pick-body' }, this.pickTitle, this.pickGrid,
              el('menu', {}, this.pickNone, el('button', { type: 'button', textContent: 'Cancel', dataset: { act: 'cancel' } }))));

      document.body.append(this.dlg, this.msgDlg, this.pickDlg);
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
      // Backdrop clicks do not close the dialog; only explicit Close / ✕ buttons do.
      this.on(this.dlg, 'click', e => {
        if (e.target === this.dlg) return;
        const rowEl = e.target.closest('li[data-id]');
        if (rowEl && !this.busy) this.select(rowEl.dataset.id);          // click selects: details go to the status bar
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        if (btn.dataset.act === 'close') return this.destroy();
        if (this.busy) return;
        if (btn.dataset.act === 'refresh') return this.refresh();
        const row = btn.closest('li');
        if (row) this.rowAction(btn.dataset.act, row.dataset.id);
      });

      this.on(this.elList, 'dblclick', e => {
        const name = e.target.closest('.cd-name');
        if (name && this.canWrite && !this.busy && this.editingId === null) this.rowAction('edit', name.closest('li').dataset.id);
      });
      this.on(this.elAdd, 'submit', e => { e.preventDefault(); this.add(); });
      this.on(this.elSearch, 'input', () => { if (!this.busy && this.editingId === null) this.setFilter(this.elSearch.value); });
      this.on(this.elFilter, 'change', () => { if (!this.busy && this.editingId === null) { this.boolFilter = this.elFilter.value; this.render(); } });
      this.on(this.elList, 'focusin', e => {                     // keyboard users select by focusing anything in the row
        const rowEl = e.target.closest('li[data-id]');
        if (rowEl) this.select(rowEl.dataset.id);
      });
      // pointermove, not pointerover: a list scrolled by the keyboard under a still mouse must not replace the selected row's details
      this.on(this.elList, 'pointermove', e => {
        const rowEl = e.pointerType === 'mouse' ? e.target.closest('li[data-id]') : null;
        if (rowEl) this.preview(rowEl.dataset.id);
      });
      this.on(this.elList, 'pointerleave', () => this.preview(null));
      this.on(this.elList, 'change', e => {                      // checkbox / dropdown in a row
        const control = e.target.closest('[data-field]');
        if (!control || this.busy || this.editingId !== null) return;
        this.setField(control.closest('li').dataset.id, control.dataset.field, control.type === 'checkbox' ? control.checked : control.value);
      });

      this.on(this.elList, 'keydown', e => {
        if (e.key === 'Enter' && e.target.matches('.cd-edit')) { e.preventDefault(); this.rowAction('save', e.target.closest('li').dataset.id); return; }
        const row = e.target instanceof Element ? e.target.closest('li[data-id]') : null;
        if (!row || this.busy || this.editingId !== null) return;
        if (e.key === 'Enter' && e.target === row && this.canWrite) {
          e.preventDefault();
          this.rowAction('edit', row.dataset.id);
          return;
        }
        if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && !e.ctrlKey && !e.metaKey) {
          if (!this.canReorder || this.isFiltered()) return;
          e.preventDefault();
          const focusBack = e.target === row ? ['row']
              : e.target.dataset.field ? [`[data-field="${e.target.dataset.field}"]`, 'row']
              : e.target.dataset.act ? [e.target.dataset.act, 'row'] : ['row'];
          this.rowAction(e.key === 'ArrowUp' ? 'up' : 'down', row.dataset.id, focusBack);
          return;
        }
        if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey && !e.ctrlKey && !e.metaKey) {
          if (e.target.matches('select, input, textarea')) return;
          const rows = [...this.elList.querySelectorAll('li[data-id]')];
          const next = rows[rows.indexOf(row) + (e.key === 'ArrowUp' ? -1 : 1)];
          if (next) { e.preventDefault(); next.focus(); }
        }
      });

      this.on(this.pickDlg, 'click', e => {
        const btn = e.target.closest('[data-pick]');
        if (btn) { this.resolvePick?.(btn.dataset.pick); this.pickDlg.close(); }
        else if (e.target === this.pickDlg || e.target.closest('[data-act="cancel"]')) this.pickDlg.close();   // outside = cancel
      });
      this.on(this.pickDlg, 'keydown', e => {                    // arrows move through the grid
        const from = e.target.closest('.cd-pick-grid [data-pick]');
        if (!from || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const all = [...this.pickGrid.children];
        const at = all.indexOf(from);
        const columns = all.filter(b => b.offsetTop === all[0].offsetTop).length;
        all[at + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key]]?.focus();
      });

      const onEscape = () => {
        if (this.busy) return;
        if (this.editingId !== null) {
          const item = this.items.find(it => String(it.id) === this.editingId);
          this.setEditing(null);
          if (item) { this.paintRow(item); this.focusRow(item.id, 'edit'); }
          return;
        }
        if (document.activeElement === this.elSearch && this.filter) this.setFilter('');
      };

      this.on(this.dlg, 'keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); onEscape(); return; }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f' && !this.elSearchBar.hidden) {
          e.preventDefault();
          if (!this.elSearchBar.inert) { this.elSearch.focus(); this.elSearch.select(); }
        }
      });

      // Esc never closes the dialog (only ✕ / Close buttons do); while editing it cancels, in search it clears.
      this.on(this.dlg, 'cancel', e => {
        e.preventDefault();
        onEscape();
      });

      // drag & drop reorder (handle only, so item names remain selectable/copyable)
      this.on(this.elList, 'dragstart', e => {
        const handle = e.target instanceof Element ? e.target.closest('.cd-handle') : null;
        if (!handle) return;
        const row = handle.closest('li[data-id]');
        if (!row || !this.canReorder || this.busy || this.editingId !== null || this.isFiltered()) return e.preventDefault();
        this.dragId = row.dataset.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', this.dragId);              // Firefox needs data
        if (e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(row, 16, Math.round(row.offsetHeight / 2));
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
      if (this.pickDlg.open) this.pickDlg.close();
      if (this.resolvePick) this.resolvePick(null);
      if (this.resolveMessage) { this.resolveMessage(false); this.resolveMessage = null; }
      this.listeners.abort();
      for (const dlg of this.modalLocks) this.unlockModal(dlg);
      this.dlg.remove();
      this.msgDlg.remove();
      this.pickDlg.remove();
    }

    async open() {
      if (this.started || this.destroyed) return;
      this.started = true;
      this.loaded = false;
      this.setEditing(null);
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

    /** Cancel any active edit and reload the catalog from the server. */
    async refresh() {
      if (this.busy || !this.active) return;
      const wasEditing = this.editingId !== null;
      this.setEditing(null);
      if (wasEditing) this.render();                                     // leave edit UI immediately, even before reload settles
      this.setBusy(true);
      let error = null;
      try {
        await this.load();
      } catch (err) {
        console.error('CatalogDialog: failed to refresh the list', err);
        error = err;
      } finally {
        if (this.active) this.setBusy(false);
      }
      if (!this.active) return;
      if (error) {
        const message = error.name === 'TimeoutError' ? 'request timed out' : error.message;
        await this.notify(`The ${this.meta.itemLabelPlural || `${this.meta.itemLabel}s`} list could not be refreshed (${message}).`, 'Connection error');
        if (this.active) this.elRefresh.focus();
        return;
      }
      this.filter = '';
      this.elSearch.value = '';
      if (this.selectedId !== null && !this.items.some(it => String(it.id) === this.selectedId)) this.selectedId = null;
      this.render();
      this.elRefresh.focus();
    }

    /* ================= server I/O ================= */

    async request(action, body) {
      const url = new URL(this.o.api, location.href);
      url.searchParams.set('action', action);
      const res = await fetch(url.href, {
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
      const hasMeta = meta && ['idField', 'nameField'].every(k => typeof meta[k] === 'string' && meta[k] !== '');
      const rows = hasMeta && reply.rows;
      if (!Array.isArray(rows)) throw new Error('unexpected reply');
      this.meta = { ...META_DEFAULTS, ...meta };                         // each reply fully replaces the schema (no stale fields)
      this.fields = CatalogDialog.normalizeFields(this.meta.fields);
      this.reserved = new Set((Array.isArray(this.meta.reservedNames) ? this.meta.reservedNames : [])
          .filter(n => typeof n === 'string' && n.trim() !== '').map(n => CatalogDialog.fold(n.trim())));
      const { idField, nameField } = this.meta;
      this.items = rows.map(r => {
        const { [idField]: id, [nameField]: name, ...f } = r;            // extra fields ride in item.f
        return { id, name: String(name), f };
      });
      this.sortItems();
      this.canWrite = reply.permission === 'R/W';                       // anything else => read only
      if (!this.filterFieldOf()) this.boolFilter = '';
      else if (!this.loaded) this.boolFilter = this.canWrite ? '' : 'yes';   // first load: viewers see active items first, editors see all; later loads keep the user's choice
      this.applyMeta();
      this.loaded = true;
      this.syncLocks();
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
        const verdict = CatalogDialog.decideReply(res, action);
        if (verdict.code === 'OK') reply = res === true ? {} : res;
        else problem = { title: verdict.code === 'NO_ID' ? 'Server error' : 'Not allowed', text: verdict.reason };
        if (verdict.code === 'NO_ID') console.error('CatalogDialog: the insert reply has no id', res);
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

    syncLocks() {
      const editing = this.editingId !== null;
      this.elBody.inert = this.busy;                                     // blocks clicks and focus while a request runs
      this.elSearchBar.inert = this.busy || editing;
      this.elAdd.inert = editing;
      this.elRefresh.disabled = this.busy || !this.loaded;
      this.elList.querySelectorAll('li[data-id]').forEach(r => { r.inert = editing && r.dataset.id !== this.editingId; });
    }

    setBusy(isBusy) {
      this.busy = isBusy;
      this.elBody.setAttribute('aria-busy', String(isBusy));
      this.syncLocks();
    }

    setEditing(id) {
      this.editingId = id;
      this.syncLocks();
    }

    /* ================= actions ================= */

    async add() {
      if (!this.canWrite || this.busy || this.editingId !== null) return;
      const name = this.elInput.value.trim();
      const verdict = this.decideName(name);
      if (verdict.code !== 'OK') { await this.notify(verdict.reason, 'Cannot add'); return this.elInput.focus(); }
      const done = await this.execute('insert', this.payload('insert', { name }), reply => {
        const item = { id: reply.id, name, f: {} };
        this.mergeRow(item, reply);                                      // server defaults: active, since...
        this.items.push(item);                                           // last, the position sent
        this.sortItems();                                                // or alphabetical
        if (this.visibleItems().includes(item)) this.paintRow(item);
        else this.clearFilters();                                        // hidden by the filters => show everything
        this.focusRow(item.id);
      });
      if (!this.active) return;
      if (done) this.elInput.value = '';
      this.elInput.focus();
    }

    async rowAction(act, id, focusBack = null) {
      if (!this.canWrite) return;
      if (this.editingId !== null && (id !== this.editingId || (act !== 'save' && act !== 'cancel'))) return;
      const idx = this.items.findIndex(it => String(it.id) === id);
      if (idx < 0) return;
      const item = this.items[idx];

      if (act === 'edit') {
        this.setEditing(id);
        this.paintRow(item);
        return this.focusEdit();
      }
      if (act === 'icon') {
        const picked = await this.pickIcon(item);
        if (picked === null || !this.active || picked === String(item.f.icon ?? '')) return;
        return this.setField(id, 'icon', picked);
      }
      if (act === 'cancel') { this.setEditing(null); this.paintRow(item); return this.focusRow(id, 'edit'); }

      if (act === 'save') {
        const name = this.elList.querySelector('.cd-edit').value.trim();
        if (name === item.name) { this.setEditing(null); this.paintRow(item); return this.focusRow(id, 'edit'); }
        const verdict = this.decideName(name, id);
        if (verdict.code !== 'OK') { await this.notify(verdict.reason, 'Cannot save'); return this.focusEdit(); }
        const shownAt = this.visibleItems().indexOf(item);
        const saved = await this.execute('update', this.payload('update', { item, changes: { [this.meta.nameField]: name } }), reply => {
          item.name = name;
          this.mergeRow(item, reply);
          this.sortItems();
          this.setEditing(null);
          this.paintRow(item);
        });
        if (!this.active) return;
        if (saved) { if (!this.focusRow(id, 'edit')) this.focusNear(shownAt, 'edit'); }
        else this.focusEdit();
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
        if (next && await this.commitMove(id, next) && this.active) {
          if (focusBack) this.focusRow(id, ...focusBack);
          else this.focusRow(id, act, act === 'up' ? 'down' : 'up', 'edit');
        }
      }
    }

    /** A checkbox / dropdown in a row changed: send only that field. */
    async setField(id, key, raw) {
      if (this.editingId !== null) return;
      const item = this.items.find(it => String(it.id) === id);
      const field = this.fields.find(f => f.key === key);
      if (!item || !field) return;
      let value = field.type === 'bool' ? (raw ? 'Yes' : 'No') : (field.options.find(o => String(o.value) === raw) || {}).value;
      if (value === undefined && key === 'icon' && raw === '') value = '';   // "No icon" needs no option
      if (value === undefined) return this.paintRow(item);
      const shownAt = this.visibleItems().indexOf(item);
      const done = await this.execute('update', this.payload('update', { item, changes: { [key]: value } }), reply => {
        item.f[key] = value;
        this.mergeRow(item, reply);
        this.sortItems();
        this.paintRow(item);
      });
      if (!this.active) return;
      if (!done) this.paintRow(item);                                    // refused: put the control back as it was
      if (!this.focusRow(id, `[data-field="${key}"]`)) this.focusNear(shownAt, `[data-field="${key}"]`);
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
    /** Ask for an icon. Resolves to the option's value, '' = no icon, null = cancelled. */
    pickIcon(item) {
      const f = this.iconField();
      const opener = this.elList.querySelector(`li[data-id="${CSS.escape(String(item.id))}"] [data-act="icon"]`);
      const current = String(item.f.icon ?? '');
      this.pickTitle.textContent = `${f.label}: ${item.name}`;
      this.pickGrid.replaceChildren(...f.options.filter(o => String(o.value) !== '').map(o => {
        const text = String(o.label ?? o.value);
        const nodes = iconNodes(o.icon);
        return el('button', { type: 'button', className: 'cd-pick-icon', title: text, 'aria-label': text, 'aria-pressed': String(String(o.value) === current), dataset: { pick: String(o.value) } }, ...(nodes.length ? nodes : [text]));
      }));
      this.pickNone.setAttribute('aria-pressed', String(current === ''));
      return new Promise(resolve => {
        this.resolvePick = value => { this.resolvePick = null; resolve(value); };
        this.on(this.pickDlg, 'close', () => this.resolvePick?.(null), { once: true });
        this.showModal(this.pickDlg);
        if (opener) {                                                    // next to its button, inside the window
          const r = opener.getBoundingClientRect();
          const { offsetWidth: w, offsetHeight: h } = this.pickDlg;
          this.pickDlg.style.left = `${Math.max(Math.min(r.left, window.innerWidth - w - 8), 8)}px`;
          this.pickDlg.style.top = `${Math.max(r.bottom + 4 + h <= window.innerHeight ? r.bottom + 4 : r.top - h - 4, 8)}px`;
        }
        (this.pickDlg.querySelector('[aria-pressed="true"]') || this.pickNone).focus();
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

    /** Show a row's details while the mouse is over it; null goes back to the selected row. Silent for screen readers. */
    preview(id) {
      if (this.hoverId === id) return;
      this.hoverId = id;
      this.elDetails.setAttribute('aria-live', 'off');
      this.syncDetails();
    }

    select(id) {
      this.preview(null);                                                // the latest action wins over a resting mouse
      if (this.selectedId === id) return;
      this.elDetails.setAttribute('aria-live', 'polite');
      this.elList.querySelector('.cd-selected')?.classList.remove('cd-selected');
      this.selectedId = id;
      this.elList.querySelector(`li[data-id="${CSS.escape(id)}"]`)?.classList.add('cd-selected');
      this.syncRowTabIndex();
      this.syncDetails();
    }

    /** Keep one list row in the Tab order (selected, or first visible) so both R/O and R/W rows are keyboard-reachable. */
    syncRowTabIndex() {
      const rows = [...this.elList.querySelectorAll('li[data-id]')];
      if (!rows.length) return;
      const active = rows.find(r => r.dataset.id === this.selectedId) || rows[0];
      for (const r of rows) r.tabIndex = r === active && r.dataset.id !== this.editingId ? 0 : -1;
    }

    /** Status-bar fields: all read-only meta.fields.
     *  Viewers have no dropdowns in the row, so their selects go here too (not `css` nor `icon`: the row already shows them). */
    detailFields() {
      const iconField = this.iconField();
      return this.fields.filter(f => f !== iconField && (!f.inRow || (!this.canWrite && f.type === 'select' && f.key !== 'css')));
    }

    /** Read-only fields of the hovered row, else of the selected one, go to the status bar (only if the catalog has any). */
    syncDetails() {
      const info = this.detailFields();
      this.elDetails.hidden = !this.loaded || info.length === 0;
      if (this.elDetails.hidden) return;
      const item = this.items.find(it => String(it.id) === this.hoverId) || this.items.find(it => String(it.id) === this.selectedId);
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
      this.hoverId = null;                                               // the rows under the mouse are replaced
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
        const handle = row.querySelector('.cd-handle');
        if (up) up.disabled = isFiltered || i === 0;                     // partial list => positions ambiguous
        if (down) down.disabled = isFiltered || i === items.length - 1;
        if (handle) handle.draggable = !isFiltered;
        row.inert = this.editingId !== null && row.dataset.id !== this.editingId;
      });
      this.syncRowTabIndex();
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
      const row = el('li', { className: `cd-row${id === this.selectedId ? ' cd-selected' : ''}${this.isInactive(item) ? ' cd-inactive' : ''}`, dataset: { id } });
      for (const f of this.fields) {                                     // data-<key> hooks, e.g. li[data-active="No"], li[data-css="red"]
        const v = item.f[f.key];
        if (v !== undefined && v !== null) row.dataset[f.key] = String(v);
      }
      const btn = (act, text, label, extra = '', props = {}) =>
          el('button', { type: 'button', className: `cd-icon ${extra}`.trim(), textContent: text, 'aria-label': `${label} ${item.name}`, title: label, dataset: { act }, ...props });

      if (isEditing) {
        row.append(
            el('input', { type: 'text', className: 'cd-edit', value: item.name, maxLength: this.meta.maxLength, autocomplete: 'off', 'aria-label': `Rename ${item.name}` }),
            el('span', { className: 'cd-actions' },
                el('button', { type: 'button', className: 'cd-primary', textContent: 'Save', dataset: { act: 'save' } }),
                el('button', { type: 'button', textContent: 'Cancel', dataset: { act: 'cancel' } }))
        );
        return row;
      }

      const icon = this.rowIcon(item);
      const entryEl = el('span', { className: 'cd-entry', dataset: { cdEntry: id } });   // icon + name, e.g. [data-cd-entry="7"]
      if (icon.length) entryEl.append(el('span', { className: 'cd-fieldicon', 'aria-hidden': 'true' }, ...icon));
      const nameEl = el('span', { className: 'cd-name', textContent: item.name });
      const cssField = this.fields.find(f => f.key === 'css');
      if (cssField && item.f.css) {
        const classes = String(item.f.css).trim().split(/\s+/)
            .filter(c => /^[A-Za-z_-][A-Za-z0-9_-]*$/.test(c) && c !== 'cd' && !c.startsWith('cd-'));
        if (classes.length) nameEl.classList.add(...classes);
      }
      entryEl.append(nameEl);
      row.append(entryEl);
      const controls = this.fields.filter(f => f.inRow && f.key in item.f).map(f => canWrite ? this.renderControl(item, f) : this.renderLabel(item, f)).filter(Boolean);
      if (controls.length) row.append(el('span', { className: 'cd-fields' }, ...controls));
      if (canWrite) {
        const moves = this.canReorder ? [btn('up', '▲', 'Move up', '', { tabIndex: -1 }), btn('down', '▼', 'Move down', '', { tabIndex: -1 })] : [];
        if (this.canReorder) row.prepend(el('span', { className: 'cd-handle', 'aria-hidden': 'true', textContent: '⠿', draggable: !this.isFiltered() }));
        row.append(el('span', { className: 'cd-actions' }, ...moves, btn('edit', '✎', 'Edit'), btn('delete', '🗑', 'Delete', 'cd-danger')));
      }
      return row;
    }

    /** View only: a bool is a label, shown only when it says something (`active`: only when inactive). Selects show nothing in the row. */
    renderLabel(item, f) {
      if (f.type !== 'bool') return null;
      const isOn = CatalogDialog.boolValue(item.f[f.key]);
      const text = f.key === 'active' ? (isOn ? '' : 'Inactive') : (isOn ? f.label : '');
      return text ? el('span', { className: 'cd-badge', textContent: text }) : null;
    }

    /** Checkbox or dropdown for an editable field (editors only). */
    renderControl(item, f) {
      const common = { title: f.label, 'aria-label': `${f.label}: ${item.name}`, dataset: { field: f.key } };
      const value = item.f[f.key];
      if (f.type === 'bool') return el('input', { ...common, type: 'checkbox', className: 'cd-check', checked: CatalogDialog.boolValue(value) });
      if (f === this.iconField()) {
        const option = CatalogDialog.optionOf(f, value);
        const text = `${f.label}: ${value && option ? option.label ?? option.value : 'none'}`;
        const icon = this.rowIcon(item);
        return el('button', { type: 'button', className: 'cd-iconbtn', title: text, 'aria-label': `${text}, ${item.name}`, 'aria-haspopup': 'dialog', dataset: { field: f.key, act: 'icon' } },
            el('span', { className: 'cd-iconbtn-icon' }, ...(icon.length ? icon : ['—'])), ' ▾');
      }
      const known = f.options.some(o => String(o.value) === String(value));
      return el('select', { ...common, className: 'cd-select' },
          ...(known ? [] : [el('option', { value: '', textContent: '—', disabled: true, selected: true })]),
          ...f.options.map(o => el('option', { value: String(o.value), selected: String(o.value) === String(value), textContent: `${o.icon ? `${o.icon} ` : ''}${o.label}` })));
    }

    /** The repainted row has new buttons: put focus back where the user was and keep the row in view. */
    focusRow(id, ...acts) {
      const row = this.elList.querySelector(`li[data-id="${CSS.escape(String(id))}"]`);
      if (!row) return false;
      const target = acts.map(a => a === 'row' ? row : row.querySelector(`${a.startsWith('[') ? a : `[data-act="${a}"]`}:not(:disabled)`)).find(Boolean);
      if (target) target.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'nearest' });
      return true;
    }

    /** Fallback when a write hides the row under an active filter: focus its neighbor, or the filter control. */
    focusNear(shownAt, ...acts) {
      const shown = this.visibleItems();
      const near = shown[Math.min(Math.max(shownAt, 0), shown.length - 1)];
      if (near) return this.focusRow(near.id, ...acts, 'edit', 'save');
      if (this.filter.trim()) return this.elSearch.focus();
      if (this.boolFilter && !this.elFilter.hidden) return this.elFilter.focus();
      if (!this.elAdd.hidden) this.elInput.focus();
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
    e.preventDefault();                                                  // inside a host <form> a button without type would submit it
    const reorder = !['false', 'no', 'off', '0'].includes(String(btn.dataset.reorder).toLowerCase());   // absent => on
    const dialog = new CatalogDialog({ api: btn.dataset.catalog, mode: btn.dataset.mode, reorder });
    dialog.open();
  });

  window.CatalogDialog = CatalogDialog;
})();
