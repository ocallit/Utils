# Catalog dialog – contract

A reusable dialog to manage any catalog (a table with an id and a name) from any page.
Vanilla HTML / CSS / JS, native `<dialog>`, no storage, no dependencies.

**Principle:** the server owns the truth. The page only says *which* catalog and *what it needs*
(read-only or read-write). Every write goes to the server first; the dialog changes only after the
server says yes, and then it repaints **only the row that changed** (no list is sent back).

Files: `catalog-dialog.js`, `catalog-dialog.css` (ship these) · `mock-api.js`, `index.html` (demo only, delete in production).

---

## 1. Using it on a page

```html
<link rel="stylesheet" href="catalog-dialog.css">
<script src="catalog-dialog.js"></script>

<button data-catalog="./api/catalog" data-mode="R/W">Catalog</button>                         <!-- editor -->
<button data-catalog="./api/catalog" data-mode="R/O">Catalog</button>                         <!-- viewer -->
<button data-catalog="./api/catalog" data-mode="R/W" data-reorder="off">Catalog</button>      <!-- no reordering -->
```

| Attribute | Required | Meaning |
|---|---|---|
| `data-catalog` | yes | Endpoint of the catalog, e.g. `./api/catalog` |
| `data-mode` | no | `R/W` or `R/O` = what *this page* needs. Default `R/O`. |
| `data-reorder` | no | `off`, `no`, `false` or `0` removes drag handle, ▲▼ and the `reorder` action. Default on. |

Same thing from JavaScript:

```js
new CatalogDialog({ api: './api/catalog', mode: 'R/W', reorder: true, timeoutMs: 15000,
                    onChange: action => {} }).open();
```

Each button click creates a new dialog. Closing it removes both dialog elements and their listeners; an instance is not reopened. To open it again from JavaScript, create a new `CatalogDialog`. Closing does not cancel an already-sent write. A new dialog loads independently of earlier pending writes; it reflects the server state at the time of its list response.

Optional page event, fired **after** the server accepted a write (nothing needs it to work):

```js
document.addEventListener('catalogchange', e => e.detail);   // { api: './api/catalog', action: 'insert' }
document.addEventListener('catalogerror', e => e.detail);    // { api, action, message }
```

The script exposes a single global, `CatalogDialog`. All CSS is scoped to `.cd` / `.cd-msg`.

---

## 2. Transport

- One endpoint per catalog. The server dispatches on the query parameter: `POST <api>?action=<list|insert|update|delete|reorder>`
- **Every** action is a POST (never cached), `Content-Type: application/json`, same-origin cookies.
- List requests time out after 15 s by default. Writes have no client-side timeout or cancellation: closing the dialog does not cancel them, and pending writes do not delay a new dialog.
- A refused write displays the server's message. An HTTP or network failure leaves the write outcome unknown; the user is told to refresh before retrying. Both failures emit `catalogerror` on `document`, including if the dialog has already closed.

### Error handling and diagnostics

- `request()` rejects on a network error, a list timeout, a non-2xx HTTP response (`Error: HTTP <status>`), or invalid JSON (`SyntaxError`). `load()` also throws `Error: unexpected reply` when required metadata or the list array is missing.
- `open()` catches list and rendering failures, logs the original error with `console.error()`, and shows a message if the dialog is still open. A late failure after close is logged without reopening the dialog.
- `execute()` catches write request and response errors, logs the original error with `console.error()`, emits `catalogerror`, and shows a message if the dialog is still open. An accepted insert without an `id` is a server error: it is logged and handled the same way.
- A server refusal (`result: false`) is a normal response, not a thrown exception: it emits `catalogerror` and shows the server message while open, but is not logged as a caught exception.
- Errors outside these handlers, such as a failure to open the native dialog, an exception while applying a successful write, or an exception in the page's `onChange` callback, are not caught by the widget and may appear as unhandled errors. Code calling `open()` directly can handle a rejected promise with `.catch(...)`; the page is responsible for handling errors in its own callback.

### Success / refusal reply (all write actions)

```jsonc
{ "result": true }                                   // done
{ "result": false, "message": "why not" }            // nothing done; message is shown to the user
```

A bare `true` is also accepted as success, except on `insert`, which must return the new `id`. A refusal without `message` shows *"The server refused this action."*
After a refusal the dialog is **not** modified; the user reopens it to resync.

---

## 3. `list`

**Request** `POST ./api/catalog?action=list`

```json
{ "mode": "R/W" }
```

**Reply**

```jsonc
{
  "permission": "R/W",                  // effective: "R/W" only if the page asked R/W AND the user may write.
                                        // Anything other than exactly "R/W" is treated as read-only.
  "meta": { /* section 4: the schema, owned by the server */ },
  "rows": [                             // in display order (not sortable: the client sorts by name)
    { "catalog_id": 7, "label": "urgent", "active": "Yes", "css": "red",
      "since": "2025-11-03T09:12:00Z", "used": 12 }
  ]
}
```

