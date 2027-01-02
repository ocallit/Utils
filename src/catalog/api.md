# Catalog Dialog – Server API Reference (`api.md`)

Complete wire specification for any backend endpoint serving `CatalogDialog` (`catalog-dialog.js`).

This is an **action-based POST API** (not REST). Every catalog has one base URL (for example `./api/catalog` or `./api/catalog.php?name=catalog`), and the server dispatches on the `action` query parameter.

---

## 1. Transport

- **Method:** `POST` for **every** action, including `list` (prevents HTTP caching without extra cache-busting query params).
- **URL:** `<api>?action=<action>` (or `<api>&action=<action>` if `<api>` already contains query parameters; the client uses `URL.searchParams.set('action', action)`).
- **Valid actions:** `list` | `insert` | `update` | `delete` | `reorder`
- **Request headers:**
  - `Accept: application/json`
  - `Content-Type: application/json`
- **Credentials:** `same-origin` cookies are sent on every request.
- **Timeouts:**
  - `list`: times out after `timeoutMs` (default `15000` ms).
  - Writes (`insert`, `update`, `delete`, `reorder`): no client-side timeout or abort; closing the dialog does not cancel an already-sent write.
- **HTTP status codes:**
  - `200 OK` with JSON body for both accepted actions and business-rule refusals (`{ "result": false, "message": "..." }`).
  - Any non-2xx HTTP status or invalid JSON is treated as a connection/server error.

---

## 2. Action: `list`

Called when the dialog opens and when the user clicks the **Refresh (`↻`)** button.

### Request

`POST <api>?action=list`

```json
{
  "mode": "R/W"
}
```

| Property | Type | Values | Meaning |
|---|---|---|---|
| `mode` | string | `"R/W"` \| `"R/O"` | UI intent requested by the host page. **Not** a security control—the server always enforces the user's real permission (and any device/governance rules). |

### Complete Response Shape

```jsonc
{
  // REQUIRED: Effective permission for this dialog session.
  // Must be "R/W" only if the page requested "R/W" AND the user is allowed to write.
  // Any value other than exact "R/W" (including "R/O", null, or omitted) is treated as read-only.
  "permission": "R/W",

  // REQUIRED: Schema and display metadata owned by the server.
  // Every `list` reply completely replaces the previous `meta`.
  "meta": {
    "idField": "catalog_id",          // REQUIRED (non-empty string): primary key column name in rows & write payloads
    "nameField": "label",             // REQUIRED (non-empty string): display name column name in rows & write payloads
    "itemLabel": "entry",             // OPTIONAL (string, default "item"): singular noun for UI copy
    "itemLabelPlural": "entries",     // OPTIONAL (string, default itemLabel + "s"): plural noun for UI copy
    "title": "Catalog",               // OPTIONAL (string, default "Catalog"): dialog heading
    "maxLength": 32,                  // OPTIONAL (number, default 32): max characters in add & rename inputs
    "sortable": true,                 // OPTIONAL (boolean, default true): false = no order of its own: always alphabetical, no reordering
    "reservedNames": ["admin"],       // OPTIONAL (string[], default []): case/accent-insensitive names blocked early on add/rename (may be omitted or empty; server stays authoritative)

    // OPTIONAL (array, default []): extra per-row fields beyond id and name.
    "fields": [
      {
        "key": "active",              // REQUIRED: must match ^[a-z_][a-z0-9_]*$ (lowercase snake_case)
        "type": "bool",               // REQUIRED: "bool" | "select" | "text" | "date" | "datetime" | "number"
        "label": "Active",            // OPTIONAL (string, default key): UI label / tooltip / status-bar prefix
        "editable": true,             // OPTIONAL (boolean, default false): inline row control (bool & select only)
        "filter": true                // OPTIONAL (boolean, default false): toolbar filter dropdown (bool only; first wins)
      },
      {
        "key": "css",                 // Special key: value applied directly as CSS class(es) on <span class="cd-name">
        "type": "select",
        "label": "Style",
        "editable": true,
        // REQUIRED when type === "select": allowed choices for the dropdown
        "options": [
          { "value": "",      "label": "None" },
          { "value": "red",   "label": "Red" },
          { "value": "green", "label": "Green" },
          { "value": "blue",  "label": "Blue", "icon": "🔵" } // "icon" is optional (display-only, omitted when styling via CSS)
        ]
      },
      {
        "key": "icon",                // Special key: the icon shown before the name, chosen in an icon picker
        "type": "select",
        "label": "Icon",
        "editable": true,
        // Only in this field "icon" may be HTML. "No icon" is always offered and needs no option.
        "options": [
          { "value": "fire", "label": "Fire", "icon": "<i class=\"fa-solid fa-fire\"></i>" },
          { "value": "star", "label": "Star", "icon": "<i class=\"fa-solid fa-star\"></i>" }
        ]
      },
      {
        "key": "since",               // Read-only (no editable:true) => shown in bottom status bar
        "type": "date",
        "label": "Registered"
      },
      {
        "key": "updated_at",
        "type": "datetime",
        "label": "Updated"
      },
      {
        "key": "used",
        "type": "number",
        "label": "Used by"
      },
      {
        "key": "created_by",
        "type": "text",
        "label": "Created by"
      }
    ]
  },

  // REQUIRED: the rows, always in "rows", in display order (when meta.sortable is false the client sorts them by name).
  "rows": [
    {
      "catalog_id": 1,                        // [meta.idField]: number | string
      "label": "urgent",                      // [meta.nameField]: string
      "active": "Yes",                        // bool: "Yes" | "No"
      "css": "red",                           // select: string | number matching an option value (or space-separated CSS classes)
      "since": "2025-11-03",                  // date: ISO 8601 ("YYYY-MM-DD" or full timestamp)
      "updated_at": "2025-11-03T09:12:00Z",   // datetime: ISO 8601 timestamp
      "used": 12,                             // number: JSON number or numeric string (strings preserve >53-bit / exact decimals)
      "created_by": "Alice"                   // text: string
    }
  ]
}
```

