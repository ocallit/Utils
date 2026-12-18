# Category TreeTable contract

The TreeTable is a reusable front-end widget backed by two application endpoints. The server decides the title, column labels, column keys, alignment, category values, and item values. The widget uses a **single HTML table**, so category and item rows share the same columns. It does not require `CategoryDialog` or `CategoryTree`, and it does not use local storage.

## Integration

```html
<link rel="stylesheet" href="tree-table.css">
<div id="category-table"></div>
<script src="tree-table.js"></script>
<script>
  const host = document.getElementById('category-table');
  const table = new CategoryTreeTable({
    container: host,
    categoriesUrl: '/your/category-table',
    itemsUrl: '/your/category-items',
    sort: 'custom' // 'alphabetical' is the default
    // title: 'Override server title' // optional
  });

  host.addEventListener('categoryexpand', event => {
    const { categoryId, category, expanded } = event.detail;
    // Optional: coordinate other parts of the page.
  });
  host.addEventListener('categorycollapse', event => {
    // Optional: react to the changed category.
  });
  host.addEventListener('categoryerror', event => {
    // Item request failed; event.detail includes categoryId, category and error.
  });
  table.load().catch(error => console.error(error));
  // When finished: table.destroy();
</script>
```

`load()` uses GET, requests JSON with same-origin credentials, and loads the complete category hierarchy and column definitions. Both endpoints must be provided by the hosting application; this folder contains only an in-memory demo mock, not a real application-specific totals/items backend. The host supplies authentication, authorization, tokens, request handling, database connection, and error handling. If a different request policy is needed, configure it in the host application's fetch layer. No paging is implemented.

## 1. Category and column response

`GET categoriesUrl` returns an object:

```json
{
  "title": "Sales by category",
  "name_label": "Category / item",
  "columns": [
    { "key": "units", "label": "Units", "align": "right" },
    { "key": "price", "label": "Unit price", "align": "right" },
    { "key": "sales", "label": "Sales", "align": "right" }
  ],
  "categories": [
    {
      "category_id": "hardware", "parent_id": null, "category": "Hardware",
      "active": "Yes", "icon": "🖥️", "class": "", "sort_order": 1,
      "values": { "units": "14", "price": null, "sales": "6140.00" }
    },
    {
      "category_id": "computers", "parent_id": "hardware", "category": "Computers",
      "active": "Yes", "icon": "💻", "class": "", "sort_order": "1",
      "values": { "units": "5", "price": null, "sales": "6000.00" }
    }
  ]
}
```

- `title` and `name_label` are optional strings. Defaults are `Categories` and `Category / item`; the constructor's `title` overrides the server title. The first column is always the category/item label; the server controls all remaining columns and their order.
- `columns` is an array, possibly empty. Each definition has a unique `key` matching `[A-Za-z_][A-Za-z0-9_]*`, a string `label`, and optional `align` of `left` (default), `center`, or `right`. Column labels and cell values are text, never HTML. The server may send formatted text, currency symbols, or ISO dates as strings.
- `categories` is the complete hierarchy in any order. Required fields are string `category_id`, string or null `parent_id`, string `category`, `active` of `'Yes'` or `'No'`, string `icon`, string `class`, and `sort_order` as a 0–65535 integer or decimal integer string. Every non-null parent must occur; IDs must be unique and hierarchy must be acyclic. Inactive categories remain visible and styled as inactive; the server decides whether to include them. Extra record fields are preserved in event details.
- `values` is optional. When supplied it is an object whose values are strings or null; a key corresponds to a column definition. Missing or null values display `—`; an empty string displays empty. Extra keys are ignored for display. The server supplies category totals or other category values. It defines whether each total includes direct items, descendants, or some other scope; choose and document one meaning for the application. The demo includes descendants. Missing or unavailable totals should be omitted or null, not invented as zero.
- Decimal and integer values must be sent as strings to preserve exact digits, trailing zeros, and values above JavaScript's safe integer limit. The widget does not parse, add, round, format, or recompute them. `sort_order` is an exception because its bounded integer value is used only for category ordering.
- All category, item, and header text is inserted as text. `icon` is displayed as text; space-separated valid CSS class tokens from `class` are applied to the icon element. The application supplies any such CSS.

## 2. Category item response

When a category is expanded, the widget requests its own items, whether or not it has child categories:

```text
GET itemsUrl?category_id=hardware
```

Existing query parameters in `itemsUrl` are retained, and `category_id` is URL encoded. Return:

```json
{
  "category_id": "hardware",
  "items": [
    { "item_id": "warranty", "label": "Warranty plan", "values": { "units": "2", "price": "10.00", "sales": "20.00" } },
    { "item_id": "guide", "label": "Buying guide", "values": { "units": "3", "price": "20.00", "sales": "60.00" } }
  ]
}
```

`category_id` must exactly match the request. `items` is an array, possibly empty; item IDs must be nonempty and unique **within that category**, and `label` is a string. `values` follows the same string/null rules as category values. The server chooses the item order. These are the items **directly assigned to the requested category**, not all descendants; each descendant is requested separately when expanded. Items appear before child categories. The category row is `<tr data-categoryid="...">`; each item row is `<tr data-categoryid="..." data-itemid="...">`.

A successful item result is cached in the widget. Closing and reopening a category reuses it. `table.refreshCategory(categoryId)` clears its cache and fetches again if expanded. Refresh category totals by calling `table.load()` again; it resets the tree and its caches. Collapsing a category with its own pending item request aborts that request, and reopening retries it. Descendant open states and loaded items are retained when an ancestor alone is collapsed; descendant requests already in progress may finish. `destroy()` aborts widget requests and removes its DOM/listeners. A failed item request shows a Retry control and emits `categoryerror`.

## Ordering, controls, and events

The widget sorts siblings itself, so the category response does not need to be ordered. `sort: 'alphabetical'` sorts category names using the browser's locale; `sort: 'custom'` sorts by `sort_order`, then by name and ID for ties. This can differ from database collation. It does not reorder items returned by the server.

Each category, including a leaf, has an expand button and emits a bubbling `categoryexpand` or `categorycollapse` event after changing state, with `{ categoryId, category, expanded }`. The server may have direct items in any category, including parents. Expand all, Collapse all, and Expand to level issue the same events for each changed category. Level 1 opens roots, level 2 opens roots and their children, etc. `table.expandAll()`, `table.collapseAll()`, and `table.expandToLevel(n)` provide equivalent methods. Expand all can start one item request per category; the host should choose an appropriate endpoint and workload. The page can append its own buttons to `table.actions`.

## Failures and completeness

A non-2xx response, invalid JSON, missing required fields, duplicate IDs, missing parents, or cycles causes `load()` or the relevant item request to fail. `load()` rejects and displays a message; the caller may also handle its rejected promise. Item errors remain local to the category and expose Retry. The widget displays the server's category values as received; it cannot know whether totals are complete, fresh, or include descendants. The backend must calculate and label them consistently and protect the hierarchy from cycles. `mock-api.js` intercepts every demo fetch, including unknown URLs; remove its script tag when connecting a real server.
