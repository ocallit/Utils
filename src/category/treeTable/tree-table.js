/* Category TreeTable: server-defined columns, category totals and on-demand item rows. */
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

  class CategoryTreeTable {
    static count = 0;

    constructor({ container, categoriesUrl, itemsUrl, title }) {
      if (!(container instanceof Element) || !categoriesUrl || !itemsUrl) throw new TypeError('A container and both endpoint URLs are required.');
      this.container = container; this.categoriesUrl = categoriesUrl; this.itemsUrl = itemsUrl;
      this.titleOption = title;
      this.uid = `ctt-${++CategoryTreeTable.count}`; this.controller = new AbortController();
      this.listRequest = null; this.nodes = new Map(); this.children = new Map(); this.columns = [];
      this.deepest = 0; this.destroyed = false;
      this.build();
    }

    build() {
      this.container.classList.add('category-tree-table');
      this.title = el('h2', { className: 'ctt-title', textContent: this.titleOption ?? 'Categories' });
      this.actions = el('span', { className: 'ctt-extra-actions' });
      this.collapseButton = el('button', { type: 'button', className: 'ctt-action', textContent: 'Collapse all', disabled: true });
      this.expandButton = el('button', { type: 'button', className: 'ctt-action', textContent: 'Expand all', disabled: true });
      this.level = el('select', { className: 'ctt-level', 'aria-label': 'Expand to level', disabled: true });
      this.toolbar = el('div', { className: 'ctt-toolbar' }, this.title,
        el('div', { className: 'ctt-actions' }, this.collapseButton, this.expandButton, this.level, this.actions));
      this.status = el('p', { className: 'ctt-status', role: 'status', textContent: 'Loading categories…' });
      this.caption = el('caption', { className: 'ctt-caption' });
      this.head = el('thead'); this.body = el('tbody');
      this.table = el('table', { className: 'ctt-table' }, this.caption, this.head, this.body);
      this.scroll = el('div', { className: 'ctt-scroll', tabindex: 0, role: 'region', 'aria-label': 'Category table' }, this.table);
      this.container.replaceChildren(this.toolbar, this.status, this.scroll);
      const signal = this.controller.signal;
      this.collapseButton.addEventListener('click', () => this.collapseAll(), { signal });
      this.expandButton.addEventListener('click', () => this.expandAll(), { signal });
      this.level.addEventListener('change', () => {
        const level = Number(this.level.value); if (level) this.expandToLevel(level); this.level.value = '';
      }, { signal });
      this.body.addEventListener('click', event => {
        const button = event.target.closest('button[data-action]');
        if (!button || !this.body.contains(button)) return;
        const node = this.nodes.get(button.dataset.categoryid); if (!node) return;
        if (button.dataset.action === 'toggle') this.changeNodes([[node, !node.expanded]]);
        if (button.dataset.action === 'retry' && node.expanded) this.fetchItems(node);
      }, { signal });
    }

    static validValues(values) {
      return values === undefined || (values !== null && typeof values === 'object' && !Array.isArray(values) &&
        Object.values(values).every(value => value === null || typeof value === 'string'));
    }

    static validateList(data) {
      if (!data || !Array.isArray(data.columns) || !Array.isArray(data.categories) ||
          (data.title !== undefined && typeof data.title !== 'string') ||
          (data.name_label !== undefined && typeof data.name_label !== 'string')) throw new Error('Invalid table response.');
      const keys = new Set();
      for (const col of data.columns) {
        if (!col || typeof col.key !== 'string' || !/^[A-Za-z_]\w*$/.test(col.key) || keys.has(col.key) ||
            typeof col.label !== 'string' || (col.align !== undefined && !['left', 'right', 'center'].includes(col.align))) throw new Error('Invalid column definition.');
        keys.add(col.key);
      }
      const byId = new Map();
      for (const row of data.categories) {
        if (!row || typeof row.category_id !== 'string' || !row.category_id || byId.has(row.category_id) ||
            !(row.parent_id === null || typeof row.parent_id === 'string') || typeof row.category !== 'string' ||
            !['Yes', 'No'].includes(row.active) || typeof row.icon !== 'string' || typeof row.class !== 'string' ||
            !validSortOrder(row.sort_order) || !this.validValues(row.values)) throw new Error('Invalid category record.');
        byId.set(row.category_id, row);
      }
      for (const row of data.categories) {
        const seen = new Set([row.category_id]); let parent = row.parent_id;
        while (parent !== null) {
          if (seen.has(parent) || !byId.has(parent)) throw new Error('Invalid category hierarchy.');
          seen.add(parent); parent = byId.get(parent).parent_id;
        }
      }
    }

    static validateItems(data, id) {
      if (!data || data.category_id !== id || !Array.isArray(data.items)) throw new Error('Invalid category items response.');
      const ids = new Set();
      for (const item of data.items) {
        if (!item || typeof item.item_id !== 'string' || !item.item_id || ids.has(item.item_id) || typeof item.label !== 'string' || !this.validValues(item.values)) throw new Error('Invalid item record.');
        ids.add(item.item_id);
      }
    }

    async load() {
      if (this.destroyed) throw new Error('CategoryTreeTable was destroyed.');
      this.listRequest?.abort();
      for (const node of this.nodes.values()) {
        node.request?.abort(); node.request = null;
        if (node.status === 'loading') node.status = 'idle';
      }
      this.render();
      const request = new AbortController(); this.listRequest = request;
      this.container.setAttribute('aria-busy', 'true'); this.status.textContent = 'Loading categories…';
      try {
        const response = await fetch(this.categoriesUrl, { credentials: 'same-origin', headers: { Accept: 'application/json' }, signal: request.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (request.signal.aborted || this.destroyed) return;
        CategoryTreeTable.validateList(data); this.install(data);
      } catch (error) {
        if (error.name !== 'AbortError' && !this.destroyed && this.listRequest === request) this.status.textContent = `Categories could not be loaded (${error.message}).`;
        throw error;
      } finally {
        if (this.listRequest === request) { this.listRequest = null; this.container.removeAttribute('aria-busy'); }
      }
    }

    install(data) {
      this.columns = data.columns; this.nodes = new Map(); this.children = new Map(); this.deepest = 0;
      this.title.textContent = this.titleOption ?? data.title ?? 'Categories'; this.caption.textContent = this.title.textContent;
      for (const row of data.categories) {
        const node = { row, depth: 0, expanded: false, status: 'idle', items: [], request: null };
        this.nodes.set(row.category_id, node);
        if (!this.children.has(row.parent_id)) this.children.set(row.parent_id, []);
        this.children.get(row.parent_id).push(node);
      }
      for (const group of this.children.values()) group.sort((a, b) => compareCategories(a.row, b.row));
      const setDepth = (parent, depth) => {
        for (const node of this.children.get(parent) || []) { node.depth = depth; this.deepest = Math.max(this.deepest, depth); setDepth(node.row.category_id, depth + 1); }
      };
      setDepth(null, 1);
      this.level.replaceChildren(el('option', { value: '', textContent: 'Expand to level' }),
        ...Array.from({ length: this.deepest }, (_, i) => el('option', { value: String(i + 1), textContent: `Level ${i + 1}` })));
      this.level.disabled = this.collapseButton.disabled = this.expandButton.disabled = this.deepest === 0;
      const headers = [el('th', { scope: 'col', textContent: data.name_label ?? 'Category / item' }),
        ...this.columns.map(col => el('th', { scope: 'col', className: `ctt-align-${col.align || 'left'}`, textContent: col.label }))];
      this.head.replaceChildren(el('tr', {}, ...headers));
      this.status.textContent = this.nodes.size ? '' : 'No categories.'; this.render();
    }

    async fetchItems(node) {
      if (this.destroyed || !node.expanded || node.request) return;
      const request = new AbortController(); node.request = request; node.status = 'loading'; this.render();
      try {
        const url = new URL(this.itemsUrl, document.baseURI); url.searchParams.set('category_id', node.row.category_id);
        const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' }, signal: request.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (request.signal.aborted || this.destroyed || node.request !== request) return;
        CategoryTreeTable.validateItems(data, node.row.category_id); node.items = data.items; node.status = 'loaded';
      } catch (error) {
        if (request.signal.aborted || this.destroyed || node.request !== request) return;
        console.error('CategoryTreeTable: failed to load category items', error);
        node.status = 'error';
        this.container.dispatchEvent(new CustomEvent('categoryerror', { bubbles: true, detail: { categoryId: node.row.category_id, category: node.row, error } }));
      } finally {
        if (node.request === request) { node.request = null; if (!this.destroyed) this.render(); }
      }
    }

    changeNodes(changes) {
      if (this.destroyed || this.listRequest) return;
      const changed = changes.filter(([node, expanded]) => this.nodes.get(node.row.category_id) === node && node.expanded !== expanded);
      for (const [node, expanded] of changed) {
        node.expanded = expanded;
        if (!expanded && node.request) { node.request.abort(); node.request = null; node.status = 'idle'; }
      }
      this.render();
      for (const [node, expanded] of changed) {
        if (this.destroyed || this.nodes.get(node.row.category_id) !== node || node.expanded !== expanded) continue;
        this.container.dispatchEvent(new CustomEvent(expanded ? 'categoryexpand' : 'categorycollapse', {
          bubbles: true, detail: { categoryId: node.row.category_id, category: node.row, expanded }
        }));
        if (expanded && node.expanded && ['idle', 'error'].includes(node.status)) this.fetchItems(node);
      }
    }

    setLevel(level) {
      const nodes = [...this.nodes.values()];
      const close = nodes.filter(node => node.depth > level).sort((a, b) => b.depth - a.depth).map(node => [node, false]);
      const open = nodes.filter(node => node.depth <= level).sort((a, b) => a.depth - b.depth).map(node => [node, true]);
      this.changeNodes([...close, ...open]);
    }
    collapseAll() { this.setLevel(0); }
    expandAll() { this.setLevel(Infinity); }
    expandToLevel(level) {
      if (!Number.isInteger(level) || level < 1 || level > this.deepest) throw new RangeError('Invalid category level.');
      this.setLevel(level);
    }
    refreshCategory(id) {
      const node = this.nodes.get(id); if (!node) throw new Error('Unknown category.');
      node.request?.abort(); node.request = null; node.items = []; node.status = 'idle';
      if (node.expanded) this.fetchItems(node); else this.render();
    }

    cells(values = {}) {
      return this.columns.map(col => {
        const value = Object.hasOwn(values, col.key) ? values[col.key] : null;
        return el('td', { className: `ctt-align-${col.align || 'left'}`, textContent: value === null ? '—' : value });
      });
    }

    render() {
      const active = this.body.contains(document.activeElement) ? document.activeElement : null;
      const focus = active?.dataset.action ? { id: active.dataset.categoryid, action: active.dataset.action } : null;
      const fragment = document.createDocumentFragment();
      const append = parent => {
        for (const node of this.children.get(parent) || []) {
          const row = node.row, id = row.category_id;
          const icon = el('span', { className: 'ctt-icon', textContent: row.icon, 'aria-hidden': 'true' });
          for (const token of row.class.split(/\s+/)) if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(token)) icon.classList.add(token);
          const name = el('button', { type: 'button', className: 'ctt-toggle', dataset: { action: 'toggle', categoryid: id }, 'aria-expanded': String(node.expanded) },
            el('span', { className: 'ctt-chevron', textContent: node.expanded ? '▾' : '▸', 'aria-hidden': 'true' }), icon,
            el('span', { className: 'ctt-visually-hidden', textContent: `Level ${node.depth}: ` }), el('span', { textContent: row.category }));
          name.style.paddingLeft = `${.5 + (node.depth - 1) * 1.25}rem`;
          const tr = el('tr', { className: 'ctt-category', dataset: { categoryid: id, active: row.active } },
            el('th', { scope: 'row' }, name), ...this.cells(row.values));
          fragment.append(tr);
          if (!node.expanded) continue;
          if (node.status === 'loaded') {
            for (const item of node.items) {
              const itemName = el('span', { className: 'ctt-item-name', textContent: item.label });
              itemName.style.paddingLeft = `${.5 + node.depth * 1.25}rem`;
              fragment.append(el('tr', { className: 'ctt-item', dataset: { categoryid: id, itemid: item.item_id } },
                el('th', { scope: 'row' }, itemName), ...this.cells(item.values)));
            }
            if (!node.items.length) fragment.append(this.notice('No items in this category.'));
          } else if (node.status === 'loading') fragment.append(this.notice('Loading items…'));
          else if (node.status === 'error') {
            const retry = el('button', { type: 'button', className: 'ctt-action', textContent: 'Retry', dataset: { action: 'retry', categoryid: id } });
            fragment.append(this.notice('Items could not be loaded. ', retry));
          }
          append(id);
        }
      };
      append(null); this.body.replaceChildren(fragment);
      if (focus) {
        const match = [...this.body.querySelectorAll('button[data-action]')].find(button => button.dataset.categoryid === focus.id && button.dataset.action === focus.action);
        match?.focus();
      }
    }
    notice(message, ...children) {
      return el('tr', { className: 'ctt-notice' }, el('td', { colSpan: this.columns.length + 1 }, message, ...children));
    }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true; this.listRequest?.abort();
      for (const node of this.nodes.values()) node.request?.abort();
      this.controller.abort(); this.nodes.clear(); this.container.removeAttribute('aria-busy');
      this.container.classList.remove('category-tree-table'); this.container.replaceChildren();
    }
  }
  window.CategoryTreeTable = CategoryTreeTable;
})();