### Field Validation, Placement, and Special Keys

| Rule | Details |
|---|---|
| **Key syntax** | Must match `^[a-z_][a-z0-9_]*$` (lowercase `snake_case`). Invalid keys, unknown `type` values, or `select` fields without an `options` array are ignored. |
| **Row controls (`inRow`)** | Only `bool` and `select` with `"editable": true` render inline inside each row in `R/W`. In `R/O` there are no controls: `active` shows an `Inactive` label only when inactive, other bools show their `label` only when on, and selects move to the status bar (except `css`, already visible on the name). |
| **Status bar (details)** | Every other valid field (`text`, `date`, `datetime`, `number`, and non-editable `bool`/`select`) renders in the bottom `<p class="cd-details">` status bar when a row is hovered with a mouse or selected (`<name> · <label>: <value> · ...`). Empty/`null`/`undefined` values are skipped. |
| **Missing or extra values** | Never an error. A declared field missing from a row is ignored for that row: no control, label or status-bar text, no `cd-inactive`, and the toolbar filter does not hide it. Row values not declared in `meta.fields` (e.g. `sort_order` from a `SELECT *`) are not shown or sent back. |
| **Order** | `meta.sortable` `true` or omitted: rows keep the server's order, new items go last. `false`: the client shows rows alphabetically (ignoring case and accents), also after adding or renaming, and offers no reordering. |
| **Row `data-<key>` hooks** | Every non-null declared field value is set on `<li class="cd-row">` as a lowercase `data-<key>` attribute (e.g., `data-active="No"`, `data-css="red"`, `data-created_by="Alice"`). |
| **Name wrapper** | The icon (if any) and the name are wrapped in one `<span class="cd-entry" data-cd-entry="7">` whose value is the entry's id; target it from code with `[data-cd-entry]` or `[data-cd-entry="7"]`. |
| **Special key: `css`** | When `meta.fields` declares `key: "css"`, its value (one or more space-separated CSS class names, skipping `cd`/`cd-*`) is applied directly onto `<span class="cd-name">` in both `R/O` and `R/W` modes. Styling those classes is the responsibility of the host page's CSS. |
| **Special key: `icon`** | When `meta.fields` declares `key: "icon"` it is the **only** source of the icon before the name (icons of other selects then show only in their dropdowns), and it never appears in the status bar. `type: "select"`: the row's value picks the option and the option's `icon` is shown; with `"editable": true` editors get a button that opens a grid with the options plus **No icon**, which sends `"icon": ""`. `type: "text"`: the value itself is shown as plain text (e.g. an emoji), read-only. Empty, `null` or unknown values show no icon. Several rows may have the same icon. |
| **Icon HTML** | The `icon` of this field's options may be text, emoji or HTML. Kept tags: `i`, `span`, `img`, `svg` and its shapes, `use`. Kept attributes: `class`, `src`/`href` (http/https only), sizes, SVG drawing attributes and the inline `color`. Everything else (scripts, `on*` handlers, other tags or styles) is removed. The host page loads the icon font's CSS. |
| **Special key: `active`** | Rows whose `active` is present but not `"Yes"` get the class `cd-inactive` on `<li class="cd-row">` and are automatically rendered italic and muted (`opacity: .65`). |
| **Toolbar filter** | The first `bool` field with `"filter": true` adds an `All` / `<label>` / `Not <label>` dropdown next to Search. Editors (`R/W`) start on `All`; viewers (`R/O`) start on `<label>` (`"yes"`). Refresh keeps the user's choice. |
| **Reserved names** | `meta.reservedNames` may be omitted, `null`, or `[]`. Non-empty strings are folded (accent- and case-insensitive) so adding or renaming to a reserved name shows `“<name>” is a reserved name.` without sending a request. The server remains authoritative. |

