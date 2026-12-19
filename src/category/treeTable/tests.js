(async () => {
  'use strict';
  const host = document.getElementById('test-table'), result = document.getElementById('results');
  const mock = window.fetch; const calls = [];
  window.fetch = (...args) => { calls.push(new URL(args[0], location.href)); return mock(...args); };
  let count = 0;
  const assert = (value, message) => { if (!value) throw new Error(message); count++; };
  const events = [];
  host.addEventListener('categoryexpand', event => events.push(['expand', event.detail.categoryId]));
  host.addEventListener('categorycollapse', event => events.push(['collapse', event.detail.categoryId]));
  const table = new CategoryTreeTable({ container: host, categoriesUrl: './api/category-table', itemsUrl: './api/category-items', sort: 'custom' });
  const node = id => table.nodes.get(id);
  const categoryRow = id => [...table.body.querySelectorAll('tr.ctt-category')].find(row => row.dataset.categoryid === id);
  const itemRows = id => [...table.body.querySelectorAll('tr.ctt-item')].filter(row => row.dataset.categoryid === id);
  const wait = async condition => {
    const until = Date.now() + 3000;
    while (!condition()) { if (Date.now() > until) throw new Error('Timed out waiting for item rows'); await new Promise(resolve => setTimeout(resolve, 10)); }
  };
  try {
    await table.load();
    assert(table.title.textContent === 'Sales by category', 'server title');
    assert([...table.head.querySelectorAll('th')].map(x => x.textContent).join('|') === 'Category / item|Units|Unit price|Sales', 'server defines headers');
    assert(table.body.querySelectorAll('tr.ctt-category').length === 3 && !events.length, 'roots initially collapsed without events');
    assert(categoryRow('hardware').getAttribute('data-categoryid') === 'hardware', 'category row contains ID');
    assert([...categoryRow('hardware').querySelectorAll('td')].map(x => x.textContent).join('|') === '14|—|6140.00', 'server category totals rendered exactly');
    assert(table.level.options.length === 4, 'level selector reaches deepest category');
    categoryRow('hardware').querySelector('button').click();
    assert(events.at(-1).join() === 'expand,hardware', 'parent emits expand');
    assert(categoryRow('computers') && categoryRow('accessories'), 'children shown while own items load');
    await wait(() => node('hardware').status === 'loaded');
    assert(itemRows('hardware').length === 2, 'parent category has its own items');
    const firstCount = calls.filter(url => url.searchParams.get('category_id') === 'hardware').length;
    table.refreshCategory('hardware'); await wait(() => node('hardware').status === 'loaded');
    assert(calls.filter(url => url.searchParams.get('category_id') === 'hardware').length === firstCount + 1, 'refresh fetches category items again');
    assert([...itemRows('hardware')[0].children].length === table.columns.length + 1, 'item and category rows share columns');
    assert(itemRows('hardware')[0].dataset.itemid === 'warranty' && itemRows('hardware')[0].children[3].textContent === '20.00', 'item identity and exact value');
    categoryRow('computers').querySelector('button').click(); await wait(() => node('computers').status === 'loaded');
    assert(categoryRow('laptops') && itemRows('computers').length === 1, 'intermediate category has items and children');
    categoryRow('laptops').querySelector('button').click(); await wait(() => node('laptops').status === 'loaded');
    assert(itemRows('laptops').length === 1 && events.at(-1).join() === 'expand,laptops', 'leaf expands and loads items');
    const before = calls.filter(url => url.searchParams.get('category_id') === 'hardware').length;
    categoryRow('hardware').querySelector('button').click();
    assert(events.at(-1).join() === 'collapse,hardware' && !categoryRow('computers'), 'parent collapse hides descendants');
    categoryRow('hardware').querySelector('button').click();
    assert(itemRows('computers').length === 1 && calls.filter(url => url.searchParams.get('category_id') === 'hardware').length === before, 'reopen retains descendant state and cached items');
    categoryRow('services').querySelector('button').click();
    categoryRow('services').querySelector('button').click();
    categoryRow('services').querySelector('button').click(); await wait(() => node('services').status === 'loaded');
    assert(node('services').items.length === 0 && table.body.textContent.includes('No items in this category.'), 'rapid collapse and reopen loads empty category correctly');
    table.collapseAll(); assert([...table.nodes.values()].every(n => !n.expanded), 'collapse all');
    table.expandToLevel(2); assert([...table.nodes.values()].every(n => n.expanded === (n.depth <= 2)), 'expand to level');
    table.expandAll(); await wait(() => [...table.nodes.values()].every(n => n.status === 'loaded'));
    assert([...table.nodes.values()].every(n => n.expanded), 'expand all');
    const total = table.nodes.get('hardware').row.values.sales;
    assert(total === '6140.00', 'no local aggregation alters server total');
    const sampleRows = [
      { category_id: 'parent', parent_id: null, category: 'Parent', sort_order: '0' },
      { category_id: 'z', parent_id: 'parent', category: 'Item 10', sort_order: '2' },
      { category_id: 'm', parent_id: 'parent', category: 'Item 2', sort_order: 2 },
      { category_id: 'b', parent_id: 'parent', category: 'café 2', sort_order: 2 },
      { category_id: 'a', parent_id: 'parent', category: 'CAFE 2', sort_order: '2' },
      { category_id: 'first', parent_id: 'parent', category: 'Z', sort_order: 1 }
    ].map(row => ({ active: 'Yes', icon: '', class: '', ...row }));
    CategoryTreeTable.validateList({ columns: [], categories: sampleRows });
    table.install({ columns: [], categories: sampleRows });
    assert(table.children.get('parent').map(x => x.row.category_id).join() === 'first,a,b,m,z', 'nested siblings sort by position, natural name, and exact ID');
    table.destroy();
    assert(!host.firstChild && !host.classList.contains('category-tree-table'), 'destroy clears widget');
    const sample = { columns: [], categories: [{ category_id: 'a', parent_id: 'a', category: 'A', active: 'Yes', icon: '', class: '', sort_order: 1 }] };
    assert((() => { try { CategoryTreeTable.validateList(sample); return false; } catch { return true; } })(), 'cyclic hierarchy rejected');
    assert((() => { try { CategoryTreeTable.validateItems({ category_id: 'wrong', items: [] }, 'a'); return false; } catch { return true; } })(), 'item reply must match requested category');
    let failOnce = true;
    window.fetch = (...args) => {
      const url = new URL(args[0], location.href);
      if (url.searchParams.get('category_id') === 'hardware' && failOnce) { failOnce = false; return Promise.resolve(new Response('server error', { status: 500 })); }
      return mock(...args);
    };
    const retryTable = new CategoryTreeTable({ container: host, categoriesUrl: './api/category-table', itemsUrl: './api/category-items' });
    await retryTable.load();
    retryTable.body.querySelector('[data-categoryid="hardware"] button').click();
    await wait(() => retryTable.nodes.get('hardware').status === 'error');
    assert(retryTable.body.textContent.includes('Items could not be loaded.'), 'item failure is visible');
    retryTable.body.querySelector('[data-action="retry"]').click();
    await wait(() => retryTable.nodes.get('hardware').status === 'loaded');
    assert(retryTable.nodes.get('hardware').items.length === 2, 'retry loads failed category');
    retryTable.destroy();
    window.fetch = async input => {
      const url = new URL(input, location.href);
      if (url.pathname.endsWith('/dynamic')) return new Response(JSON.stringify({ name_label: 'Name', columns: [{ key: 'exact', label: '<img>', align: 'right' }], categories: [
        { category_id: 'a', parent_id: null, category: '<b>safe</b>', active: 'Yes', icon: '', class: '', sort_order: '9000', values: { exact: '9007199254740993.50' } }
      ] }), { status: 200 });
      return new Response(JSON.stringify({ category_id: 'a', items: [{ item_id: 'x', label: '<i>item</i>', values: { exact: '12345678901234567890.00100' } }] }), { status: 200 });
    };
    const dynamic = new CategoryTreeTable({ container: host, categoriesUrl: './dynamic', itemsUrl: './items' }); await dynamic.load();
    assert(dynamic.head.textContent.includes('<img>') && !dynamic.head.querySelector('img'), 'column labels are plain text');
    assert(dynamic.body.textContent.includes('<b>safe</b>') && !dynamic.body.querySelector('b'), 'category names are plain text');
    assert(dynamic.body.textContent.includes('9007199254740993.50'), 'large decimal preserved');
    dynamic.body.querySelector('.ctt-toggle').click(); await wait(() => dynamic.nodes.get('a').status === 'loaded');
    assert(dynamic.body.textContent.includes('12345678901234567890.00100') && !dynamic.body.querySelector('i'), 'item values preserve precision and text');
    dynamic.destroy(); window.fetch = mock;
    result.textContent = `PASS: ${count} checks`;
  } catch (error) { table.destroy(); window.fetch = mock; result.textContent = `FAIL: ${error.stack || error}`; console.error(error); }
})();
