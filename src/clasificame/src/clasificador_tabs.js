/**
 * ClasificadorTabs: several Clasificador widgets in tabs, with one Guardar for all of them.
 * Requires clasificador.js (+ SortableJS), clasificador.css and clasificador_tabs.css.
 *
 * In a page or part of a page:
 *     let tabs = ClasificadorTabs.create(document.getElementById('permisos'), options);
 * In a modal <dialog> (transparent backdrop; closes only with ✕ or Cerrar, never with Esc or a click outside):
 *     let tabs = ClasificadorTabs.openDialog(options);
 *
 * options = {
 *     title: 'Permisos para Notas',                    // dialog title, only used by openDialog
 *     tabs: [
 *         {id: 'puede_editar', label: 'Editar',  clasificador: { ...Clasificador.create options... }},
 *         {id: 'tiendas',      label: 'Tiendas', clasificador: { ...other items, other buckets... }},
 *     ],
 *     onSave: async function (unsavedTabs) {},         // [{id, value, changes}], throw Error(message) if it fails
 *     onClose: function () {},                         // openDialog only, after it closed
 * }
 * tabs.isDirty(); tabs.save(); tabs.get('tiendas'); tabs.activate('tiendas'); tabs.close(); tabs.destroy();
 *
 * A tab with changes that are not saved shows a mark. Each Clasificador is created the first time its tab is shown.
 * Groups are not part of Guardar: the group editor saves them on its own.
 */
