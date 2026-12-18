/* Example 2: fictional data with different server-selected columns. All fetches are intercepted. */
(function () {
  'use strict';
  const columns = [
    { key: 'population', label: 'Population', align: 'right' },
    { key: 'infected', label: 'Infected', align: 'right' },
    { key: 'transmission_rate', label: 'Transmission rate', align: 'right' },
    { key: 'start_date', label: 'Start date', align: 'left' },
    { key: 'end_date', label: 'End date', align: 'left' }
  ];
  const categories = [
    { category_id: 'all-regions', parent_id: null, category: 'All regions', active: 'Yes', icon: '🌎', class: '', sort_order: 1,
      values: { population: '1000000', infected: '20000', transmission_rate: '1.25', start_date: '2026-01-01', end_date: '2026-06-30' } },
    { category_id: 'north', parent_id: 'all-regions', category: 'North region', active: 'Yes', icon: '📍', class: '', sort_order: 1,
      values: { population: '500000', infected: '10000', transmission_rate: '0.98', start_date: '2026-01-15', end_date: '2026-05-31' } },
    { category_id: 'south', parent_id: 'all-regions', category: 'South region', active: 'Yes', icon: '📍', class: '', sort_order: 2,
      values: { population: '400000', infected: '8000', transmission_rate: '1.08', start_date: '2026-02-01', end_date: '2026-06-30' } }
  ];
  const items = {
    'all-regions': [{ item_id: 'central', label: 'Central area', values: { population: '100000', infected: '2000', transmission_rate: '1.30', start_date: '2026-01-01', end_date: '2026-04-30' } }],
    north: [{ item_id: 'north-area', label: 'North area', values: { population: '500000', infected: '10000', transmission_rate: '0.98', start_date: '2026-01-15', end_date: '2026-05-31' } }],
    south: [{ item_id: 'south-area', label: 'South area', values: { population: '400000', infected: '8000', transmission_rate: '1.08', start_date: '2026-02-01', end_date: '2026-06-30' } }]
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
    if (url.pathname.endsWith('/api/category-table')) {
      return new Response(JSON.stringify({ title: 'Population and infection', name_label: 'Region / area', columns, categories }), { headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname.endsWith('/api/category-items') && Object.hasOwn(items, url.searchParams.get('category_id'))) {
      const id = url.searchParams.get('category_id');
      return new Response(JSON.stringify({ category_id: id, items: items[id] }), { headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('Not found', { status: 404 });
  };
})();
