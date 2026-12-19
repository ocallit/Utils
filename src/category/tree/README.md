# Category tree

A standalone expandable category tree. It does not depend on `CategoryDialog`, a framework, or local storage. It fetches the complete category list once per `load()`; there is no paging. `category-tree.php` is the real backend function; `index.html` uses a demo-only mock.

## Front end

```html
<link rel="stylesheet" href="category-tree.css">
<div id="categories"></div>
<script src="category-tree.js"></script>
<script>
  const host = document.getElementById('categories');
  const tree = new CategoryTree({
    container: host,
    api: '/your/category-tree-endpoint',
    title: 'Product categories' // defaults to 'Categories'
  });

  host.addEventListener('categoryexpand', async event => {
    const { categoryId, category, content, element } = event.detail;
    // Fetch articles/products/etc. for categoryId and render them in content.
    // category is the complete record from the endpoint. element is its <li>.
    // This event also fires for a category that has subcategories.
  });
  host.addEventListener('categorycollapse', event => {
    // Optionally cancel the host's outstanding request for this category.
  });

  // Optional: add a button created by the calling page.
  const action = document.createElement('button');
  action.type = 'button';
  action.textContent = 'My action';
  action.addEventListener('click', () => { /* page-specific action */ });
  tree.actions.append(action);

  tree.load().catch(error => console.error('Category load failed', error));
  // Later, when the widget is no longer needed: tree.destroy();
</script>
```

Each category is an `<li data-categoryid="...">` with a native button, a content area, and its nested `<ul>` of child categories. Every category has a toggle, even a leaf: leaf categories can contain application records. Both events bubble from the category's `<li>` and carry `{ categoryId, category, expanded, content, element }`. They fire after each category changes state, whether through its own button or a bulk action; collapsing an ancestor hides descendants but does not generate events for each descendant. Existing content and descendant open states remain in place when a branch is collapsed and reopened. The page owns content loading, cancellation, caching, errors, and safe rendering. The demo shows how to fetch and abort per-category requests.

The header shows the configured title, Collapse all, Expand all, and an Expand to level selector populated from 1 to the deepest category level. Level 1 opens root categories, level 2 opens roots and their children, and so on; deeper categories are collapsed. The calling page can append optional buttons to `tree.actions`. `tree.collapseAll()`, `tree.expandAll()`, and `tree.expandToLevel(n)` provide the same behavior to code. Bulk actions fire one event for each category whose state changes, including leaves; an Expand all listener that fetches data may therefore start many requests. The page controls how those requests are scheduled or cached.

The list response may be in any order. All records are included, including `active: 'No'`; the host decides whether and how to use that state. The widget sorts each sibling group by numeric `sort_order`, then natural case- and accent-insensitive category name using the browser locale, then exact category ID. The former `sort` option is ignored. It initially collapses every category. Names and icon text are inserted as text; CSS class names are applied to the icon element. `load()` replaces the tree, aborts a previous category-list request, and leaves errors to the caller. A `destroy()` removes the widget and its listeners and aborts its category-list request; it does not cancel the page's own content requests.

## Server integration

The host supplies an already configured `Ocallit\Sqler\SqlExecutor`. In the host endpoint, after its own bootstrap and access checks:

```php
require_once __DIR__ . '/category-tree.php';
categoryTreeJson($sql); // $sql is the project's SqlExecutor
```

The function runs one `SqlExecutor::array()` query, sends a JSON content type, and echoes `json_encode`. It does not open a connection, authenticate, authorize, handle errors, filter by active status, paginate, or fetch application records. The host is responsible for those policies. Its response is:

```json
{
  "category": [
    { "category_id": "hardware", "parent_id": null, "category": "Hardware", "active": "Yes", "icon": "🖥️", "class": "", "sort_order": 1, "since": "2026-01-10" },
    { "category_id": "computers", "parent_id": "hardware", "category": "Computers", "active": "Yes", "icon": "💻", "class": "", "sort_order": 1, "since": "2026-01-11" }
  ]
}
```

`category_id`, `category`, `active`, `icon` and `class` are strings, `parent_id` is a string or null, and `sort_order` is a 0–65535 integer or its decimal string representation (as returned by database drivers). `since` remains an ISO date string. Extra fields are preserved in the event's `category` record. Every non-null parent must occur in the response, IDs must be unique, and the hierarchy must be acyclic; invalid replies make `load()` reject rather than silently hide data. Collation rules for unique names are enforced by the database, and the server must enforce acyclicity when editing the hierarchy.

`tree-demo-mock.js` is for the demo only and intercepts every fetch; remove its script tag in a real page. The demo's `/api/category-items` is illustrative, not a supplied backend endpoint. Use the application's own endpoint to retrieve category contents.
