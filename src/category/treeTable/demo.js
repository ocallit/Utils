(function () {
  'use strict';
  const host = document.getElementById('category-table');
  const table = new CategoryTreeTable({ container: host, categoriesUrl: './api/category-table', itemsUrl: './api/category-items', sort: 'custom' });
  // Optional listeners can coordinate the rest of the page; the widget loads its item rows.
  host.addEventListener('categoryexpand', event => { /* event.detail.categoryId */ });
  host.addEventListener('categorycollapse', event => { /* event.detail.categoryId */ });
  table.load().catch(error => console.error('Unable to load category table', error));
})();
