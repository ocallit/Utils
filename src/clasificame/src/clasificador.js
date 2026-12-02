/**
 * Clasificador: put items (id + label) into buckets, let the user move them, return where they ended.
 * Requires SortableJS (vendor/Sortable.min.js). No jQuery, no jQuery UI.
 *
 * let clasifica = Clasificador.create(document.getElementById('permiso'), {
 *     title: 'Permiso de edición',
 *     resumen: 'Quién puede ver o editar',
 *     itemNoun: 'Usuarios',
 *     buckets: [
 *         {id: 'Nada', label: 'X',  title: 'Sin Permiso'},
 *         {id: 'RO',   label: 'RO', title: 'Sólo Lectura'},
 *         {id: 'RW',   label: 'RW', title: 'Editar', order: 'manual'}, // order: 'alpha' (default) | 'manual' | function(a, b)
 *     ],
 *     defaultBucketId: 'Nada',
 *     fields: {id: 'user_id', label: 'nick', bucket: 'permiso'},      // column names in each row of items
 *     items: [{user_id: 1, nick: 'Mary', permiso: 'RO', title: 'tooltip', isLocked: false, lockedReason: ''}],
 *     groups: Clasificador.groupsApi({url: '/api/clasificaGrupo/', itemType: 'usuarios'}), // optional
 *     canMove: function ({item, fromBucket, toBucket}) { return {code: 'OK'}; },           // optional rule
 *     onChange: function ({moved, denied, source}) {},
 * });
 * clasifica.value();   // {Nada: [ids], RO: [ids], RW: [ids]}
 * clasifica.changes(); // [{id, from, to}]
 *
 * State lives in `items` (Map). The DOM is rendered from it, never read back as truth.
 * Every way of moving (drag, row buttons, all visible, selection, groups, api) goes through move().
 */
