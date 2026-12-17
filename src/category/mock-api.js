'use strict';
/* In-memory demo server. It intercepts every fetch and never accesses the network. */
(function installMockApi() {
  const rows = [
    { category_id: 'hardware', parent_id: null, category: 'Hardware', since: '2026-01-10' },
    { category_id: 'computers', parent_id: 'hardware', category: 'Computers', since: '2026-01-11' },
    { category_id: 'laptops', parent_id: 'computers', category: 'Laptops', since: '2026-01-12' },
    { category_id: 'accessories', parent_id: 'hardware', category: 'Accessories', since: '2026-01-13' },
    { category_id: 'software', parent_id: null, category: 'Software', since: '2026-02-01' },
    { category_id: 'software-accessories', parent_id: 'software', category: 'Accessories', since: '2026-02-02' },
    { category_id: 'services', parent_id: null, category: 'Services', since: '2026-03-01' }
  ];
  const icons = { hardware: '🖥️', computers: '💻', laptops: '💼', accessories: '🔌', software: '📦', 'software-accessories': '🧩', services: '🛠️' };
  rows.forEach(row => Object.assign(row, { active: row.category_id === 'services' ? 'No' : 'Yes', icon: icons[row.category_id] || '', class: '', used: row.category_id === 'hardware' ? 12 : 0 }));
  let nextId = 1;
  const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ +$/, '');
  const yes = extra => ({ result: true, ...extra });
  const no = message => ({ result: false, message });
  const find = id => rows.find(row => row.category_id === id);
  const duplicate = (name, parent, except) => rows.some(row => row.category_id !== except && row.parent_id === parent && fold(row.category) === fold(name));
  function handle(action, body, canWrite) {
    if (action === 'list') return { permission: body.mode === 'R/W' && canWrite ? 'R/W' : 'R/O', meta: { fields: [ { key: 'since', type: 'date', label: 'Registered' }, { key: 'used', type: 'number', label: 'Used by' } ] }, category: rows.map(row => ({ ...row })) };
    if (!canWrite) return no('You do not have permission to modify categories.');
    if (action === 'insert' || action === 'update') {
      const row = action === 'update' ? find(body.category_id) : null;
      if (action === 'update' && !row) return no('This category no longer exists. Reopen the dialog.');
      if (typeof body.category !== 'string' || !body.category.trim() || Array.from(body.category.trim()).length > 32) return no('A category name of at most 32 characters is required.');
      const name = body.category.trim(), parent = body.parent_id;
      if (!['Yes', 'No'].includes(body.active) || typeof body.icon !== 'string' || Array.from(body.icon).length > 64 || typeof body.class !== 'string' || body.class.length > 128 || (body.class && !/^[A-Za-z_][A-Za-z0-9_-]*(?:\s+[A-Za-z_][A-Za-z0-9_-]*)*$/.test(body.class))) return no('Invalid active, icon or CSS class value.');
      if (!(parent === null || (typeof parent === 'string' && find(parent)))) return no('The parent category no longer exists. Reopen the dialog.');
      for (let current = parent; current !== null; current = find(current).parent_id) if (current === row?.category_id) return no('A category cannot be moved into itself or its descendants.');
      if (duplicate(name, parent, row?.category_id)) return no(`“${name}” already exists under this parent.`);
      if (row) { Object.assign(row, { category: name, parent_id: parent, active: body.active, icon: body.icon, class: body.class }); return yes(); }
      let id; do { id = `category-${nextId++}`; } while (find(id));
      const date = new Date();
      const since = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const added = { category_id: id, parent_id: parent, category: name, since, active: body.active, icon: body.icon, class: body.class, used: 0 };
      rows.push(added); return yes({ row: { ...added } });
    }
    if (action === 'delete') {
      const row = find(body.category_id);
      if (!row) return no('This category no longer exists. Reopen the dialog.');
      const children = rows.filter(x => x.parent_id === row.category_id);
      if (children.some(child => duplicate(child.category, null, row.category_id))) return no('A child would duplicate an existing root category. Rename or move it before deleting this category.');
      rows.splice(rows.indexOf(row), 1);
      children.forEach(child => { child.parent_id = null; });
      return yes();
    }
    return no('Unknown action.');
  }
  window.fetch = async function (input, init = {}) {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    await new Promise(resolve => setTimeout(resolve, 250));
    if (!url.pathname.endsWith('/api/category') && !url.pathname.endsWith('/api/restricted')) return new Response('Not found', { status: 404 });
    try {
      const body = init.body ? JSON.parse(init.body) : {};
      if (typeof body.category === 'string' && body.category.toLowerCase() === 'boom') return new Response('server error', { status: 500 });
      const reply = handle(url.searchParams.get('action'), body, !url.pathname.endsWith('/api/restricted'));
      return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch (err) { return new Response('Bad request', { status: 400 }); }
  };
})();
