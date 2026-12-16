/**
 * rjTabSelect: a select column for any Tabulator (6.x) with totals of the selected rows and a control to see only the selected rows,
 * only the unselected ones, or all. The Tabulator port of iacJqGridSelect (jqGrid). Vanilla js, self contained, no jQuery.
 *
 *   const sel = rjTabSelect(container, tabulatorOptions, {
 *       sumCols: {                                        // the columns to total over the selected rows (field: options). {} is sum
 *           total: {f: 'sum', cat: 'currency_id', labels: {1: 'Mx', 2: 'USD'}},   // one line per category of another column
 *           quantity: {},                                 // f: 'sum' (default) | 'max' | 'min' | 'count' | 'avg'
 *           rolls: {cat: 'in_out', net: {label: 'Total', negative: ['Out']}},     // net: a line that adds the categories, these subtract
 *           price: {decimals: 4},                         // format: v => string replaces decimals (default 2, count 0)
 *       },
 *       control: 'header',                                // 'header' (in the select column, default) | 'above' (before the table) | Element | false
 *       position: 0,                                      // where the select column goes in columns
 *       column: {frozen: true},                           // merged into the select column definition
 *       selected: ['3', '7'],                             // ids (table index) selected at start
 *       onChange: sel => {},                              // also the DOM event 'rjsel:changed' on the table element, detail {ids, mode, totals}
 *   });
 *   sel.table                                             // the Tabulator
 *   sel.selectedIds(); sel.selectedData(); sel.isSelected(id); sel.select(ids, checked = true); sel.selectAll(checked); sel.clear();
 *   sel.showSelected(); sel.showUnselected(); sel.showAll(); sel.mode();   // 'selected' | 'unselected' | 'all'
 *   sel.totals();                                         // {field: {count, lines: [{label, value, text, count}]}}
 *   sel.recalc();
 * The rows are known by the table index (option index, 'id' by default): the selection survives replaceData / setData.
 * The totals are over the selected rows (☑), or over the unselected rows while only those show (☐); they go in the top calcs row (columnCalcs).
 * The view filter is a Tabulator filter: use addFilter / removeFilter on the table, setFilter / clearFilter would drop it.
 * The two step form, when the table is built elsewhere:
 *   const options = rjTabSelect.options(tabulatorOptions, selectOptions); const table = new Tabulator(container, options); const sel = rjTabSelect.attach(table);
 */
