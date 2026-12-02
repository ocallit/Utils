/**
 * The screen of the deleted records (deleted.php): a Tabulator with remote pagination (delete date, who deleted it, what it was, its id) and a button
 * that shows the values the record had when it was deleted. Vanilla js. rjHistDeleted.init(element, table, words)  (words: History::$words)
 */
(function () {
    'use strict';
    const API_URL = new URL('api.php', document.currentScript.src).href;
    let words = {}; // the english word => its translation (History::$words), given to init()

    /** the translation of an english word; what is not in words shows as is. {name} in the word is replaced by vars.name */
    function t(word, vars = {}) {
        return (words[word] ?? word).replace(/\{(\w+)\}/g, (m, name) => vars[name] ?? m);
    }

    async function call(action, data = {}) {
        let response;
        try {
            response = await fetch(API_URL, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action, ...data})});
        } catch (e) { throw Object.assign(new Error(t("Error: can't reach the server.")), {detail: String(e)}); }
        const text = await response.text();
        let json;
        try { json = JSON.parse(text); } catch (e) {
            throw Object.assign(new Error(t('Error reading the history (HTTP {status}).', {status: response.status})), {detail: text.slice(0, 2000)});
        }
        if (json.error) throw Object.assign(new Error(json.error), {detail: json.detail});
        return json;
    }

    function el(tag, props = {}, ...children) {
        const node = Object.assign(document.createElement(tag), props);
        node.append(...children.filter(c => c !== null && c !== undefined));
        return node;
    }

    function errorNode(error) {
        const detail = error.detail === undefined ? '' : (typeof error.detail === 'string' ? error.detail : JSON.stringify(error.detail, null, 2));
        const report = [t('History error: {message}', {message: error.message}), t('Page: {page}', {page: location.href}), t('When: {date}', {date: new Date().toString()}), detail && t('Details:') + '\n' + detail].filter(Boolean).join('\n');
        return el('div', {className: 'rjhist-error', role: 'alert'}, el('strong', {textContent: error.message}),
            el('details', {open: true}, el('summary', {textContent: t('What to tell us')}), el('textarea', {className: 'rjhist-report', readOnly: true, rows: 8, value: report})));
    }

    /** a dialog the user can drag by its title bar and resize (css) */
    function dialogFrame(title) {
        const dialog = el('dialog', {className: 'rjhist-dialog'});
        const close = el('button', {type: 'button', className: 'rjhist-x', textContent: '×', title: t('Close'), ariaLabel: t('Close')});
        close.addEventListener('click', () => dialog.close());
        const bar = el('div', {className: 'rjhist-titlebar'}, el('span', {className: 'rjhist-title', textContent: title}), close);
        dialog.append(bar);
        bar.addEventListener('pointerdown', ev => {
            if (ev.button !== 0 || ev.target.closest('button')) return;
            const box = dialog.getBoundingClientRect();
            const dx = ev.clientX - box.left, dy = ev.clientY - box.top;
            Object.assign(dialog.style, {margin: '0', left: box.left + 'px', top: box.top + 'px', right: 'auto', bottom: 'auto'});
            bar.setPointerCapture(ev.pointerId);
            const move = e => {
                dialog.style.left = Math.min(Math.max(0, e.clientX - dx), window.innerWidth - 80) + 'px';
                dialog.style.top = Math.min(Math.max(0, e.clientY - dy), window.innerHeight - 40) + 'px';
            };
            const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); };
            bar.addEventListener('pointermove', move);
            bar.addEventListener('pointerup', up);
        });
        dialog.addEventListener('close', () => dialog.remove());
        document.body.append(dialog);
        return dialog;
    }

    function showHtml(title, content) {
        const dialog = dialogFrame(title);
        const close = el('button', {type: 'button', textContent: t('Close')});
        close.addEventListener('click', () => dialog.close());
        dialog.append(el('div', {className: 'rjhist-form'}, el('div', {className: 'rjhist-body'}, content), el('div', {className: 'rjhist-buttons'}, close)));
        dialog.showModal();
    }

    /** selects the table and copies it (text and html: pastes into Word and Excel) */
    function copyTable(table) {
        const range = document.createRange();
        range.selectNodeContents(table);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        document.execCommand('copy');
    }

    async function showValues(table, row) {
        let data;
        try { data = await call('record', {table, history_id: row.history_id}); } catch (e) { showHtml(t('Error'), errorNode(e)); return; }
        const body = el('div', {});
        if (!data.html) { body.textContent = t('The values were not found.'); showHtml(row.label, body); return; }
        body.innerHTML = data.html; // built and escaped by the server (History::deletedRecord)
        const copy = el('button', {type: 'button', className: 'rjhist-copy', textContent: t('Copy table')});
        copy.addEventListener('click', () => { copyTable(body.querySelector('table')); copy.textContent = t('Copied'); });
        showHtml(t('Deleted {date} by {user}: {label}', {date: row.date, user: row.user_nick, label: row.label}), el('div', {}, copy, body));
    }

    window.rjHistDeleted = {
        table: null,

        init(container, table, translations = {}) {
            words = translations;
            if (typeof Tabulator === 'undefined') { container.append(errorNode(new Error(t('Error: the table library (Tabulator) did not load.')))); return; }
            try {
                this.table = new Tabulator(container, {
                    layout: 'fitColumns',
                    maxHeight: '75vh',
                    pagination: true,
                    paginationMode: 'remote',
                    paginationSize: 25,
                    paginationSizeSelector: [10, 25, 50, 100],
                    ajaxURL: API_URL, // not used: ajaxRequestFunc asks the server
                    ajaxRequestFunc: async (url, config, params) => {
                        try { return await call('deleted', {table, page: params.page, size: params.size}); } catch (e) { container.before(errorNode(e)); throw e; }
                    },
                    placeholder: t('No record was deleted'),
                    columns: [
                        {title: '', width: 70, headerSort: false, hozAlign: 'center',
                            formatter: () => el('button', {type: 'button', className: 'rjhist-values', textContent: '👁', title: t('The values it had'), ariaLabel: t('The values it had')}),
                            cellClick: (ev, cell) => { if (ev.target.closest('button')) showValues(table, cell.getData()); }},
                        {title: t('Deleted'), field: 'date', headerSort: false, width: 170},
                        {title: t('Deleted by'), field: 'user_nick', headerSort: false, width: 140},
                        {title: t('Record'), field: 'label', headerSort: false, minWidth: 200, widthGrow: 2},
                        {title: t('Id'), field: 'id', headerSort: false, minWidth: 120, widthGrow: 1},
                    ],
                });
            } catch (e) { container.append(errorNode(e)); }
        },
    };
})();