### Value Formatting Rules (Status Bar & Controls)

- **`bool`**: A Yes/No checkbox holding the database enum: `"Yes"` or `"No"`, in both directions. Only exactly `"Yes"` is on. JSON `true`/`false` are not part of the API. Displays as `Yes` / `No` in the status bar.
- **`select`**: Displays the matching option's `label`. If a row holds a value not present in `options`, the dropdown shows a disabled `"—"` option.
- **`date`**: ISO 8601 formatted in the user's locale (`dateStyle: "medium"`). Plain `YYYY-MM-DD` dates are formatted in `UTC` so calendar dates do not shift by timezone.
- **`datetime`**: ISO 8601 formatted in the user's locale (`dateStyle: "medium"`, `timeStyle: "short"`).
- **`number`**: Formatted with `,` thousands separators and `.` decimal point regardless of locale. Exact decimals retain trailing zeros; send integers larger than $2^{53}-1$ or exact decimals as strings. Values in scientific notation (e.g., `1e-7`, `"0.05e1"`, `"6.02e23"`) are displayed verbatim as strings.
- **`text`**: Rendered verbatim via `textContent` (never parsed as HTML).

### Minimal `list` Response Example (Plain Alphabetical Catalog)

```json
{
  "permission": "R/O",
  "meta": {
    "idField": "category_id",
    "nameField": "category",
    "itemLabel": "category",
    "itemLabelPlural": "categories",
    "title": "Categories",
    "maxLength": 50,
    "sortable": false
  },
  "rows": [
    { "category_id": 1, "category": "Hardware" },
    { "category_id": 2, "category": "Software" }
  ]
}
```

---

## 3. Common Write Response Envelope

All four write actions (`insert`, `update`, `delete`, `reorder`) return either an **accepted** response or a **refused** response with HTTP `200 OK`.

### Accepted

```jsonc
{
  "result": true
  // Action-specific optional/required fields below (e.g. `id`, `row`)
}
```

*(A bare JSON `true` is also accepted as `{ "result": true }`, except on `insert`, which must return the new `id`.)*

### Refused (Business Rule / Permission / Concurrency)

```json
{
  "result": false,
  "message": "“bug” is used by 7 records and cannot be deleted. Deactivate it instead."
}
```

- `message` (optional string): displayed verbatim in the alert dialog. If omitted or empty, the widget displays `"The server refused this action."`.
- On refusal, the widget **does not** modify local state (any changed inline control reverts to its previous value) and emits `catalogerror` on `document`.

### Complete `row` (on `insert` and `update`)

Accepted `insert` and `update` responses carry `"row"`: the complete table row as stored (`SELECT *`), including the id, the name and every `meta.fields` value:

```json
{
  "result": true,
  "row": {
    "catalog_id": 7,
    "label": "renamed",
    "active": "Yes",
    "css": "",
    "since": "2026-12-19",
    "used": 0,
    "sort_order": 3
  }
}
```

It is merged into the item and repainted immediately without reloading the full list. `[meta.nameField]` replaces the displayed name, so the user sees it as stored. `[meta.idField]` never changes the item's id. Missing or extra columns are ignored as in `list`.

---

## 4. Action: `insert`

Creates a new item. The client never sends defaults like `active`, `css`, or `since`; the server assigns them and returns them in `row`.

### Request

`POST <api>?action=insert`

```json
{
  "label": "priority",
  "position": 6
}
```

- `[meta.nameField]`: trimmed and non-empty.
- `position` (only when the catalog is sortable): the 1-based place the client gave the new item, always last. It is a place in the list, as in `reorder`, not a raw column value: if existing rows are not numbered 1..n yet (e.g. `sort_order` still at its default `9000`), number them first, or the new item comes before them after a reload.

### Response (Accepted)

```jsonc
{
  "result": true,
  "id": 12,                                // REQUIRED (number | string): new primary key.
                                           // If missing, null or empty, the widget reports a server error and adds no row.
  "row": {                                 // REQUIRED (object): the complete row as stored
    "catalog_id": 12,
    "label": "priority",
    "active": "Yes",
    "css": "",
    "since": "2026-12-19",
    "used": 0,
    "sort_order": 6
  }
}
```

