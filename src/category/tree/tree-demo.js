(function () {
  'use strict';
  const host = document.getElementById('tree');
  const pending = new WeakMap();
  const tree = new CategoryTree({ container: host, api: './api/category-tree', sort: 'custom', title: 'Product categories' });

  // The page owns these requests: each category has a separate content area,
  // including categories that also have subcategories.
  host.addEventListener('categoryexpand', async event => {
    const { categoryId, content } = event.detail;
    pending.get(content)?.abort();
    const request = new AbortController();
    pending.set(content, request);
    const status = document.createElement('p');
    status.className = 'demo-status'; status.textContent = 'Loading items…';
    content.replaceChildren(status);
    try {
      const url = new URL('./api/category-items', location.href);
      url.searchParams.set('category_id', categoryId);
      const response = await fetch(url, { signal: request.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (request.signal.aborted || !content.isConnected) return;
      if (!Array.isArray(data.items)) throw new Error('Invalid item reply.');
      if (!data.items.length) { status.textContent = 'No items in this category.'; return; }
      const list = document.createElement('ul'); list.className = 'demo-items';
      for (const item of data.items) {
        const li = document.createElement('li'); li.textContent = String(item); list.append(li);
      }
      content.replaceChildren(list);
    } catch (error) {
      if (error.name !== 'AbortError' && content.isConnected) status.textContent = 'Items could not be loaded. Close and reopen to retry.';
    } finally {
      if (pending.get(content) === request) pending.delete(content);
    }
  });
  host.addEventListener('categorycollapse', event => pending.get(event.detail.content)?.abort());
  tree.load().catch(error => { document.getElementById('error').textContent = `Categories could not be loaded (${error.message}).`; });
})();