(function () {
    'use strict';
    if (window.rjTabSelect) return; // loaded twice

    const FIELD = '_rjsel';
    const TEXTS = {
        selectAll: 'Select / unselect the rows shown', selected: 'Only the selected rows', unselected: 'Only the unselected rows', all: 'All the rows',
        row: 'Select', rows: 'rows',
    };

    function el(tag, props = {}, ...children) {
        const node = Object.assign(document.createElement(tag), props);
        node.append(...children.filter(c => c !== null && c !== undefined));
        return node;
    }

    /** 1,234.50 → 1234.5; '$ -3' → -3; '' and text → null */
    function toNumber(value) {
        if (typeof value === 'number') return Number.isFinite(value) ? value : null;
        if (value === null || value === undefined) return null;
        const text = String(value).replace(/<[^>]*>/g, '').replace(/[^0-9.\-]/g, '');
        if (text === '' || text === '-' || text === '.') return null;
        const n = parseFloat(text);
        return Number.isFinite(n) ? n : null;
    }

    const F = ['sum', 'max', 'min', 'count', 'avg'];

    /** the totals of one column over rows: {count, lines: [{label, value, count}]} (one line, or one per category) */
    function compute(def, rows) {
        const fresh = () => ({sum: 0, max: null, min: null, count: 0, numbers: 0});
        const add = (acc, v) => {
            acc.count++;
            if (v === null) return;
            acc.numbers++;
            acc.sum += v;
            if (acc.max === null || v > acc.max) acc.max = v;
            if (acc.min === null || v < acc.min) acc.min = v;
        };
        const result = acc => {
            switch (def.f) {
                case 'max': return acc.max;
                case 'min': return acc.min;
                case 'count': return acc.count;
                case 'avg': return acc.numbers ? acc.sum / acc.numbers : null;
                default: return acc.numbers ? acc.sum : null;
            }
        };
        if (!def.cat) {
            const acc = fresh();
            rows.forEach(r => add(acc, toNumber(r[def.field])));
            return {count: acc.count, lines: [{label: '', value: result(acc), count: acc.count}]};
        }
        const cats = new Map();
        rows.forEach(r => {
            const cat = String(r[def.cat] ?? '');
            if (!cats.has(cat)) cats.set(cat, fresh());
            add(cats.get(cat), toNumber(r[def.field]));
        });
        const lines = [...cats].map(([cat, acc]) => ({label: def.labels?.[cat] ?? cat, value: result(acc), count: acc.count, cat}));
        if (def.net && lines.length) {
            const negative = def.net.negative ?? [];
            let net = 0, count = 0, any = false;
            lines.forEach(line => {
                count += line.count;
                if (line.value === null) return;
                any = true;
                net += negative.includes(line.cat) ? -line.value : line.value;
            });
            lines.push({label: def.net.label ?? 'Total', value: any ? net : null, count, cat: ''});
        }
        return {count: rows.length, lines};
    }

    function formatter(def) {
        if (typeof def.format === 'function') return def.format;
        const decimals = def.decimals ?? (def.f === 'count' ? 0 : 2);
        const nf = new Intl.NumberFormat(undefined, {minimumFractionDigits: decimals, maximumFractionDigits: decimals});
        return v => nf.format(v);
    }

    /** normalizes sumCols: {field: {f, cat, labels, net, decimals, format}} → [{field, f, cat, labels, net, format}] */
    function sumColumns(sumCols) {
        return Object.entries(sumCols || {}).map(([field, d]) => {
            const def = {field, f: F.includes(d?.f) ? d.f : 'sum', cat: d?.cat || null, labels: d?.labels || null, net: d?.net || null, decimals: d?.decimals, format: d?.format};
            def.format = formatter(def);
            return def;
        });
    }

    function create(container, tabulatorOptions, selectOptions) {
        const options = prepare(tabulatorOptions, selectOptions);
        return attach(new Tabulator(container, options));
    }

    /** adds the select column and the topCalc of the sumCols to the Tabulator options; the state goes in options.rjSelect */
    function prepare(tabulatorOptions, selectOptions = {}) {
        const options = {...tabulatorOptions};
        const texts = {...TEXTS, ...(selectOptions.texts || {})};
        const state = {
            options: selectOptions, texts, ids: new Set((selectOptions.selected || []).map(String)), mode: 'all', sums: sumColumns(selectOptions.sumCols),
            totals: {}, sel: null, // sel: the api, set by attach
        };
        options.rjSelect = state;
        const inHeader = selectOptions.control === undefined || selectOptions.control === 'header';
        const column = {
            title: '', field: FIELD, width: inHeader ? 104 : 44, hozAlign: 'center', headerHozAlign: 'center', headerSort: false, download: false, print: false,
            cssClass: 'rjsel-col', resizable: false,
            formatter: cell => {
                const row = cell.getRow(), id = String(row.getIndex());
                const box = el('input', {type: 'checkbox', className: 'rjsel-box', checked: state.ids.has(id), ariaLabel: texts.row});
                box.addEventListener('change', () => state.sel.select([id], box.checked));
                row.getElement().classList.toggle('rjsel-selected', state.ids.has(id));
                return box;
            },
            ...(selectOptions.column || {}),
        };
        if (inHeader)
            column.titleFormatter = () => controlNode(state, true);
        const columns = [...(options.columns || [])];
        columns.splice(selectOptions.position ?? 0, 0, column);
        state.sums.forEach(def => {
            const i = columns.findIndex(c => c.field === def.field);
            if (i < 0) { console.warn('rjTabSelect: sumCols column not found: ' + def.field); return; }
            columns[i] = {
                ...columns[i],
                topCalc: (values, data) => compute(def, data.filter(r => state.mode === 'unselected' ? !state.ids.has(String(r[indexField(options)])) : state.ids.has(String(r[indexField(options)])))),
                topCalcFormatter: cell => totalNode(state, def, cell.getValue()),
            };
        });
        options.columns = columns;
        return options;
    }

    function indexField(options) { return options.index || 'id'; }

    /** the select all checkbox and the three radios: selected, unselected, all */
    function controlNode(state, inHeader) {
        const texts = state.texts, name = 'rjsel' + Math.random().toString(36).slice(2);
        const all = el('input', {type: 'checkbox', className: 'rjsel-all', title: texts.selectAll, ariaLabel: texts.selectAll});
        all.addEventListener('change', () => state.sel.selectAll(all.checked));
        const radio = (mode, text, title) => {
            const input = el('input', {type: 'radio', name, value: mode, checked: state.mode === mode, ariaLabel: title});
            input.addEventListener('change', () => { if (input.checked) state.sel[mode === 'selected' ? 'showSelected' : mode === 'unselected' ? 'showUnselected' : 'showAll'](); });
            return el('label', {className: 'rjsel-mode', title}, input, el('span', {textContent: text}));
        };
        const node = el('span', {className: 'rjsel-control' + (inHeader ? ' rjsel-control-header' : '')},
            radio('selected', '☑', texts.selected), radio('unselected', '☐', texts.unselected), radio('all', 'a', texts.all), all);
        node.addEventListener('click', ev => ev.stopPropagation()); // not a header click for Tabulator
        state.controls = state.controls || [];
        state.controls.push(node);
        return node;
    }

    function totalNode(state, def, total) {
        const node = el('div', {className: 'rjsel-total'});
        if (!total || !total.count) return node;
        const mark = state.mode === 'unselected' ? '☐' : '☑';
        total.lines.forEach(line => {
            if (line.value === null && def.f !== 'count') return;
            const text = def.format(line.value ?? 0);
            node.append(el('div', {className: 'rjsel-line', title: line.count + ' ' + state.texts.rows, textContent: [text, line.label, mark].filter(Boolean).join(' ')}));
        });
        return node;
    }

    /** the api over a built Tabulator whose options came from prepare() */
    function attach(table) {
        const state = table.options.rjSelect;
        if (!state) throw new Error('rjTabSelect.attach: the table options were not prepared with rjTabSelect.options()');
        const index = indexField(table.options);
        const texts = state.texts;
        const viewFilter = data => state.mode === 'selected' ? state.ids.has(String(data[index])) : !state.ids.has(String(data[index]));

        const sel = {
            table,
            selectedIds: () => [...state.ids],
            selectedData: () => table.getData().filter(r => state.ids.has(String(r[index]))),
            isSelected: id => state.ids.has(String(id)),
            mode: () => state.mode,
            totals: () => state.totals,

            select(ids, checked = true) {
                ids.forEach(id => checked ? state.ids.add(String(id)) : state.ids.delete(String(id)));
                refresh();
                return sel;
            },
            /** selects / unselects the rows that pass the filters (the rows shown) */
            selectAll(checked) {
                table.getRows('active').forEach(row => checked ? state.ids.add(String(row.getIndex())) : state.ids.delete(String(row.getIndex())));
                refresh();
                return sel;
            },
            /** nothing selected, every row shown */
            clear() {
                state.ids.clear();
                return setMode('all');
            },
            showSelected: () => setMode('selected'),
            showUnselected: () => setMode('unselected'),
            showAll: () => setMode('all'),
            recalc() { table.recalc(); readTotals(); return sel; },
        };
        state.sel = sel;

        function setMode(mode) {
            const had = state.mode !== 'all';
            state.mode = mode;
            if (had) table.removeFilter(viewFilter);    // removeFilter and addFilter refilter, and the refilter recalcs the totals
            if (mode !== 'all') table.addFilter(viewFilter);
            else if (!had) table.recalc();
            paint();
            readTotals();
            return sel;
        }

        /** after the selection changed: boxes, row classes, totals, and the view filter if one is on */
        function refresh() {
            paint();
            if (state.mode !== 'all') table.refreshFilter();
            else table.recalc();
            readTotals();
        }

        function paint() {
            const column = table.getColumn(FIELD);
            if (column) column.getCells().forEach(cell => {
                const row = cell.getRow();
                if (!row || row.getElement().classList.contains('tabulator-calcs')) return; // the totals row has a cell too
                const on = state.ids.has(String(row.getIndex()));
                const box = cell.getElement().querySelector('input');
                if (box) box.checked = on;
                row.getElement().classList.toggle('rjsel-selected', on);
            });
            const shown = table.getRows('active');
            const allShown = shown.length > 0 && shown.every(row => state.ids.has(String(row.getIndex())));
            (state.controls || []).forEach(node => {
                node.querySelector('.rjsel-all').checked = allShown;
                node.querySelectorAll('input[type=radio]').forEach(r => { r.checked = r.value === state.mode; });
            });
        }

        function readTotals() {
            const top = state.sums.length ? (table.getCalcResults().top || {}) : {};
            state.totals = {};
            state.sums.forEach(def => { if (top[def.field]) state.totals[def.field] = top[def.field]; });
            table.element.dispatchEvent(new CustomEvent('rjsel:changed', {bubbles: true, detail: {ids: sel.selectedIds(), mode: state.mode, totals: state.totals}}));
            if (typeof state.options.onChange === 'function') state.options.onChange(sel);
        }

        const control = state.options.control;
        if (control === 'above' || control instanceof Element) {
            const node = controlNode(state, false);
            node.title = texts.rows;
            if (control instanceof Element) control.append(node);
            else table.element.parentNode.insertBefore(el('div', {className: 'rjsel-above'}, node), table.element);
        }
        table.on('tableBuilt', () => { paint(); readTotals(); });
        table.on('dataProcessed', () => { if (table.initialized) { paint(); readTotals(); } });
        return sel;
    }

    create.options = prepare;
    create.attach = attach;
    create.compute = compute; // for tests
    window.rjTabSelect = create;
})();
