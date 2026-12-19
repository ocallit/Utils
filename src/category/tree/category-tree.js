/* Standalone category tree. Every category, including a leaf, can be opened. */
(function () {
  'use strict';

  function element(tag, props = {}, ...children) {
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

  class CategoryTree {
    static count = 0;

    /** container is an element; api returns { category: [...] }. */
    constructor({ container, api, title = 'Categories' }) {
      if (!(container instanceof Element) || !api) throw new TypeError('A container element and API URL are required.');
      this.container = container;
      this.api = api;
      this.uid = `category-tree-${++CategoryTree.count}`;
      this.nextNode = 0;
      this.controller = new AbortController();
      this.pending = null;
      this.destroyed = false;
      this.container.classList.add('category-tree');
      this.actions = element('span', { className: 'ct-extra-actions' });
      this.level = element('select', { className: 'ct-level', 'aria-label': 'Expand to level', disabled: true });
      this.collapseButton = element('button', { type: 'button', className: 'ct-action', textContent: 'Collapse all', disabled: true });
      this.expandButton = element('button', { type: 'button', className: 'ct-action', textContent: 'Expand all', disabled: true });
      this.toolbar = element('div', { className: 'ct-toolbar' }, element('h2', { className: 'ct-title', textContent: String(title) }),
        element('div', { className: 'ct-actions' }, this.collapseButton, this.expandButton, this.level, this.actions));
      this.treeBody = element('div', { className: 'ct-tree' });
      this.container.replaceChildren(this.toolbar, this.treeBody);
      this.collapseButton.addEventListener('click', () => this.collapseAll(), { signal: this.controller.signal });
      this.expandButton.addEventListener('click', () => this.expandAll(), { signal: this.controller.signal });
      this.level.addEventListener('change', () => {
        const level = Number(this.level.value);
        if (level) this.expandToLevel(level);
        this.level.value = '';
      }, { signal: this.controller.signal });
      this.container.addEventListener('click', event => {
        const button = event.target.closest('button[data-category-toggle]');
        if (!button || !this.container.contains(button)) return;
        const entry = this.nodes.get(button.dataset.categoryToggle);
        if (entry) this.toggle(entry);
      }, { signal: this.controller.signal });
      this.nodes = new Map();
    }

    /** Reject missing parents, duplicate IDs, and cycles rather than silently losing branches. */
    static validate(rows) {
      const byId = new Map();
      for (const row of rows) {
        if (!row || typeof row.category_id !== 'string' || !row.category_id || byId.has(row.category_id) ||
            !(row.parent_id === null || typeof row.parent_id === 'string') || typeof row.category !== 'string' ||
            !['Yes', 'No'].includes(row.active) || typeof row.icon !== 'string' || typeof row.class !== 'string' ||
            !validSortOrder(row.sort_order)) throw new Error('Invalid category data.');
        byId.set(row.category_id, row);
      }
      for (const row of rows) {
        const visited = new Set([row.category_id]);
        let parent = row.parent_id;
        while (parent !== null) {
          if (visited.has(parent) || !byId.has(parent)) throw new Error('Invalid category hierarchy.');
          visited.add(parent); parent = byId.get(parent).parent_id;
        }
      }
    }

    /** Loads once per call; a newer load or destroy cancels the previous request. */
    async load() {
      if (this.destroyed) throw new Error('CategoryTree was destroyed.');
      this.pending?.abort();
      const request = new AbortController();
      this.pending = request;
      this.container.setAttribute('aria-busy', 'true');
      try {
        const response = await fetch(this.api, { headers: { Accept: 'application/json' }, credentials: 'same-origin', signal: request.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (request.signal.aborted || this.destroyed) return;
        if (!data || !Array.isArray(data.category)) throw new Error('Invalid category reply.');
        CategoryTree.validate(data.category);
        this.render(data.category);
      } finally {
        if (this.pending === request) { this.pending = null; this.container.removeAttribute('aria-busy'); }
      }
    }

    render(rows) {
      const children = new Map();
      for (const row of rows) {
        if (!children.has(row.parent_id)) children.set(row.parent_id, []);
        children.get(row.parent_id).push(row);
      }
      for (const group of children.values()) group.sort(compareCategories);
      this.nodes.clear();
      let deepest = 0;
      const list = (parent, depth) => {
        const ul = element('ul', { className: 'ct-list' });
        for (const row of children.get(parent) || []) {
          deepest = Math.max(deepest, depth);
          const id = `${this.uid}-node-${++this.nextNode}`;
          const icon = element('span', { className: 'ct-icon', textContent: row.icon, 'aria-hidden': 'true' });
          for (const token of row.class.split(/\s+/)) if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(token)) icon.classList.add(token);
          const button = element('button', { type: 'button', className: 'ct-toggle', dataset: { categoryToggle: row.category_id }, 'aria-expanded': 'false', 'aria-controls': id },
            element('span', { className: 'ct-chevron', textContent: '▸', 'aria-hidden': 'true' }), icon,
            element('span', { className: 'ct-name', textContent: row.category }));
          const content = element('div', { className: 'ct-content' });
          const body = element('div', { className: 'ct-branch', id, hidden: true }, content, list(row.category_id, depth + 1));
          const li = element('li', { className: 'ct-item', dataset: { categoryid: row.category_id, active: row.active } }, button, body);
          this.nodes.set(row.category_id, { row, li, button, body, content, depth });
          ul.append(li);
        }
        return ul;
      };
      this.treeBody.replaceChildren(list(null, 1));
      this.deepest = deepest;
      this.level.replaceChildren(element('option', { value: '', textContent: 'Expand to level' }),
        ...Array.from({ length: deepest }, (_, index) => element('option', { value: String(index + 1), textContent: `Level ${index + 1}` })));
      this.level.disabled = deepest === 0;
      this.collapseButton.disabled = this.expandButton.disabled = deepest === 0;
    }

    toggle(entry, expanded = entry.body.hidden) {
      if (this.destroyed || this.nodes.get(entry.row.category_id) !== entry || entry.body.hidden === !expanded) return;
      entry.body.hidden = !expanded;
      entry.button.setAttribute('aria-expanded', String(expanded));
      entry.button.querySelector('.ct-chevron').textContent = expanded ? '▾' : '▸';
      const detail = { categoryId: entry.row.category_id, category: entry.row, expanded, content: entry.content, element: entry.li };
      entry.li.dispatchEvent(new CustomEvent(expanded ? 'categoryexpand' : 'categorycollapse', { bubbles: true, detail }));
    }

    /** Bulk changes send the same event as a click for every category whose state changes. */
    setLevel(level) {
      const entries = [...this.nodes.values()];
      // Collapse children before their parents, then expand parents before children.
      for (const entry of entries.filter(x => x.depth > level).sort((a, b) => b.depth - a.depth)) this.toggle(entry, false);
      for (const entry of entries.filter(x => x.depth <= level).sort((a, b) => a.depth - b.depth)) this.toggle(entry, true);
    }
    collapseAll() { this.setLevel(0); }
    expandAll() { this.setLevel(Infinity); }
    expandToLevel(level) {
      if (!Number.isInteger(level) || level < 1 || level > this.deepest) throw new RangeError('Invalid category level.');
      this.setLevel(level);
    }

    /** Remove event handlers and DOM; outstanding content requests belong to the caller. */
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.pending?.abort();
      this.controller.abort();
      this.nodes.clear();
      this.container.removeAttribute('aria-busy');
      this.container.classList.remove('category-tree');
      this.container.replaceChildren();
    }
  }

  window.CategoryTree = CategoryTree;
})();
