/**
 * Permissions UI: rjPermTable (main page, Tabulator: the permission_user rows of every user) and rjPermDialog (view / edit the permissions of one user:
 * all of them, a section, a section + subsection, or some). Vanilla js, self contained. Dialog usable from any page that loads permission.css and this file:
 *   rjPermDialog.open({user_id: '3f2b...'});
 *   rjPermDialog.open({user_id: '3f2b...', section: 'Content'});
 *   rjPermDialog.open({section: 'Content', subsection: 'Articles', permission: ['articles']});   // no user_id: the current user
 * Any element with data-rjperm-filter='{"user_id":"3f2b...","section":"Content","subsection":"","permission":["a","b"]}' (all keys optional,
 * none: the current user, all permissions) opens the dialog on click, nothing to wire. PHP: Permiso::key(user_id: ..., section: ...) prints a
 * key button like that. "mode":"view" makes it read only. The nick of the user comes from the server.
 * The dialog and the main page export what they show as CSV.
 * rjPermAssign: the other way round, the users of a permission (clasificame, tabbed: one tab per permission, the users in the keys of it). Needs Sortable,
 * clasificame's clasificador.js and clasificador_tabs.js (+ css), the page includes them:
 *   rjPermAssign.open({permission: ['articles', 'billing']});   // also section, subsection; mode: 'view' makes it read only
 * data-rjperm-assign='{"section":"Content"}' on any element opens it on click (PHP: Permiso::keyUsers()).
 * rjPermDefined.init(element): the page of the defined permissions (defined.php), a button per permission opens rjPermAssign.
 * Fires document event 'rjperm:saved' after a successful save.
 */
