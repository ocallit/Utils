# Category dialog API contract

`new CategoryDialog({ api: './api/category', mode: 'R/W' }).open()` opens a one-use dialog. `mode` defaults to `R/O`; `data-category` and `data-mode` attributes also open it automatically. Optional `timeoutMs` controls the list timeout (default 15000), and `onChange(action)` runs after an accepted write. Successful writes dispatch `categorychange` on `document` with `{ api, action }`; failures dispatch `categoryerror` with `{ api, action, message }`.

All requests use POST with JSON to the configured URL and an `action` query parameter. The server must authenticate and authorize every write; mode is only the page's requested access.

- `list`: `{ mode: 'R/W' | 'R/O' }` → `{ permission: 'R/W' | 'R/O', meta: { fields: [...] }, category: [{ category_id, parent_id, category, since, active, icon, class, ... }] }`. IDs and names are strings; parent is a string or null; `since` is an ISO date; `active` is `'Yes'` or `'No'`; `icon` and `class` are strings. Every non-null parent must occur in the response and the hierarchy must be acyclic.
- `insert`: `{ category, parent_id, active, icon, class }` → `{ result: true, row: { category_id, parent_id, category, since, active, icon, class } }`. The server generates the ID and date.
- `update`: `{ category_id, category, parent_id, active, icon, class }` → `{ result: true }`.
- `delete`: `{ category_id }` → `{ result: true }`. Direct children become roots, while their own descendants stay attached.
- A rejected write returns `{ result: false, message: 'reason' }`. HTTP errors are treated as unknown write outcomes; reopen before retrying.

The server must enforce the schema's 32-character fields, existing parent, and unique category within each parent (including root), using the database collation. It must reject cycles and self-parenting, which the foreign key alone does not prevent. Deleting can fail if promoting a child would violate the unique root-name index; no partial change should occur. The interface sorts siblings by name because the schema has no position column. Concurrent changes can make the displayed tree stale; reopen it to refresh. The in-memory mock is illustrative and its Unicode comparison approximates, but does not exactly reproduce, MySQL's `utf8mb4_unicode_ci` collation.

The demo mock intercepts every fetch, responds 404 for unknown URLs, and resets on page reload. Remove its script tag when integrating a real API. No local storage is used.

`active`, `icon` and `class` are extensions requested for the front end; they are not present in the supplied MySQL schema, so the real backend and database need corresponding fields. The mock uses `active: 'Yes' | 'No'` (new categories default to `'Yes'` in the editor), icon text/emoji (up to 64 characters), and space-separated CSS class names (up to 128 characters). Classes are applied to the icon element; host styles can define them. The limits are demo contract choices, not constraints from the supplied schema.

A category can be moved to root or under any category outside its own subtree through the edit dialog; its descendants remain attached. Sibling-name conflicts and cycles are checked by the mock; the real server must enforce these rules too.

The first details line shows the selected path, active state, and class. The optional second line uses the Catalog `meta.fields` format: e.g. `[{ key: 'since', type: 'date', label: 'Registered' }, { key: 'used', type: 'number', label: 'Used by' }]`. Values come from the selected category record; missing, null, and empty values are omitted. Supported types are `bool`, `select`, `text`, `date`, `datetime`, and `number`; select fields need `options: [{ value, label }]`. As in Catalog, editable bool/select fields are treated as row controls and omitted from metadata; Category's own controls remain fixed. Invalid field definitions are ignored, and the metadata line is hidden when no display fields are declared. A write may return `row` with server-controlled values to merge into an updated record.
