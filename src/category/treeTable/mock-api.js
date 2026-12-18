/* In-memory demo server; every fetch is intercepted. */
(function () {
  'use strict';
  const columns = [
    { key: 'units', label: 'Units', align: 'right' },
    { key: 'price', label: 'Unit price', align: 'right' },
    { key: 'sales', label: 'Sales', align: 'right' }
  ];
  const categories = [
    { category_id: 'hardware', parent_id: null, category: 'Hardware', active: 'Yes', icon: '🖥️', class: '', sort_order: 1, values: { units: '14', price: null, sales: '6140.00' } },
    { category_id: 'computers', parent_id: 'hardware', category: 'Computers', active: 'Yes', icon: '💻', class: '', sort_order: 1, values: { units: '5', price: null, sales: '6000.00' } },
    { category_id: 'laptops', parent_id: 'computers', category: 'Laptops', active: 'Yes', icon: '💼', class: '', sort_order: 1, values: { units: '2', price: null, sales: '3000.00' } },
    { category_id: 'accessories', parent_id: 'hardware', category: 'Accessories', active: 'Yes', icon: '🔌', class: '', sort_order: 2, values: { units: '4', price: null, sales: '60.00' } },
    { category_id: 'software', parent_id: null, category: 'Software', active: 'Yes', icon: '📦', class: '', sort_order: 2, values: { units: '2', price: null, sales: '60.00' } },
    { category_id: 'services', parent_id: null, category: 'Services', active: 'No', icon: '🛠️', class: '', sort_order: 3, values: { units: '0', price: null, sales: '0.00' } }
  ];
  const items = {
    hardware: [
      { item_id: 'warranty', label: 'Warranty plan', values: { units: '2', price: '10.00', sales: '20.00' } },
      { item_id: 'guide', label: 'Buying guide', values: { units: '3', price: '20.00', sales: '60.00' } }
    ],
    computers: [{ item_id: 'desktop', label: 'Desktop workstation', values: { units: '3', price: '1000.00', sales: '3000.00' } }],
    laptops: [{ item_id: 'notebook', label: 'Notebook computer', values: { units: '2', price: '1500.00', sales: '3000.00' } }],
    accessories: [{ item_id: 'mouse', label: 'Mouse', values: { units: '4', price: '15.00', sales: '60.00' } }],
    software: [{ item_id: 'office', label: 'Office software', values: { units: '2', price: '30.00', sales: '60.00' } }],
    services: []
  };
  window.fetch = async function (input, init = {}) {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    const signal = init.signal || (input instanceof Request ? input.signal : null);
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, 120);
      function abort() { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }
      signal?.addEventListener('abort', abort, { once: true });
    });
    if (url.pathname.endsWith('/api/category-table')) return new Response(JSON.stringify({ title: 'Sales by category', name_label: 'Category / item', columns, categories }), { headers: { 'Content-Type': 'application/json' } });
    if (url.pathname.endsWith('/api/category-items') && Object.hasOwn(items, url.searchParams.get('category_id'))) {
      const id = url.searchParams.get('category_id');
      return new Response(JSON.stringify({ category_id: id, items: items[id] }), { headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('Not found', { status: 404 });
  };
})();
