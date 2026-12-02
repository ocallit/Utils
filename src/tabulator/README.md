# tabulator

Helpers for the Tabulator (6.x) tables of the project. Client side only: no PHP, no api. Every feature loads Tabulator from the CDN (`tabulator-tables@6.3.0`); load these files after it with a relative path (`../tabulator/`), every feature is at `src/<feature>/`.

## rjTabSelect — mark rows, totals of the marked rows, see only the marked / unmarked rows

The Tabulator port of `iacJqGridSelect` (jqGrid). A checkbox column marks rows; the totals of the marked rows (sum, max, min, count, avg, by category or not) show in the top calcs row over their columns; a control shows only the marked rows (☑), only the unmarked (☐) or all (a), and a box marks / unmarks every row shown (the rows that pass the filters). `demo.html` shows it.

```html
<link rel="stylesheet" href="../tabulator/tabulator_select.css">
<script src="../tabulator/tabulator_select.js"></script>
```
```js
const sel = rjTabSelect(container, tabulatorOptions, {   // builds the Tabulator: sel.table
    sumCols: {
        total: {cat: 'currency_id', labels: {1: 'Mx', 2: 'USD'}},          // one line per currency
        quantity: {f: 'max', decimals: 0},                                 // f: 'sum' (default) | 'max' | 'min' | 'count' | 'avg'
        rolls: {cat: 'in_out', net: {label: 'Stock', negative: ['Out']}},  // net: a line that adds the categories, these ones subtract
        price: {format: v => v.toFixed(4) + ' €'},                         // format replaces decimals (2, count 0; Intl.NumberFormat)
    },
    control: 'header',    // 'header' (in the select column, default) | 'above' (a line before the table) | an Element | false
    position: 0,          // where the select column goes
    column: {frozen: true},   // merged into the select column definition (width, cssClass...)
    selected: [3, 7],     // marked at start
    onChange: sel => {},  // after any change (marks, view, data); also the DOM event 'rjsel:changed' on the table element, detail {ids, mode, totals}
});
```
The table is built elsewhere: `const options = rjTabSelect.options(tabulatorOptions, selectOptions); const table = new Tabulator(container, options); const sel = rjTabSelect.attach(table);`. The totals are Tabulator `topCalc`s, so the sumCols must be in the columns before the table is built (that is why there is no `attach` alone).

- `sel.selectedIds()` the marked ids (strings) · `sel.selectedData()` their rows · `sel.isSelected(id)` · `sel.select(ids, checked = true)` · `sel.selectAll(checked)` the rows shown · `sel.clear()` nothing marked, all shown.
- `sel.showSelected()`, `sel.showUnselected()`, `sel.showAll()`, `sel.mode()`: `'selected' | 'unselected' | 'all'`.
- `sel.totals()`: `{field: {count, lines: [{label, value, count}]}}` (what the top row shows) · `sel.recalc()`.

The rules:
- A row is known by the table index (`index` option, `id` by default): the marks survive `replaceData` / `setData`, and a row that went away stays marked for when it comes back.
- The totals are of the marked rows (☑). While only the unmarked rows show, they are of the unmarked rows (☐). A value is read as a number out of `1,234.50`, `$ 12`, `<b>7</b>`; a blank or a text counts as a row but not as a number (sum of nothing shows no line).
- The view is a Tabulator filter added with `addFilter`: the page must use `addFilter` / `removeFilter` for its own filters, `setFilter` / `clearFilter` would drop it (header filters are fine).
- The select column has no field in the data (`download: false`): the CSV of the page does not get it. `sel.selectedData()` gives the rows to export or send.
- Texts (titles of the controls) in `texts: {selectAll, selected, unselected, all, row, rows}`.
