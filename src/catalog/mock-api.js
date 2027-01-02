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
    const catalogs = {
        // A catalog with extra fields: active (editable, filterable), css (dropdown), since + used (read-only).
        'api/catalog': {
            meta: {
                idField: 'catalog_id', nameField: 'label', listKey: 'catalog', itemLabel: 'entry', itemLabelPlural: 'entries', title: 'Catalog', maxLength: 32,
                fields: [
                    { key: 'active', type: 'bool', label: 'Active', editable: true, filter: true },
                    { key: 'css', type: 'select', label: 'Style', editable: true, options: STYLES },
                    { key: 'since', type: 'date', label: 'Registered' },
                    { key: 'used', type: 'number', label: 'Used by' }
                ]
            },
            userCanWrite: true, nextId: 6,
            newValues: () => ({ active: 'Yes', css: '', since: new Date().toISOString(), used: 0 }),   // server defaults: new items are active
            rows: [
                { id: 1, name: 'urgent',   x: { active: 'Yes', css: 'red',   since: '2025-11-03T09:12:00Z', used: 12 } },
                { id: 2, name: 'bug',      x: { active: 'Yes', css: 'green', since: '2025-12-19T14:40:00Z', used: 7 } },
                { id: 3, name: 'feature',  x: { active: 'Yes', css: '',      since: '2026-01-08T08:05:00Z', used: 3 } },
                { id: 4, name: 'docs',     x: { active: 'No',  css: 'blue',  since: '2026-02-14T16:30:00Z', used: 0 } },
                { id: 5, name: 'question', x: { active: 'Yes', css: '',      since: '2026-03-02T11:00:00Z', used: 0 } }
            ]
        },
        // A plain catalog: id + name only, no meta.fields at all.
        'api/category': {
            meta: { idField: 'category_id', nameField: 'category', listKey: 'category', itemLabel: 'category', itemLabelPlural: 'categories', title: 'Categories', maxLength: 50 },
            userCanWrite: false, nextId: 4, newValues: () => ({}),
            rows: [{ id: 1, name: 'Hardware', x: {} }, { id: 2, name: 'Software', x: {} }, { id: 3, name: 'Services', x: {} }]
        }
    };

    const realFetch = window.fetch.bind(window);

    function handle(cat, action, body) {
        const { idField, nameField, listKey, fields = [] } = cat.meta;
        const { rows } = cat;
        const yes = extra => ({ result: true, ...extra });
        const no = message => ({ result: false, message });
        const fold = name => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
        const dup = (name, exceptId) => rows.some(r => r.id !== exceptId && fold(r.name) === fold(name));

        if (action === 'list') {
            const permission = body.mode === 'R/W' && cat.userCanWrite ? 'R/W' : 'R/O';   // page intent AND user right
            return { permission, meta: cat.meta, [listKey]: rows.map(r => ({ [idField]: r.id, [nameField]: r.name, ...r.x })) };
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
                rows.push(row);
                return yes({ id, row: { ...row.x } });                        // id + the server's defaults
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
                    if (f.type === 'select' && !f.options.some(o => o.value === body[f.key])) return no(`Invalid ${f.label.toLowerCase()}.`);
                    if (f.type === 'bool' && !['Yes', 'No'].includes(body[f.key])) return no(`Invalid ${f.label.toLowerCase()}.`);
                    row.x[f.key] = body[f.key];
                }
                return yes();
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
