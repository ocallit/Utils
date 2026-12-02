/**
 * Parameters UI: rjParamTable (main page, Tabulator), rjParamTree (sections.php: sections › subsections › parameters, Tabulator tree) and rjParamDialog (view / edit one parameter,
 * a section, or a section + subsection). Vanilla js. Dialog usable from any page that loads parameter.css and this file:
 *   rjParamDialog.open({parameter: 'article_auto_publish'});
 *   rjParamDialog.open({section: 'Articles'});
 *   rjParamDialog.open({section: 'Articles', subsection: 'Publishing'});
 * Any element with data-rjparam-filter='{"section":"Articles","subsection":"Publishing","parameter":["a","b"]}' (all keys optional, none: all
 * parameters) opens the dialog on click, nothing to wire. PHP: Parameter::gear(section: ..., subsection: ..., parameter: ...) prints a gear button like that.
 * The dialog and the main page export what they show (secret parameters excluded) as CSV.
 * Fires document event 'rjparam:saved' after a successful save.
 */
(function () {
    'use strict';
    if (window.rjParamDialog) return; // loaded twice

    const API_URL = new URL('api.php', document.currentScript.src).href;

    const norm = s => String(s ?? '').normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();

    async function call(action, data = {}) {
        const doing = action === 'save' ? 'writing' : 'reading';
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
            console.error('rjparam: the server did not answer JSON, HTTP ' + response.status, text.slice(0, 2000));
            throw Object.assign(new Error('Error ' + doing + ' parameters (HTTP ' + response.status + ').'), {detail: 'HTTP ' + response.status + ', the server did not answer JSON' + (text ? ':\n' + text.slice(0, 2000) : ' (empty answer: a PHP fatal or parse error, see the server error log)')});
        }
        if (json.error) {
            if (json.detail) console.error('rjparam: ' + json.error, json.detail); // the server sends it unless the context says details false
            throw Object.assign(new Error(json.error), {detail: json.detail});
        }
        return json;
    }

    function el(tag, props = {}, ...children) {
        const node = Object.assign(document.createElement(tag), props);
        node.append(...children.filter(c => c !== null && c !== undefined));
        return node;
    }

    /** [[value, label], ...] from options json: ["a","b"] or {"a":"Label"} */
    function optionList(row) {
        let options;
        try { options = row.options ? JSON.parse(row.options) : []; } catch (e) { options = []; }
        return Array.isArray(options) ? options.map(o => [String(o), String(o)]) : Object.entries(options).map(([k, v]) => [k, String(v)]);
    }

    function setValues(row) {
        try { const v = JSON.parse(row.value); return Array.isArray(v) ? v : []; } catch (e) { return []; }
    }

    /** red when the "bad" side: YesNo -> No, NoYes -> Yes */
    function badClass(row, value) {
        if (row.type === 'YesNo') return value === 'No' ? 'rjparam-bad' : (value === 'Yes' ? 'rjparam-good' : '');
        if (row.type === 'NoYes') return value === 'Yes' ? 'rjparam-bad' : (value === 'No' ? 'rjparam-good' : '');
        return '';
    }

    const BOUNDS = [
        ['crit_min', 'Critical at or below', 'rjparam-crit', '≤'],
        ['warn_min', 'Warning at or below', 'rjparam-warn', '≤'],
        ['warn_max', 'Warning at or above', 'rjparam-warn', '≥'],
        ['crit_max', 'Critical at or above', 'rjparam-crit', '≥'],
    ];
    const CAPTURE = {
        'Warn': ['warn_min', 'warn_max'],
        'Critical': ['crit_min', 'crit_max'],
        'Warn & Critical': ['crit_min', 'warn_min', 'warn_max', 'crit_max'],
    };
    const hasValue = v => v !== null && v !== undefined && v !== '';

    /** Parameter captured as thresholds. R/O gets no capture column, so any threshold present also counts */
    function isRange(row) {
        return row.capture in CAPTURE || BOUNDS.some(b => hasValue(row[b[0]]));
    }

    /** [[class, text], ...] one per threshold set */
    function rangeParts(row) {
        return BOUNDS.filter(b => hasValue(row[b[0]])).map(b => [b[2], `${b[1].split(' ')[0]} ${b[3]} ${row[b[0]]}`]);
    }

    /** value as plain text */
    function valueText(row) {
        if (isRange(row)) return rangeParts(row).map(p => p[1]).join(' · ');
        if (row.value === null || row.value === undefined || row.value === '') return '';
        if (row.type === 'enum') return (optionList(row).find(o => o[0] === row.value) || [0, row.value])[1];
        if (row.type === 'set') {
            const labels = new Map(optionList(row));
            return setValues(row).map(v => labels.get(v) ?? v).join(', ');
        }
        if (row.type === 'string' && row.secret === 'Yes') return '••••••';
        return row.value;
    }

    /** value as a DOM node, YesNo / NoYes colored */
    function valueNode(row) {
        if (isRange(row)) {
            const node = el('span', {className: 'rjparam-value rjparam-range-value'});
            rangeParts(row).forEach(([klass, text]) => node.append(el('span', {className: klass, textContent: text}), ' '));
            return node;
        }
        const text = valueText(row);
        const klass = (row.type === 'YesNo' || row.type === 'NoYes') ? badClass(row, row.value) : '';
        return el('span', {className: 'rjparam-value ' + klass, textContent: text});
    }

    /** text the user sends to the team: what happened, where, when and the technical detail */
    function errorReport(error) {
        const detail = error.detail === undefined ? '' : (typeof error.detail === 'string' ? error.detail : JSON.stringify(error.detail, null, 2));
        return ['Parameters error: ' + error.message, 'Page: ' + location.href, 'When: ' + new Date().toString(), 'Browser: ' + navigator.userAgent, detail && 'Details:\n' + detail].filter(Boolean).join('\n');
    }

    /** what happened as text on the page, with the technical detail and a button that copies a report for the team */
    function errorNode(error) {
        const node = el('div', {className: 'rjparam-error', role: 'alert'}, el('strong', {textContent: error.message}));
        const report = el('textarea', {className: 'rjparam-report', readOnly: true, rows: 8, value: errorReport(error), ariaLabel: 'Error report'});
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
        const dialog = el('dialog', {className: 'rjparam-dialog'});
        const close = el('button', {type: 'button', className: 'rjparam-x', textContent: '×', title: 'Close', ariaLabel: 'Close'});
        close.addEventListener('click', () => dialog.close());
        const bar = el('div', {className: 'rjparam-titlebar'}, el('span', {className: 'rjparam-title', textContent: title}), close);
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
        dialog.append(el('div', {className: 'rjparam-form'}, el('div', {className: 'rjparam-cards'}, errorNode(error)), el('div', {className: 'rjparam-buttons'}, close)));
        dialog.showModal();
    }

    /** what changed in a parameter: the table of the history feature (needs ../history/history.css) */
    async function showHistory(row) {
        let data;
        try {
            data = await call('history', {parameter: row.parameter});
        } catch (e) { showError(e); return; }
        const dialog = dialogFrame('History of ' + (row.label || row.parameter));
        const close = el('button', {type: 'button', textContent: 'Close'});
        close.addEventListener('click', () => dialog.close());
        const body = el('div', {className: 'rjparam-cards'});
        if (data.html) body.innerHTML = data.html; // built and escaped by the server (History::render)
        else body.textContent = 'No changes recorded.';
        dialog.append(el('div', {className: 'rjparam-form'}, body, el('div', {className: 'rjparam-buttons'}, close)));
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

    /** The format the server expects (and the placeholder of the browsers that show a plain text box for a date or time input) */
    const FORMATS = {Date: 'YYYY-MM-DD', Datetime: 'YYYY-MM-DD HH:MM:SS', Time: 'HH:MM:SS'};

    /** "Min 0 · Max 100" so the user knows what can be typed. Number and dates: values, string: length */
    function limitsText(row) {
        if (['enum', 'set', 'YesNo', 'NoYes'].includes(row.type)) return '';
        const parts = [];
        const isString = row.type === 'string';
        if (FORMATS[row.type]) parts.push('Format ' + FORMATS[row.type]);
        else if (['Number', 'timeUnit'].includes(row.type) && Number(row.decimals) > 0) parts.push('Up to ' + row.decimals + ' decimals');
        if (hasValue(row.min)) parts.push((isString ? 'Min length ' : 'Min ') + row.min);
        if (hasValue(row.max)) parts.push((isString ? 'Max length ' : 'Max ') + row.max);
        return parts.join(' · ');
    }

    /** the description of a parameter in a popup */
    function showInfo(row) {
        const dialog = dialogFrame(row.label || row.parameter);
        const close = el('button', {type: 'button', textContent: 'Close'});
        close.addEventListener('click', () => dialog.close());
        dialog.append(el('div', {className: 'rjparam-form'}, el('div', {className: 'rjparam-cards'}, el('div', {className: 'rjparam-info-text', textContent: row.description})),
            el('div', {className: 'rjparam-buttons'}, close)));
        dialog.showModal();
    }

    // ---------------------------------------------------------------- csv export
    const CSV_COLUMNS = [
        ['Section', r => r.section], ['Subsection', r => r.subsection], ['Parameter', r => r.parameter], ['Label', r => r.label],
        ['Value', r => isRange(r) ? '' : valueText(r)], ['Units', r => r.units],
        ['Critical low', r => r.crit_min], ['Warning low', r => r.warn_min], ['Warning high', r => r.warn_max], ['Critical high', r => r.crit_max],
    ];

    /** quoted when needed; a leading = + @ or a - that is not a number is prefixed with ' so a spreadsheet does not run it as a formula */
    function csvCell(v) {
        let s = String(v ?? '');
        if (/^[=+@\t\r]|^-(?![\d.])/.test(s)) s = "'" + s;
        return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    /** downloads rows as CSV (UTF-8 with BOM for Excel). Secret parameters are left out */
    function exportCsv(rows, filename = 'parameters.csv') {
        const lines = [CSV_COLUMNS.map(c => csvCell(c[0])).join(',')];
        rows.filter(r => r.secret !== 'Yes').forEach(r => lines.push(CSV_COLUMNS.map(c => csvCell(c[1](r))).join(',')));
        const blob = new Blob(['\ufeff' + lines.join('\r\n')], {type: 'text/csv;charset=utf-8'});
        const link = el('a', {href: URL.createObjectURL(blob), download: filename});
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }

    // ---------------------------------------------------------------- dialog
    const rjParamDialog = {
        loading: false,
        /**
         * @param {{section?: string|string[], subsection?: string|string[], parameter?: string|string[], mode?: 'view'|'edit'}} filter
         * mode view: read only even for a user that can edit (what Parameter::gear() asks for a user with R/O). The server decides what the user can do
         */
        async open(filter) {
            if (this.loading) return; // double click while the list is being fetched
            this.loading = true;
            const {mode, ...apiFilter} = filter || {};
            let data;
            try {
                data = await call('list', {filter: apiFilter});
            } catch (e) { showError(e); return; } finally { this.loading = false; }
            if (!data.rows.length) { alert('No parameters found'); return; }
            const canEdit = data.permission === 'Edit' && mode !== 'view';
            const groups = new Set(data.rows.map(r => [r.section, r.subsection].filter(Boolean).join(' › ')));
            const title = (data.rows.length === 1 ? (data.rows[0].label || data.rows[0].parameter) : (groups.size === 1 && [...groups][0]) || 'Parameters') + (canEdit ? '' : ' (read only)');
            const dialog = dialogFrame(title);
            const form = el('form', {className: 'rjparam-form', noValidate: true});
            const cards = el('div', {className: 'rjparam-cards'});
            form.append(cards);
            const fields = [];     // {row, read(): value, unitsSelect, errorNode}
            let lastGroup = null, group = null;

            data.rows.forEach((row, i) => {
                const groupKey = row.section + '\u0000' + row.subsection;
                if (groupKey !== lastGroup) {
                    lastGroup = groupKey;
                    group = el('div', {className: 'rjparam-group'});
                    cards.append(el('fieldset', {}, el('legend', {textContent: [row.section, row.subsection].filter(Boolean).join(' › ') || 'General'}), group));
                }
                const id = 'rjparam_' + i;
                const error = el('div', {className: 'rjparam-error', role: 'alert'});
                const field = {row, error, read: null, units: null};
                const card = el('div', {className: 'rjparam-card' + (isRange(row) || row.type === 'set' ? ' rjparam-card-wide' : '')});
                const head = el('div', {className: 'rjparam-cardhead'}, el('label', {htmlFor: id, textContent: row.label || row.parameter}));
                const historyButton = el('button', {type: 'button', className: 'rjparam-info', textContent: '🕘', title: 'History', ariaLabel: 'History'});
                historyButton.addEventListener('click', () => showHistory(row));
                head.append(historyButton);
                if (row.description) {
                    const info = el('button', {type: 'button', className: 'rjparam-info', textContent: 'ⓘ', title: 'Description', ariaLabel: 'Description'});
                    info.addEventListener('click', () => showInfo(row));
                    head.append(info);
                }
                card.append(head);

                if (!canEdit) { // read only: text, no input nor select
                    card.append(el('span', {className: 'rjparam-valuebox'}, valueNode(row), row.units ? el('span', {className: 'rjparam-units', textContent: row.units}) : null));
                } else {
                    const box = el('span', {className: 'rjparam-inputbox'}, buildInput(row, id, field));
                    if (row.unit_choices.length > 1) { // the units the developer allows for this parameter, otherwise they are only shown
                        const select = el('select', {className: 'rjparam-units-select', ariaLabel: 'Units'});
                        row.unit_choices.forEach(u => select.append(el('option', {value: u, textContent: u, selected: u === row.units})));
                        field.units = select;
                        box.append(select);
                    } else if (row.units) {
                        box.append(el('span', {className: 'rjparam-units', textContent: row.units}));
                    }
                    card.append(box);
                    if (limitsText(row)) card.append(el('div', {className: 'rjparam-limits', textContent: limitsText(row)}));
                }
                if (hasValue(row.last_modified)) {
                    const edited = 'Last edited ' + row.last_modified + (hasValue(row.last_modified_by) ? ' by ' + row.last_modified_by : '');
                    card.append(el('div', {className: 'rjparam-edited', textContent: edited, title: edited}));
                }
                card.append(error);
                group.append(card);
                fields.push(field);
            });

            const buttons = el('div', {className: 'rjparam-buttons'});
            const close = el('button', {type: 'button', textContent: canEdit ? 'Cancel' : 'Close'});
            close.addEventListener('click', () => dialog.close());
            if (!canEdit) {
                const exportButton = el('button', {type: 'button', textContent: 'Export CSV'});
                exportButton.addEventListener('click', () => exportCsv(data.rows));
                buttons.append(exportButton);
            }
            buttons.append(close);
            if (canEdit) {
                const save = el('button', {type: 'submit', className: 'rjparam-primary', textContent: 'Save'});
                buttons.append(save);
                form.addEventListener('submit', async ev => {
                    ev.preventDefault();
                    fields.forEach(f => f.error.textContent = '');
                    save.disabled = true;
                    try {
                        const changes = fields.map(f => ({parameter: f.row.parameter, value: f.read(), ...(f.bounds ? f.bounds() : {}), ...(f.units ? {units: f.units.value} : {})}));
                        const result = await call('save', {changes});
                        if (!result.ok) {
                            fields.forEach(f => f.error.textContent = result.errors[f.row.parameter] || '');
                            if (result.errors['*']) showError(new Error(result.errors['*']));
                            return;
                        }
                        dialog.close();
                        document.dispatchEvent(new CustomEvent('rjparam:saved', {detail: result.changed}));
                    } catch (e) { showError(e); } finally { save.disabled = false; }
                });
            }
            form.append(buttons);
            dialog.append(form);
            dialog.showModal();
        },
    };

    /** the thresholds of the capture mode, each an input of the parameter type. field.bounds returns them, field.read null */
    function buildRange(row, id, field) {
        const box = el('div', {className: 'rjparam-range'});
        const subs = {};
        BOUNDS.filter(b => CAPTURE[row.capture].includes(b[0])).forEach(([name, label, klass], i) => {
            const sub = {};
            const input = buildInput({...row, value: row[name], required: 'Optional', capture: 'Value'}, i ? `${id}_${name}` : id, sub);
            if (input.classList) input.classList.add(klass);
            subs[name] = sub;
            box.append(el('label', {}, label, input));
        });
        field.read = () => null;
        field.bounds = () => Object.fromEntries(Object.entries(subs).map(([name, sub]) => [name, sub.read()]));
        return box;
    }

    /** input by type; sets field.read to return the raw value to send. capture other than Value: field.bounds returns the thresholds instead */
    function buildInput(row, id, field) {
        if (row.capture in CAPTURE) return buildRange(row, id, field);
        const required = row.required === 'Required';
        const decimals = Number(row.decimals) || 0;
        let input;
        switch (row.type) {
            case 'Number':
            case 'timeUnit':
                input = el('input', {type: 'number', step: decimals ? String(1 / 10 ** decimals) : '1', value: row.value ?? ''});
                if (row.min !== null && row.min !== '') input.min = row.min;
                if (row.max !== null && row.max !== '') input.max = row.max;
                break;
            case 'Date':
                input = el('input', {type: 'date', value: row.value ?? '', placeholder: FORMATS.Date});
                if (hasValue(row.min)) input.min = row.min;
                if (hasValue(row.max)) input.max = row.max;
                break;
            case 'Datetime':
                input = el('input', {type: 'datetime-local', step: '1', value: (row.value ?? '').replace(' ', 'T'), placeholder: FORMATS.Datetime});
                if (hasValue(row.min)) input.min = row.min.replace(' ', 'T');
                if (hasValue(row.max)) input.max = row.max.replace(' ', 'T');
                field.read = () => input.value.replace('T', ' ');
                break;
            case 'Time':
                input = el('input', {type: 'time', step: '1', value: row.value ?? '', placeholder: FORMATS.Time});
                if (hasValue(row.min)) input.min = row.min;
                if (hasValue(row.max)) input.max = row.max;
                break;
            case 'YesNo':
            case 'NoYes': {
                input = el('select', {});
                if (!required) input.append(el('option', {value: '', textContent: ''}));
                ['Yes', 'No'].forEach(v => input.append(el('option', {value: v, textContent: v, selected: v === row.value})));
                const paint = () => { input.classList.remove('rjparam-bad', 'rjparam-good'); const c = badClass(row, input.value); if (c) input.classList.add(c); };
                input.addEventListener('change', paint);
                paint();
                break;
            }
            case 'enum':
                input = el('select', {});
                if (!required || !row.value) input.append(el('option', {value: '', textContent: ''}));
                optionList(row).forEach(([v, label]) => input.append(el('option', {value: v, textContent: label, selected: v === row.value})));
                break;
            case 'set': {
                const current = setValues(row);
                input = el('div', {className: 'rjparam-set'});
                optionList(row).forEach(([v, label]) => {
                    const box = el('input', {type: 'checkbox', value: v, checked: current.includes(v)});
                    input.append(el('label', {}, box, ' ' + label));
                });
                field.read = () => [...input.querySelectorAll('input:checked')].map(b => b.value);
                return input;
            }
            default:
                input = el('input', {type: row.secret === 'Yes' ? 'password' : 'text', value: row.value ?? '', autocomplete: 'off'});
                if (row.max) input.maxLength = Number(row.max) || 524288;
        }
        input.id = id;
        if (required) input.required = true;
        field.read ??= () => input.value;
        return input;
    }

    // ---------------------------------------------------------------- main page table
    const rjParamTable = {
        table: null,
        permission: '',

        async init(container) {
            if (typeof Tabulator === 'undefined' || typeof rjTabSelect === 'undefined') { container.append(errorNode(new Error('Error: the table library (Tabulator, rjTabSelect) did not load.'))); return; }
            let data;
            try {
                data = await call('list');
            } catch (e) { container.append(errorNode(e)); return; }
            this.permission = data.permission;
            const canEdit = data.permission === 'Edit';
            const textFilter = (headerValue, cellValue) => filterTest(headerValue, cellValue);
            const hasType = data.rows.some(r => r.type !== undefined); // only users that can edit get the type

            const columns = [
                {
                    title: '', width: 150, headerSort: false, hozAlign: 'center',
                    formatter: cell => {
                        const row = cell.getData();
                        const box = el('span', {className: 'rjparam-actions'}, el('button', {type: 'button', className: 'rjparam-open', textContent: canEdit ? 'Edit' : 'View'}),
                            el('button', {type: 'button', className: 'rjparam-history', textContent: '🕘', title: 'History', ariaLabel: 'History'}));
                        if (row.description) box.append(el('button', {type: 'button', className: 'rjparam-info', textContent: 'ⓘ', title: 'Description', ariaLabel: 'Description'}));
                        return box;
                    },
                    cellClick: (ev, cell) => {
                        const button = ev.target.closest('button');
                        if (!button) return;
                        const row = cell.getData();
                        if (button.classList.contains('rjparam-history')) showHistory(row);
                        else if (button.classList.contains('rjparam-info')) showInfo(row);
                        else rjParamDialog.open({parameter: row.parameter});
                    },
                },
                {title: '#', formatter: 'rownum', width: 50, headerSort: false, hozAlign: 'right'},
                {title: 'Section', field: 'section', headerFilter: 'input', headerFilterFunc: textFilter, minWidth: 90, widthGrow: 1},
                {title: 'Subsection', field: 'subsection', headerFilter: 'input', headerFilterFunc: textFilter, minWidth: 90, widthGrow: 1},
                {title: 'Label', field: 'label', headerFilter: 'input', headerFilterFunc: textFilter, minWidth: 150, widthGrow: 2},
                {
                    title: 'Value', field: 'value', width: 110, tooltip: (ev, cell) => valueText(cell.getData()),
                    headerFilter: 'input',
                    headerFilterFunc: (hv, rv, row) => filterTest(hv, valueText(row)),
                    formatter: cell => valueNode(cell.getData()),
                    sorter: (a, b, aRow, bRow) => {
                        const x = aRow.getData(), y = bRow.getData();
                        const number = /^-?\d+(\.\d+)?$/;
                        if (number.test(a) && number.test(b)) return parseFloat(a) - parseFloat(b);
                        return valueText(x).localeCompare(valueText(y));
                    },
                },
                {
                    title: 'Units', field: 'units', minWidth: 80, widthGrow: 1,
                    headerFilter: 'list', headerFilterParams: {values: data.units.filter(Boolean), clearable: true},
                    headerFilterFunc: (hv, rv) => !hv || rv === hv,
                },
                {title: 'Last edited', field: 'last_modified', minWidth: 160, widthGrow: 1, headerFilter: 'input', headerFilterFunc: textFilter},
                {title: 'Edited by', field: 'last_modified_by', minWidth: 90, widthGrow: 1, headerFilter: 'input', headerFilterFunc: textFilter},
            ];
            if (canEdit)
                columns.splice(5, 0, {title: 'Parameter', field: 'parameter', headerFilter: 'input', headerFilterFunc: textFilter, minWidth: 140, widthGrow: 2});
            if (hasType)
                columns.splice(6, 0, {title: 'Type', field: 'type', headerFilter: 'input', headerFilterFunc: textFilter, minWidth: 80, widthGrow: 1});

            const search = el('input', {type: 'search', className: 'rjparam-search', placeholder: 'Search', ariaLabel: 'Search parameters'});
            const exportButton = el('button', {type: 'button', className: 'rjparam-export', textContent: 'Export CSV'});
            const legend = el('div', {className: 'rjparam-legend', textContent: 'Column filters: text (contains) · >5 >=5 <b <=b =x !=x (numbers as numbers, text alphabetically: aba < boat) · !x (does not contain) · a..c (between, included). Shift + click a header to sort by several columns.'});
            container.before(el('div', {className: 'rjparam-toolbar'}, search, exportButton), legend);
            let words = [];
            const searchFilter = row => { // addFilter / removeFilter: setFilter would drop the marked / unmarked view of rjTabSelect
                const text = norm([row.section, row.subsection, row.parameter, row.label, valueText(row)].join(' '));
                return words.every(w => text.includes(w));
            };
            search.addEventListener('input', () => {
                const had = words.length > 0;
                words = norm(search.value).split(/\s+/).filter(Boolean);
                if (!words.length) { if (had) this.table.removeFilter(searchFilter); return; }
                if (had) this.table.refreshFilter(); else this.table.addFilter(searchFilter);
            });
            exportButton.addEventListener('click', () => exportCsv(this.table.getData('active')));

            this.table = rjTabSelect(container, {
                data: data.rows,
                index: 'parameter',
                layout: 'fitColumns',
                movableColumns: true,
                maxHeight: '75vh',
                columns,
                initialSort: [{column: 'section', dir: 'asc'}, {column: 'subsection', dir: 'asc'}, {column: 'label', dir: 'asc'}],
                placeholder: 'No parameters',
            }, {sumCols: {label: {f: 'count'}}}).table;
            document.addEventListener('rjparam:saved', () => this.reload());
        },

        async reload() {
            const data = await call('list');
            this.table.replaceData(data.rows);
        },
    };

    // ---------------------------------------------------------------- page by section (tree)
    const rjParamTree = {
        table: null,

        async init(container) {
            if (typeof Tabulator === 'undefined') { container.append(errorNode(new Error('Error: the table library (Tabulator) did not load.'))); return; }
            let data;
            try {
                data = await call('list');
            } catch (e) { container.append(errorNode(e)); return; }
            const canEdit = data.permission === 'Edit';
            const textFilter = (headerValue, cellValue) => filterTest(headerValue, cellValue);
            const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

            const columns = [
                {title: 'Section › subsection › parameter', field: 'name', headerFilter: 'input', headerFilterFunc: textFilter, minWidth: 260, widthGrow: 3},
                {
                    title: '', field: 'parameter', width: 150, headerSort: false, hozAlign: 'left',
                    formatter: cell => {
                        const row = cell.getData();
                        if (row.level !== 'parameter') return '';
                        const box = el('span', {className: 'rjparam-actions'}, el('button', {type: 'button', className: 'rjparam-open', textContent: canEdit ? 'Edit' : 'View'}),
                            el('button', {type: 'button', className: 'rjparam-history', textContent: '🕘', title: 'History', ariaLabel: 'History'}));
                        if (row.description) box.append(el('button', {type: 'button', className: 'rjparam-info', textContent: 'ⓘ', title: 'Description', ariaLabel: 'Description'}));
                        return box;
                    },
                    cellClick: (ev, cell) => {
                        const button = ev.target.closest('button');
                        if (!button) return;
                        const row = cell.getData();
                        if (button.classList.contains('rjparam-history')) showHistory(row);
                        else if (button.classList.contains('rjparam-info')) showInfo(row);
                        else rjParamDialog.open({parameter: row.parameter});
                    },
                },
                {title: 'Contains', field: 'contains', minWidth: 230, widthGrow: 2, headerSort: false},
                {
                    title: 'Value', field: 'value', width: 110, tooltip: (ev, cell) => cell.getData().level === 'parameter' ? valueText(cell.getData()) : '',
                    formatter: cell => cell.getData().level === 'parameter' ? valueNode(cell.getData()) : '',
                },
                {title: 'Units', field: 'units', minWidth: 80, widthGrow: 1},
                {title: 'Last edited', field: 'last_modified', minWidth: 160, widthGrow: 1},
                {title: 'Edited by', field: 'last_modified_by', minWidth: 90, widthGrow: 1},
            ];

            this.table = new Tabulator(container, {
                data: this.tree(data.rows, plural),
                index: 'key',
                dataTree: true,
                dataTreeChildField: '_children',
                dataTreeStartExpanded: false,
                dataTreeElementColumn: 'name',
                dataTreeChildIndent: 18,
                layout: 'fitColumns',
                maxHeight: '75vh',
                columns,
                initialSort: [{column: 'name', dir: 'asc'}],
                placeholder: 'No parameters',
            });
            document.addEventListener('rjparam:saved', () => this.reload(plural));
        },

        /** sections › subsections › parameters, with what each one contains; a parameter without subsection goes under General */
        tree(rows, plural) {
            const sections = new Map();
            rows.forEach(row => {
                const section = row.section || 'General', subsection = row.subsection || 'General';
                if (!sections.has(section)) sections.set(section, {key: 'S:' + section, name: section, level: 'section', _children: new Map()});
                const subs = sections.get(section)._children;
                if (!subs.has(subsection)) subs.set(subsection, {key: 'SS:' + section + '\u0000' + subsection, name: subsection, level: 'subsection', _children: []});
                subs.get(subsection)._children.push({...row, key: 'P:' + row.parameter, name: row.label || row.parameter, level: 'parameter'});
            });
            return [...sections.values()].map(section => {
                const subs = [...section._children.values()];
                subs.forEach(sub => { sub.contains = plural(sub._children.length, 'parameter'); });
                const parameters = subs.reduce((n, sub) => n + sub._children.length, 0);
                return {...section, contains: plural(subs.length, 'subsection') + ' · ' + plural(parameters, 'parameter'), _children: subs};
            });
        },

        /** reloads keeping the sections and subsections that were open */
        async reload(plural) {
            const data = await call('list');
            const open = new Set();
            const walk = rows => rows.forEach(row => { if (row.isTreeExpanded()) { open.add(row.getIndex()); walk(row.getTreeChildren()); } });
            walk(this.table.getRows());
            await this.table.replaceData(this.tree(data.rows, plural));
            const reopen = rows => rows.forEach(row => { if (open.has(row.getIndex())) { row.treeExpand(); reopen(row.getTreeChildren()); } });
            reopen(this.table.getRows());
        },
    };

    document.addEventListener('click', ev => {
        const trigger = ev.target.closest('[data-rjparam-filter]');
        if (!trigger) return;
        ev.preventDefault();
        let filter;
        try { filter = JSON.parse(trigger.dataset.rjparamFilter || '{}'); } catch (e) { filter = {}; }
        rjParamDialog.open(filter && typeof filter === 'object' ? filter : {});
    });

    window.rjParamDialog = rjParamDialog;
    window.rjParamTable = rjParamTable;
    window.rjParamTree = rjParamTree;
})();