The dialog calls `list` **once per open** (and re-reads meta and permission each time). Never after a write.
If `meta`, one of its two required keys, or the `rows` array is missing the user sees *"The entries list could not be loaded (unexpected reply)."*

---

## 4. `meta` – single source of truth for the schema

| Key | Required | Default | Meaning |
|---|---|---|---|
| `idField` | **yes** | | Name of the id column in rows and requests, e.g. `catalog_id` |
| `nameField` | **yes** | | Name of the name column, e.g. `label` |
| `itemLabel` | no | `item` | Singular noun for texts ("New entry", "Search entries…") |
| `itemLabelPlural` | no | `itemLabel + "s"` | Plural noun ("categories") |
| `title` | no | `Catalog` | Dialog title |
| `maxLength` | no | `32` | Max name length (add and rename inputs) |
| `sortable` | no | `true` | `false` = no order of its own: always alphabetical, no reordering |
| `fields` | no | `[]` | Extra per-row fields, see section 5 |

Each reply **fully replaces** the previous meta (a field the server stops sending disappears).

---

## 5. `meta.fields` – optional extra fields

A catalog may have **none, one or any combination**. Each entry:

| Property | Applies to | Meaning |
|---|---|---|
| `key` | all | Row property name. Must match `^[a-z_][a-z0-9_]*$`: lowercase letters, digits, or underscores, starting with a letter or underscore (`snake_case` recommended). |
| `type` | all | `bool` · `select` · `text` · `date` · `datetime` · `number` |
| `label` | all | Display label (default: the key) |
| `editable` | `bool`, `select` | `true` = control in the row. Ignored for other types (they are read-only). |
| `filter` | `bool` | `true` = adds an *All / <label> / Not <label>* dropdown next to the search |
| `options` | `select` (required) | `[ { "value": "red", "label": "Red", "icon": "🔴" } ]` – `icon` is optional and is shown before the name |

How each combination behaves:

| Declared as | In the dialog |
|---|---|
| `bool`, `editable:true` | Checkbox in the row (the usual `active` flag). `"Yes"` / `"No"` as in the database enum, in both directions; only `"Yes"` is checked. |
| `select`, `editable:true` | Dropdown in the row; the selected option's `icon` shows before the name |
| anything else (`since`, `count`, `used`, `created_by`, …) | **Read-only**: shown in the status bar when the row is hovered or selected, e.g. `bug · Registered: Dec 19, 2025 · Used by: 7` |

Rules:
- Entries with an invalid `key`, unknown `type`, or a `select` without `options` are ignored.
- Because field keys are exposed on rows as HTML `data-<key>` attributes (which HTML treats in lowercase), keys must be lowercase—consistent `snake_case` (e.g., `created_by`, `used_count`, `_source`, `count_2`) keeps JSON keys, database columns, and CSS attribute selectors matching cleanly. Uppercase letters (`createdBy`) and hyphens (`created-by`) are rejected.
- A declared field missing from a row, or a row value not declared here, is ignored without error.
- The status bar for details appears only if the catalog has at least one read-only field; otherwise it is hidden.
- A row selects on click, or when anything in it gets keyboard focus.
- With a mouse, hovering a row previews its details in the status bar without selecting it; leaving the list shows the selected row again. Touch devices select by tapping.
- Dates: ISO 8601 from the server, shown in the user's locale. A plain `YYYY-MM-DD` is treated as a calendar date (no timezone shift). Numbers display with commas for thousands and a period for decimals, regardless of locale. Integer representations have no decimal point; decimal strings retain their digits and trailing zeros; values in scientific notation (e.g., `1e-7`, `6.02e23`) are displayed as-is as strings. Numeric values remain numbers and numeric strings remain strings in the row data. Send exact or large values as strings, since JSON numbers may lose precision in JavaScript before display. Missing/empty values are skipped.
- Every field value is also set on the row as a lowercase `data-<key>` attribute (e.g. `li[data-active="No"]`, `li[data-css="red"]`, `li[data-created_by="Alice"]`) so you can style rows by value. Inactive rows (`active` off) also get the class `cd-inactive` on the `<li>` and are already muted/italic.
- The icon (if any) and the name are wrapped in one `<span class="cd-entry" data-cd-entry="7">` whose value is the entry's id; target it from code with `[data-cd-entry]` or `[data-cd-entry="7"]`.
- If a catalog defines a `css` field, its value (one or more space-separated CSS class names, excluding `cd`/`cd-*`) is applied directly to the item's `<span class="cd-name">` in both R/O and R/W modes so each item renders in its own class inside the dialog; the host page's CSS is responsible for styling those classes (e.g., `background-color`, `color`, padding).
- View-only dialog: no controls in the rows. `active` shows an **Inactive** label only on inactive rows; any other editable `bool` shows its `label` only when on. An editable `select` moves to the status bar, except `css` and `icon`, which the row already shows.
- If a catalog defines an `icon` field it is the only source of the icon before the name. As an editable `select`, editors choose it in a picker that lists the server's options plus **No icon** (sends `""`); several entries may share an icon. In this field only, an option's `icon` may be HTML such as `<i class="fa-solid fa-fire"></i>`; it is filtered to harmless icon markup, and the host page loads the icon font. Details in `api.md`.
- With a `filter:true` field: editors start on **All**, viewers (R/O) start on the first state (**Active**). Refresh keeps the user's choice.
- A select value that is not among its `options` shows a disabled "—".