(function () {
    'use strict';
    if (window.rjPermDialog) return; // loaded twice

    const API_URL = new URL('api.php', document.currentScript.src).href;
    const CLASIFICAME_GROUPS_URL = new URL('../clasificame/src/index.php', document.currentScript.src).href; // every feature is at src/<feature>/

    const norm = s => String(s ?? '').normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();

    async function call(action, data = {}) {
        const doing = action === 'save' || action === 'assign_save' ? 'writing' : 'reading';
        let response;
        try {
            response = await fetch(API_URL, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({action, ...data}),
            });
        } catch (e) { throw Object.assign(new Error("Error: can't reach the server."), {detail: String(e)}); }
        const text = await response.text();
        let json;
        try { json = JSON.parse(text); } catch (e) {
            console.error('rjperm: the server did not answer JSON, HTTP ' + response.status, text.slice(0, 2000));
            throw Object.assign(new Error('Error ' + doing + ' permissions (HTTP ' + response.status + ').'), {detail: 'HTTP ' + response.status + ', the server did not answer JSON' + (text ? ':\n' + text.slice(0, 2000) : ' (empty answer: a PHP fatal or parse error, see the server error log)')});
        }
        if (json.error) {
            if (json.detail) console.error('rjperm: ' + json.error, json.detail); // the server sends it unless the context says details false
            throw Object.assign(new Error(json.error), {detail: json.detail});
        }
        return json;
    }

    function el(tag, props = {}, ...children) {
        const node = Object.assign(document.createElement(tag), props);
        node.append(...children.filter(c => c !== null && c !== undefined));
        return node;
    }

    /** text the user sends to the team: what happened, where, when and the technical detail */
    function errorReport(error) {
        const detail = error.detail === undefined ? '' : (typeof error.detail === 'string' ? error.detail : JSON.stringify(error.detail, null, 2));
        return ['Permissions error: ' + error.message, 'Page: ' + location.href, 'When: ' + new Date().toString(), 'Browser: ' + navigator.userAgent, detail && 'Details:\n' + detail].filter(Boolean).join('\n');
    }

    /** what happened as text on the page, with the technical detail and a button that copies a report for the team */
    function errorNode(error) {
        const node = el('div', {className: 'rjperm-error', role: 'alert'}, el('strong', {textContent: error.message}));
        const report = el('textarea', {className: 'rjperm-report', readOnly: true, rows: 8, value: errorReport(error), ariaLabel: 'Error report'});
        const copy = el('button', {type: 'button', textContent: 'Copy error report'});
        copy.addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(report.value); } catch (e) { report.select(); document.execCommand('copy'); }
            copy.textContent = 'Copied';
        });
        node.append(el('details', {open: true}, el('summary', {textContent: 'What to tell us'}), report, copy));
        return node;
    }

    /** lets the user drag the dialog by its title bar */
    function makeDraggable(dialog, handle) {
        handle.addEventListener('pointerdown', ev => {
            if (ev.button !== 0 || ev.target.closest('button')) return;
            const box = dialog.getBoundingClientRect();
            const dx = ev.clientX - box.left, dy = ev.clientY - box.top;
            Object.assign(dialog.style, {margin: '0', left: box.left + 'px', top: box.top + 'px', right: 'auto', bottom: 'auto'});
            handle.setPointerCapture(ev.pointerId);
            const move = e => {
                dialog.style.left = Math.min(Math.max(0, e.clientX - dx), window.innerWidth - 80) + 'px';
                dialog.style.top = Math.min(Math.max(0, e.clientY - dy), window.innerHeight - 40) + 'px';
            };
            const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
            handle.addEventListener('pointermove', move);
            handle.addEventListener('pointerup', up);
        });
    }

    /** a modal dialog with a title bar (drag it, x closes) that the user can resize. Put the content in it and call dialog.showModal() */
    function dialogFrame(title) {
        const dialog = el('dialog', {className: 'rjperm-dialog'});
        const close = el('button', {type: 'button', className: 'rjperm-x', textContent: '×', title: 'Close', ariaLabel: 'Close'});
        close.addEventListener('click', () => dialog.close());
        const bar = el('div', {className: 'rjperm-titlebar'}, el('span', {className: 'rjperm-title', textContent: title}), close);
        dialog.append(bar);
        makeDraggable(dialog, bar);
        dialog.addEventListener('close', () => dialog.remove());
        document.body.append(dialog);
        return dialog;
    }

    /** an error that happened with no dialog open: shown in a dialog, not a popup */
    function showError(error) {
        const dialog = dialogFrame('Error');
        const close = el('button', {type: 'button', textContent: 'Close'});
        close.addEventListener('click', () => dialog.close());
        dialog.append(el('div', {className: 'rjperm-form'}, el('div', {className: 'rjperm-cards'}, errorNode(error)), el('div', {className: 'rjperm-buttons'}, close)));
        dialog.showModal();
    }

    /**
     * Header filter expression: text (contains), >5 >=5 <b <=b =x !=x (numbers compare as numbers, anything else alphabetically
     * ignoring case and accents: aba < boat), !x (does not contain), a..c (between, both included). Empty: no filter.
     */
    function filterTest(expression, value) {
        const expr = String(expression ?? '').trim();
        if (!expr) return true;
        const text = String(value ?? '').trim();
        const isNumber = s => /^-?\d+(\.\d+)?$/.test(s);
        const compare = (a, b) => {
            if (isNumber(a) && isNumber(b)) return parseFloat(a) - parseFloat(b);
            const x = norm(a), y = norm(b);
            return x < y ? -1 : (x > y ? 1 : 0);
        };
        let m;
        if ((m = expr.match(/^(.+?)\.\.(.+)$/))) return text !== '' && compare(text, m[1].trim()) >= 0 && compare(text, m[2].trim()) <= 0;
        if ((m = expr.match(/^(>=|<=|!=|<>|>|<|=)\s*(.*)$/))) {
            const [, op, rhs] = m;
            const notEqual = op === '!=' || op === '<>';
            if (rhs === '') return op === '=' ? text === '' : (notEqual ? text !== '' : true);
            if (text === '') return notEqual;
            const c = compare(text, rhs);
            return {'>': c > 0, '>=': c >= 0, '<': c < 0, '<=': c <= 0, '=': c === 0}[op] ?? c !== 0;
        }
        if (expr[0] === '!') return !norm(text).includes(norm(expr.slice(1)));
        return norm(text).includes(norm(expr));
    }

    /** quoted when needed; a leading = + @ or a - that is not a number is prefixed with ' so a spreadsheet does not run it as a formula */
    function csvCell(v) {
        let s = String(v ?? '');
        if (/^[=+@\t\r]|^-(?![\d.])/.test(s)) s = "'" + s;
        return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    // ---------------------------------------------------------------- what a key of allowed_values looks like
    const COLORS = {red: 'rjperm-red', green: 'rjperm-green', amber: 'rjperm-amber', orange: 'rjperm-amber', yellow: 'rjperm-amber', blue: 'rjperm-blue', gray: 'rjperm-gray', grey: 'rjperm-gray'};

    /** class (named colors, they follow the dark mode) and style (#rgb, #rrggbb) of a color of allowed_values; anything else is ignored */
    function colorProps(color) {
        const c = String(color || '').trim().toLowerCase();
        if (COLORS[c]) return {className: COLORS[c]};
        if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(c)) return {className: 'rjperm-hex', style: 'color:' + c};
        return {};
    }

    /** icon (text, an emoji) and label of a key */
    const optionText = v => (v.icon ? v.icon + ' ' : '') + (v.label || v.key);

    /** the key the user has, colored */
    function valueNode(option, key) {
        const color = option ? colorProps(option.color) : {};
        return el('span', {className: 'rjperm-value ' + (color.className || ''), style: color.style || '', textContent: option ? optionText(option) : key, title: option ? option.short_description : ''});
    }

    /** the description of a permission, and what each key means, in a popup */
    function showInfo(row) {
        const dialog = dialogFrame(row.label || row.permission_name);
        const close = el('button', {type: 'button', textContent: 'Close'});
        close.addEventListener('click', () => dialog.close());
        const list = el('ul', {});
        row.values.forEach(v => list.append(el('li', {}, el('strong', {textContent: optionText(v)}), v.key !== v.label ? ' (' + v.key + ')' : '',
            (v.long_description || v.short_description) ? ': ' + (v.long_description || v.short_description) : '')));
        dialog.append(el('div', {className: 'rjperm-form'}, el('div', {className: 'rjperm-cards'},
            el('div', {className: 'rjperm-info-text'}, row.description || '', list)), el('div', {className: 'rjperm-buttons'}, close)));
        dialog.showModal();
    }

    /** what changed in the permission of a user: the table of the history feature (needs ../history/history.css) */
    async function showHistory(row) {
        let data;
        try {
            data = await call('history', {user_id: row.user_id, permission_name: row.permission_name});
        } catch (e) { showError(e); return; }
        const dialog = dialogFrame('History of ' + (row.label || row.permission_name) + ' · ' + (row.nick || row.user_id));
        const close = el('button', {type: 'button', textContent: 'Close'});
        close.addEventListener('click', () => dialog.close());
        const body = el('div', {className: 'rjperm-cards'});
        if (data.html) body.innerHTML = data.html; // built and escaped by the server (History::render)
        else body.textContent = 'No changes recorded.';
        dialog.append(el('div', {className: 'rjperm-form'}, body, el('div', {className: 'rjperm-buttons'}, close)));
        dialog.showModal();
    }

    // ---------------------------------------------------------------- csv export
    /** downloads rows as CSV (UTF-8 with BOM for Excel) */
    function exportCsv(rows, columns, filename = 'permissions.csv') {
        const lines = [columns.map(c => csvCell(c[0])).join(',')];
        rows.forEach(r => lines.push(columns.map(c => csvCell(c[1](r))).join(',')));
        const blob = new Blob(['﻿' + lines.join('\r\n')], {type: 'text/csv;charset=utf-8'});
        const link = el('a', {href: URL.createObjectURL(blob), download: filename});
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }

    const optionOf = row => row.values.find(v => v.key === row.key);
    const DIALOG_CSV = [
        ['Section', r => r.section], ['Subsection', r => r.subsection], ['Permission', r => r.label], ['Permission name', r => r.permission_name],
        ['Key', r => r.key], ['Label', r => optionOf(r)?.label || r.key], ['Meaning', r => optionOf(r)?.short_description || optionOf(r)?.long_description || ''],
        ['Last changed', r => r.last_changed], ['Changed by', r => r.last_changed_by],
    ];
    const TABLE_CSV = [
        ['User id', r => r.user_id], ['Nick', r => r.nick], ['Section', r => r.section], ['Subsection', r => r.subsection], ['Permission', r => r.label],
        ['Permission name', r => r.permission_name], ['Description', r => r.description], ['Key', r => r.key], ['Label', r => r.key_label], ['Last changed', r => r.last_changed], ['Changed by', r => r.last_changed_by],
    ];

    /** the read only view: a plain table (one row per permission, same columns as the CSV) that pastes clean into Word or Excel */
    function permissionsTable(rows) {
        const table = el('table', {className: 'rjperm-table'});
        table.append(el('thead', {}, el('tr', {}, ...DIALOG_CSV.map(c => el('th', {scope: 'col', textContent: c[0]})))));
        table.append(el('tbody', {}, ...rows.map(r => el('tr', {}, ...DIALOG_CSV.map(c => el('td', {textContent: String(c[1](r) ?? '')}))))));
        return table;
    }

    /** selects the table and copies it: the browser puts the text (tab separated) and the html table in the clipboard */
    function copyTable(table) {
        const selection = getSelection();
        const range = document.createRange();
        range.selectNodeContents(table);
        selection.removeAllRanges();
        selection.addRange(range);
        document.execCommand('copy');
    }

    // ---------------------------------------------------------------- dialog
    /** the keys to choose from: radio buttons, a select when there are many. field.read returns the key chosen */
    function buildChoice(row, id, field) {
        if (row.values.length > 5) {
            const select = el('select', {id, ariaLabel: row.label});
            row.values.forEach(v => select.append(el('option', {value: v.key, textContent: optionText(v), selected: v.key === row.key, title: v.short_description})));
            field.read = () => select.value;
            return select;
        }
        const box = el('div', {className: 'rjperm-options', role: 'radiogroup', ariaLabel: row.label});
        const radios = row.values.map((v, i) => {
            const input = el('input', {type: 'radio', name: id, value: v.key, checked: v.key === row.key, id: i ? `${id}_${i}` : id});
            const color = colorProps(v.color);
            box.append(el('label', {className: 'rjperm-opt ' + (color.className || ''), style: color.style || '', htmlFor: input.id, title: v.short_description}, input, optionText(v)));
            return input;
        });
        field.read = () => (radios.find(r => r.checked) || {value: row.key}).value;
        return box;
    }

    const rjPermDialog = {
        loading: false,
        /**
         * @param {{user_id?: string, section?: string|string[], subsection?: string|string[], permission?: string|string[], mode?: 'view'|'edit'}} filter
         * user_id: the user whose permissions are shown, none: the current user.
         * mode view: read only even for a user that can edit (what Permiso::key() asks for a user with R/O). The server decides what the user can do
         */
        async open(filter) {
            if (this.loading) return; // double click while the list is being fetched
            this.loading = true;
            const {mode, user_id: userId = '', ...apiFilter} = filter || {};
            let data;
            try {
                data = await call('list', {user_id: userId, filter: apiFilter});
            } catch (e) { showError(e); return; } finally { this.loading = false; }
            try {
                this.show(data, mode, userId);
            } catch (e) { // an error building the dialog is shown, not lost
                document.querySelectorAll('dialog.rjperm-dialog:not([open])').forEach(d => d.remove());
                showError(e);
            }
        },

        /** builds and shows the dialog of the rows (apart from open() so that an error in it reaches showError) */
        show(data, mode, userId) {
            if (!data.rows.length) { alert('No permissions found'); return; }
            const canEdit = data.access === 'Edit' && mode !== 'view';
            const who = data.nick || userId;
            const dialog = dialogFrame((who ? 'Permissions of ' + who : 'Your permissions') + (canEdit ? '' : ' (read only)'));
            const form = el('form', {className: 'rjperm-form', noValidate: true});
            const cards = el('div', {className: 'rjperm-cards'});
            // a user that is not in the users select is left alone by the server: nothing is saved, nothing fails
            const note = el('div', {className: 'rjperm-note', role: 'status', hidden: data.known || !canEdit, textContent: 'This user is not in the list of users: nothing is saved here.'});
            cards.append(note);
            form.append(cards);
            const fields = [];     // {row, read(): the key, error}
            let lastGroup = null, group = null;

            if (!canEdit) cards.append(permissionsTable(data.rows.filter(r => !r.invalid)));
            (canEdit ? data.rows : []).forEach((row, i) => {
                const groupKey = row.section + '\u0000' + row.subsection;
                if (groupKey !== lastGroup) {
                    lastGroup = groupKey;
                    group = el('div', {className: 'rjperm-group'});
                    cards.append(el('fieldset', {}, el('legend', {textContent: [row.section, row.subsection].filter(Boolean).join(' › ') || 'General'}), group));
                }
                const id = 'rjperm_' + i;
                const error = el('div', {className: 'rjperm-error', role: 'alert'});
                const card = el('div', {className: 'rjperm-card'});
                const head = el('div', {className: 'rjperm-cardhead'}, el('label', {htmlFor: id, textContent: row.label || row.permission_name}));
                if (row.description || row.values.some(v => v.long_description)) {
                    const info = el('button', {type: 'button', className: 'rjperm-info', textContent: 'ⓘ', title: 'Description', ariaLabel: 'Description'});
                    info.addEventListener('click', () => showInfo(row));
                    head.append(info);
                }
                card.append(head);
                group.append(card);
                if (row.invalid) {
                    card.append(el('div', {className: 'rjperm-warn', textContent: 'The definition of this permission is not valid (see Permission::check()).'}));
                    return;
                }
                const field = {row, error, read: null};
                card.append(buildChoice(row, id, field));
                if (row.unknown) card.append(el('div', {className: 'rjperm-warn', textContent: 'It holds "' + row.saved + '", not one of the options: read as ' + row.no_permission + '.'}));
                if (row.saved !== null && row.last_changed) {
                    const edited = 'Last changed ' + row.last_changed + (row.last_changed_by ? ' by ' + row.last_changed_by : '');
                    card.append(el('div', {className: 'rjperm-edited', textContent: edited, title: edited}));
                }
                card.append(error);
                fields.push(field);
            });

            const buttons = el('div', {className: 'rjperm-buttons'});
            const close = el('button', {type: 'button', textContent: canEdit ? 'Cancel' : 'Close'});
            close.addEventListener('click', () => dialog.close());
            if (!canEdit) {
                const copyButton = el('button', {type: 'button', textContent: 'Copy table'});
                copyButton.addEventListener('click', () => { copyTable(cards.querySelector('table')); copyButton.textContent = 'Copied'; });
                const exportButton = el('button', {type: 'button', textContent: 'Export CSV'});
                exportButton.addEventListener('click', () => exportCsv(data.rows.filter(r => !r.invalid), DIALOG_CSV));
                buttons.append(copyButton, exportButton);
            }
            buttons.append(close);
            if (canEdit) {
                const save = el('button', {type: 'submit', className: 'rjperm-primary', textContent: 'Save'});
                buttons.append(save);
                form.addEventListener('submit', async ev => {
                    ev.preventDefault();
                    fields.forEach(f => f.error.textContent = '');
                    save.disabled = true;
                    try {
                        const changes = fields.map(f => ({permission_name: f.row.permission_name, permission: f.read()}));
                        const result = await call('save', {user_id: userId, changes});
                        if (!result.ok) {
                            fields.forEach(f => f.error.textContent = result.errors[f.row.permission_name] || '');
                            if (result.errors['*']) showError(new Error(result.errors['*']));
                            return;
                        }
                        if (result.skipped) { note.hidden = false; note.textContent = 'Not saved: this user is not in the list of users.'; return; }
                        dialog.close();
                        document.dispatchEvent(new CustomEvent('rjperm:saved', {detail: result.changed}));
                    } catch (e) { showError(e); } finally { save.disabled = false; }
                });
            }
            form.append(buttons);
            dialog.append(form);
            dialog.showModal();
        },
    };

    // ---------------------------------------------------------------- users of a permission (clasificame)
    const rjPermAssign = {
        loading: false,
        /** @param {{section?: string|string[], subsection?: string|string[], permission?: string|string[], mode?: 'view'|'edit'}} filter */
        async open(filter) {
            if (this.loading) return;
            this.loading = true;
            const {mode, ...apiFilter} = filter || {};
            let data;
            try {
                data = await call('assign', {filter: apiFilter});
            } catch (e) { showError(e); return; } finally { this.loading = false; }
            try {
                this.show(data, mode);
            } catch (e) { showError(e); }
        },

        /** the options of ClasificadorTabs: a tab per permission, the users in the keys of it (apart from open() so that an error in it reaches showError) */
        show(data, mode) {
            if (typeof ClasificadorTabs === 'undefined' || typeof Clasificador === 'undefined' || typeof Sortable === 'undefined')
                throw new Error('Error: clasificame (clasificador.js, clasificador_tabs.js) or SortableJS did not load.');
            if (!data.permissions.length) { alert('No permissions found'); return; }
            const canEdit = data.access === 'Edit' && mode !== 'view';
            // groups of users: move a whole group to a key, create and edit groups (any user that can see can use a group, Edit makes them)
            // groups of users, shared by every part of the system: clasificame's ClasificaGrupo, item_type usuarios. The server decides who edits them
            const groups = Clasificador.groupsApi({url: CLASIFICAME_GROUPS_URL, itemType: 'usuarios', canEdit});
            const tabs = data.permissions.map(p => {
                const keyOf = new Map(p.grants);
                return {
                    id: p.permission_name,
                    label: p.label,
                    clasificador: {
                        title: p.label,
                        resumen: p.description,
                        itemNoun: 'Users',
                        editable: canEdit,
                        buckets: p.values.map(v => ({id: v.key, label: optionText(v), title: v.short_description || v.long_description || v.label})),
                        defaultBucketId: p.no_permission,
                        fields: {id: 'user_id', label: 'nick', bucket: 'key'},
                        items: data.users.map(u => ({user_id: u.user_id, nick: u.nick, key: keyOf.get(u.user_id) ?? p.no_permission})),
                        groups,
                        texts: CLASIFICAME_TEXTS,
                    },
                };
            });
            ClasificadorTabs.openDialog({
                title: 'Users of ' + (tabs.length === 1 ? tabs[0].label : 'the permissions') + (canEdit ? '' : ' (read only)'),
                tabs,
                texts: CLASIFICAME_TABS_TEXTS,
                onSave: async unsaved => {
                    const changes = unsaved.flatMap(t => t.changes.map(c => ({permission_name: t.id, user_id: c.id, permission: c.to})));
                    const result = await call('assign_save', {changes});
                    if (!result.ok) throw new Error(result.errors.join(' · '));
                    document.dispatchEvent(new CustomEvent('rjperm:saved', {detail: result.changed}));
                },
            });
        },
    };

    const CLASIFICAME_TEXTS = {
        total: 'Total', showing: 'Showing', of: 'of', searchAll: '🔎 Search all', allTo: 'Move all visible to', visibleTo: 'Move the visible ones of this list to',
        sortableHint: 'Drag to reorder', save: 'Save', cancel: 'Cancel', close: 'Close', readOnly: 'Read only', itemLocked: 'This item cannot be moved',
        group: 'Group', groupChoose: '— Choose a group —', sendTo: 'Send the group to…', groupEdit: 'Edit group', groupNew: 'New group', groupName: 'Name of the group',
        groupIn: 'In the group', groupInLabel: 'Yes', groupOut: 'Out of the group', groupOutLabel: 'No', groupNotHere: 'members of the group are not shown here and are kept',
        groupDelete: 'Delete group', groupDeleteConfirm: 'Delete the group?', groupSaved: 'Group saved', groupDeleted: 'Group deleted', groupNeedsName: 'Write the name of the group',
        groupNeedsItems: 'Move at least one user to «In the group»',
        notMoved: 'were not moved', error: 'Unexpected error, try again later.',
    };
    const CLASIFICAME_TABS_TEXTS = {
        save: 'Save', saved: 'Changes saved', undo: 'Undo this tab', close: 'Close', unsaved: 'Unsaved changes', closeQuestion: 'There are unsaved changes.',
        saveAndClose: 'Save and close', closeWithoutSaving: 'Close without saving', keepEditing: 'Keep editing', error: 'Unexpected error, try again later.',
    };

    // ---------------------------------------------------------------- main page table
    /** Pick a user from the project's users select and open all of their permissions. */
    function userPicker(id) {
        const picker = el('input', {type: 'text', className: 'rjperm-picker', placeholder: 'Add user… (type a nick)', ariaLabel: 'Choose a user', autocomplete: 'off'});
        picker.setAttribute('list', id);
        const pickable = el('datalist', {id});
        const pickIds = new Map();
        let pickTimer = 0, request = 0;
        picker.addEventListener('input', () => {
            clearTimeout(pickTimer);
            const current = ++request;
            if (pickIds.has(picker.value)) {
                rjPermDialog.open({user_id: pickIds.get(picker.value)});
                picker.value = '';
                return;
            }
            pickTimer = setTimeout(async () => {
                try {
                    const found = await call('users', {search: picker.value.trim()});
                    if (current !== request) return;
                    pickIds.clear();
                    pickable.replaceChildren(...found.users.map(u => {
                        pickIds.set(u.nick, u.user_id);
                        return el('option', {value: u.nick});
                    }));
                } catch (e) { if (current === request) showError(e); }
            }, 250);
        });
        return [picker, pickable];
    }

    /** a grants row is one user and one permission: rjid is the index of the table (rjTabSelect remembers the marked rows by it) */
    const keyed = rows => rows.map(r => ({...r, rjid: r.user_id + '\u0000' + r.permission_name}));

    /** Two independent controls for the optional permission columns. */
    function permissionColumnButtons(getTable) {
        return [['permission_name', 'permission name', false], ['description', 'description', true]].map(([field, label, initial]) => {
            let visible = initial;
            const button = el('button', {type: 'button', className: 'rjperm-export'});
            const update = () => {
                button.textContent = (visible ? 'Hide ' : 'Show ') + label;
                button.setAttribute('aria-pressed', String(visible));
            };
            button.addEventListener('click', () => {
                visible = !visible;
                if (visible) getTable().showColumn(field); else getTable().hideColumn(field);
                update();
            });
            update();
            return button;
        });
    }

    const descriptionColumn = () => ({title: 'Description', field: 'description', minWidth: 180, widthGrow: 2, variableHeight: true,
        headerFilter: 'input', headerFilterFunc: (hv, cv) => filterTest(hv, cv),
        formatter: cell => el('span', {className: 'rjperm-description', textContent: cell.getValue() || ''})});

    function printButton(getTable) {
        const button = el('button', {type: 'button', className: 'rjperm-export', textContent: 'Print / Save as PDF'});
        button.addEventListener('click', () => getTable().print('active', false, {rowHeaders: false, columnCalcs: false}));
        return button;
    }

    const rjPermTable = {
        table: null,
        access: '',

        async init(container) {
            if (typeof Tabulator === 'undefined' || typeof rjTabSelect === 'undefined') { container.append(errorNode(new Error('Error: the table library (Tabulator, rjTabSelect) did not load.'))); return; }
            let data;
            try {
                data = await call('grants');
            } catch (e) { container.append(errorNode(e)); return; }
            try {
                this.build(container, data);
            } catch (e) { container.append(errorNode(e)); } // an error building the table is shown, not lost
        },

        /** builds the table (apart from init() so that an error in it reaches errorNode) */
        build(container, data) {
            this.access = data.access;
            const canEdit = data.access === 'Edit';
            const textFilter = (headerValue, cellValue) => filterTest(headerValue, cellValue);
            const text = (field) => ({field, headerFilter: 'input', headerFilterFunc: textFilter});

            const columns = [
                {
                    title: '', width: canEdit ? 190 : 150, headerSort: false, hozAlign: 'center',
                    formatter: () => el('span', {className: 'rjperm-actions'},
                        el('button', {type: 'button', className: 'rjperm-open', textContent: canEdit ? 'Edit' : 'View', title: 'The permissions of this user'}),
                        el('button', {type: 'button', className: 'rjperm-history', textContent: '🕘', title: 'History of this permission of this user', ariaLabel: 'History'}),
                        el('button', {type: 'button', className: 'rjperm-users-view', textContent: '👥', title: 'View the users of this permission', ariaLabel: 'View the users of this permission'}),
                        canEdit ? el('button', {type: 'button', className: 'rjperm-users-edit', textContent: '✎', title: 'Assign users to this permission', ariaLabel: 'Assign users to this permission'}) : null),
                    cellClick: (ev, cell) => {
                        const button = ev.target.closest('button');
                        if (!button) return;
                        const row = cell.getData();
                        if (button.classList.contains('rjperm-history')) showHistory(row);
                        else if (button.classList.contains('rjperm-users-view')) rjPermAssign.open({permission: row.permission_name, mode: 'view'});
                        else if (button.classList.contains('rjperm-users-edit')) rjPermAssign.open({permission: row.permission_name});
                        else rjPermDialog.open({user_id: row.user_id, permission: row.permission_name});
                    },
                },
                {title: '#', formatter: 'rownum', width: 50, headerSort: false, hozAlign: 'right'},
                {title: 'Nick', ...text('nick'), minWidth: 100, widthGrow: 1},
                {title: 'Section', ...text('section'), minWidth: 90, widthGrow: 1},
                {title: 'Subsection', ...text('subsection'), minWidth: 90, widthGrow: 1},
                {title: 'Permission', ...text('label'), minWidth: 140, widthGrow: 2},
                {title: 'Permission name', ...text('permission_name'), visible: false, minWidth: 120, widthGrow: 1},
                descriptionColumn(),
                {
                    title: 'Has', field: 'key_label', minWidth: 120, widthGrow: 1,
                    headerFilter: 'input',
                    headerFilterFunc: (hv, rv, row) => filterTest(hv, row.key_label + ' ' + row.key),
                    formatter: cell => {
                        const row = cell.getData();
                        return valueNode({label: row.key_label, icon: row.icon, color: row.color, short_description: row.key}, row.key);
                    },
                },
                {title: 'Last changed', ...text('last_changed'), minWidth: 160, widthGrow: 1},
                {title: 'Changed by', ...text('last_changed_by'), minWidth: 90, widthGrow: 1},
            ];

            const [picker, pickable] = userPicker('rjperm_users');
            const search = el('input', {type: 'search', className: 'rjperm-search', placeholder: 'Search', ariaLabel: 'Search permissions'});
            const exportButton = el('button', {type: 'button', className: 'rjperm-export', textContent: 'Export CSV'});
            const legend = el('div', {className: 'rjperm-legend', textContent: 'The permissions each user has been given (a user without a row has the no permission key). Column filters: text (contains) · >5 >=5 <b <=b =x !=x (numbers as numbers, text alphabetically: aba < boat) · !x (does not contain) · a..c (between, included). Shift + click a header to sort by several columns.'});
            container.before(el('div', {className: 'rjperm-toolbar'}, picker, pickable, search, ...permissionColumnButtons(() => this.table), exportButton, printButton(() => this.table)), legend);
            let words = [];
            const searchFilter = row => { // addFilter / removeFilter: setFilter would drop the marked / unmarked view of rjTabSelect
                const haystack = norm([row.nick, row.section, row.subsection, row.label, row.permission_name, row.description, row.key_label, row.key].join(' '));
                return words.every(w => haystack.includes(w));
            };
            search.addEventListener('input', () => {
                const had = words.length > 0;
                words = norm(search.value).split(/\s+/).filter(Boolean);
                if (!words.length) { if (had) this.table.removeFilter(searchFilter); return; }
                if (had) this.table.refreshFilter(); else this.table.addFilter(searchFilter);
            });
            exportButton.addEventListener('click', () => exportCsv(this.table.getData('active'), TABLE_CSV));

            this.table = rjTabSelect(container, {
                data: keyed(data.rows),
                index: 'rjid',
                layout: 'fitColumns',
                movableColumns: true,
                maxHeight: '75vh',
                printHeader: '<h1>Permissions by assignment</h1>',
                columns,
                initialSort: [{column: 'section', dir: 'asc'}, {column: 'subsection', dir: 'asc'}, {column: 'label', dir: 'asc'}, {column: 'nick', dir: 'asc'}],
                placeholder: 'No permission has been given yet',
            }, {sumCols: {nick: {f: 'count'}}}).table;
            document.addEventListener('rjperm:saved', () => this.reload());
        },

        async reload() {
            const data = await call('grants');
            this.table.replaceData(keyed(data.rows));
        },
    };

    // ---------------------------------------------------------------- users and their granted permissions
    const usersFromGrants = rows => {
        const users = new Map();
        rows.forEach(row => {
            if (row.is_none || row.key === '') return;
            if (!users.has(row.user_id)) users.set(row.user_id, {user_id: row.user_id, nick: row.nick, permissions: []});
            const user = users.get(row.user_id);
            if (!user.nick && row.nick) user.nick = row.nick;
            user.permissions.push(row);
        });
        return Array.from(users.values(), user => ({...user, permissionsText: user.permissions.map(row => [row.section, row.subsection, row.label].filter(Boolean).join(' › ') + ': ' + row.key_label).join(' · ')}));
    };

    function userPermissionsList(cell, interactive = true) {
        const permissions = cell.getData().permissions;
        const details = el('details', {className: 'rjperm-user-permissions', open: true},
            el('summary', {textContent: permissions.length + (permissions.length === 1 ? ' permission' : ' permissions')}));
        const sections = new Map();
        permissions.forEach(row => {
            if (!sections.has(row.section)) sections.set(row.section, new Map());
            const subsections = sections.get(row.section);
            if (!subsections.has(row.subsection)) subsections.set(row.subsection, []);
            subsections.get(row.subsection).push(row);
        });
        const list = el('div', {className: 'rjperm-user-sections'});
        sections.forEach((subsections, section) => {
            const sectionList = el('ul');
            subsections.forEach((rows, subsection) => {
                const target = subsection ? el('ul') : sectionList;
                rows.forEach(row => target.append(el('li', {}, row.label + ': ',
                    valueNode({label: row.key_label, icon: row.icon, color: row.color, short_description: row.key}, row.key))));
                if (subsection) sectionList.append(el('li', {}, el('span', {className: 'rjperm-user-group', textContent: subsection}), target));
            });
            list.append(el('div', {className: 'rjperm-user-section'}, el('strong', {textContent: section || 'General'}), sectionList));
        });
        details.append(list);
        if (interactive) details.addEventListener('toggle', () => cell.getRow().normalizeHeight());
        return details;
    }

    const rjPermUsers = {
        table: null,
        async init(container) {
            if (typeof Tabulator === 'undefined' || typeof rjTabSelect === 'undefined') { container.append(errorNode(new Error('Error: the table library (Tabulator, rjTabSelect) did not load.'))); return; }
            try {
                const data = await call('grants');
                const [picker, pickable] = userPicker('rjperm_users_by_user');
                const search = el('input', {type: 'search', className: 'rjperm-search', placeholder: 'Search users or permissions', ariaLabel: 'Search users or permissions'});
                const exportButton = el('button', {type: 'button', className: 'rjperm-export', textContent: 'Export CSV'});
                exportButton.addEventListener('click', () => exportCsv(this.table.getData('active'),
                    [['Nick', row => row.nick], ['Permissions', row => row.permissionsText]], 'users_permissions.csv'));
                container.before(el('div', {className: 'rjperm-toolbar'}, picker, pickable, search, exportButton, printButton(() => this.table)),
                    el('div', {className: 'rjperm-legend', textContent: 'Users with at least one granted permission. Permissions not listed mean no permission.'}));
                const text = field => ({field, headerFilter: 'input', headerFilterFunc: (hv, cv) => filterTest(hv, cv)});
                this.table = rjTabSelect(container, {
                    data: usersFromGrants(data.rows), index: 'user_id', layout: 'fitColumns', movableColumns: true, height: '100%',
                    printHeader: '<h1>Users and permissions</h1>',
                    columns: [
                        {title: '', width: 90, headerSort: false, formatter: () => el('span', {className: 'rjperm-actions'}, el('button', {type: 'button', textContent: data.access === 'Edit' ? 'Edit' : 'View'})),
                            cellClick: (ev, cell) => { if (ev.target.closest('button')) rjPermDialog.open({user_id: cell.getData().user_id}); }},
                        {title: 'Nick', ...text('nick'), minWidth: 120, widthGrow: 1},
                        {title: 'Permissions', ...text('permissionsText'), minWidth: 220, widthGrow: 4, variableHeight: true,
                            formatter: userPermissionsList, formatterPrint: cell => userPermissionsList(cell, false)},
                    ],
                    initialSort: [{column: 'nick', dir: 'asc'}], placeholder: 'No user has a permission yet',
                }, {sumCols: {nick: {f: 'count'}}}).table;
                let words = [];
                const searchFilter = row => words.every(word => norm([row.nick, row.permissionsText].join(' ')).includes(word));
                search.addEventListener('input', () => {
                    const had = words.length > 0;
                    words = norm(search.value).split(/\s+/).filter(Boolean);
                    if (!words.length) { if (had) this.table.removeFilter(searchFilter); return; }
                    if (had) this.table.refreshFilter(); else this.table.addFilter(searchFilter);
                });
                document.addEventListener('rjperm:saved', async () => {
                    try { this.table.replaceData(usersFromGrants((await call('grants')).rows)); }
                    catch (e) { showError(e); }
                });
            } catch (e) { container.append(errorNode(e)); }
        },
    };

    // ---------------------------------------------------------------- page of the defined permissions
    const DEFINED_CSV = [
        ['Section', r => r.section], ['Subsection', r => r.subsection], ['Permission', r => r.label], ['Permission name', r => r.permission_name], ['Description', r => r.description],
        ['Keys', r => r.values.map(v => v.key).join(' | ')], ['No permission key', r => r.no_permission], ['# of Users', r => r.users],
    ];
    const rjPermDefined = {
        table: null,

        async init(container) {
            if (typeof Tabulator === 'undefined' || typeof rjTabSelect === 'undefined') { container.append(errorNode(new Error('Error: the table library (Tabulator, rjTabSelect) did not load.'))); return; }
            let data;
            try {
                data = await call('definitions');
            } catch (e) { container.append(errorNode(e)); return; }
            try {
                this.build(container, data);
            } catch (e) { container.append(errorNode(e)); }
        },

        build(container, data) {
            const canEdit = data.access === 'Edit';
            const text = field => ({field, headerFilter: 'input', headerFilterFunc: (hv, cv) => filterTest(hv, cv)});
            const columns = [
                {
                    title: '', width: canEdit ? 110 : 70, headerSort: false, hozAlign: 'center',
                    formatter: cell => cell.getData().invalid ? '' : el('span', {className: 'rjperm-actions'},
                        el('button', {type: 'button', className: 'rjperm-users-view', textContent: '👥', title: 'View the users of this permission', ariaLabel: 'View the users of this permission'}),
                        canEdit ? el('button', {type: 'button', className: 'rjperm-users-edit', textContent: '✎', title: 'Assign users to this permission', ariaLabel: 'Assign users to this permission'}) : null),
                    cellClick: (ev, cell) => {
                        const button = ev.target.closest('button');
                        if (!button) return;
                        const name = cell.getData().permission_name;
                        rjPermAssign.open(button.classList.contains('rjperm-users-edit') ? {permission: name} : {permission: name, mode: 'view'});
                    },
                },
                {title: '#', formatter: 'rownum', width: 50, headerSort: false, hozAlign: 'right'},
                {title: 'Section', ...text('section'), minWidth: 90, widthGrow: 1},
                {title: 'Subsection', ...text('subsection'), minWidth: 90, widthGrow: 1},
                {title: 'Permission', ...text('label'), minWidth: 140, widthGrow: 2},
                {title: 'Permission name', ...text('permission_name'), visible: false, minWidth: 120, widthGrow: 1},
                descriptionColumn(),
                {
                    title: 'Keys', field: 'values', headerSort: false, minWidth: 160, widthGrow: 3,
                    headerFilter: 'input', headerFilterFunc: (hv, cv, row) => filterTest(hv, row.values.map(v => v.key + ' ' + v.label).join(' ')),
                    formatter: cell => {
                        const row = cell.getData();
                        if (row.invalid) return el('span', {className: 'rjperm-warn', textContent: 'The definition is not valid (see Permission::check())'});
                        const box = el('span', {});
                        row.values.forEach(v => box.append(valueNode(v, v.key), ' '));
                        return box;
                    },
                },
                {title: 'No permission', ...text('no_permission'), minWidth: 100, widthGrow: 1},
                {title: '# of Users', field: 'users', hozAlign: 'right', headerFilter: 'input', headerFilterFunc: (hv, cv) => filterTest(hv, cv), minWidth: 90},
            ];
            const search = el('input', {type: 'search', className: 'rjperm-search', placeholder: 'Search', ariaLabel: 'Search permissions'});
            const exportButton = el('button', {type: 'button', className: 'rjperm-export', textContent: 'Export CSV'});
            const legend = el('div', {className: 'rjperm-legend', textContent: 'The defined permissions. ' + (canEdit ? '✎ assigns users to the keys of a permission, 👥 shows them. ' : '👥 shows the users of a permission. ') + 'Users: how many have a key other than the no permission key.'});
            container.before(el('div', {className: 'rjperm-toolbar'}, search, ...permissionColumnButtons(() => this.table), exportButton, printButton(() => this.table)), legend);
            let words = [];
            const searchFilter = row => { // addFilter / removeFilter: setFilter would drop the marked / unmarked view of rjTabSelect
                const haystack = norm([row.section, row.subsection, row.label, row.permission_name, row.description, ...row.values.map(v => v.key + ' ' + v.label)].join(' '));
                return words.every(w => haystack.includes(w));
            };
            search.addEventListener('input', () => {
                const had = words.length > 0;
                words = norm(search.value).split(/\s+/).filter(Boolean);
                if (!words.length) { if (had) this.table.removeFilter(searchFilter); return; }
                if (had) this.table.refreshFilter(); else this.table.addFilter(searchFilter);
            });
            exportButton.addEventListener('click', () => exportCsv(this.table.getData('active'), DEFINED_CSV, 'defined_permissions.csv'));
            this.table = rjTabSelect(container, {
                data: data.rows,
                index: 'permission_name',
                layout: 'fitColumns',
                movableColumns: true,
                maxHeight: '75vh',
                printHeader: '<h1>Defined permissions</h1>',
                columns,
                initialSort: [{column: 'section', dir: 'asc'}, {column: 'label', dir: 'asc'}],
                placeholder: 'No permission has been defined yet',
            }, {sumCols: {label: {f: 'count'}, users: {decimals: 0}}}).table;
            document.addEventListener('rjperm:saved', () => this.reload());
        },

        async reload() {
            const data = await call('definitions');
            this.table.replaceData(data.rows);
        },
    };

    document.addEventListener('click', ev => {
        const assign = ev.target.closest('[data-rjperm-assign]');
        if (assign) {
            ev.preventDefault();
            let filter;
            try { filter = JSON.parse(assign.dataset.rjpermAssign || '{}'); } catch (e) { filter = {}; }
            rjPermAssign.open(filter && typeof filter === 'object' ? filter : {});
            return;
        }
        const trigger = ev.target.closest('[data-rjperm-filter]');
        if (!trigger) return;
        ev.preventDefault();
        let filter;
        try { filter = JSON.parse(trigger.dataset.rjpermFilter || '{}'); } catch (e) { filter = {}; }
        rjPermDialog.open(filter && typeof filter === 'object' ? filter : {});
    });

    window.rjPermDialog = rjPermDialog;
    window.rjPermAssign = rjPermAssign;
    window.rjPermTable = rjPermTable;
    window.rjPermUsers = rjPermUsers;
    window.rjPermDefined = rjPermDefined;
})();
