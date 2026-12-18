/* The demo intercepts every fetch. Remove this script for a real endpoint. */
(function () {
  'use strict';
  const rows = [
    { category_id: 'hardware', parent_id: null, category: 'Hardware', active: 'Yes', icon: '🖥️', class: 'hardware-icon', sort_order: 1, since: '2026-01-10' },
    { category_id: 'computers', parent_id: 'hardware', category: 'Computers', active: 'Yes', icon: '💻', class: '', sort_order: 1, since: '2026-01-11' },
    { category_id: 'laptops', parent_id: 'computers', category: 'Laptops', active: 'Yes', icon: '💼', class: '', sort_order: 1, since: '2026-01-12' },
    { category_id: 'accessories', parent_id: 'hardware', category: 'Accessories', active: 'Yes', icon: '🔌', class: '', sort_order: 2, since: '2026-01-13' },
    { category_id: 'software', parent_id: null, category: 'Software', active: 'Yes', icon: '📦', class: '', sort_order: 2, since: '2026-02-01' },
    { category_id: 'services', parent_id: null, category: 'Services', active: 'No', icon: '🛠️', class: '', sort_order: 3, since: '2026-03-01' }
  ];
  const items = {
    hardware: ['Hardware buying guide', 'Warranty information'],
    computers: ['Desktop workstation', 'Computer setup service'],
    laptops: ['Notebook computer', 'Travel laptop'],
    accessories: ['Mouse', 'Keyboard'],
    software: ['Office software'], services: []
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
    if (url.pathname.endsWith('/api/category-tree')) return new Response(JSON.stringify({ category: rows }), { headers: { 'Content-Type': 'application/json' } });
    if (url.pathname.endsWith('/api/category-items') && Object.hasOwn(items, url.searchParams.get('category_id'))) {
      return new Response(JSON.stringify({ items: items[url.searchParams.get('category_id')] }), { headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('Not found', { status: 404 });
  };
})();