const ClasificadorTabs = (function () {
    'use strict';

    const VERSION = '1.0.0';

    const defaultTexts = {
        save: 'Guardar',
        saved: 'Cambios guardados',
        undo: 'Deshacer esta pestaña',
        close: 'Cerrar',
        unsaved: 'Cambios sin guardar',
        closeQuestion: 'Hay cambios sin guardar.',
        saveAndClose: 'Guardar y cerrar',
        closeWithoutSaving: 'Cerrar sin guardar',
        keepEditing: 'Seguir editando',
        error: 'Error inesperado, intente más tarde.',
    };

    const defaultOptions = {
        title: '',
        tabs: [],
        onSave: async function () {},
        onClose: function () {},
        texts: {},
    };

    function h(tag, className, text) {
        let el = document.createElement(tag);
        if (className)
            el.className = className;
        if (typeof text !== 'undefined' && text !== null)
            el.textContent = text;
        return el;
    }

    function button(className, text) {
        let el = h('button', className, text);
        el.type = 'button';
        return el;
    }

    /**
     * Modal question before closing with unsaved changes.
     * @returns {Promise<string>} 'save' | 'discard' | 'stay' (Esc means stay)
     */
    function askClose(texts) {
        return new Promise(function (resolve) {
            let dialog = h('dialog', 'clf-dialog clf-dialog-confirm');
            let stay = button('clft-ask-stay', texts.keepEditing);
            let discard = button('clf-dialog-danger', texts.closeWithoutSaving);
            let save = button('clf-dialog-save', texts.saveAndClose);
            let foot = h('div', 'clf-dialog-foot');
            foot.append(stay, discard, save);
            dialog.append(h('p', 'clf-dialog-text', texts.closeQuestion), foot);
            stay.addEventListener('click', function () { dialog.close('stay'); });
            discard.addEventListener('click', function () { dialog.close('discard'); });
            save.addEventListener('click', function () { dialog.close('save'); });
            dialog.addEventListener('close', function () {
                dialog.remove();
                resolve(dialog.returnValue || 'stay');
            });
            document.body.append(dialog);
            dialog.showModal();
            save.focus();
        });
    }

    /** @param {Function|null} onCloseRequest when given, a Cerrar button is added and calls it */
    function build(root, options, onCloseRequest) {
        if (!(root instanceof HTMLElement))
            throw new Error('ClasificadorTabs: root element not found');
        if (typeof Clasificador === 'undefined')
            throw new Error('ClasificadorTabs: clasificador.js is required');

        const opt = Object.assign({}, defaultOptions, options);
        const texts = Object.assign({}, defaultTexts, opt.texts);
        const tabs = new Map();     // tabKey => {id, label, options, tabEl, markEl, panelEl, clasificador}
        const dom = {};
        let activeKey = '';
        let isSaving = false;
        let messageTimer = null;

        // ---------- state ----------

        function isTabDirty(tab) {
            return tab.clasificador !== null && tab.clasificador.isDirty();
        }

        function isDirty() {
            return Array.from(tabs.values()).some(isTabDirty);
        }

        // ---------- render ----------

        function renderSkeleton() {
            root.classList.add('clft');
            root.replaceChildren();
            dom.tabList = h('div', 'clft-tabs');
            dom.tabList.setAttribute('role', 'tablist');
            dom.panels = h('div', 'clft-panels');

            tabs.forEach(function (tab, tabKey) {
                tab.tabEl = button('clft-tab', tab.label);
                tab.tabEl.setAttribute('role', 'tab');
                tab.tabEl.dataset.tabId = tabKey;
                tab.markEl = h('span', 'clft-mark', ' ●');
                tab.markEl.title = texts.unsaved;
                tab.markEl.hidden = true;
                tab.tabEl.append(tab.markEl);
                dom.tabList.append(tab.tabEl);

                tab.panelEl = h('div', 'clft-panel');
                tab.panelEl.setAttribute('role', 'tabpanel');
                tab.panelEl.hidden = true;
                dom.panels.append(tab.panelEl);
            });

            dom.foot = h('div', 'clft-foot');
            dom.message = h('span', 'clft-message');
            dom.message.setAttribute('aria-live', 'polite');
            dom.undo = button('clft-undo', texts.undo);
            dom.save = button('clft-save', texts.save);
            dom.foot.append(dom.message, dom.undo, dom.save);
            if (onCloseRequest) {
                dom.close = button('clft-close', texts.close);
                dom.foot.append(dom.close);
            }
            root.append(dom.tabList, dom.panels, dom.foot);
        }

        function renderMarks() {
            tabs.forEach(function (tab) {
                let isUnsaved = isTabDirty(tab);
                tab.markEl.hidden = !isUnsaved;
                tab.tabEl.classList.toggle('clft-unsaved', isUnsaved);
                tab.tabEl.setAttribute('aria-label', tab.label + (isUnsaved ? ', ' + texts.unsaved : ''));
            });
            dom.save.disabled = isSaving || !isDirty();
            dom.undo.disabled = isSaving || !tabs.has(activeKey) || !isTabDirty(tabs.get(activeKey));
        }

        function showMessage(text, isError) {
            clearTimeout(messageTimer);
            dom.message.textContent = text;
            dom.message.classList.toggle('clft-message-error', isError === true);
            if (!isError)
                messageTimer = setTimeout(function () { dom.message.textContent = ''; }, 5000);
        }

        function createClasificador(tab) {
            let hostOnChange = tab.options.onChange;
            let el = h('div', 'clft-clasificador');
            tab.panelEl.append(el);
            tab.clasificador = Clasificador.create(el, Object.assign({}, tab.options, {
                onChange: function (change) {
                    if (typeof hostOnChange === 'function')
                        hostOnChange(change);
                    renderMarks();
                },
            }));
        }

        function activate(tabId) {
            let tabKey = String(tabId);
            if (!tabs.has(tabKey))
                return;
            activeKey = tabKey;
            tabs.forEach(function (tab, key) {
                let isActive = key === tabKey;
                tab.panelEl.hidden = !isActive;
                tab.tabEl.setAttribute('aria-selected', isActive ? 'true' : 'false');
                tab.tabEl.tabIndex = isActive ? 0 : -1;
            });
            let tab = tabs.get(tabKey);
            if (tab.clasificador === null)
                createClasificador(tab);
            renderMarks();
        }

        // ---------- save ----------

        /** @returns {Promise<boolean>} true when there was nothing to save or everything was saved */
        async function save() {
            if (isSaving)
                return false;
            let unsaved = Array.from(tabs.values()).filter(isTabDirty);
            if (!unsaved.length)
                return true;
            isSaving = true;
            renderMarks();
            try {
                await opt.onSave(unsaved.map(function (tab) {
                    return {id: tab.id, value: tab.clasificador.value(), changes: tab.clasificador.changes()};
                }));
                unsaved.forEach(function (tab) { tab.clasificador.commit(); });
                showMessage(texts.saved, false);
                return true;
            } catch (error) {
                showMessage(error && error.message ? error.message : texts.error, true);
                return false;
            } finally {
                isSaving = false;
                renderMarks();
            }
        }

        // ---------- events ----------

        function onClick(event) {
            let target = event.target instanceof Element ? event.target : null;
            if (!target)
                return;
            let tabEl = target.closest('.clft-tab');
            if (tabEl && dom.tabList.contains(tabEl))
                return activate(tabEl.dataset.tabId);
            if (target === dom.save)
                return save();
            if (target === dom.undo) {
                tabs.get(activeKey).clasificador.reset();
                return renderMarks();
            }
            if (dom.close && target === dom.close)
                onCloseRequest();
        }

        function onKeydown(event) {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
                return;
            if (!(event.target instanceof Element) || !event.target.classList.contains('clft-tab'))
                return;
            let keys = Array.from(tabs.keys());
            let next = keys[keys.indexOf(activeKey) + (event.key === 'ArrowRight' ? 1 : -1)];
            if (typeof next === 'undefined')
                return;
            activate(next);
            tabs.get(next).tabEl.focus();
        }

        function onBeforeUnload(event) {
            if (isDirty())
                event.preventDefault();     // the browser shows its own "leave page?" question
        }

        // ---------- public ----------

        const api = {
            version: VERSION,
            isDirty: isDirty,
            save: save,
            activate: activate,

            /** @returns {Object|null} the Clasificador of that tab; null if the tab has not been shown yet */
            get: function (tabId) {
                let tab = tabs.get(String(tabId));
                return tab ? tab.clasificador : null;
            },

            destroy: function () {
                clearTimeout(messageTimer);
                window.removeEventListener('beforeunload', onBeforeUnload);
                root.removeEventListener('click', onClick);
                root.removeEventListener('keydown', onKeydown);
                tabs.forEach(function (tab) {
                    if (tab.clasificador !== null)
                        tab.clasificador.destroy();
                    tab.clasificador = null;
                });
                root.replaceChildren();
                root.classList.remove('clft');
            },
        };

        // ---------- init ----------

        (opt.tabs || []).forEach(function (tab) {
            tabs.set(String(tab.id), {
                id: tab.id,
                label: typeof tab.label === 'undefined' ? String(tab.id) : tab.label,
                options: tab.clasificador || {},
                clasificador: null,
            });
        });
        if (tabs.size === 0)
            throw new Error('ClasificadorTabs: at least one tab is required');

        renderSkeleton();
        root.addEventListener('click', onClick);
        root.addEventListener('keydown', onKeydown);
        window.addEventListener('beforeunload', onBeforeUnload);
        activate(tabs.keys().next().value);

        return api;
    }

    function create(root, options) {
        return build(root, options, null);
    }

    function openDialog(options) {
        const opt = Object.assign({}, defaultOptions, options);
        const texts = Object.assign({}, defaultTexts, opt.texts);

        let dialog = h('dialog', 'clf-dialog clft-dialog');
        dialog.setAttribute('closedby', 'none');
        let head = h('div', 'clf-dialog-head');
        let closeX = button('clf-dialog-close', '✕');
        closeX.title = texts.close;
        closeX.setAttribute('aria-label', texts.close);
        head.append(h('h2', 'clf-dialog-title', opt.title), closeX);
        Clasificador.makeDialogMovable(dialog, head);
        let body = h('div', 'clft-dialog-body');
        dialog.append(head, body);
        document.body.append(dialog);

        let isAsking = false;

        function finish() {
            api.destroy();
            dialog.close();
            dialog.remove();
            opt.onClose();
        }

        async function requestClose() {
            if (isAsking || !dialog.isConnected)
                return;
            if (api.isDirty()) {
                isAsking = true;
                let answer = await askClose(texts);
                isAsking = false;
                if (answer === 'stay')
                    return;
                if (answer === 'save' && !(await api.save()))
                    return;
            }
            finish();
        }

        // Esc does nothing: only ✕ and Cerrar close, and both go through requestClose
        dialog.addEventListener('cancel', function (event) { event.preventDefault(); });
        dialog.addEventListener('keydown', function (event) {
            if (event.key === 'Escape')
                event.preventDefault();
        });
        closeX.addEventListener('click', requestClose);

        const api = build(body, options, requestClose);
        api.close = requestClose;
        dialog.showModal();
        return api;
    }

    return {version: VERSION, create: create, openDialog: openDialog};
})();
