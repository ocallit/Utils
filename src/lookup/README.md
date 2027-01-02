# Lookup

**A FLAT, single-level list of `id → label` used to fill selects and validate values (status, color, tag). No parents, no children, no levels: for a tree use Category.**

Each entry can also carry extra columns (`active`, `icon`, `css`, `since`, `sort_order`, or your own), which the server describes to the widget in `meta.fields`.

## A reusable, server-backed lookup dialog for viewing and managing a lookup (id:name)

	A zero-dependency, desktop-first vanilla HTML/CSS/JS modal widget for browsing, searching, filtering, reordering, 
	and editing any server-defined lookup, where the server owns the schema, permissions, and source of truth.


The widget loads its schema and permissions from an API, then provides search, optional field filters, add, rename, delete, and reorder controls. index.html and mock-api.js provide an in-memory demo; CONTRACT.md describes the real server interface.