const Clasificador = (function () {
    'use strict';

    const VERSION = '1.0.0';
    let instanceCount = 0;

    const defaultTexts = {
        total: 'Total',
        showing: 'Mostrando',
        of: 'de',
        searchAll: '🔎 Busca en todos',
        searchBucket: '🔎',
        allTo: 'Pasar todos los visibles a',
        visibleTo: 'Pasar los visibles de esta lista a',
        sortableHint: 'Se pueden reordenar arrastrando',
        group: 'Grupo',
        groupChoose: '— Elige un grupo —',
        sendTo: 'Enviar el grupo a…',
        groupEdit: 'Editar grupo',
        groupNew: 'Nuevo grupo',
        groupName: 'Nombre del grupo',
        groupIn: 'En el grupo',
        groupInLabel: 'Sí',
        groupOut: 'Fuera del grupo',
        groupOutLabel: 'No',
        groupNotHere: 'elementos del grupo no se muestran aquí y se conservan',
        groupDelete: 'Borrar grupo',
        groupDeleteConfirm: '¿Borrar el grupo?',
        groupSaved: 'Grupo guardado',
        groupDeleted: 'Grupo borrado',
        groupNeedsName: 'Escribe el nombre del grupo',
        groupNeedsItems: 'Pasa al menos un elemento a «En el grupo»',
        save: 'Guardar',
        cancel: 'Cancelar',
        close: 'Cerrar',
        readOnly: 'Sólo lectura',
        itemLocked: 'Este elemento no puede ser movido',
        notMoved: 'no se movieron',
        error: 'Error inesperado, intente más tarde.',
    };

    const defaultOptions = {
        title: '',
        resumen: '',
        itemNoun: 'registros',
        buckets: [],
        defaultBucketId: null,          // items with an unknown bucket go here; null = first bucket
        fields: {},                     // {id, label, bucket} column names, see defaultFields
        items: [],
        editable: true,
        rowButtons: true,               // a button per bucket on each row, to move without dragging
        globalSearch: true,
        groups: null,                   // {list, save, remove, canEdit} see groupsApi()
        canMove: null,                  // function({item, fromBucket, toBucket}) => {code: 'OK'} | {code, reason}
        onChange: function () {},
        texts: {},
    };

    const defaultFields = {id: 'id', label: 'label', bucket: 'bucketId'};

    const collator = new Intl.Collator('es', {sensitivity: 'base', numeric: true});

    function normalizeText(text) {
        return String(text).trim().replace(/\s+/g, ' ')
            .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    }

    function h(tag, className, text) {
        let el = document.createElement(tag);
        if (className)
            el.className = className;
        if (typeof text !== 'undefined' && text !== null)
            el.textContent = text;
        return el;
    }

    /**
     * Decider: may this item go to that bucket? Pure, no DOM, no I/O.
     * @returns {{code: string, reason?: string}} code 'OK' means go ahead
     */
    function decideMove(item, fromBucket, toBucket, isEditable, canMove, texts) {
        if (!isEditable)
            return {code: 'READ_ONLY', reason: texts.readOnly};
        if (!item)
            return {code: 'ITEM_NOT_FOUND'};
        if (!toBucket)
            return {code: 'BUCKET_NOT_FOUND'};
        if (item.bucketId === toBucket.id)
            return {code: 'SAME_BUCKET'};
        if (item.isLocked)
            return {code: 'ITEM_LOCKED', reason: item.lockedReason || texts.itemLocked};
        if (typeof canMove === 'function') {
            let decision = canMove({item: item, fromBucket: fromBucket, toBucket: toBucket});
            if (decision && decision.code && decision.code !== 'OK')
                return decision;
        }
        return {code: 'OK'};
    }

    /**
     * The user drags a dialog by its head (a pointer or a finger; the buttons of the head still click). The css makes it resizable (resize: both).
     * Used by the dialogs of this file and by clasificador_tabs.js.
     */
    function makeDialogMovable(dialog, handle) {
        handle.addEventListener('pointerdown', function (event) {
            if (event.button !== 0 || event.target.closest('button'))
                return;
            let box = dialog.getBoundingClientRect();
            let dx = event.clientX - box.left;
            let dy = event.clientY - box.top;
            Object.assign(dialog.style, {margin: '0', left: box.left + 'px', top: box.top + 'px', right: 'auto', bottom: 'auto'});
            handle.setPointerCapture(event.pointerId);
            function move(e) {
                dialog.style.left = Math.min(Math.max(0, e.clientX - dx), window.innerWidth - 80) + 'px';
                dialog.style.top = Math.min(Math.max(0, e.clientY - dy), window.innerHeight - 40) + 'px';
            }
            function up() {
                handle.removeEventListener('pointermove', move);
                handle.removeEventListener('pointerup', up);
            }
            handle.addEventListener('pointermove', move);
            handle.addEventListener('pointerup', up);
        });
    }

    function create(root, options) {
        if (!(root instanceof HTMLElement))
            throw new Error('Clasificador: root element not found');
        if (typeof Sortable === 'undefined')
            throw new Error('Clasificador: SortableJS is required');

        const opt = Object.assign({}, defaultOptions, options);
        const texts = Object.assign({}, defaultTexts, opt.texts);
        const fields = Object.assign({}, defaultFields, opt.fields);
        const uid = ++instanceCount;

        const buckets = new Map();      // bucketKey => {id, label, title, order, listEl, countEl, searchEl}
        const items = new Map();        // itemKey => {id, key, label, title, bucketId, position, isLocked, ...}
        const itemEls = new Map();      // itemKey => <li>
        const selectedKeys = new Set();   // members of the chosen group, highlighted
        const dialogs = new Set();        // open <dialog> elements, they live in <body>
        const search = {global: '', byBucket: new Map()};
        const dom = {};
        let sortables = [];
        let groups = [];
        let activeGroupKey = '';
        let isEditable = opt.editable !== false;
        let isOrderDirty = false;
        let positionSeq = 0;
        let messageTimer = null;

        // ---------- state ----------

        function bucketOrDefault(bucketId) {
            let key = String(bucketId);
            if (buckets.has(key))
                return buckets.get(key);
            if (opt.defaultBucketId !== null && buckets.has(String(opt.defaultBucketId)))
                return buckets.get(String(opt.defaultBucketId));
            return buckets.values().next().value;
        }

        function loadItems(rows) {
            items.clear();
            selectedKeys.clear();
            isOrderDirty = false;
            (rows || []).forEach(function (row) {
                let id = row[fields.id];
                if (typeof id === 'undefined' || id === null)
                    return;
                let label = typeof row[fields.label] === 'undefined' || row[fields.label] === null ? id : row[fields.label];
                let bucket = bucketOrDefault(row[fields.bucket]);
                let position = ++positionSeq;
                items.set(String(id), {
                    id: id,
                    key: String(id),
                    label: String(label),
                    searchText: normalizeText(label),
                    title: row.title || '',
                    cssClass: row.cssClass || '',
                    isLocked: row.isLocked === true,
                    lockedReason: row.lockedReason || '',
                    bucketId: bucket.id,
                    position: position,
                    initialBucketId: bucket.id,
                    initialPosition: position,
                    row: row,
                });
            });
        }

        function compareItems(bucket) {
            if (typeof bucket.order === 'function')
                return bucket.order;
            if (bucket.order === 'manual')
                return function (a, b) { return a.position - b.position; };
            return function (a, b) { return collator.compare(a.label, b.label); };
        }

        function itemsOf(bucket) {
            let inBucket = [];
            items.forEach(function (item) {
                if (item.bucketId === bucket.id)
                    inBucket.push(item);
            });
            return inBucket.sort(compareItems(bucket));
        }

        function isVisible(item) {
            if (search.global.length && !item.searchText.includes(search.global))
                return false;
            let bucketSearch = search.byBucket.get(String(item.bucketId)) || '';
            return !bucketSearch.length || item.searchText.includes(bucketSearch);
        }

        function decide(item, toBucket) {
            let fromBucket = item ? buckets.get(String(item.bucketId)) : null;
            return decideMove(item, fromBucket, toBucket, isEditable, opt.canMove, texts);
        }

        /**
         * The only place where an item changes bucket.
         * @returns {{moved: {id, from, to}[], denied: {id, code, reason}[]}}
         */
        function move(ids, toBucketId, source, keepPositionKey) {
            let toBucket = buckets.get(String(toBucketId));
            let moved = [], denied = [];
            let affected = new Set();
            (Array.isArray(ids) ? ids : [ids]).forEach(function (id) {
                let item = items.get(String(id));
                let decision = decide(item, toBucket);
                if (decision.code === 'SAME_BUCKET')
                    return;
                if (decision.code !== 'OK') {
                    denied.push({id: id, code: decision.code, reason: decision.reason || ''});
                    return;
                }
                affected.add(String(item.bucketId));
                moved.push({id: item.id, from: item.bucketId, to: toBucket.id});
                item.bucketId = toBucket.id;
                if (item.key !== keepPositionKey)
                    item.position = ++positionSeq;
            });
            if (moved.length)
                affected.add(String(toBucket.id));
            affected.forEach(function (bucketKey) { renderBucket(buckets.get(bucketKey)); });
            if (denied.length)
                showMessage(denied.length + ' ' + texts.notMoved + (denied[0].reason ? ': ' + denied[0].reason : ''), true);
            if (moved.length)
                opt.onChange({moved: moved, denied: denied, source: source || 'api'});
            return {moved: moved, denied: denied};
        }

        function positionsFromDom(bucket) {
            Array.from(bucket.listEl.children).forEach(function (li) {
                let item = items.get(li.dataset.id);
                if (item)
                    item.position = ++positionSeq;
            });
        }

        // ---------- render ----------

        function renderSkeleton() {
            root.classList.add('clf');
            root.replaceChildren();

            let head = h('div', 'clf-head');
            dom.title = h('div', 'clf-title', opt.title);
            dom.resumen = h('div', 'clf-resumen', opt.resumen);
            dom.total = h('div', 'clf-total');
            head.append(dom.title, dom.resumen, dom.total);

            dom.actions = h('div', 'clf-actions');
            dom.actions.hidden = !opt.groups;
            dom.groupSelect = h('select', 'clf-group-select');
            dom.groupSelect.setAttribute('aria-label', texts.group);
            dom.sendTo = h('select', 'clf-send-to');
            dom.sendTo.setAttribute('aria-label', texts.sendTo);
            dom.groupEdit = h('button', 'clf-group-edit', texts.groupEdit);
            dom.groupEdit.type = 'button';
            dom.groupNew = h('button', 'clf-group-new', texts.groupNew);
            dom.groupNew.type = 'button';
            dom.actions.append(h('label', 'clf-group-label', texts.group), dom.groupSelect, dom.sendTo);
            if (opt.groups && opt.groups.canEdit !== false)
                dom.actions.append(dom.groupEdit, dom.groupNew);

            dom.searchBar = h('div', 'clf-searchbar');
            dom.searchGlobal = h('input', 'clf-search-global');
            dom.searchGlobal.type = 'search';
            dom.searchGlobal.placeholder = texts.searchAll;
            dom.searchGlobal.autocomplete = 'off';
            dom.searchBar.append(dom.searchGlobal);
            dom.searchBar.hidden = !opt.globalSearch;

            dom.message = h('div', 'clf-message');
            dom.message.setAttribute('aria-live', 'polite');

            dom.buckets = h('div', 'clf-buckets');
            dom.sendTo.append(new Option(texts.sendTo, ''));
            let bucketList = Array.from(buckets.values());
            bucketList.forEach(function (bucket, index) {
                dom.sendTo.append(new Option(bucket.title, bucket.id));

                let section = h('section', 'clf-bucket');
                section.dataset.bucketId = bucket.id;
                let header = h('header', 'clf-bucket-head');
                let heading = h('h3', 'clf-bucket-title', bucket.title);
                if (bucket.order === 'manual') {
                    let hint = h('span', 'clf-sortable-hint', ' ↕');
                    hint.title = texts.sortableHint;
                    heading.append(hint);
                }
                bucket.searchEl = h('input', 'clf-search');
                bucket.searchEl.type = 'search';
                bucket.searchEl.placeholder = texts.searchBucket;
                bucket.searchEl.autocomplete = 'off';
                bucket.searchEl.setAttribute('aria-label', texts.searchBucket + ' ' + bucket.title);
                let allTo = h('button', 'clf-all-to', '↴');
                allTo.type = 'button';
                allTo.title = texts.allTo + ' ' + bucket.title;
                header.append(heading, bucket.searchEl, allTo);

                bucket.listEl = h('ul', 'clf-list');
                bucket.listEl.dataset.bucketId = bucket.id;
                bucket.countEl = h('div', 'clf-count');
                let foot = h('div', 'clf-bucket-foot');
                foot.append(neighborButton(bucketList[index - 1], '←'), bucket.countEl, neighborButton(bucketList[index + 1], '→'));
                section.append(header, bucket.listEl, foot);
                dom.buckets.append(section);
            });

            root.append(head, dom.actions, dom.searchBar, dom.message, dom.buckets);
        }

        /** Arrow under a list: send its visible rows to the bucket beside it. No neighbor, no arrow. */
        function neighborButton(toBucket, arrow) {
            if (!toBucket)
                return h('span', 'clf-neighbor-none');
            let button = h('button', 'clf-neighbor', arrow);
            button.type = 'button';
            button.dataset.to = toBucket.id;
            button.title = texts.visibleTo + ' ' + toBucket.title;
            button.setAttribute('aria-label', button.title);
            return button;
        }

        function renderItem(item) {
            let li = h('li', 'clf-item');
            li.dataset.id = item.key;
            if (item.cssClass)
                li.className += ' ' + item.cssClass;
            if (item.isLocked)
                li.classList.add('clf-locked');
            if (selectedKeys.has(item.key))
                li.classList.add('clf-selected');
            li.title = item.isLocked ? (item.lockedReason || texts.itemLocked) : item.title;
            li.hidden = !isVisible(item);
            li.append(h('span', 'clf-label', item.label));

            if (opt.rowButtons && buckets.size > 1) {
                let jump = h('span', 'clf-jump');
                buckets.forEach(function (bucket) {
                    let button = h('button', '', bucket.label);
                    button.type = 'button';
                    button.dataset.to = bucket.id;
                    button.title = bucket.title;
                    let isCurrent = bucket.id === item.bucketId;
                    button.setAttribute('aria-pressed', isCurrent ? 'true' : 'false');
                    button.disabled = isCurrent || item.isLocked;
                    jump.append(button);
                });
                li.append(jump);
            }
            itemEls.set(item.key, li);
            return li;
        }

        function renderBucket(bucket) {
            bucket.listEl.replaceChildren.apply(bucket.listEl, itemsOf(bucket).map(renderItem));
            renderCount(bucket);
        }

        function renderCount(bucket) {
            let total = 0, visible = 0;
            items.forEach(function (item) {
                if (item.bucketId !== bucket.id)
                    return;
                ++total;
                if (isVisible(item))
                    ++visible;
            });
            bucket.countEl.textContent = visible === total ?
                total + ' ' + opt.itemNoun :
                texts.showing + ': ' + visible + ' ' + texts.of + ' ' + total + ' ' + opt.itemNoun;
        }

        function renderAll() {
            itemEls.clear();
            buckets.forEach(renderBucket);
            dom.total.textContent = texts.total + ': ' + items.size + ' ' + opt.itemNoun;
            renderSelection();
        }

        function applySearch() {
            items.forEach(function (item) {
                let li = itemEls.get(item.key);
                if (li)
                    li.hidden = !isVisible(item);
            });
            buckets.forEach(renderCount);
        }

        function renderSelection() {
            itemEls.forEach(function (li, key) {
                li.classList.toggle('clf-selected', selectedKeys.has(key));
            });
            dom.sendTo.disabled = activeGroupKey === '';
            dom.groupEdit.disabled = activeGroupKey === '';
        }

        function renderGroups() {
            if (!opt.groups)
                return;
            dom.groupSelect.replaceChildren(new Option(texts.groupChoose, ''));
            groups.forEach(function (group) {
                dom.groupSelect.append(new Option(group.label, String(group.id)));
            });
            if (!groups.some(function (group) { return String(group.id) === activeGroupKey; }))
                activeGroupKey = '';
            dom.groupSelect.value = activeGroupKey;
            chooseGroup(activeGroupKey);
        }

        function showMessage(text, isError) {
            clearTimeout(messageTimer);
            dom.message.textContent = text;
            dom.message.classList.toggle('clf-message-error', isError === true);
            messageTimer = setTimeout(function () { dom.message.textContent = ''; }, 5000);
        }

        // ---------- groups ----------

        function activeGroup() {
            return groups.find(function (group) { return String(group.id) === activeGroupKey; }) || null;
        }

        function selectedIds() {
            return Array.from(selectedKeys).map(function (key) { return items.get(key).id; });
        }

        async function reloadGroups() {
            if (!opt.groups)
                return;
            try {
                groups = await opt.groups.list() || [];
            } catch (error) {
                groups = [];
                showMessage(error.message || texts.error, true);
            }
            renderGroups();
        }

        function chooseGroup(groupKey) {
            activeGroupKey = groupKey;
            let group = activeGroup();
            selectedKeys.clear();
            if (group)
                group.itemIds.forEach(function (id) {
                    if (items.has(String(id)))
                        selectedKeys.add(String(id));
                });
            renderSelection();
        }

        /** A modal <dialog> in <body>. Esc closes it; a click outside does not. */
        function openDialog(className) {
            let dialog = h('dialog', 'clf-dialog ' + className);
            dialogs.add(dialog);
            dialog.addEventListener('close', function () {
                dialogs.delete(dialog);
                dialog.remove();
            });
            document.body.append(dialog);
            return dialog;
        }

        function dialogButton(className, text) {
            let button = h('button', className, text);
            button.type = 'button';
            return button;
        }

        /** @returns {Promise<boolean>} true only when the user presses the confirm button */
        function confirmDialog(message, confirmText) {
            return new Promise(function (resolve) {
                let dialog = openDialog('clf-dialog-confirm');
                let ok = dialogButton('clf-dialog-danger', confirmText);
                let cancel = dialogButton('clf-dialog-cancel', texts.cancel);
                let foot = h('div', 'clf-dialog-foot');
                foot.append(cancel, ok);
                dialog.append(h('p', 'clf-dialog-text', message), foot);
                ok.addEventListener('click', function () { dialog.close('ok'); });
                cancel.addEventListener('click', function () { dialog.close(); });
                dialog.addEventListener('close', function () { resolve(dialog.returnValue === 'ok'); });
                dialog.showModal();
                cancel.focus();
            });
        }

        /**
         * Create (group = null) or edit a group: its name and two buckets, out of the group / in the group.
         * Nothing is saved until Guardar; Esc, Cerrar and Cancelar leave the group as it was.
         */
        function openGroupDialog(group) {
            let dialog = openDialog('clf-dialog-group');
            let memberKeys = new Set(group ? group.itemIds.map(String) : []);
            // members that are not shown in this widget stay in the group
            let notHere = group ? group.itemIds.filter(function (id) { return !items.has(String(id)); }) : [];

            let head = h('div', 'clf-dialog-head');
            let close = dialogButton('clf-dialog-close', '✕');
            close.title = texts.close;
            close.setAttribute('aria-label', texts.close);
            head.append(h('h2', 'clf-dialog-title', group ? texts.groupEdit : texts.groupNew), close);
            makeDialogMovable(dialog, head);

            let nameRow = h('label', 'clf-dialog-name', texts.groupName + ' ');
            let name = h('input', 'clf-group-name');
            name.type = 'text';
            name.maxLength = 128;
            name.value = group ? group.label : '';
            nameRow.append(name);

            let note = h('div', 'clf-dialog-note', notHere.length ? notHere.length + ' ' + texts.groupNotHere : '');
            let editorRoot = h('div', 'clf-dialog-editor');
            let message = h('div', 'clf-dialog-message');
            message.setAttribute('aria-live', 'polite');

            let foot = h('div', 'clf-dialog-foot');
            let remove = dialogButton('clf-dialog-danger', texts.groupDelete);
            let cancel = dialogButton('clf-dialog-cancel', texts.cancel);
            let save = dialogButton('clf-dialog-save', texts.save);
            if (group)
                foot.append(remove);
            foot.append(h('span', 'clf-dialog-spacer'), cancel, save);
            dialog.append(head, nameRow, note, editorRoot, message, foot);

            let rows = [];
            items.forEach(function (item) {
                rows.push({id: item.id, label: item.label, title: item.title, bucketId: memberKeys.has(item.key) ? 'in' : 'out'});
            });
            let editor = create(editorRoot, {
                itemNoun: opt.itemNoun,
                buckets: [
                    {id: 'out', label: texts.groupOutLabel, title: texts.groupOut},
                    {id: 'in', label: texts.groupInLabel, title: texts.groupIn},
                ],
                items: rows,
                texts: opt.texts,
                onChange: function () { message.textContent = ''; },
            });
            dialog.addEventListener('close', function () { editor.destroy(); });

            function busy(isBusy) {
                save.disabled = remove.disabled = isBusy;
            }

            close.addEventListener('click', function () { dialog.close(); });
            cancel.addEventListener('click', function () { dialog.close(); });

            save.addEventListener('click', async function () {
                let label = name.value.trim();
                let memberIds = editor.value().in;
                if (!label.length) {
                    message.textContent = texts.groupNeedsName;
                    return name.focus();
                }
                if (memberIds.length + notHere.length === 0)
                    return message.textContent = texts.groupNeedsItems;
                busy(true);
                try {
                    let saved = await opt.groups.save({id: group ? group.id : null, label: label, itemIds: memberIds.concat(notHere)});
                    activeGroupKey = String(saved.id);
                    dialog.close();
                    await reloadGroups();
                    showMessage(texts.groupSaved, false);
                } catch (error) {
                    busy(false);
                    message.textContent = error.message || texts.error;
                }
            });

            remove.addEventListener('click', async function () {
                if (!(await confirmDialog(texts.groupDeleteConfirm + ' ' + group.label, texts.groupDelete)))
                    return;
                busy(true);
                try {
                    await opt.groups.remove(group.id);
                    activeGroupKey = '';
                    dialog.close();
                    await reloadGroups();
                    showMessage(texts.groupDeleted, false);
                } catch (error) {
                    busy(false);
                    message.textContent = error.message || texts.error;
                }
            });

            dialog.showModal();
            name.focus();
        }

        // ---------- events (delegated on root, nothing global) ----------

        function onClick(event) {
            let target = event.target;
            if (!(target instanceof Element))
                return;
            let li = target.closest('.clf-item');

            let jumpButton = target.closest('.clf-jump button');
            if (jumpButton && li)
                return move([li.dataset.id], jumpButton.dataset.to, 'button');

            let allTo = target.closest('.clf-all-to');
            if (allTo) {
                let toBucket = buckets.get(allTo.closest('.clf-bucket').dataset.bucketId);
                let visibleIds = [];
                items.forEach(function (item) {
                    if (item.bucketId !== toBucket.id && !item.isLocked && isVisible(item))
                        visibleIds.push(item.id);
                });
                return move(visibleIds, toBucket.id, 'allTo');
            }

            let neighbor = target.closest('.clf-neighbor');
            if (neighbor) {
                let fromBucket = buckets.get(neighbor.closest('.clf-bucket').dataset.bucketId);
                let visibleIds = itemsOf(fromBucket)
                    .filter(function (item) { return !item.isLocked && isVisible(item); })
                    .map(function (item) { return item.id; });
                return move(visibleIds, neighbor.dataset.to, 'neighbor');
            }

            if (target.closest('.clf-group-edit') && activeGroup())
                return openGroupDialog(activeGroup());
            if (target.closest('.clf-group-new'))
                return openGroupDialog(null);
        }

        function onInput(event) {
            let target = event.target;
            if (target === dom.searchGlobal) {
                search.global = normalizeText(target.value);
                return applySearch();
            }
            if (target.classList.contains('clf-search')) {
                let bucketKey = target.closest('.clf-bucket').dataset.bucketId;
                search.byBucket.set(bucketKey, normalizeText(target.value));
                applySearch();
            }
        }

        function onChangeEvent(event) {
            let target = event.target;
            if (target === dom.groupSelect)
                return chooseGroup(target.value);
            if (target === dom.sendTo && target.value !== '') {
                let toBucketId = target.value;
                target.value = '';
                move(selectedIds(), toBucketId, 'group');
                dom.groupSelect.value = '';
                chooseGroup('');
            }
        }

        // ---------- drag (SortableJS) ----------

        function onDragEnd(event) {
            let key = event.item.dataset.id;
            let fromBucket = buckets.get(event.from.dataset.bucketId);
            let toBucket = buckets.get(event.to.dataset.bucketId);
            if (!toBucket || !items.has(key))
                return;

            if (toBucket.order === 'manual')
                positionsFromDom(toBucket);

            if (fromBucket === toBucket) {
                if (toBucket.order === 'manual' && event.oldIndex !== event.newIndex) {
                    isOrderDirty = true;
                    opt.onChange({moved: [], denied: [], source: 'reorder', bucketId: toBucket.id});
                }
                return;
            }
            let result = move([key], toBucket.id, 'drag', key);
            if (!result.moved.length) {       // refused: put the row back where the state says it is
                renderBucket(fromBucket);
                renderBucket(toBucket);
            }
        }

        function createSortables() {
            destroySortables();
            if (!isEditable)
                return;
            buckets.forEach(function (bucket) {
                sortables.push(Sortable.create(bucket.listEl, {
                    group: {
                        name: 'clf-' + uid,
                        pull: true,
                        // a put function overrides Sortable's group-name check, so check it here:
                        // rows never leave their own widget, even when another widget has the same ids
                        put: function (to, from, dragEl) {
                            return from.options.group.name === 'clf-' + uid &&
                                decide(items.get(dragEl.dataset.id), bucket).code === 'OK';
                        },
                    },
                    sort: bucket.order === 'manual',
                    draggable: '.clf-item',
                    filter: '.clf-locked, .clf-jump',
                    preventOnFilter: false,
                    dataIdAttr: 'data-id',
                    animation: 150,
                    delay: 100,
                    delayOnTouchOnly: true,
                    touchStartThreshold: 10,
                    ghostClass: 'clf-ghost',
                    chosenClass: 'clf-chosen',
                    dragClass: 'clf-drag',
                    onEnd: onDragEnd,
                }));
            });
        }

        function destroySortables() {
            sortables.forEach(function (sortable) { sortable.destroy(); });
            sortables = [];
        }

        // ---------- public ----------

        const api = {
            version: VERSION,

            /** @returns {Object} {bucketId: [itemId, ...]} in display order */
            value: function () {
                let ret = {};
                buckets.forEach(function (bucket) {
                    ret[bucket.id] = itemsOf(bucket).map(function (item) { return item.id; });
                });
                return ret;
            },

            /** @returns {{id, from, to}[]} items that are not in the bucket they started in */
            changes: function () {
                let ret = [];
                items.forEach(function (item) {
                    if (item.bucketId !== item.initialBucketId)
                        ret.push({id: item.id, from: item.initialBucketId, to: item.bucketId});
                });
                return ret;
            },

            isDirty: function () {
                return isOrderDirty || api.changes().length > 0;
            },

            /** Back to how it was loaded, or since the last commit() */
            reset: function () {
                items.forEach(function (item) {
                    item.bucketId = item.initialBucketId;
                    item.position = item.initialPosition;
                });
                isOrderDirty = false;
                renderAll();
            },

            /** Call after a successful save: the current state becomes the starting point */
            commit: function () {
                items.forEach(function (item) {
                    item.initialBucketId = item.bucketId;
                    item.initialPosition = item.position;
                });
                isOrderDirty = false;
            },

            setItems: function (rows) {
                loadItems(rows);
                chooseGroup(activeGroup() ? activeGroupKey : '');
                renderAll();
            },

            move: function (ids, toBucketId) {
                return move(ids, toBucketId, 'api');
            },

            isEditable: function () {
                return isEditable;
            },

            setEditable: function (editable) {
                isEditable = editable === true;
                root.classList.toggle('clf-readonly', !isEditable);
                createSortables();
                renderSelection();
            },

            reloadGroups: reloadGroups,

            destroy: function () {
                clearTimeout(messageTimer);
                Array.from(dialogs).forEach(function (dialog) { dialog.close(); });
                destroySortables();
                root.removeEventListener('click', onClick);
                root.removeEventListener('input', onInput);
                root.removeEventListener('change', onChangeEvent);
                root.replaceChildren();
                root.classList.remove('clf', 'clf-readonly');
            },
        };

        // ---------- init ----------

        (opt.buckets || []).forEach(function (bucket) {
            buckets.set(String(bucket.id), {
                id: bucket.id,
                label: typeof bucket.label === 'undefined' ? String(bucket.id) : bucket.label,
                title: bucket.title || bucket.label || String(bucket.id),
                order: bucket.order || 'alpha',
            });
        });
        if (buckets.size === 0)
            throw new Error('Clasificador: at least one bucket is required');

        loadItems(opt.items);
        renderSkeleton();
        renderAll();
        root.addEventListener('click', onClick);
        root.addEventListener('input', onInput);
        root.addEventListener('change', onChangeEvent);
        api.setEditable(isEditable);
        reloadGroups();

        return api;
    }

    /**
     * Groups adapter for the PHP endpoint api/clasificaGrupo/ (action based, POST).
     * Any object with the same list/save/remove functions works as options.groups.
     * @param {{url: string, itemType: string, extraParams?: Object, canEdit?: boolean}} config
     */
    function groupsApi(config) {
        async function call(action, params) {
            let body = new FormData();
            body.append('action', action);
            body.append('item_type', config.itemType);
            let all = Object.assign({}, config.extraParams, params);
            Object.keys(all).forEach(function (name) {
                if (Array.isArray(all[name]))
                    all[name].forEach(function (value) { body.append(name + '[]', value); });
                else
                    body.append(name, all[name]);
            });
            let response = await fetch(config.url, {method: 'POST', body: body, credentials: 'same-origin'});
            let result = await response.json();
            if (!result.ok)
                throw new Error(result.error_message || defaultTexts.error);
            return result.data;
        }

        function toGroup(row) {
            return {id: row.clasifica_grupo_id, label: row.grupo, itemIds: row.item_ids || []};
        }

        return {
            canEdit: config.canEdit !== false,
            list: async function () {
                return (await call('list', {})).map(toGroup);
            },
            save: async function (group) {
                let params = {grupo: group.label, item_ids: group.itemIds};
                if (group.id === null || typeof group.id === 'undefined')
                    return toGroup(await call('create', params));
                params.clasifica_grupo_id = group.id;
                return toGroup(await call('update', params));
            },
            remove: async function (groupId) {
                await call('delete', {clasifica_grupo_id: groupId});
            },
        };
    }

    return {version: VERSION, create: create, groupsApi: groupsApi, decideMove: decideMove, makeDialogMovable: makeDialogMovable};
})();
