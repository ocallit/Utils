'use strict';
/* =====================================================================
 * MOCK SERVER  –  delete this file (and its <script> tag) when the real ./api/* exists. V2
 * Overrides window.fetch for the catalogs below, in memory only.
 * Shows the exact request/reply shapes described at the top of catalog-dialog.js.
 * ===================================================================== */
(function installMockApi() {
    const LATENCY_MS = 250;
    const STYLES = [
        { value: '',      label: 'None' },
        { value: 'red',   label: 'Red',   icon: '🔴' },
        { value: 'green', label: 'Green', icon: '🟢' },
        { value: 'blue',  label: 'Blue',  icon: '🔵' }
    ];
    // The icons an entry can have. `icon` is HTML: Font Awesome would be '<i class="fa-solid fa-fire"></i>' (the page loads its CSS).
    const svg = (color, inner) => `<svg viewBox="0 0 16 16" fill="${color}">${inner}</svg>`;
    const ICONS = [
        { value: 'fire',   label: 'Fire',   icon: svg('#ea580c', '<path d="M8 0c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 1 .5 2 1.5 2C7 6 6 3 8 0z"/>') },
        { value: 'star',   label: 'Star',   icon: svg('#ca8a04', '<path d="M8 0l2.4 5.2 5.6.7-4.1 3.9 1.1 5.7L8 12.7l-5 2.8 1.1-5.7L0 5.900l5.600-.7z"/>') },
        { value: 'flag',   label: 'Flag',   icon: svg('#dc2626', '<path d="M2 0h2v1h10l-3 4 3 4H4v7H2z"/>') },
        { value: 'circle', label: 'Circle', icon: svg('#2563eb', '<circle cx="8" cy="8" r="7"/>') },
        { value: 'bug',    label: 'Bug',    icon: '🐞' }
    ];
    const catalogs = {
        // A catalog with extra fields: active (editable, filterable), css (dropdown), icon (picker), since + used (read-only).
        'api/catalog': {
            meta: {
                idField: 'catalog_id', nameField: 'label', itemLabel: 'entry', itemLabelPlural: 'entries', title: 'Catalog', maxLength: 32,
                fields: [
                    { key: 'active', type: 'bool', label: 'Active', editable: true, filter: true },
                    { key: 'css', type: 'select', label: 'Style', editable: true, options: STYLES },
                    { key: 'icon', type: 'select', label: 'Icon', editable: true, options: ICONS },
                    { key: 'since', type: 'date', label: 'Registered' },
                    { key: 'used', type: 'number', label: 'Used by' }
                ]
            },
            userCanWrite: true, nextId: 6,
            newValues: () => ({ active: 'Yes', css: '', icon: '', since: new Date().toISOString(), used: 0 }),   // server defaults: new items are active
            rows: [
                { id: 1, name: 'urgent',   x: { active: 'Yes', css: 'red',   icon: 'fire', since: '2025-11-03T09:12:00Z', used: 12 } },
                { id: 2, name: 'bug',      x: { active: 'Yes', css: 'green', icon: 'bug',  since: '2025-12-19T14:40:00Z', used: 7 } },
                { id: 3, name: 'feature',  x: { active: 'Yes', css: '',      icon: '',     since: '2026-01-08T08:05:00Z', used: 3 } },
                { id: 4, name: 'docs',     x: { active: 'No',  css: 'blue',  icon: 'star', since: '2026-02-14T16:30:00Z', used: 0 } },
                { id: 5, name: 'question', x: { active: 'Yes', css: '',      icon: 'star', since: '2026-03-02T11:00:00Z', used: 0 } }
            ]
        },
        // A plain catalog: id + name only, no meta.fields at all, always alphabetical.
        'api/category': {
            meta: { idField: 'category_id', nameField: 'category', itemLabel: 'category', itemLabelPlural: 'categories', title: 'Categories', maxLength: 50, sortable: false },
            userCanWrite: false, nextId: 4, newValues: () => ({}),
            rows: [{ id: 1, name: 'Hardware', x: {} }, { id: 2, name: 'Software', x: {} }, { id: 3, name: 'Services', x: {} }]
        }
    };

    const realFetch = window.fetch.bind(window);

    function handle(cat, action, body) {
        const { idField, nameField, fields = [] } = cat.meta;
        const { rows } = cat;
        const fullRow = r => ({ [idField]: r.id, [nameField]: r.name, ...r.x });   // SELECT *
        const yes = extra => ({ result: true, ...extra });
        const no = message => ({ result: false, message });
        const fold = name => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
        const dup = (name, exceptId) => rows.some(r => r.id !== exceptId && fold(r.name) === fold(name));

        if (action === 'list') {
            const permission = body.mode === 'R/W' && cat.userCanWrite ? 'R/W' : 'R/O';   // page intent AND user right
            return { permission, meta: cat.meta, rows: rows.map(fullRow) };
        }
        if (!cat.userCanWrite) return no('You do not have permission to modify this list.');

        switch (action) {
            case 'insert': {
                const name = String(body[nameField] || '').trim();
                if (!name) return no('Name is required.');
                if (Array.from(name).length > cat.meta.maxLength) return no(`Name must be at most ${cat.meta.maxLength} characters.`);
                if (fold(name) === 'admin') return no(`“${name}” is a reserved name.`);
                if (dup(name, null)) return no(`“${name}” already exists.`);
                const id = cat.nextId++;
                const row = { id, name, x: cat.newValues() };
                rows.splice(Number.isInteger(body.position) ? body.position - 1 : rows.length, 0, row);   // the client chooses the position
                return yes({ id, row: fullRow(row) });
            }
            case 'update': {
                const row = rows.find(r => r.id === body[idField]);
                if (!row) return no('This item no longer exists. Reopen the dialog.');
                if (nameField in body) {
                    const name = String(body[nameField] || '').trim();
                    if (!name) return no('Name is required.');
                    if (Array.from(name).length > cat.meta.maxLength) return no(`Name must be at most ${cat.meta.maxLength} characters.`);
                    if (fold(name) === 'admin') return no(`“${name}” is a reserved name.`);
                    if (dup(name, row.id)) return no(`“${name}” already exists.`);
                    row.name = name;
                }
                for (const f of fields.filter(f => f.editable && f.key in body)) {
                    if (f.type === 'select' && !(f.key === 'icon' && body.icon === '') && !f.options.some(o => o.value === body[f.key])) return no(`Invalid ${f.label.toLowerCase()}.`);
                    if (f.type === 'bool' && !['Yes', 'No'].includes(body[f.key])) return no(`Invalid ${f.label.toLowerCase()}.`);
                    row.x[f.key] = body[f.key];
                }
                return yes({ row: fullRow(row) });
            }
            case 'delete': {
                const i = rows.findIndex(r => r.id === body[idField]);
                if (i < 0) return no('This item no longer exists. Reopen the dialog.');
                if (rows[i].x.used > 0) return no(`“${rows[i].name}” is used by ${rows[i].x.used} records and cannot be deleted. Deactivate it instead.`);
                rows.splice(i, 1);
                return yes();
            }
            case 'reorder': {
                const ids = (body.order || []).slice().sort((a, b) => a.position - b.position).map(o => o[idField]);
                const same = ids.length === rows.length && rows.every(r => ids.includes(r.id));
                if (!same) return no('The list changed in the meantime. Reopen the dialog.');
                rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
                return yes();
            }
            default: return no(`Unknown action “${action}”.`);
        }
    }

    window.fetch = async function (input, init = {}) {
        const url = new URL(typeof input === 'string' ? input : input.url, location.href);
        const key = Object.keys(catalogs).find(k => url.pathname.endsWith('/' + k));
        if (!key) return realFetch(input, init);

        await new Promise(r => setTimeout(r, LATENCY_MS));
        const body = init.body ? JSON.parse(init.body) : {};
        if (JSON.stringify(body).toLowerCase().includes('"boom"')) return new Response('server error', { status: 500 });
        const reply = handle(catalogs[key], url.searchParams.get('action'), body);
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
})();