---

## 6. Writes

All bodies are JSON. `[idField]` and `[nameField]` stand for the names given in `meta`.

### `insert`
```jsonc
// request
{ "label": "new name", "position": 6 }                   // position only if sortable: 1-based, always last
// reply
{ "result": true, "id": 12,
  "row": { "catalog_id": 12, "label": "new name", "active": "Yes", "since": "2026-12-16", "sort_order": 6 } }   // the complete row (SELECT *)
```
- `id` is **required**. Without it the dialog adds no row, shows *"Server error"* asking the user to refresh, and emits `catalogerror`.
- New items are created **active** by the server; the client never sends `active` on insert.
- The client places the new item: last if sortable, else alphabetically. Store `position` as its place in the list (details in `api.md`).

### `update` – only what changed
```jsonc
{ "catalog_id": 7, "label": "renamed" }        // rename
{ "catalog_id": 7, "active": "No" }          // toggle a flag
{ "catalog_id": 7, "css": "blue" }           // dropdown
{ "catalog_id": 7, "icon": "fire" }          // icon picker; "" = no icon
// reply
{ "result": true, "row": { "catalog_id": 7, "label": "renamed", "active": "Yes", "css": "red" /* … */ } }   // the complete row
```

### `delete`
```jsonc
{ "catalog_id": 7 }
```
The user confirms in a dialog first. Typical refusal: `"“bug” is used by 7 records and cannot be deleted. Deactivate it instead."`

### `reorder` – all rows
```jsonc
{ "order": [ { "catalog_id": 7, "position": 1 }, { "catalog_id": 3, "position": 2 } ] }
```
- Sent for ▲▼ and drag-and-drop; always lists **every** row, positions 1-based.
- Not available (not sent) when `meta.sortable` is `false`, when `data-reorder="off"`, when the dialog is read-only, or while a search/filter is active.

### `row` merge
`insert` and `update` replies carry `row`, the complete table row (`SELECT *`); it is merged into the row shown (that is how `since` and defaults arrive without a reload). The dialog shows its `[nameField]`, so the name appears as stored (trimmed, normalized…).

---

## 7. What the client checks vs. what the server must

Client (courtesy only, saves a round-trip): empty name; duplicate name (case- and accent-insensitive) on add/rename → message dialog, no request. Its Unicode folding approximates database collation rules; the database is authoritative.

**Server (authoritative, always):**
- Permission of the **user** on every write. The page's `mode` is only UI intent; it is not a security control.
- Uniqueness, length, reserved words, business rules.
- Out-of-date reorders (the id set must equal the current set).
- Prepared statements; table and column names hard-coded per endpoint, never taken from the request; ignore unknown keys.
- CSRF protection for cookie sessions (`SameSite` cookies and/or `Origin` check or token).
- Return plain data only – the client renders everything with `textContent` (the only HTML interpreted is the `icon` of the `icon` field's options, filtered).

---

## 8. User experience summary

| Area | Behavior |
|---|---|
| Layout | Search (and optional filter) on top · list · details bar · pinned *+ New entry* strip · Close |
| Add | Type, Enter or Add. The new row appears in place (last, or alphabetically if not sortable), is scrolled into view, and the input keeps focus. |
| Rename | ✎ button or double-click the name; Enter saves, Esc cancels |
| Icon | The icon button in the row opens a grid next to it; click or arrows + Enter chooses, **No icon** removes it, Esc or a click outside cancels |
| Delete | 🗑 with a confirmation; refusals come from the server |
| Search | Live, ignores case and accents, name only. Esc clears it. Reordering is locked while any filter is active. |
| After a write | No reload and no repaint of other rows. Scroll position is kept; focus returns to the row you used. |
| Messages | Server refusals and connection errors appear in a second dialog |
| Window | Draggable by the header and resizable from the bottom-right corner (position and size reset when closed) |
| Host page | Frozen while open (only the dialog scrolls), no layout shift, no leaked CSS/globals |
| Devices | Desktop-first. Touch devices get 44 px targets and always-visible row buttons; drag-and-drop is mouse-only (use ▲▼) |

---

## 9. Out of scope (needs a different widget)

Anything that needs a real form: long text, selects bound to other tables, colors, parent/child hierarchy, translations,
cross-field validation, merge flows. Reuse the plumbing (transport, `meta`, permissions, `{result,message}`), not this list UI.

## 10. Browser support

Modern evergreen browsers (2022+): needs `<dialog>`, `inert`, `AbortSignal.timeout`, CSS `resize`. Verified in Chromium only.