The client places the new item itself: last if sortable, else alphabetically. A `position` in the response is ignored.

### Response (Refused)

```json
{
  "result": false,
  "message": "“priority” already exists."
}
```

---

## 5. Action: `update`

Updates a single property of one row (rename, boolean checkbox toggle, or select dropdown change). The client sends **only** the ID and the changed field.

### Request

`POST <api>?action=update`

```jsonc
// Rename:
{ "catalog_id": 7, "label": "renamed" }

// Toggle a bool field (always "Yes" or "No"):
{ "catalog_id": 7, "active": "No" }

// Change a select field:
{ "catalog_id": 7, "css": "blue" }

// Choose an icon ("" = no icon; always accept "" and never require icons to be unique):
{ "catalog_id": 7, "icon": "fire" }
```

### Response (Accepted)

```jsonc
{
  "result": true,
  "row": {                                 // REQUIRED (object): the complete row as stored
    "catalog_id": 7,
    "label": "renamed",
    "active": "Yes",
    "css": "red",
    "since": "2025-11-03",
    "used": 12,
    "sort_order": 3
  }
}
```

### Response (Refused)

```json
{
  "result": false,
  "message": "This item no longer exists. Refresh the list."
}
```

---

## 6. Action: `delete`

Deletes one item after the user confirms in the confirmation dialog.

### Request

`POST <api>?action=delete`

```json
{
  "catalog_id": 7
}
```

### Response (Accepted)

```json
{
  "result": true
}
```

### Response (Refused)

```json
{
  "result": false,
  "message": "“bug” is used by 7 records and cannot be deleted. Deactivate it instead."
}
```

---

## 7. Action: `reorder`

Persists a new full display order after drag-and-drop (via handle), `▲`/`▼` buttons, or `Alt+↑`/`Alt+↓`. Never sent when `meta.sortable` is `false`, when `reorder: false`, in `R/O` mode, or while any search/filter is active.

### Request

`POST <api>?action=reorder`

```json
{
  "order": [
    { "catalog_id": 2, "position": 1 },
    { "catalog_id": 1, "position": 2 },
    { "catalog_id": 3, "position": 3 }
  ]
}
```

- `order` always lists **every** row in the catalog with 1-based `position` values.
- The server must verify that the ID set in `order` matches the current set of rows in the database (rejecting stale concurrent reorders).

### Response (Accepted)

```json
{
  "result": true
}
```

### Response (Refused)

```json
{
  "result": false,
  "message": "The list changed in the meantime. Refresh the list."
}
```

---

## 8. Error Handling & DOM Events Summary

| Condition | Widget Behavior | DOM Event on `document` |
|---|---|---|
| `list` fails on `open()` (network, timeout, non-2xx, bad JSON, missing `meta`/`rows` array) | Logs via `console.error`, shows `"Connection error"` dialog if still open, then destroys dialog. | *(none)* |
| `list` fails on `refresh()` | Logs via `console.error`, shows `"Connection error"` dialog, keeps dialog open with previous data, refocuses Refresh button. | *(none)* |
| Write accepted (`result: true` or `true`) | Applies local change (`paintRow` / remove), calls `options.onChange(action)`. | `catalogchange` `{ api, action }` |
| Write refused (`result: false`) | Does not mutate local state (reverts inline control), shows `"Not allowed"` dialog with `message`. | `catalogerror` `{ api, action, message }` |
| Write transport error (network failure, non-2xx, bad JSON) | Logs via `console.error`, shows `"Connection error"` warning that outcome is unknown and user should refresh before retrying. | `catalogerror` `{ api, action, message }` |
| `insert` accepted without `id` | Logs via `console.error`, adds no row, shows `"Server error"` asking the user to refresh before retrying. | `catalogerror` `{ api, action, message }` |

---

## 9. Server Security Checklist

1. **Authorize every write** from the authenticated session (and any device/governance rules); treat request `mode` as UI intent only.
2. **Validate all inputs** server-side: non-empty name, `maxLength`, accent/case-insensitive uniqueness, reserved words, allowed `select` option values, `bool` values exactly `"Yes"` or `"No"`, foreign-key usage checks before `delete`, and full ID-set equality on `reorder`.
3. **Hard-code table and column names** per endpoint; ignore unknown request keys; use prepared statements.
4. **Enforce CSRF protection** for cookie-authenticated POST endpoints (`SameSite` cookies + `Origin`/`Referer` check or CSRF token).
5. **Return plain data only** (no HTML escaping needed—the widget renders all text via `textContent`). The only HTML accepted is the `icon` of the `icon` field's options; take it from server code, never from user input.
