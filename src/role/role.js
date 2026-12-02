/**
 * Roles UI. Vanilla js, self contained. The page (index.php) is rjRolePage: tabs Roles (create, change, delete), Roles › users, Roles › permissions,
 * Permissions › roles and Users › roles, every one a Tabulator with the select column (rjTabSelect), search, column filters, sort and Export CSV.
 * Dialogs usable from any page that loads role.css and this file:
 *   rjRoleDialog.open({user_id: '42', section: 'Content'});   // the key: the roles of a user and the permissions they give; Edit changes the roles. No user_id: the current user
 *   rjRoleUsers.open({role: ['Editors', 3]});                 // the users in and out of the roles (clasificame, one tab per role; needs Sortable and clasificame's files)
 *   rjRolePermissions.open({role_id: 3});                     // the key of every permission a role gives
 *   rjRoleEdit.open(role | null);                             // create or change a role
 * Any element with data-rjrole-filter='{"user_id":"42","section":"Content"}' opens rjRoleDialog on click, data-rjrole-assign='{"role":["Editors"]}'
 * opens rjRoleUsers; nothing to wire. PHP: Role::key() and Role::keyUsers() print those buttons. "mode":"view" makes a dialog read only.
 * Fires document event 'rjrole:saved' after a successful save.
 */
