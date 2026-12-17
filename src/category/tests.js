/* Browser regression checks for Category. */
(async () => {
  'use strict';
  const result = document.getElementById('results');
  let count = 0;
  function assert(value, message) { if (!value) throw new Error(message); count++; }
  function row(dialog, id) { return [...dialog.list.querySelectorAll('[data-id]')].find(x => x.dataset.id === id); }
  function change() { return new Promise(resolve => document.addEventListener('categorychange', resolve, { once: true })); }
  async function api(action, body, endpoint = 'category') {
    return (await fetch(`./api/${endpoint}?action=${action}`, { method: 'POST', body: JSON.stringify(body) })).json();
  }
  try {
    const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
    await dialog.open();
    assert(dialog.items.length === 7 && dialog.canWrite, 'loads writable tree');
    assert(!dialog.list.querySelector('[draggable="true"]') && !dialog.rootDrop, 'dragging controls removed');
    row(dialog, 'hardware').querySelector('.cat-name').click();
    assert(dialog.details.textContent.includes('Hardware') && !dialog.details.textContent.includes('Registered'), 'path has its own line');
    assert(!dialog.metadata.hidden && dialog.metadata.textContent.includes('Registered:') && dialog.metadata.textContent.includes('Used by: 12'), 'metadata comes from server fields');
    assert(row(dialog, 'computers').querySelector('[data-act="add"]'), 'child can add another level');
    assert(dialog.path(dialog.items.find(x => x.category_id === 'laptops')) === 'Hardware / Computers / Laptops', 'loads nested categories');
    assert(row(dialog, 'services').dataset.active === 'No', 'inactive category is displayed');
    let saved = change(); row(dialog, 'services').querySelector('.cat-check').click(); await saved;
    assert(dialog.items.find(x => x.category_id === 'services').active === 'Yes', 'active checkbox saves');
    row(dialog, 'laptops').querySelector('[data-act="edit"]').click();
    assert([...dialog.parentInput.options].some(option => option.value === ''), 'root is offered as a parent');
    dialog.parentInput.value = ''; saved = change(); dialog.okButton.click(); await saved;
    assert(dialog.items.find(x => x.category_id === 'laptops').parent_id === null, 'a nested category can move to root');
    row(dialog, 'laptops').querySelector('[data-act="edit"]').click();
    assert([...dialog.parentInput.options].some(option => option.value === 'computers'), 'nested category is offered as parent');
    dialog.parentInput.value = 'computers'; saved = change(); dialog.okButton.click(); await saved;
    assert(dialog.items.find(x => x.category_id === 'laptops').parent_id === 'computers', 'a category can move under a child');
    row(dialog, 'computers').querySelector('[data-act="edit"]').click();
    assert(![...dialog.parentInput.options].some(option => option.value === 'laptops' || option.value === 'computers'), 'self and descendants are excluded');
    dialog.parentInput.value = 'software'; saved = change(); dialog.okButton.click(); await saved;
    assert(dialog.items.find(x => x.category_id === 'computers').parent_id === 'software', 'edit changes parent');
    assert(dialog.items.find(x => x.category_id === 'laptops').parent_id === 'computers', 'moving a category retains its children');
    row(dialog, 'hardware').querySelector('[data-act="edit"]').click();
    assert([...dialog.parentInput.options].some(option => option.value === 'software'), 'a category with children can move');
    dialog.cancelButton.click();
    const current = dialog.items.find(x => x.category_id === 'computers');
    const payload = { category_id: current.category_id, category: current.category, parent_id: null, active: 'No', icon: '⭐', class: 'test-icon' };
    assert(!(await api('update', { ...payload, active: false })).result, 'mock rejects boolean active');
    assert((await api('update', payload)).result, 'mock accepts fields');
    const data = await api('list', { mode: 'R/W' });
    const persisted = data.category.find(x => x.category_id === 'computers');
    assert(persisted.icon === '⭐' && persisted.class === 'test-icon' && persisted.active === 'No', 'mock retains fields');
    assert(!(await api('update', { ...payload, parent_id: 'laptops' })).result, 'server rejects cycles');
    const hardware = data.category.find(x => x.category_id === 'hardware');
    assert((await api('update', { ...hardware, parent_id: 'software' })).result, 'server allows moving a parent with children');
    const access = data.category.find(x => x.category_id === 'accessories');
    assert(!(await api('update', { ...access, parent_id: 'software' })).result, 'server rejects duplicate sibling');
    assert(!(await api('update', payload, 'restricted')).result, 'server enforces write permission');
    assert((await fetch('./unhandled')).status === 404, 'mock intercepts unrelated fetch');
    dialog.destroy();
    const viewer = new CategoryDialog({ api: './api/category', mode: 'R/O' }); await viewer.open();
    assert(!viewer.canWrite && row(viewer, 'computers').querySelector('.cat-check').disabled, 'read-only mode disables changes');
    assert(row(viewer, 'computers').querySelector('.test-icon').textContent === '⭐', 'icon and class render after reopen');
    viewer.destroy();
    const mockFetch = window.fetch;
    window.fetch = async (...args) => {
      const response = await mockFetch(...args);
      if (new URL(args[0], location.href).searchParams.get('action') !== 'list') return response;
      const reply = await response.json();
      reply.meta.fields = [
        { key: 'custom_note', type: 'text', label: 'Note' },
        { key: 'exact_number', type: 'number', label: 'Exact' },
        { key: 'missing', type: 'text', label: 'Missing' },
        { key: 'invalid-key', type: 'text', label: 'Invalid' }
      ];
      Object.assign(reply.category[0], { custom_note: '<b>plain text</b>', exact_number: '9007199254740993.50', 'invalid-key': 'ignored' });
      return new Response(JSON.stringify(reply), { status: 200 });
    };
    const extra = new CategoryDialog({ api: './api/category', mode: 'R/O' }); await extra.open();
    row(extra, 'hardware').querySelector('.cat-name').click();
    assert(extra.metadata.textContent.includes('Note: <b>plain text</b>') && !extra.metadata.querySelector('b'), 'arbitrary metadata is rendered as text');
    assert(extra.metadata.textContent.includes('Exact: 9,007,199,254,740,993.50'), 'metadata numbers preserve precision');
    assert(!extra.metadata.textContent.includes('Missing') && !extra.metadata.textContent.includes('Invalid'), 'missing values and invalid fields are omitted');
    extra.destroy();
    window.fetch = async (...args) => {
      const response = await mockFetch(...args);
      if (new URL(args[0], location.href).searchParams.get('action') !== 'list') return response;
      const reply = await response.json(); delete reply.meta;
      return new Response(JSON.stringify(reply), { status: 200 });
    };
    const plain = new CategoryDialog({ api: './api/category', mode: 'R/O' }); await plain.open();
    assert(plain.metadata.hidden, 'metadata line hides when no fields are declared');
    plain.destroy(); window.fetch = mockFetch;
    result.textContent = `PASS: ${count} checks`;
  } catch (error) { result.textContent = `FAIL: ${error.stack || error}`; console.error(error); }
})();