(function () {
    'use strict';
    if (window.rjRolePage) return; // loaded twice

    const API_URL = new URL('api.php', document.currentScript.src).href;
    const CLASIFICAME_GROUPS_URL = new URL('../clasificame/src/index.php', document.currentScript.src).href; // every feature is at src/<feature>/
    const WRITES = ['role_save', 'role_delete', 'assign_save', 'permissions_save', 'user_save'];

    const norm = s => String(s ?? '').normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();

    async function call(action, data = {}) {
        const doing = WRITES.includes(action) ? 'writing' : 'reading';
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
            console.error('rjrole: the server did not answer JSON, HTTP ' + response.status, text.slice(0, 2000));
            throw Object.assign(new Error('Error ' + doing + ' roles (HTTP ' + response.status + ').'), {detail: 'HTTP ' + response.status + ', the server did not answer JSON' + (text ? ':\n' + text.slice(0, 2000) : ' (empty answer: a PHP fatal or parse error, see the server error log)')});
        }
        if (json.error) {
            if (json.detail) console.error('rjrole: ' + json.error, json.detail); // the server sends it unless the context says details false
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
        return ['Roles error: ' + error.message, 'Page: ' + location.href, 'When: ' + new Date().toString(), 'Browser: ' + navigator.userAgent, detail && 'Details:\n' + detail].filter(Boolean).join('\n');
    }

    /** what happened as text on the page, with the technical detail and a button that copies a report for the team */
    function errorNode(error) {
        const node = el('div', {className: 'rjrole-error', role: 'alert'}, el('strong', {textContent: error.message}));
        const report = el('textarea', {className: 'rjrole-report', readOnly: true, rows: 8, value: errorReport(error), ariaLabel: 'Error report'});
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
        const dialog = el('dialog', {className: 'rjrole-dialog'});
        const close = el('button', {type: 'button', className: 'rjrole-x', textContent: '×', title: 'Close', ariaLabel: 'Close'});
        close.addEventListener('click', () => dialog.close());
        const bar = el('div', {className: 'rjrole-titlebar'}, el('span', {className: 'rjrole-title', textContent: title}), close);
        dialog.append(bar);
        makeDraggable(dialog, bar);
        dialog.addEventListener('close', () => dialog.remove());
        document.body.append(dialog);
        return dialog;
    }

    /** a dialog with a body and a Close button: the html or node given */
    function showDialog(title, body) {
        const dialog = dialogFrame(title);
        const close = el('button', {type: 'button', textContent: 'Close'});
        close.addEventListener('click', () => dialog.close());
        dialog.append(el('div', {className: 'rjrole-form'}, el('div', {className: 'rjrole-cards'}, body), el('div', {className: 'rjrole-buttons'}, close)));
        dialog.showModal();
        return dialog;
    }

    /** an error that happened with no dialog open: shown in a dialog, not a popup */
    const showError = error => showDialog('Error', errorNode(error));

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

    /** downloads rows as CSV (UTF-8 with BOM for Excel) */
    function exportCsv(rows, columns, filename) {
        const lines = [columns.map(c => csvCell(c[0])).join(',')];
        rows.forEach(r => lines.push(columns.map(c => csvCell(c[1](r))).join(',')));
        const blob = new Blob(['﻿' + lines.join('\r\n')], {type: 'text/csv;charset=utf-8'});
        const link = el('a', {href: URL.createObjectURL(blob), download: filename});
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }

    /** a plain table (same columns as a CSV) that pastes clean into Word or Excel */
    function plainTable(rows, columns) {
        const table = el('table', {className: 'rjrole-table'});
        table.append(el('thead', {}, el('tr', {}, ...columns.map(c => el('th', {scope: 'col', textContent: c[0]})))));
        table.append(el('tbody', {}, ...rows.map(r => el('tr', {}, ...columns.map(c => el('td', {textContent: String(c[1](r) ?? '')}))))));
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

    // ---------------------------------------------------------------- what a key of allowed_values looks like
    const COLORS = {red: 'rjrole-red', green: 'rjrole-green', amber: 'rjrole-amber', orange: 'rjrole-amber', yellow: 'rjrole-amber', blue: 'rjrole-blue', gray: 'rjrole-gray', grey: 'rjrole-gray'};

    /** class (named colors, they follow the dark mode) and style (#rgb, #rrggbb) of a color of allowed_values; anything else is ignored */
    function colorProps(color) {
        const c = String(color || '').trim().toLowerCase();
        if (COLORS[c]) return {className: COLORS[c]};
        if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(c)) return {className: 'rjrole-hex', style: 'color:' + c};
        return {};
    }

    /** icon (text, an emoji) and label of a key */
    const optionText = v => (v.icon ? v.icon + ' ' : '') + v.label;

    /** a key, colored: {key_label, color, icon, short_description} */
    function keyNode(row) {
        const color = colorProps(row.color);
        return el('span', {className: 'rjrole-value ' + (color.className || ''), style: color.style || '', textContent: (row.icon ? row.icon + ' ' : '') + (row.key_label || row.key), title: row.short_description || ''});
    }

    /** the description of a permission, and what each key means, in a popup */
    function showPermissionInfo(row) {
        const list = el('ul', {});
        (row.values || []).forEach(v => list.append(el('li', {}, el('strong', {textContent: optionText(v)}), v.key !== v.label ? ' (' + v.key + ')' : '',
            (v.long_description || v.short_description) ? ': ' + (v.long_description || v.short_description) : '')));
        showDialog(row.label || row.permission_name, el('div', {className: 'rjrole-info-text'}, row.description || '', list));
    }

    /** what changed in a row of role, role_user or permission_role: the table of the history feature (needs ../history/history.css) */
    async function showHistory(table, pk, title) {
        let data;
        try {
            data = await call('history', {table, pk});
        } catch (e) { showError(e); return; }
        const body = el('div', {});
        if (data.html) body.innerHTML = data.html; // built and escaped by the server (History::render)
        else body.textContent = 'No changes recorded.';
        showDialog('History of ' + title, body);
    }

    const actionButton = (className, text, title) => el('button', {type: 'button', className, textContent: text, title, ariaLabel: title});
    const saved = detail => document.dispatchEvent(new CustomEvent('rjrole:saved', {detail}));

    // ---------------------------------------------------------------- a role: create, change, delete
    const rjRoleEdit = {
        /** @param {{role_id: number, role: string, description: string, is_admin?: boolean}|null} role null: a new role */
        open(role) {
            const isNew = !role || !role.role_id;
            const dialog = dialogFrame(isNew ? 'New role' : 'Role ' + role.role);
            const form = el('form', {className: 'rjrole-form', noValidate: true});
            const name = el('input', {type: 'text', id: 'rjrole_name', maxLength: 64, required: true, value: role?.role || '', autocomplete: 'off'});
            const description = el('textarea', {id: 'rjrole_description', value: role?.description || ''});
            const nameError = el('div', {className: 'rjrole-error', role: 'alert'});
            const error = el('div', {className: 'rjrole-error', role: 'alert'});
            const cards = el('div', {className: 'rjrole-cards'},
                el('div', {className: 'rjrole-field'}, el('label', {htmlFor: 'rjrole_name', textContent: 'Name'}), name, nameError),
                el('div', {className: 'rjrole-field'}, el('label', {htmlFor: 'rjrole_description', textContent: 'Description: what the role is about'}), description),
                error);
            const cancel = el('button', {type: 'button', textContent: 'Cancel'});
            cancel.addEventListener('click', () => dialog.close());
            const save = el('button', {type: 'submit', className: 'rjrole-primary', textContent: 'Save'});
            form.addEventListener('submit', async ev => {
                ev.preventDefault();
                nameError.textContent = error.textContent = '';
                save.disabled = true;
                try {
                    const result = await call('role_save', {role: {role_id: role?.role_id || 0, role: name.value, description: description.value}});
                    if (!result.ok) {
                        nameError.textContent = result.errors.role || '';
                        error.textContent = result.errors['*'] || '';
                        return;
                    }
                    dialog.close();
                    saved({role_id: result.role_id});
                } catch (e) { showError(e); } finally { save.disabled = false; }
            });
            form.append(cards, el('div', {className: 'rjrole-buttons'}, cancel, save));
            dialog.append(form);
            dialog.showModal();
            name.focus();
        },

        /** asks, then deletes the role with its users and its permissions */
        async remove(role) {
            if (!confirm('Delete the role ' + role.role + '?' + (role.users ? ' Its ' + role.users + ' user(s) lose what it gives.' : ''))) return;
            try {
                const result = await call('role_delete', {role_id: role.role_id});
                if (!result.ok) { showError(new Error(result.errors['*'] || 'Not deleted')); return; }
                saved({deleted: role.role_id});
            } catch (e) { showError(e); }
        },
    };

    // ---------------------------------------------------------------- the users of a role (clasificame)
    const rjRoleUsers = {
        loading: false,
        /** @param {{role?: string|number|Array, mode?: 'view'|'edit'}} filter role: names or ids, none: every role */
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

        /** the options of ClasificadorTabs: a tab per role, the users in it and out of it (apart from open() so that an error in it reaches showError) */
        show(data, mode) {
            if (typeof ClasificadorTabs === 'undefined' || typeof Clasificador === 'undefined' || typeof Sortable === 'undefined')
                throw new Error('Error: clasificame (clasificador.js, clasificador_tabs.js) or SortableJS did not load.');
            if (!data.roles.length) { alert('No roles found'); return; }
            const canEdit = data.access === 'Edit' && mode !== 'view';
            // groups of users, shared by every part of the system: clasificame's ClasificaGrupo, item_type usuarios. The server decides who edits them
            const groups = Clasificador.groupsApi({url: CLASIFICAME_GROUPS_URL, itemType: 'usuarios', canEdit});
            const tabs = data.roles.map(r => {
                const members = new Set(r.members);
                return {
                    id: String(r.role_id),
                    label: r.role,
                    clasificador: {
                        title: r.role,
                        resumen: r.description,
                        itemNoun: 'Users',
                        editable: canEdit,
                        buckets: [{id: 'in', label: 'In the role'}, {id: 'out', label: 'Not in the role'}],
                        defaultBucketId: 'out',
                        fields: {id: 'user_id', label: 'nick', bucket: 'where'},
                        // the acting user cannot take themself out of Administrators: the server refuses it, the widget says it before
                        items: data.users.map(u => ({user_id: u.user_id, nick: u.nick, where: members.has(u.user_id) ? 'in' : 'out',
                            isLocked: r.is_admin && u.user_id === data.user_id && members.has(u.user_id), lockedReason: 'You cannot take yourself out of Administrators'})),
                        groups,
                        texts: CLASIFICAME_TEXTS,
                    },
                };
            });
            ClasificadorTabs.openDialog({
                title: 'Users of ' + (tabs.length === 1 ? tabs[0].label : 'the roles') + (canEdit ? '' : ' (read only)'),
                tabs,
                texts: CLASIFICAME_TABS_TEXTS,
                onSave: async unsaved => {
                    const changes = unsaved.flatMap(t => t.changes.map(c => ({role_id: Number(t.id), user_id: c.id, member: c.to === 'in'})));
                    const result = await call('assign_save', {changes});
                    if (!result.ok) throw new Error(result.errors.join(' · '));
                    saved(result.changed);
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

    // ---------------------------------------------------------------- the permissions of a role
    /** the keys to choose from: radio buttons, a select when there are many. field.read returns the key chosen */
    function buildChoice(row, id, field) {
        if (row.values.length > 5) {
            const select = el('select', {id, ariaLabel: row.label});
            row.values.forEach(v => select.append(el('option', {value: v.key, textContent: optionText(v), selected: v.key === row.key, title: v.short_description})));
            field.read = () => select.value;
            return select;
        }
        const box = el('div', {className: 'rjrole-options', role: 'radiogroup', ariaLabel: row.label});
        const radios = row.values.map((v, i) => {
            const input = el('input', {type: 'radio', name: id, value: v.key, checked: v.key === row.key, id: i ? `${id}_${i}` : id});
            const color = colorProps(v.color);
            box.append(el('label', {className: 'rjrole-opt ' + (color.className || ''), style: color.style || '', htmlFor: input.id, title: v.short_description}, input, optionText(v)));
            return input;
        });
        field.read = () => (radios.find(r => r.checked) || {value: row.key}).value;
        return box;
    }

    const PERMISSIONS_CSV = [
        ['Section', r => r.section], ['Subsection', r => r.subsection], ['Permission', r => r.label], ['Permission name', r => r.permission_name],
        ['Key', r => r.key], ['Label', r => r.key_label], ['Last changed', r => r.last_changed], ['Changed by', r => r.last_changed_by],
    ];

    const rjRolePermissions = {
        loading: false,
        /** @param {{role_id: number, mode?: 'view'|'edit'}} filter */
        async open(filter) {
            if (this.loading) return;
            this.loading = true;
            let data;
            try {
                data = await call('permissions', {role_id: filter.role_id});
            } catch (e) { showError(e); return; } finally { this.loading = false; }
            try {
                this.show(data, filter.mode);
            } catch (e) { showError(e); }
        },

        show(data, mode) {
            if (!data.rows.length) { alert('No permissions defined'); return; }
            const canEdit = data.access === 'Edit' && mode !== 'view';
            const dialog = dialogFrame('Permissions of ' + data.role.role + (canEdit ? '' : ' (read only)'));
            const form = el('form', {className: 'rjrole-form', noValidate: true});
            const cards = el('div', {className: 'rjrole-cards'});
            form.append(cards);
            const fields = [];
            let lastGroup = null, group = null;
            if (!canEdit) cards.append(plainTable(data.rows.filter(r => !r.invalid), PERMISSIONS_CSV));
            (canEdit ? data.rows : []).forEach((row, i) => {
                const groupKey = row.section + '\u0000' + row.subsection;
                if (groupKey !== lastGroup) {
                    lastGroup = groupKey;
                    group = el('div', {className: 'rjrole-group'});
                    cards.append(el('fieldset', {}, el('legend', {textContent: [row.section, row.subsection].filter(Boolean).join(' › ') || 'General'}), group));
                }
                const id = 'rjrole_p' + i;
                const error = el('div', {className: 'rjrole-error', role: 'alert'});
                const card = el('div', {className: 'rjrole-card'});
                const head = el('div', {className: 'rjrole-cardhead'}, el('label', {htmlFor: id, textContent: row.label}));
                if (row.description || row.values.some(v => v.long_description)) {
                    const info = actionButton('rjrole-info', 'ⓘ', 'Description');
                    info.addEventListener('click', () => showPermissionInfo(row));
                    head.append(info);
                }
                card.append(head);
                group.append(card);
                if (row.invalid) {
                    card.append(el('div', {className: 'rjrole-warn', textContent: 'The definition of this permission is not valid (see Permission::check()).'}));
                    return;
                }
                const field = {row, error, read: null};
                card.append(buildChoice(row, id, field));
                if (row.unknown) card.append(el('div', {className: 'rjrole-warn', textContent: 'It holds "' + row.saved + '", not one of the options: read as ' + row.no_permission + '.'}));
                if (row.saved !== null && row.last_changed) {
                    const edited = 'Last changed ' + row.last_changed + (row.last_changed_by ? ' by ' + row.last_changed_by : '');
                    card.append(el('div', {className: 'rjrole-edited', textContent: edited, title: edited}));
                }
                card.append(error);
                fields.push(field);
            });
            const buttons = el('div', {className: 'rjrole-buttons'});
            const close = el('button', {type: 'button', textContent: canEdit ? 'Cancel' : 'Close'});
            close.addEventListener('click', () => dialog.close());
            if (!canEdit) {
                const copyButton = el('button', {type: 'button', textContent: 'Copy table'});
                copyButton.addEventListener('click', () => { copyTable(cards.querySelector('table')); copyButton.textContent = 'Copied'; });
                const exportButton = el('button', {type: 'button', textContent: 'Export CSV'});
                exportButton.addEventListener('click', () => exportCsv(data.rows.filter(r => !r.invalid), PERMISSIONS_CSV, 'role_' + data.role.role + '.csv'));
                buttons.append(copyButton, exportButton);
            }
            buttons.append(close);
            if (canEdit) {
                const save = el('button', {type: 'submit', className: 'rjrole-primary', textContent: 'Save'});
                buttons.append(save);
                form.addEventListener('submit', async ev => {
                    ev.preventDefault();
                    fields.forEach(f => f.error.textContent = '');
                    save.disabled = true;
                    try {
                        const changes = fields.map(f => ({permission_name: f.row.permission_name, permission: f.read()}));
                        const result = await call('permissions_save', {role_id: data.role.role_id, changes});
                        if (!result.ok) {
                            fields.forEach(f => f.error.textContent = result.errors[f.row.permission_name] || '');
                            if (result.errors['*']) showError(new Error(result.errors['*']));
                            return;
                        }
                        dialog.close();
                        saved(result.changed);
                    } catch (e) { showError(e); } finally { save.disabled = false; }
                });
            }
            form.append(buttons);
            dialog.append(form);
            dialog.showModal();
        },
    };

    // ---------------------------------------------------------------- the key: the roles of a user and what they give
    const USER_CSV = [
        ['Section', r => r.section], ['Subsection', r => r.subsection], ['Permission', r => r.label], ['Permission name', r => r.permission_name],
        ['Key', r => r.key], ['Label', r => r.key_label], ['Meaning', r => r.short_description], ['Given by', r => r.by.join(' · ')],
    ];

    const rjRoleDialog = {
        loading: false,
        /**
         * @param {{user_id?: string, section?: string|string[], subsection?: string|string[], permission?: string|string[], mode?: 'view'|'edit'}} filter
         * user_id: the user whose roles are shown, none: the current user. mode view: read only even for a user that can edit. The server decides what the user can do
         */
        async open(filter) {
            if (this.loading) return;
            this.loading = true;
            const {mode, user_id: userId = '', ...apiFilter} = filter || {};
            let data;
            try {
                data = await call('user', {user_id: userId, filter: apiFilter});
            } catch (e) { showError(e); return; } finally { this.loading = false; }
            try {
                this.show(data, mode);
            } catch (e) { showError(e); }
        },

        show(data, mode) {
            const canEdit = data.access === 'Edit' && mode !== 'view';
            const who = data.nick || data.user_id;
            const dialog = dialogFrame('Roles of ' + who + (canEdit ? '' : ' (read only)'));
            const form = el('form', {className: 'rjrole-form', noValidate: true});
            const cards = el('div', {className: 'rjrole-cards'});
            const note = el('div', {className: 'rjrole-note', role: 'status', hidden: data.known || !canEdit, textContent: 'This user is not in the list of users: nothing is saved here.'});
            cards.append(note);
            const roles = el('div', {className: 'rjrole-roles'});
            const boxes = data.roles.map(r => {
                const input = el('input', {type: 'checkbox', value: String(r.role_id), checked: r.member, disabled: !canEdit || r.locked});
                roles.append(el('label', {className: 'rjrole-role', title: r.locked ? 'You cannot take yourself out of Administrators' : r.description}, input, r.role));
                return input;
            });
            cards.append(el('fieldset', {}, el('legend', {textContent: 'Roles'}), data.roles.length ? roles : el('div', {className: 'rjrole-warn', textContent: 'No role is defined yet.'})));
            const permissions = data.permissions.filter(p => !p.invalid);
            if (permissions.length) {
                const columns = [['Permission', r => r.label], ['Key', r => r.key_label], ['Given by', r => r.by.join(' · ')]];
                const table = el('table', {className: 'rjrole-table'});
                table.append(el('thead', {}, el('tr', {}, ...columns.map(c => el('th', {scope: 'col', textContent: c[0]})))));
                table.append(el('tbody', {}, ...permissions.map(p => el('tr', {},
                    el('td', {textContent: [p.section, p.subsection, p.label].filter(Boolean).join(' › ')}),
                    el('td', {}, keyNode(p)),
                    el('td', {className: 'rjrole-by', textContent: p.by.join(' · ')})))));
                cards.append(el('fieldset', {}, el('legend', {textContent: 'What the roles give' + (canEdit ? ' (before saving)' : '')}), table));
            }
            form.append(cards);
            const buttons = el('div', {className: 'rjrole-buttons'});
            const close = el('button', {type: 'button', textContent: canEdit ? 'Cancel' : 'Close'});
            close.addEventListener('click', () => dialog.close());
            if (permissions.length) {
                const exportButton = el('button', {type: 'button', textContent: 'Export CSV'});
                exportButton.addEventListener('click', () => exportCsv(permissions, USER_CSV, 'roles_' + who + '.csv'));
                buttons.append(exportButton);
            }
            buttons.append(close);
            if (canEdit) {
                const save = el('button', {type: 'submit', className: 'rjrole-primary', textContent: 'Save'});
                buttons.append(save);
                form.addEventListener('submit', async ev => {
                    ev.preventDefault();
                    save.disabled = true;
                    try {
                        const result = await call('user_save', {user_id: data.user_id, roles: boxes.filter(b => b.checked).map(b => Number(b.value))});
                        if (!result.ok) { showError(new Error(Object.values(result.errors).join(' · '))); return; }
                        if (result.skipped) { note.hidden = false; note.textContent = 'Not saved: this user is not in the list of users.'; return; }
                        dialog.close();
                        saved(result.changed);
                    } catch (e) { showError(e); } finally { save.disabled = false; }
                });
            }
            form.append(buttons);
            dialog.append(form);
            dialog.showModal();
        },
    };

    // ---------------------------------------------------------------- the page: five tables in tabs
    const LEGEND = 'Column filters: text (contains) · >5 >=5 <b <=b =x !=x (numbers as numbers, text alphabetically: aba < boat) · !x (does not contain) · a..c (between, included). Shift + click a header to sort by several columns.';
    const text = field => ({field, headerFilter: 'input', headerFilterFunc: (hv, cv) => filterTest(hv, cv)});
    const rowNumber = {title: '#', formatter: 'rownum', width: 50, headerSort: false, hozAlign: 'right'};
    const keyColumn = {title: 'Key', field: 'key_label', minWidth: 110, headerFilter: 'input', headerFilterFunc: (hv, cv, row) => filterTest(hv, row.key_label + ' ' + row.key), formatter: cell => keyNode(cell.getData())};

    /** the tabs of the page: id, title, api action, index of the rows, csv columns, columns(canEdit), sumCols, what the search looks at */
    const TABS = [
        {
            id: 'roles', title: 'Roles', action: 'roles', index: 'role_id', filename: 'roles.csv',
            csv: [['Role', r => r.role], ['Description', r => r.description], ['Users', r => r.users], ['Permissions', r => r.permissions], ['Last changed', r => r.last_changed], ['Changed by', r => r.last_changed_by]],
            search: r => [r.role, r.description],
            sumCols: {role: {f: 'count'}, users: {decimals: 0}, permissions: {decimals: 0}},
            columns: canEdit => [
                {
                    title: '', width: canEdit ? 270 : 180, headerSort: false, hozAlign: 'left',
                    formatter: cell => {
                        const row = cell.getData();
                        const box = el('span', {className: 'rjrole-actions'});
                        if (canEdit) box.append(actionButton('rjrole-edit', '✎', 'Change the role'));
                        box.append(actionButton('rjrole-users', '👥', canEdit ? 'Assign users' : 'The users'), actionButton('rjrole-perms', '🔑', canEdit ? 'Assign permissions' : 'The permissions'),
                            actionButton('rjrole-history', '🕘', 'History'));
                        if (row.description) box.append(actionButton('rjrole-info', 'ⓘ', 'Description'));
                        if (canEdit && !row.is_admin) box.append(actionButton('rjrole-delete', '🗑', 'Delete the role'));
                        return box;
                    },
                    cellClick: (ev, cell) => {
                        const button = ev.target.closest('button');
                        if (!button) return;
                        const row = cell.getData();
                        if (button.classList.contains('rjrole-edit')) rjRoleEdit.open(row);
                        else if (button.classList.contains('rjrole-users')) rjRoleUsers.open({role: [row.role_id]});
                        else if (button.classList.contains('rjrole-perms')) rjRolePermissions.open({role_id: row.role_id});
                        else if (button.classList.contains('rjrole-history')) showHistory('role', {role_id: row.role_id}, row.role);
                        else if (button.classList.contains('rjrole-info')) showDialog(row.role, el('div', {className: 'rjrole-info-text', textContent: row.description}));
                        else if (button.classList.contains('rjrole-delete')) rjRoleEdit.remove(row);
                    },
                },
                rowNumber,
                {title: 'Role', ...text('role'), minWidth: 140, widthGrow: 1},
                {title: 'Description', ...text('description'), minWidth: 200, widthGrow: 3},
                {title: 'Users', ...text('users'), hozAlign: 'right', width: 90},
                {title: 'Permissions', ...text('permissions'), hozAlign: 'right', width: 120},
                {title: 'Last changed', ...text('last_changed'), minWidth: 150},
                {title: 'Changed by', ...text('last_changed_by'), minWidth: 100},
            ],
        },
        {
            id: 'role_users', title: 'Roles › users', action: 'role_users', index: 'rjid', filename: 'role_users.csv',
            keyed: r => r.role_id + '\u0000' + r.user_id,
            csv: [['Role', r => r.role], ['Nick', r => r.nick], ['User id', r => r.user_id], ['Last changed', r => r.last_changed], ['Changed by', r => r.last_changed_by]],
            search: r => [r.role, r.nick, r.user_id],
            sumCols: {nick: {f: 'count'}},
            columns: canEdit => [
                {
                    title: '', width: 150, headerSort: false, hozAlign: 'left',
                    formatter: () => el('span', {className: 'rjrole-actions'}, actionButton('rjrole-users', '👥', canEdit ? 'Assign users to the role' : 'The users of the role'),
                        actionButton('rjrole-user', '🔑', canEdit ? 'Change the roles of the user' : 'The roles of the user'), actionButton('rjrole-history', '🕘', 'History')),
                    cellClick: (ev, cell) => {
                        const button = ev.target.closest('button');
                        if (!button) return;
                        const row = cell.getData();
                        if (button.classList.contains('rjrole-users')) rjRoleUsers.open({role: [row.role_id]});
                        else if (button.classList.contains('rjrole-user')) rjRoleDialog.open({user_id: row.user_id});
                        else showHistory('role_user', {role_id: row.role_id, user_id: row.user_id}, row.role + ' · ' + (row.nick || row.user_id));
                    },
                },
                rowNumber,
                {title: 'Role', ...text('role'), minWidth: 140, widthGrow: 1},
                {title: 'Nick', ...text('nick'), minWidth: 120, widthGrow: 1, formatter: cell => cell.getData().known ? cell.getValue() : el('span', {className: 'rjrole-warn', textContent: cell.getValue() + ' (not in the users table)'})},
                {title: 'User id', ...text('user_id'), minWidth: 120, widthGrow: 1},
                {title: 'Last changed', ...text('last_changed'), minWidth: 150},
                {title: 'Changed by', ...text('last_changed_by'), minWidth: 100},
            ],
        },
        {
            id: 'role_permissions', title: 'Roles › permissions', action: 'role_permissions', index: 'rjid', filename: 'role_permissions.csv',
            keyed: r => r.role_id + '\u0000' + r.permission_name,
            csv: [['Role', r => r.role], ['Section', r => r.section], ['Subsection', r => r.subsection], ['Permission', r => r.label], ['Permission name', r => r.permission_name],
                ['Key', r => r.key], ['Label', r => r.key_label], ['Last changed', r => r.last_changed], ['Changed by', r => r.last_changed_by]],
            search: r => [r.role, r.section, r.subsection, r.label, r.permission_name, r.key, r.key_label],
            sumCols: {role: {f: 'count'}},
            columns: canEdit => [
                {
                    title: '', width: 110, headerSort: false, hozAlign: 'left',
                    formatter: () => el('span', {className: 'rjrole-actions'}, actionButton('rjrole-perms', '🔑', canEdit ? 'Assign permissions to the role' : 'The permissions of the role'), actionButton('rjrole-history', '🕘', 'History')),
                    cellClick: (ev, cell) => {
                        const button = ev.target.closest('button');
                        if (!button) return;
                        const row = cell.getData();
                        if (button.classList.contains('rjrole-perms')) rjRolePermissions.open({role_id: row.role_id});
                        else showHistory('permission_role', {role_id: row.role_id, permission_name: row.permission_name}, row.role + ' · ' + row.label);
                    },
                },
                rowNumber,
                {title: 'Role', ...text('role'), minWidth: 140, widthGrow: 1},
                {title: 'Section', ...text('section'), minWidth: 100},
                {title: 'Subsection', ...text('subsection'), minWidth: 100},
                {title: 'Permission', ...text('label'), minWidth: 140, widthGrow: 1},
                keyColumn,
                {title: 'Last changed', ...text('last_changed'), minWidth: 150},
                {title: 'Changed by', ...text('last_changed_by'), minWidth: 100},
            ],
        },
        {
            id: 'permission_roles', title: 'Permissions › roles', action: 'permission_roles', index: 'permission_name', filename: 'permission_roles.csv',
            csv: [['Section', r => r.section], ['Subsection', r => r.subsection], ['Permission', r => r.label], ['Permission name', r => r.permission_name], ['Roles', r => r.roles_text]],
            search: r => [r.section, r.subsection, r.label, r.permission_name, r.roles_text],
            sumCols: {label: {f: 'count'}},
            columns: () => [
                {
                    title: '', width: 70, headerSort: false, hozAlign: 'left',
                    formatter: cell => cell.getData().invalid ? '' : el('span', {className: 'rjrole-actions'}, actionButton('rjrole-info', 'ⓘ', 'Description')),
                    cellClick: (ev, cell) => { if (ev.target.closest('button')) showPermissionInfo(cell.getData()); },
                },
                rowNumber,
                {title: 'Section', ...text('section'), minWidth: 100},
                {title: 'Subsection', ...text('subsection'), minWidth: 100},
                {title: 'Permission', ...text('label'), minWidth: 140, widthGrow: 1},
                {title: 'Name', ...text('permission_name'), minWidth: 120},
                {
                    title: 'Roles', field: 'roles_text', minWidth: 240, widthGrow: 2, headerFilter: 'input', headerFilterFunc: (hv, cv) => filterTest(hv, cv),
                    formatter: cell => {
                        const row = cell.getData();
                        if (row.invalid) return el('span', {className: 'rjrole-warn', textContent: 'The definition is not valid'});
                        const box = el('span', {className: 'rjrole-rolelist'});
                        row.roles.forEach((r, i) => box.append(i ? ' · ' : '', r.role + ': ', keyNode(r)));
                        return box;
                    },
                },
            ],
        },
        {
            id: 'user_roles', title: 'Users › roles', action: 'user_roles', index: 'user_id', filename: 'user_roles.csv',
            csv: [['Nick', r => r.nick], ['User id', r => r.user_id], ['Roles', r => r.roles_text], ['How many', r => r.roles_count]],
            search: r => [r.nick, r.user_id, r.roles_text],
            sumCols: {nick: {f: 'count'}, roles_count: {decimals: 0}},
            columns: canEdit => [
                {
                    title: '', width: 70, headerSort: false, hozAlign: 'left',
                    formatter: () => el('span', {className: 'rjrole-actions'}, actionButton('rjrole-user', '🔑', canEdit ? 'Change the roles of the user' : 'The roles of the user')),
                    cellClick: (ev, cell) => { if (ev.target.closest('button')) rjRoleDialog.open({user_id: cell.getData().user_id}); },
                },
                rowNumber,
                {title: 'Nick', ...text('nick'), minWidth: 120, widthGrow: 1, formatter: cell => cell.getData().known ? cell.getValue() : el('span', {className: 'rjrole-warn', textContent: cell.getValue() + ' (not in the users table)'})},
                {title: 'User id', ...text('user_id'), minWidth: 120, widthGrow: 1},
                {title: 'Roles', ...text('roles_text'), minWidth: 240, widthGrow: 2},
                {title: 'How many', ...text('roles_count'), hozAlign: 'right', width: 110},
            ],
        },
    ];

    const rjRolePage = {
        tables: {},
        access: '',

        async init(container) {
            if (typeof Tabulator === 'undefined' || typeof rjTabSelect === 'undefined') { container.append(errorNode(new Error('Error: the table library (Tabulator, rjTabSelect) did not load.'))); return; }
            const bar = el('div', {className: 'rjrole-tabs', role: 'tablist'});
            const panels = {};
            TABS.forEach(tab => {
                const button = el('button', {type: 'button', className: 'rjrole-tab', role: 'tab', textContent: tab.title, ariaSelected: 'false', id: 'rjrole_tab_' + tab.id});
                button.addEventListener('click', () => this.activate(tab.id, bar, panels));
                bar.append(button);
                panels[tab.id] = el('div', {className: 'rjrole-panel', role: 'tabpanel', hidden: true, ariaLabelledby: button.id});
            });
            container.append(bar, ...Object.values(panels));
            document.addEventListener('rjrole:saved', () => this.reload());
            const wanted = location.hash.slice(1);
            await this.activate(TABS.some(t => t.id === wanted) ? wanted : TABS[0].id, bar, panels);
        },

        async activate(id, bar, panels) {
            bar.querySelectorAll('.rjrole-tab').forEach(b => b.ariaSelected = String(b.id === 'rjrole_tab_' + id));
            Object.entries(panels).forEach(([key, panel]) => panel.hidden = key !== id);
            history.replaceState(null, '', '#' + id);
            if (this.tables[id]) { this.tables[id].redraw(true); return; }
            this.tables[id] = true; // building
            const tab = TABS.find(t => t.id === id);
            let data;
            try {
                data = await call(tab.action);
                this.tables[id] = this.build(tab, panels[id], data);
            } catch (e) { delete this.tables[id]; panels[id].append(errorNode(e)); }
        },

        /** builds the table of a tab (apart from activate() so that an error in it reaches errorNode) */
        build(tab, panel, data) {
            this.access = data.access;
            const canEdit = data.access === 'Edit';
            const rows = tab.keyed ? data.rows.map(r => ({...r, rjid: tab.keyed(r)})) : data.rows;
            const container = el('div', {});
            const search = el('input', {type: 'search', className: 'rjrole-search', placeholder: 'Search', ariaLabel: 'Search'});
            const exportButton = el('button', {type: 'button', className: 'rjrole-export', textContent: 'Export CSV'});
            const toolbar = el('div', {className: 'rjrole-toolbar'});
            if (tab.id === 'roles' && canEdit) {
                const add = el('button', {type: 'button', className: 'rjrole-new', textContent: 'New role'});
                add.addEventListener('click', () => rjRoleEdit.open(null));
                toolbar.append(add);
            }
            toolbar.append(search, exportButton);
            panel.append(toolbar, el('div', {className: 'rjrole-legend', textContent: LEGEND}), container);
            let words = [];
            const searchFilter = row => { // addFilter / removeFilter: setFilter would drop the marked / unmarked view of rjTabSelect
                const haystack = norm(tab.search(row).join(' '));
                return words.every(w => haystack.includes(w));
            };
            let table;
            search.addEventListener('input', () => {
                const had = words.length > 0;
                words = norm(search.value).split(/\s+/).filter(Boolean);
                if (!words.length) { if (had) table.removeFilter(searchFilter); return; }
                if (had) table.refreshFilter(); else table.addFilter(searchFilter);
            });
            exportButton.addEventListener('click', () => exportCsv(table.getData('active'), tab.csv, tab.filename));
            table = rjTabSelect(container, {
                data: rows,
                index: tab.index,
                layout: 'fitColumns',
                movableColumns: true,
                maxHeight: '75vh',
                columns: tab.columns(canEdit),
                placeholder: 'Nothing here yet',
            }, {sumCols: tab.sumCols}).table;
            return table;
        },

        /** after a save every built table reloads (a change of roles shows in all of them) */
        async reload() {
            for (const tab of TABS) {
                const table = this.tables[tab.id];
                if (!table || table === true) continue;
                try {
                    const data = await call(tab.action);
                    table.replaceData(tab.keyed ? data.rows.map(r => ({...r, rjid: tab.keyed(r)})) : data.rows);
                } catch (e) { showError(e); return; }
            }
        },
    };

    document.addEventListener('click', ev => {
        const assign = ev.target.closest('[data-rjrole-assign]');
        if (assign) {
            ev.preventDefault();
            let filter;
            try { filter = JSON.parse(assign.dataset.rjroleAssign || '{}'); } catch (e) { filter = {}; }
            rjRoleUsers.open(filter && typeof filter === 'object' ? filter : {});
            return;
        }
        const trigger = ev.target.closest('[data-rjrole-filter]');
        if (!trigger) return;
        ev.preventDefault();
        let filter;
        try { filter = JSON.parse(trigger.dataset.rjroleFilter || '{}'); } catch (e) { filter = {}; }
        rjRoleDialog.open(filter && typeof filter === 'object' ? filter : {});
    });

    window.rjRoleDialog = rjRoleDialog;
    window.rjRoleUsers = rjRoleUsers;
    window.rjRolePermissions = rjRolePermissions;
    window.rjRoleEdit = rjRoleEdit;
    window.rjRolePage = rjRolePage;
})();
