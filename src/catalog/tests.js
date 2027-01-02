/* Run tests.html through a local web server. Each test gets a fresh mock API. */
'use strict';

QUnit.config.testTimeout = 10000;

QUnit.module('Catalog dialog with mock API', function (hooks) {
  hooks.beforeEach(async function () {
    this.frame = document.createElement('iframe');
    this.frame.style.cssText = 'position:fixed; width:900px; height:700px; left:-10000px;';
    const loaded = new Promise(resolve => this.frame.addEventListener('load', resolve, { once: true }));
    this.frame.src = 'index.html';
    document.body.append(this.frame);
    await loaded;
    this.win = this.frame.contentWindow;
    this.doc = this.frame.contentDocument;
  });

  hooks.afterEach(function () {
    this.frame.remove();
  });

  async function openDialog(context, mode = 'R/W', api = './api/catalog', options = {}) {
    const dialog = new context.win.CatalogDialog({ api, mode, ...options });
    await dialog.open();
    return dialog;
  }

  function rows(dialog) {
    return [...dialog.dlg.querySelectorAll('.cd-row')];
  }

  function names(dialog) {
    return rows(dialog).map(row => row.querySelector('.cd-name').textContent);
  }

  function rowNamed(dialog, name) {
    return rows(dialog).find(row => row.querySelector('.cd-name')?.textContent === name);
  }

  function change(win, control, value) {
    if (control.type === 'checkbox') control.checked = value;
    else control.value = value;
    control.dispatchEvent(new win.Event('change', { bubbles: true }));
  }

  function write(dialog, action) {
    const completed = new Promise(resolve => dialog.dlg.ownerDocument.addEventListener('catalogchange', resolve, { once: true }));
    action();
    return completed;
  }

  function openFromButton(context, button) {
    return new Promise(resolve => {
      const observer = new context.win.MutationObserver(() => {
        const dlg = context.doc.querySelector('dialog.cd[open]');
        if (dlg && dlg.querySelector('.cd-row')) {
          observer.disconnect();
          resolve({ dlg, elAdd: dlg.querySelector('.cd-add'), elInput: dlg.querySelector('.cd-add input') });
        }
      });
      observer.observe(context.doc.body, { childList: true, subtree: true });
      button.click();
    });
  }

  function closeFromButton(dialog) {
    dialog.dlg.querySelector('[data-act="close"]').click();
    if (dialog.dlg.open) throw new Error(`Close button did not close the dialog (busy: ${dialog.busy})`);
  }

  QUnit.test('entry names are limited to 32 characters in the form and mock API', async function (assert) {
    const dialog = await openDialog(this);
    assert.strictEqual(dialog.elInput.maxLength, 32, 'new entry input is limited to 32');
    rowNamed(dialog, 'question').querySelector('[data-act="edit"]').click();
    assert.strictEqual(dialog.dlg.querySelector('.cd-edit').maxLength, 32, 'rename input is limited to 32');

    const post = (action, body) => this.win.fetch(`./api/catalog?action=${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(response => response.json());
    assert.true((await post('insert', { label: 'a'.repeat(32) })).result, '32 characters are accepted');
    assert.false((await post('insert', { label: 'b'.repeat(33) })).result, 'insert rejects 33 characters');
    assert.false((await post('update', { catalog_id: 5, label: 'b'.repeat(33) })).result, 'rename rejects 33 characters');
    assert.false((await post('insert', { label: 'ÚRGENT' })).result, 'duplicates ignore case and accents');
  });

  QUnit.test('writes send enum values without version checks', async function (assert) {
    const requests = [];
    const mockFetch = this.win.fetch;
    this.win.fetch = async (...args) => {
      const action = new URL(args[0], this.win.location.href).searchParams.get('action');
      if (action !== 'list') requests.push({ action, body: JSON.parse(args[1].body) });
      const response = await mockFetch(...args);
      if (action !== 'list') return response;
      const reply = await response.json();
      reply.meta.versionField = 'version';
      reply.rows.forEach(row => { row.version = 1; });
      return new this.win.Response(JSON.stringify(reply), { status: response.status, headers: response.headers });
    };
    const dialog = await openDialog(this);
    await write(dialog, () => change(this.win, rowNamed(dialog, 'question').querySelector('[data-field="active"]'), false));
    assert.deepEqual(requests[0].body, { catalog_id: 5, active: 'No' }, 'update sends the enum and no version');
    rowNamed(dialog, 'question').querySelector('[data-act="delete"]').click();
    await write(dialog, () => dialog.msgOk.click());
    assert.deepEqual(requests[1].body, { catalog_id: 5 }, 'delete sends no version');
  });

  QUnit.test('hosting buttons open separate catalogs and create new dialogs', async function (assert) {
    const catalogButton = this.doc.querySelector('[data-catalog="./api/catalog"][data-mode="R/W"]:not([data-reorder])');
    const categoryButton = this.doc.querySelector('[data-catalog="./api/category"]');
    const catalog = await openFromButton(this, catalogButton);
    assert.ok(catalog.dlg.open, 'Catalog button opens its dialog');
    assert.deepEqual(names(catalog), ['urgent', 'bug', 'feature', 'docs', 'question'], 'Catalog button loads its entries');
    catalog.elInput.value = 'Button test';
    await write(catalog, () => catalog.elAdd.querySelector('button').click());
    assert.ok(rowNamed(catalog, 'Button test'), 'Catalog button allows adding an item');
    closeFromButton(catalog);
    assert.notOk(catalog.dlg.open, 'Close button closes Catalog');
    assert.notOk(catalog.dlg.isConnected, 'closed Catalog dialog is removed');
    assert.notOk(catalogButton.catalogDialog, 'button does not retain the closed instance');

    const categories = await openFromButton(this, categoryButton);
    assert.ok(categories.dlg.open, 'Categories button opens its dialog');
    assert.notStrictEqual(categories.dlg, catalog.dlg, 'different buttons have separate dialogs');
    assert.deepEqual(names(categories), ['Hardware', 'Services', 'Software'], 'Categories button loads its own catalog');
    assert.ok(categories.elAdd.hidden, 'Categories respects the mock user permission');
    closeFromButton(categories);

    const reopened = await openFromButton(this, catalogButton);
    assert.notStrictEqual(reopened.dlg, catalog.dlg, 'the Catalog button creates a new dialog');
    assert.ok(reopened.dlg.open, 'the new dialog is open');
    assert.ok(rowNamed(reopened, 'Button test'), 'reopening reloads the Catalog from the mock');
    assert.deepEqual(names(categories), ['Hardware', 'Services', 'Software'], 'opening Catalog leaves Categories unchanged');
  });

  QUnit.test('the no-reordering button still allows normal edits', async function (assert) {
    const button = this.doc.querySelector('[data-catalog="./api/catalog"][data-reorder="off"]');
    const requests = [];
    const mockFetch = this.win.fetch;
    this.win.fetch = (...args) => {
      requests.push(new URL(args[0], this.win.location.href).searchParams.get('action'));
      return mockFetch(...args);
    };
    const dialog = await openFromButton(this, button);
    assert.ok(dialog.dlg.open, 'button opens the catalog');
    assert.notOk(dialog.elAdd.hidden, 'the catalog is still editable');
    assert.strictEqual(dialog.dlg.querySelectorAll('.cd-handle, [data-act="up"], [data-act="down"]').length, 0, 'reorder controls are absent');
    assert.ok(rows(dialog).every(row => !row.draggable), 'rows cannot be dragged');
    dialog.elInput.value = 'No reorder test';
    await write(dialog, () => dialog.elAdd.querySelector('button').click());
    assert.ok(rowNamed(dialog, 'No reorder test'), 'adding an item still works');
    assert.deepEqual(requests, ['list', 'insert'], 'normal use sends no reorder request');
    closeFromButton(dialog);
    const reopened = await openFromButton(this, button);
    assert.notStrictEqual(reopened.dlg, dialog.dlg, 'the button creates a new dialog');
    assert.ok(rowNamed(reopened, 'No reorder test'), 'the item is reloaded from the mock');
    assert.strictEqual(reopened.dlg.querySelectorAll('.cd-handle, [data-act="up"], [data-act="down"]').length, 0, 'reorder controls stay absent after reopening');
    assert.deepEqual(requests, ['list', 'insert', 'list'], 'reopening also sends no reorder request');
  });

  QUnit.test('closing during a write removes the dialogs but lets the write finish', async function (assert) {
    const mockFetch = this.win.fetch;
    const requests = [];
    let releaseWrite;
    let writeStarted;
    let firstWrite = true;
    const started = new Promise(resolve => { writeStarted = resolve; });
    const gate = new Promise(resolve => { releaseWrite = resolve; });
    this.win.fetch = async (...args) => {
      const action = new URL(args[0], this.win.location.href).searchParams.get('action');
      requests.push(action);
      if (action === 'insert' && firstWrite) {
        firstWrite = false;
        assert.notOk(args[1].signal, 'the write has no cancellation signal');
        writeStarted();
        await gate;
      }
      return mockFetch(...args);
    };
    const button = this.doc.querySelector('[data-catalog="./api/catalog"][data-mode="R/W"]:not([data-reorder])');
    const dialog = await openFromButton(this, button);
    dialog.elInput.value = 'Pending write';
    dialog.elAdd.querySelector('button').click();
    await started;
    closeFromButton(dialog);
    assert.notOk(dialog.dlg.isConnected, 'main dialog is removed while write is pending');
    assert.strictEqual(this.doc.querySelectorAll('dialog.cd-msg').length, 0, 'message dialog is also removed');
    dialog.elAdd.dispatchEvent(new this.win.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual(requests, ['list', 'insert'], 'listeners on the removed dialog no longer submit writes');
    const reopened = await openFromButton(this, button);
    assert.deepEqual(requests, ['list', 'insert', 'list'], 'reopened dialog loads while the earlier write is pending');
    assert.notOk(rowNamed(reopened, 'Pending write'), 'list reflects the server state before the delayed write');
    reopened.elInput.value = 'Another write';
    await write(reopened, () => reopened.elAdd.querySelector('button').click());
    assert.ok(rowNamed(reopened, 'Another write'), 'reopened dialog remains usable while the first write is pending');
    const changed = new Promise(resolve => this.doc.addEventListener('catalogchange', resolve, { once: true }));
    releaseWrite();
    const event = await changed;
    assert.strictEqual(event.detail.action, 'insert', 'document receives the completed write notification');
    assert.notOk(dialog.dlg.isConnected, 'late write does not revive the closed dialog');
    closeFromButton(reopened);
    const refreshed = await openFromButton(this, button);
    assert.ok(rowNamed(refreshed, 'Pending write'), 'a later open sees the completed write');
    assert.ok(rowNamed(refreshed, 'Another write'), 'a later open also sees the independent write');
    assert.deepEqual(requests, ['list', 'insert', 'list', 'insert', 'list'], 'each open requests its list independently');
  });

  QUnit.test('a write failure after close is reported to the page', async function (assert) {
    const mockFetch = this.win.fetch;
    const errors = [];
    this.win.console.error = (...args) => errors.push(args);
    let releaseWrite;
    const gate = new Promise(resolve => { releaseWrite = resolve; });
    this.win.fetch = async (...args) => {
      if (new URL(args[0], this.win.location.href).searchParams.get('action') === 'insert') {
        await gate;
        throw new Error('connection lost');
      }
      return mockFetch(...args);
    };
    const button = this.doc.querySelector('[data-catalog="./api/catalog"][data-mode="R/W"]:not([data-reorder])');
    const dialog = await openFromButton(this, button);
    const failed = new Promise(resolve => this.doc.addEventListener('catalogerror', resolve, { once: true }));
    let changed = false;
    this.doc.addEventListener('catalogchange', () => { changed = true; }, { once: true });
    dialog.elInput.value = 'Unknown result';
    dialog.elAdd.querySelector('button').click();
    closeFromButton(dialog);
    releaseWrite();
    const event = await failed;
    assert.strictEqual(event.detail.action, 'insert', 'failure identifies the write');
    assert.ok(event.detail.message.includes('result is unknown'), 'failure does not claim the server made no change');
    assert.strictEqual(errors.length, 1, 'the caught write error is logged once');
    assert.strictEqual(errors[0][1].message, 'connection lost', 'the original error is included');
    assert.notOk(changed, 'no successful write event was emitted');
    assert.strictEqual(this.doc.querySelectorAll('dialog').length, 0, 'failure does not recreate the closed dialogs');
    const reopened = await openFromButton(this, button);
    assert.notOk(rowNamed(reopened, 'Unknown result'), 'catalog can be reopened after the failed request');
  });

  QUnit.test('an invalid list response is logged and shown while open', async function (assert) {
    const mockFetch = this.win.fetch;
    this.win.fetch = async (...args) => {
      await mockFetch(...args);
      return new this.win.Response('{}', { status: 200 });
    };
    let resolveLog;
    const logged = new Promise(resolve => { resolveLog = resolve; });
    this.win.console.error = (...args) => resolveLog(args);
    const dialog = new this.win.CatalogDialog({ api: './api/catalog', mode: 'R/W' });
    const opening = dialog.open();
    const error = await logged;
    assert.strictEqual(error[1].message, 'unexpected reply', 'invalid list error is logged');
    assert.ok(dialog.msgDlg.open, 'the error message is shown');
    assert.ok(dialog.msgText.textContent.includes('unexpected reply'), 'the message describes the invalid reply');
    dialog.destroy();
    await opening;
  });

  QUnit.test('a list error after close is still logged', async function (assert) {
    let releaseList;
    const gate = new Promise(resolve => { releaseList = resolve; });
    this.win.fetch = async () => { await gate; throw new Error('list connection lost'); };
    const errors = [];
    this.win.console.error = (...args) => errors.push(args);
    const dialog = new this.win.CatalogDialog({ api: './api/catalog', mode: 'R/W' });
    const opening = dialog.open();
    dialog.destroy();
    releaseList();
    await opening;
    assert.strictEqual(errors.length, 1, 'late list error is logged once');
    assert.strictEqual(errors[0][1].message, 'list connection lost', 'the original error is included');
    assert.strictEqual(this.doc.querySelectorAll('dialog').length, 0, 'the error does not reopen a dialog');
  });

  QUnit.test('an accepted insert without an id is reported as a server error', async function (assert) {
    const mockFetch = this.win.fetch;
    const requests = [];
    let bare = false;
    this.win.fetch = async (...args) => {
      const action = new URL(args[0], this.win.location.href).searchParams.get('action');
      requests.push(action);
      const reply = await (await mockFetch(...args)).json();
      delete reply.id;
      return new this.win.Response(JSON.stringify(action === 'insert' && bare ? true : reply), { status: 200 });
    };
    const errors = [];
    this.win.console.error = (...args) => errors.push(args);
    let changes = 0;
    this.doc.addEventListener('catalogchange', () => { changes++; });
    const dialog = await openDialog(this);
    for (const name of ['No id', 'Bare true']) {
      bare = name === 'Bare true';
      const failed = new Promise(resolve => this.doc.addEventListener('catalogerror', resolve, { once: true }));
      dialog.elInput.value = name;
      dialog.elAdd.querySelector('button').click();
      const event = await failed;
      assert.ok(event.detail.message.includes('did not return its id'), `${name}: the page is told why`);
      await new Promise(resolve => this.win.setTimeout(resolve, 0));
      assert.strictEqual(dialog.msgTitle.textContent, 'Server error', `${name}: the user sees a server error`);
      assert.notOk(rowNamed(dialog, name), `${name}: no row is invented`);
      dialog.msgOk.click();
      await new Promise(resolve => this.win.setTimeout(resolve, 0));
    }
    assert.strictEqual(errors.length, 2, 'each one is logged');
    assert.strictEqual(changes, 0, 'no success event is emitted');
    assert.deepEqual(requests, ['list', 'insert', 'insert'], 'the list is not reloaded');
    await dialog.refresh();
    assert.ok(rowNamed(dialog, 'No id'), 'Refresh shows the item the server created');
  });

  QUnit.test('Escape does not close during a rename write, while the Close button does', async function (assert) {
    const mockFetch = this.win.fetch;
    let releaseWrite;
    const gate = new Promise(resolve => { releaseWrite = resolve; });
    this.win.fetch = async (...args) => {
      if (new URL(args[0], this.win.location.href).searchParams.get('action') === 'update') await gate;
      return mockFetch(...args);
    };
    const dialog = await openDialog(this);
    rowNamed(dialog, 'question').querySelector('[data-act="edit"]').click();
    dialog.dlg.querySelector('.cd-edit').value = 'New question';
    const changed = new Promise(resolve => this.doc.addEventListener('catalogchange', resolve, { once: true }));
    dialog.dlg.querySelector('[data-act="save"]').click();
    const cancel = new this.win.Event('cancel', { cancelable: true });
    dialog.dlg.dispatchEvent(cancel);
    dialog.dlg.dispatchEvent(new this.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.ok(cancel.defaultPrevented, 'cancel event is prevented');
    assert.ok(dialog.dlg.open && dialog.dlg.isConnected, 'Escape does not close the dialog during the write');
    closeFromButton(dialog);
    assert.notOk(dialog.dlg.isConnected, 'Close button removes the dialog during the write');
    releaseWrite();
    await changed;
    const reopened = await openDialog(this);
    assert.ok(rowNamed(reopened, 'New question'), 'rename still completes after the dialog closes');
  });

  QUnit.test('clicking outside and Escape do not close; only X and Close buttons do, and missing options use defaults', async function (assert) {
    const button = this.doc.createElement('button');
    button.dataset.catalog = './api/catalog';
    this.doc.body.append(button);
    const dialog = await openFromButton(this, button);
    assert.ok(dialog.elAdd.hidden, 'missing mode defaults to read-only');
    assert.strictEqual(dialog.dlg.getAttribute('closedby'), 'none', 'dialog disallows light-dismiss/Escape closing');

    dialog.dlg.dispatchEvent(new this.win.MouseEvent('click', { bubbles: true, clientX: 0, clientY: 0 }));
    assert.ok(dialog.dlg.open && dialog.dlg.isConnected, 'clicking outside does not close the dialog');

    const esc = new this.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    dialog.dlg.dispatchEvent(esc);
    const cancel = new this.win.Event('cancel', { cancelable: true });
    dialog.dlg.dispatchEvent(cancel);
    assert.ok(esc.defaultPrevented && cancel.defaultPrevented, 'Escape is intercepted');
    assert.ok(dialog.dlg.open && dialog.dlg.isConnected, 'Escape does not close the dialog');

    dialog.dlg.querySelector('.cd-foot [data-act="close"]').click();
    assert.notOk(dialog.dlg.isConnected, 'footer Close button removes the main dialog');
    assert.strictEqual(this.doc.querySelectorAll('dialog.cd-msg').length, 0, 'message dialog is removed');
    assert.notOk(this.doc.documentElement.classList.contains('cd-lock'), 'page scroll lock is released');

    const dialog2 = await openFromButton(this, button);
    dialog2.dlg.querySelector('.cd-head [data-act="close"]').click();
    assert.notOk(dialog2.dlg.isConnected, 'header X button removes the main dialog');
  });

  QUnit.test('a late list response cannot revive a closed dialog', async function (assert) {
    const mockFetch = this.win.fetch;
    let releaseList;
    let calls = 0;
    const gate = new Promise(resolve => { releaseList = resolve; });
    this.win.fetch = async (...args) => {
      if (new URL(args[0], this.win.location.href).searchParams.get('action') === 'list' && calls++ === 0) await gate;
      return mockFetch(...args);
    };
    const button = this.doc.querySelector('[data-catalog="./api/catalog"][data-mode="R/W"]:not([data-reorder])');
    button.click();
    const oldDialog = this.doc.querySelector('dialog.cd[open]');
    oldDialog.querySelector('[data-act="close"]').click();
    assert.notOk(oldDialog.isConnected, 'first dialog is removed during loading');
    const current = await openFromButton(this, button);
    releaseList();
    await new Promise(resolve => this.win.setTimeout(resolve, 500));
    assert.notOk(oldDialog.isConnected, 'late response does not restore the old dialog');
    assert.deepEqual(names(current), ['urgent', 'bug', 'feature', 'docs', 'question'], 'new dialog retains its own list');
    assert.strictEqual(this.doc.querySelectorAll('dialog.cd').length, 1, 'only the new main dialog remains');
  });

  QUnit.test('loads the list and respects read-only modes', async function (assert) {
    const editor = await openDialog(this);
    assert.deepEqual(names(editor), ['urgent', 'bug', 'feature', 'docs', 'question'], 'editor sees the server order');
    assert.strictEqual(editor.dlg.querySelector('h2').textContent, 'Catalog', 'title comes from server metadata');
    assert.notOk(editor.elAdd.hidden, 'editor can add items');
    editor.destroy();

    const viewer = await openDialog(this, 'R/O');
    assert.deepEqual(names(viewer), ['urgent', 'bug', 'feature', 'question'], 'viewer initially sees active entries');
    assert.ok(viewer.elAdd.hidden, 'viewer cannot add items');
    assert.strictEqual(viewer.dlg.querySelectorAll('[data-act="edit"]').length, 0, 'viewer has no edit actions');
    assert.strictEqual(viewer.dlg.querySelectorAll('[data-field]').length, 0, 'viewer has no checkboxes or dropdowns');
    assert.strictEqual(viewer.dlg.querySelectorAll('.cd-row .cd-badge').length, 0, 'active rows carry no label');
    change(this.win, viewer.elFilter, '');
    assert.strictEqual(rowNamed(viewer, 'docs').querySelector('.cd-badge').textContent, 'Inactive', 'inactive row is labeled');
    assert.strictEqual(viewer.dlg.querySelectorAll('.cd-row .cd-badge').length, 1, 'only the inactive row is labeled');
    viewer.destroy();

    const categories = await openDialog(this, 'R/W', './api/category');
    assert.deepEqual(names(categories), ['Hardware', 'Services', 'Software'], 'loads a second catalog');
    assert.strictEqual(categories.dlg.querySelector('h2').textContent, 'Categories', 'its title also comes from server metadata');
    assert.ok(categories.elAdd.hidden, 'server can restrict a requested editor to read-only');
  });

  QUnit.test('read-only rows label other bools when on and move selects to the status bar', async function (assert) {
    const mockFetch = this.win.fetch;
    this.win.fetch = async (...args) => {
      const reply = await (await mockFetch(...args)).json();
      reply.meta.fields.push(
        { key: 'featured', type: 'bool', label: 'Featured', editable: true },
        { key: 'priority', type: 'select', label: 'Priority', editable: true, options: [{ value: 'h', label: 'High' }] }
      );
      reply.rows.forEach((row, i) => { row.featured = i === 0 ? 'Yes' : 'No'; row.priority = 'h'; });
      return new this.win.Response(JSON.stringify(reply), { status: 200 });
    };
    const viewer = await openDialog(this, 'R/O');
    assert.strictEqual(rowNamed(viewer, 'urgent').querySelector('.cd-badge').textContent, 'Featured', 'bool that is on shows its label');
    assert.notOk(rowNamed(viewer, 'bug').querySelector('.cd-badge'), 'bool that is off shows nothing');
    rowNamed(viewer, 'urgent').querySelector('.cd-name').click();
    assert.ok(viewer.elDetails.textContent.includes('Priority: High'), 'select value is in the status bar');
    assert.notOk(viewer.elDetails.textContent.includes('Style'), 'css is not repeated in the status bar');
    viewer.destroy();
    const editor = await openDialog(this);
    rowNamed(editor, 'urgent').querySelector('.cd-name').click();
    assert.notOk(editor.elDetails.textContent.includes('Priority'), 'editor keeps the select in the row only');
  });

  QUnit.test('refresh keeps the chosen active filter', async function (assert) {
    const viewer = await openDialog(this, 'R/O');
    change(this.win, viewer.elFilter, '');
    await viewer.refresh();
    assert.strictEqual(viewer.elFilter.value, '', 'viewer stays on All');
    assert.strictEqual(rows(viewer).length, 5, 'all rows are still shown');
    viewer.destroy();
    const editor = await openDialog(this);
    change(this.win, editor.elFilter, 'no');
    await editor.refresh();
    assert.strictEqual(editor.elFilter.value, 'no', 'editor stays on Not active');
    assert.deepEqual(names(editor), ['docs'], 'the filter is still applied');
  });

  QUnit.test('shows the name returned by the server after insert and rename', async function (assert) {
    const mockFetch = this.win.fetch;
    this.win.fetch = async (...args) => {
      const reply = await (await mockFetch(...args)).json();
      const sent = JSON.parse(args[1].body);
      if (sent.label) reply.row = { ...reply.row, catalog_id: 999, label: sent.label.toUpperCase() };
      return new this.win.Response(JSON.stringify(reply), { status: 200 });
    };
    const dialog = await openDialog(this);
    dialog.elInput.value = 'fresh';
    await write(dialog, () => dialog.elAdd.querySelector('button').click());
    assert.ok(rowNamed(dialog, 'FRESH'), 'insert shows the stored name');
    rowNamed(dialog, 'question').querySelector('[data-act="edit"]').click();
    dialog.dlg.querySelector('.cd-edit').value = 'inquiry';
    await write(dialog, () => dialog.dlg.querySelector('[data-act="save"]').click());
    assert.ok(rowNamed(dialog, 'INQUIRY'), 'rename shows the stored name');
    assert.strictEqual(rowNamed(dialog, 'INQUIRY').dataset.id, '5', 'the row keeps its id');
    assert.notOk('label' in dialog.items[4].f, 'the name is not kept among the extra fields');
  });

  QUnit.test('a catalog button inside a host form does not submit it', async function (assert) {
    const form = this.doc.createElement('form');
    const button = this.doc.createElement('button');
    button.dataset.catalog = './api/catalog';
    form.append(button);
    this.doc.body.append(form);
    let submits = 0;
    form.addEventListener('submit', e => { e.preventDefault(); submits++; });
    const dialog = await openFromButton(this, button);
    assert.ok(dialog.dlg.open, 'the dialog opens');
    assert.strictEqual(submits, 0, 'the form is not submitted');
  });

  QUnit.test('searches and filters the list', async function (assert) {
    const dialog = await openDialog(this);
    dialog.elSearch.value = 'BUG';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    assert.deepEqual(names(dialog), ['bug'], 'search ignores case');
    dialog.elSearch.value = '';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    change(this.win, dialog.elFilter, 'no');
    assert.deepEqual(names(dialog), ['docs'], 'filter shows inactive entries');
    change(this.win, dialog.elFilter, 'yes');
    assert.deepEqual(names(dialog), ['urgent', 'bug', 'feature', 'question'], 'filter shows active entries');
  });

  QUnit.test('inactive rows carry cd-inactive in every mode and follow the checkbox', async function (assert) {
    const inactive = d => rows(d).filter(row => row.classList.contains('cd-inactive')).map(row => row.querySelector('.cd-name').textContent);
    const editor = await openDialog(this);
    assert.deepEqual(inactive(editor), ['docs'], 'only the inactive row has the class');
    assert.strictEqual(this.win.getComputedStyle(rowNamed(editor, 'docs').querySelector('.cd-name')).fontStyle, 'italic', 'the class styles the name');
    await write(editor, () => change(this.win, rowNamed(editor, 'bug').querySelector('[data-field="active"]'), false));
    assert.deepEqual(inactive(editor), ['bug', 'docs'], 'unchecking adds it');
    await write(editor, () => change(this.win, rowNamed(editor, 'docs').querySelector('[data-field="active"]'), true));
    assert.deepEqual(inactive(editor), ['bug'], 'checking removes it');
    editor.destroy();

    const viewer = await openDialog(this, 'R/O');
    change(this.win, viewer.elFilter, '');
    assert.deepEqual(inactive(viewer), ['bug'], 'viewers get it too');
    viewer.destroy();

    const categories = await openDialog(this, 'R/O', './api/category');
    assert.deepEqual(inactive(categories), [], 'a catalog without `active` never gets it');
  });

  QUnit.test('icon and name share one [data-cd-entry] span', async function (assert) {
    const dialog = await openDialog(this);
    const classes = name => [...rowNamed(dialog, name).querySelector(':scope > span[data-cd-entry]').children].map(n => n.classList[0]);
    assert.deepEqual(classes('urgent'), ['cd-fieldicon', 'cd-name'], 'icon first, then the name');
    assert.deepEqual(classes('feature'), ['cd-name'], 'without an icon the wrapper is still there');
    assert.ok(rows(dialog).every(row => row.querySelectorAll('[data-cd-entry]').length === 1), 'one wrapper per row');
    assert.ok(rows(dialog).every(row => row.querySelector('[data-cd-entry]').dataset.cdEntry === row.dataset.id), 'its value is the entry id');
  });

  QUnit.test('the icon picker sets, shares and removes an icon', async function (assert) {
    const bodies = [];
    const mockFetch = this.win.fetch;
    this.win.fetch = (...args) => { if (String(args[0]).includes('action=update')) bodies.push(JSON.parse(args[1].body)); return mockFetch(...args); };
    const closed = d => new Promise(resolve => d.pickDlg.addEventListener('close', () => this.win.setTimeout(resolve, 0), { once: true }));
    const dialog = await openDialog(this);
    const button = name => rowNamed(dialog, name).querySelector('[data-act="icon"]');
    const icon = name => rowNamed(dialog, name).querySelector('[data-cd-entry] > .cd-fieldicon');
    assert.ok(icon('urgent').querySelector('svg path'), 'HTML icon is rendered before the name');
    assert.notOk(icon('feature'), 'an empty value shows no icon');

    button('feature').click();
    assert.ok(dialog.pickDlg.open, 'the button opens the picker');
    assert.deepEqual([...dialog.pickGrid.children].map(b => b.title), ['Fire', 'Star', 'Flag', 'Circle', 'Bug'], 'it offers the options sent by the server');
    assert.strictEqual(this.doc.activeElement, dialog.pickNone, 'the current choice (none) has focus');
    await write(dialog, () => dialog.pickGrid.querySelector('[data-pick="fire"]').click());
    assert.deepEqual(bodies.pop(), { catalog_id: 3, icon: 'fire' }, 'only the icon is sent');
    assert.ok(icon('feature').querySelector('svg') && icon('urgent').querySelector('svg'), 'two entries share the icon');
    await new Promise(resolve => this.win.setTimeout(resolve, 0));
    assert.strictEqual(this.doc.activeElement, button('feature'), 'focus returns to the icon button');

    button('feature').click();
    dialog.pickGrid.querySelector('[data-pick="fire"]').dispatchEvent(new this.win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    assert.strictEqual(this.doc.activeElement.dataset.pick, 'star', 'arrows move through the grid');
    await write(dialog, () => dialog.pickNone.click());
    assert.deepEqual(bodies.pop(), { catalog_id: 3, icon: '' }, 'No icon sends an empty value');
    assert.notOk(icon('feature'), 'the icon is gone');

    for (const pick of [() => dialog.pickDlg.close(), () => dialog.pickGrid.querySelector('[data-pick="fire"]').click()]) {
      button('urgent').click();
      const done = closed(dialog);
      pick();
      await done;
    }
    assert.deepEqual(bodies, [], 'cancelling or choosing the same icon sends nothing');

    button('urgent').click();
    dialog.destroy();
    assert.strictEqual(this.doc.querySelectorAll('dialog').length, 0, 'closing the catalog removes the open picker');
    const viewer = await openDialog(this, 'R/O');
    assert.ok(rowNamed(viewer, 'urgent').querySelector('.cd-fieldicon svg'), 'viewers see the icon');
    assert.notOk(viewer.dlg.querySelector('[data-act="icon"]'), 'viewers cannot change it');
    rowNamed(viewer, 'urgent').click();
    assert.notOk(viewer.elDetails.textContent.includes('Icon'), 'the icon is not repeated in the status bar');
  });

  QUnit.test('icon HTML is filtered, and other icon sources still work', async function (assert) {
    const mockFetch = this.win.fetch;
    let edit;
    this.win.fetch = async (...args) => {
      const reply = await (await mockFetch(...args)).json();
      edit(reply);
      return new this.win.Response(JSON.stringify(reply), { status: 200 });
    };
    const iconOf = async change => {
      edit = reply => change(reply.meta.fields.find(f => f.key === 'icon'), reply);
      const dialog = await openDialog(this);
      const span = rowNamed(dialog, 'urgent').querySelector('.cd-fieldicon');
      const html = span ? span.innerHTML : null;
      dialog.destroy();
      return html;
    };
    const html = value => iconOf(f => { f.options[0].icon = value; });
    assert.strictEqual(await html('<i class="fa-solid fa-fire" style="color: red; position: fixed"></i>'), '<i class="fa-solid fa-fire" style="color: red;"></i>', 'font icons keep class and color');
    assert.strictEqual(await html('<svg viewBox="0 0 1 1" onload="boom()"><use href="/s.svg#a"></use><script>boom()</'+'script></svg>'), '<svg viewBox="0 0 1 1"><use href="/s.svg#a"></use></svg>', 'scripts and handlers are removed');
    assert.strictEqual(await html('<img src="javascript:boom()" onerror="boom()"><a href="/x">x</a><img src="http://[">'), '<img><img>', 'unsafe or invalid urls and other tags are removed');
    assert.strictEqual(await iconOf((f, reply) => { f.editable = false; }).then(h => h.startsWith('<svg')), true, 'a read-only icon field still shows its icon');
    assert.strictEqual(await iconOf((f, reply) => { f.type = 'text'; reply.rows[0].icon = '<b>🔥</b>'; }), '&lt;b&gt;🔥&lt;/b&gt;', 'a text icon is never parsed as HTML');
    assert.strictEqual(await iconOf((f, reply) => { reply.meta.fields = reply.meta.fields.filter(x => x !== f); }), '🔴', 'without an icon field the other selects provide it');
  });

  QUnit.test('hovering previews the details without selecting the row', async function (assert) {
    const dialog = await openDialog(this);
    const point = (name, type, pointerType = 'mouse') => (name ? rowNamed(dialog, name).querySelector('.cd-name') : dialog.elList)
        .dispatchEvent(new this.win.PointerEvent(type, { bubbles: true, pointerType }));
    const shows = name => dialog.elDetails.textContent.startsWith(name);
    const hint = dialog.elDetails.textContent;

    point('bug', 'pointermove', 'touch');
    assert.strictEqual(dialog.elDetails.textContent, hint, 'touch does not preview');
    point('bug', 'pointermove');
    assert.ok(shows('bug ·'), 'mouse previews the row');
    assert.strictEqual(dialog.selectedId, null, 'nothing is selected');
    assert.strictEqual(dialog.elDetails.getAttribute('aria-live'), 'off', 'previews are silent');
    point(null, 'pointerleave');
    assert.strictEqual(dialog.elDetails.textContent, hint, 'leaving without a selection restores the hint');

    rowNamed(dialog, 'urgent').querySelector('.cd-name').click();
    assert.strictEqual(dialog.elDetails.getAttribute('aria-live'), 'polite', 'selections are announced');
    point('docs', 'pointermove');
    assert.ok(shows('docs ·'), 'preview replaces the selected details');
    assert.ok(rowNamed(dialog, 'urgent').classList.contains('cd-selected'), 'the selection stays');
    point(null, 'pointerleave');
    assert.ok(shows('urgent ·'), 'leaving the list shows the selected row again');

    point('docs', 'pointermove');
    rowNamed(dialog, 'feature').focus();
    assert.ok(shows('feature ·'), 'keyboard selection wins over a resting mouse');
    point('docs', 'pointermove');
    dialog.setFilter('urg');
    assert.ok(shows('feature ·'), 'filtering drops the preview');
  });

  QUnit.test('adds and renames an item, then reloads it', async function (assert) {
    let dialog = await openDialog(this);
    dialog.elInput.value = 'Review';
    await write(dialog, () => dialog.elAdd.querySelector('button').click());
    assert.ok(rowNamed(dialog, 'Review'), 'new item appears');
    assert.ok(rowNamed(dialog, 'Review').querySelector('[data-field="active"]').checked, 'server default is displayed');

    rowNamed(dialog, 'Review').querySelector('[data-act="edit"]').click();
    dialog.dlg.querySelector('.cd-edit').value = 'Reviewed';
    await write(dialog, () => dialog.dlg.querySelector('[data-act="save"]').click());
    assert.ok(rowNamed(dialog, 'Reviewed'), 'renamed item appears');
    assert.notOk(rowNamed(dialog, 'Review'), 'old name is gone');
    dialog.destroy();
    dialog = await openDialog(this);
    assert.ok(rowNamed(dialog, 'Reviewed'), 'name is retained by the mock API after reopening');
  });

  QUnit.test('updates editable fields and reloads their values', async function (assert) {
    let dialog = await openDialog(this);
    await write(dialog, () => change(this.win, rowNamed(dialog, 'docs').querySelector('[data-field="active"]'), true));
    assert.ok(rowNamed(dialog, 'docs').querySelector('[data-field="active"]').checked, 'checkbox reflects the saved value');
    await write(dialog, () => change(this.win, rowNamed(dialog, 'docs').querySelector('[data-field="css"]'), 'red'));
    assert.strictEqual(rowNamed(dialog, 'docs').querySelector('[data-field="css"]').value, 'red', 'select reflects the saved value');
    dialog.destroy();
    dialog = await openDialog(this);
    assert.ok(rowNamed(dialog, 'docs').querySelector('[data-field="active"]').checked, 'checkbox value survives reopening');
    assert.strictEqual(rowNamed(dialog, 'docs').querySelector('[data-field="css"]').value, 'red', 'select value survives reopening');
  });

  QUnit.test('sets active to no and yes and applies the active filter', async function (assert) {
    let dialog = await openDialog(this);
    await write(dialog, () => change(this.win, rowNamed(dialog, 'question').querySelector('[data-field="active"]'), false));
    assert.notOk(rowNamed(dialog, 'question').querySelector('[data-field="active"]').checked, 'active can be set to no');
    assert.strictEqual(rowNamed(dialog, 'question').dataset.active, 'No', 'row reflects the inactive value');
    change(this.win, dialog.elFilter, 'no');
    assert.deepEqual(names(dialog), ['docs', 'question'], 'inactive filter includes the changed item');
    dialog.destroy();
    dialog = await openDialog(this);
    assert.notOk(rowNamed(dialog, 'question').querySelector('[data-field="active"]').checked, 'no survives reopening');

    await write(dialog, () => change(this.win, rowNamed(dialog, 'question').querySelector('[data-field="active"]'), true));
    assert.ok(rowNamed(dialog, 'question').querySelector('[data-field="active"]').checked, 'active can be set to yes');
    assert.strictEqual(rowNamed(dialog, 'question').dataset.active, 'Yes', 'row reflects the active value');
    change(this.win, dialog.elFilter, 'yes');
    assert.ok(rowNamed(dialog, 'question'), 'active filter includes the changed item');
    dialog.destroy();
    dialog = await openDialog(this);
    assert.ok(rowNamed(dialog, 'question').querySelector('[data-field="active"]').checked, 'yes survives reopening');
  });

  QUnit.test('shows the selected item\'s read-only metadata', async function (assert) {
    const dialog = await openDialog(this, 'R/O');
    const urgentDate = new this.win.Date('2025-11-03T09:12:00Z').toLocaleDateString(undefined, { dateStyle: 'medium' });
    const bugDate = new this.win.Date('2025-12-19T14:40:00Z').toLocaleDateString(undefined, { dateStyle: 'medium' });
    assert.notOk(dialog.elDetails.hidden, 'details are available when read-only fields are defined');
    assert.strictEqual(dialog.elDetails.textContent, 'Select a row to see its details.', 'details prompt appears before selection');
    rowNamed(dialog, 'urgent').querySelector('.cd-name').click();
    assert.strictEqual(dialog.elDetails.textContent, `urgent · Registered: ${urgentDate} · Used by: 12`, 'shows the selected item and its registered date and usage');
    rowNamed(dialog, 'bug').querySelector('.cd-name').click();
    assert.strictEqual(dialog.elDetails.textContent, `bug · Registered: ${bugDate} · Used by: 7`, 'details update for another item');
    dialog.destroy();

    const categories = await openDialog(this, 'R/O', './api/category');
    assert.ok(categories.elDetails.hidden, 'details are hidden for a catalog without extra fields');
  });

  QUnit.test('formats metadata numbers without changing their values or types', async function (assert) {
    const mockFetch = this.win.fetch;
    this.win.fetch = async (...args) => {
      const response = await mockFetch(...args);
      if (new URL(args[0], this.win.location.href).searchParams.get('action') !== 'list') return response;
      const reply = await response.json();
      reply.meta.fields.push(
        { key: 'large_count', type: 'number', label: 'Large' },
        { key: 'exact_decimal', type: 'number', label: 'Exact' },
        { key: 'whole', type: 'number', label: 'Whole' },
        { key: 'amount', type: 'number', label: 'Amount' },
        { key: 'small', type: 'number', label: 'Small' },
        { key: 'sci_str', type: 'number', label: 'Sci' }
      );
      Object.assign(reply.rows[0], {
        large_count: '9007199254740993', exact_decimal: '-12345.678900',
        whole: 1234567, amount: 1234.5, small: 1e-7, sci_str: '0.05e1'
      });
      return new this.win.Response(JSON.stringify(reply), { status: response.status, headers: response.headers });
    };

    const dialog = await openDialog(this);
    rowNamed(dialog, 'urgent').querySelector('.cd-name').click();
    const details = dialog.elDetails.textContent;
    assert.ok(details.includes('Large: 9,007,199,254,740,993'), 'large integer string retains its exact digits');
    assert.ok(details.includes('Exact: -12,345.678900'), 'decimal string retains its digits and trailing zeros');
    assert.ok(details.includes('Whole: 1,234,567'), 'integer uses thousands separators without decimals');
    assert.ok(details.includes('Amount: 1,234.5'), 'number uses a period as its decimal separator');
    assert.ok(details.includes('Small: 1e-7'), 'scientific notation number is displayed as a string');
    assert.ok(details.includes('Sci: 0.05e1'), 'scientific notation string is displayed verbatim');
    const values = dialog.items.find(item => item.name === 'urgent').f;
    assert.strictEqual(values.large_count, '9007199254740993', 'large value remains a string');
    assert.strictEqual(values.exact_decimal, '-12345.678900', 'decimal value remains an unchanged string');
    assert.strictEqual(values.whole, 1234567, 'integer remains a number');
    assert.strictEqual(values.amount, 1234.5, 'decimal remains a number');
  });

  QUnit.test('accepts lowercase snake_case field keys and ignores uppercase or hyphenated keys', async function (assert) {
    const mockFetch = this.win.fetch;
    this.win.fetch = async (...args) => {
      const response = await mockFetch(...args);
      if (new URL(args[0], this.win.location.href).searchParams.get('action') !== 'list') return response;
      const reply = await response.json();
      reply.meta.fields.push(
        { key: 'created_by', type: 'text', label: 'Created by' },
        { key: 'createdBy', type: 'text', label: 'Camel key' },
        { key: 'created-by', type: 'text', label: 'Hyphen key' }
      );
      Object.assign(reply.rows[0], { created_by: 'Alice', createdBy: 'Carol', 'created-by': 'Bob' });
      return new this.win.Response(JSON.stringify(reply), { status: response.status, headers: response.headers });
    };
    const dialog = await openDialog(this);
    const row = rowNamed(dialog, 'urgent');
    row.querySelector('.cd-name').click();
    assert.ok(dialog.elDetails.textContent.includes('Created by: Alice'), 'lowercase snake_case field is displayed');
    assert.strictEqual(row.getAttribute('data-created_by'), 'Alice', 'lowercase snake_case field is set as data-created_by');
    assert.notOk(dialog.elDetails.textContent.includes('Camel key'), 'camelCase field is ignored');
    assert.notOk(dialog.fields.some(field => field.key === 'createdBy'), 'uppercase camelCase key is rejected');
    assert.notOk(dialog.elDetails.textContent.includes('Hyphen key'), 'hyphenated field is ignored');
    assert.notOk(dialog.fields.some(field => field.key === 'created-by'), 'hyphenated key is rejected');
  });

  QUnit.test('main and message dialog backdrops are transparent', async function (assert) {
    const dialog = await openDialog(this);
    assert.strictEqual(this.win.getComputedStyle(dialog.dlg, '::backdrop').backgroundColor, 'rgba(0, 0, 0, 0)', 'main backdrop is transparent');
    dialog.notify('Test message');
    assert.strictEqual(this.win.getComputedStyle(dialog.msgDlg, '::backdrop').backgroundColor, 'rgba(0, 0, 0, 0)', 'message backdrop is transparent');
    dialog.msgDlg.close();
  });

  QUnit.test('works with active and registered fields but no usage count', async function (assert) {
    const mockFetch = this.win.fetch;
    this.win.fetch = async (...args) => {
      const response = await mockFetch(...args);
      if (new URL(args[0], this.win.location.href).searchParams.get('action') !== 'list') return response;
      const reply = await response.json();
      reply.meta.fields = reply.meta.fields.filter(field => field.key === 'active' || field.key === 'since');
      reply.rows.forEach(row => { delete row.used; });
      return new this.win.Response(JSON.stringify(reply), { status: response.status, headers: response.headers });
    };

    let dialog = await openDialog(this);
    const urgentDate = new this.win.Date('2025-11-03T09:12:00Z').toLocaleDateString(undefined, { dateStyle: 'medium' });
    const urgent = rowNamed(dialog, 'urgent');
    assert.ok(urgent.querySelector('[data-field="active"]').checked, 'active control is shown');
    urgent.querySelector('.cd-name').click();
    assert.strictEqual(dialog.elDetails.textContent, `urgent · Registered: ${urgentDate}`, 'details show the date without a usage count');
    await write(dialog, () => change(this.win, rowNamed(dialog, 'urgent').querySelector('[data-field="active"]'), false));
    assert.notOk(rowNamed(dialog, 'urgent').querySelector('[data-field="active"]').checked, 'active can be changed');
    dialog.destroy();
    dialog = await openDialog(this);
    assert.notOk(rowNamed(dialog, 'urgent').querySelector('[data-field="active"]').checked, 'active change survives reopening');
    rowNamed(dialog, 'urgent').querySelector('.cd-name').click();
    assert.strictEqual(dialog.elDetails.textContent, `urgent · Registered: ${urgentDate}`, 'date remains available after reopening');
  });

  QUnit.test('reorders an item and reloads the order', async function (assert) {
    let dialog = await openDialog(this);
    await write(dialog, () => rowNamed(dialog, 'bug').querySelector('[data-act="up"]').click());
    assert.deepEqual(names(dialog), ['bug', 'urgent', 'feature', 'docs', 'question'], 'item moves up');
    dialog.destroy();
    dialog = await openDialog(this);
    assert.deepEqual(names(dialog), ['bug', 'urgent', 'feature', 'docs', 'question'], 'order survives reopening');
  });

  QUnit.test('deletes an unused item after confirmation', async function (assert) {
    let dialog = await openDialog(this);
    rowNamed(dialog, 'question').querySelector('[data-act="delete"]').click();
    assert.ok(dialog.msgDlg.open, 'confirmation is shown');
    await write(dialog, () => dialog.msgOk.click());
    assert.notOk(rowNamed(dialog, 'question'), 'deleted item disappears');
    dialog.destroy();
    dialog = await openDialog(this);
    assert.notOk(rowNamed(dialog, 'question'), 'item stays deleted after reopening');
  });

  QUnit.test('disables search and filter controls while a write is in flight', async function (assert) {
    const mockFetch = this.win.fetch;
    let releaseWrite;
    let writeStarted;
    const started = new Promise(resolve => { writeStarted = resolve; });
    const gate = new Promise(resolve => { releaseWrite = resolve; });
    this.win.fetch = async (...args) => {
      if (new URL(args[0], this.win.location.href).searchParams.get('action') === 'insert') {
        writeStarted();
        await gate;
      }
      return mockFetch(...args);
    };

    const dialog = await openDialog(this);
    const changed = new Promise(resolve => this.doc.addEventListener('catalogchange', resolve, { once: true }));
    dialog.elInput.value = 'Busy lock';
    dialog.elAdd.querySelector('button').click();
    await started;

    assert.ok(dialog.elSearchBar.inert, 'search bar is inert during a write');
    assert.ok(dialog.elBody.inert, 'body is inert during a write');
    assert.ok(dialog.elRefresh.disabled, 'refresh button is disabled during a write');
    dialog.elSearch.value = 'bug';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    change(this.win, dialog.elFilter, 'no');
    assert.strictEqual(dialog.filter, '', 'search input is ignored while busy');
    assert.strictEqual(dialog.boolFilter, '', 'filter change is ignored while busy');
    assert.deepEqual(names(dialog), ['urgent', 'bug', 'feature', 'docs', 'question'], 'list is not rebuilt mid-write');

    releaseWrite();
    await changed;
    assert.notOk(dialog.elSearchBar.inert, 'search bar re-enables after the write');
    assert.notOk(dialog.elBody.inert, 'body re-enables after the write');
    assert.notOk(dialog.elRefresh.disabled, 'refresh button re-enables after the write');
    dialog.elSearch.value = 'Busy';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    assert.deepEqual(names(dialog), ['Busy lock'], 'search works again once idle');
  });

  QUnit.test('disables search and add while editing and re-enables on cancel, Escape, or save', async function (assert) {
    const requests = [];
    const mockFetch = this.win.fetch;
    this.win.fetch = (...args) => {
      requests.push(new URL(args[0], this.win.location.href).searchParams.get('action'));
      return mockFetch(...args);
    };

    const dialog = await openDialog(this);
    rowNamed(dialog, 'question').querySelector('[data-act="edit"]').click();
    assert.ok(dialog.elSearchBar.inert, 'search bar is inert while editing');
    assert.ok(dialog.elAdd.inert, 'add strip is inert while editing');
    assert.notOk(dialog.elBody.inert, 'list remains interactive while editing');

    dialog.elSearch.value = 'bug';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    change(this.win, dialog.elFilter, 'no');
    dialog.elInput.value = 'Blocked add';
    dialog.elAdd.dispatchEvent(new this.win.Event('submit', { bubbles: true, cancelable: true }));
    assert.strictEqual(dialog.filter, '', 'search is ignored while editing');
    assert.strictEqual(dialog.boolFilter, '', 'filter is ignored while editing');
    assert.deepEqual(requests, ['list'], 'add submit does not send a request while editing');

    dialog.dlg.querySelector('[data-act="cancel"]').click();
    assert.notOk(dialog.elSearchBar.inert, 'search bar re-enables on cancel');
    assert.notOk(dialog.elAdd.inert, 'add strip re-enables on cancel');

    rowNamed(dialog, 'question').querySelector('[data-act="edit"]').click();
    assert.ok(dialog.elSearchBar.inert && dialog.elAdd.inert, 'locks engage again on re-edit');
    dialog.dlg.dispatchEvent(new this.win.Event('cancel', { cancelable: true }));
    assert.notOk(dialog.elSearchBar.inert, 'search bar re-enables on Escape');
    assert.notOk(dialog.elAdd.inert, 'add strip re-enables on Escape');

    rowNamed(dialog, 'question').querySelector('[data-act="edit"]').click();
    dialog.dlg.querySelector('.cd-edit').value = 'admin';
    const refused = new Promise(resolve => this.doc.addEventListener('catalogerror', resolve, { once: true }));
    dialog.dlg.querySelector('[data-act="save"]').click();
    await refused;
    assert.ok(dialog.msgDlg.open, 'server refusal is shown');
    assert.ok(dialog.elSearchBar.inert, 'search bar stays inert after a refused save');
    assert.ok(dialog.elAdd.inert, 'add strip stays inert after a refused save');
    dialog.msgOk.click();
    await new Promise(resolve => this.win.setTimeout(resolve, 0));
    assert.ok(dialog.elSearchBar.inert && dialog.elAdd.inert, 'controls remain inert until edit finishes');

    dialog.dlg.querySelector('.cd-edit').value = 'inquiry';
    await write(dialog, () => dialog.dlg.querySelector('[data-act="save"]').click());
    assert.notOk(dialog.elSearchBar.inert, 'search bar re-enables after saving');
    assert.notOk(dialog.elAdd.inert, 'add strip re-enables after saving');
  });

  QUnit.test('recovers focus when toggling a field filters a row out of view', async function (assert) {
    const dialog = await openDialog(this);
    change(this.win, dialog.elFilter, 'yes');
    assert.deepEqual(names(dialog), ['urgent', 'bug', 'feature', 'question'], 'active filter shows active rows');

    await write(dialog, () => change(this.win, rowNamed(dialog, 'bug').querySelector('[data-field="active"]'), false));
    await new Promise(resolve => this.win.setTimeout(resolve, 0));
    assert.notOk(rowNamed(dialog, 'bug'), 'deactivated row leaves the active view');
    assert.strictEqual(
      this.doc.activeElement,
      rowNamed(dialog, 'feature').querySelector('[data-field="active"]'),
      'focus moves to the same field on the neighboring row'
    );

    change(this.win, dialog.elFilter, 'no');
    assert.deepEqual(names(dialog), ['bug', 'docs'], 'inactive filter shows the two inactive rows');
    await write(dialog, () => change(this.win, rowNamed(dialog, 'bug').querySelector('[data-field="active"]'), true));
    await new Promise(resolve => this.win.setTimeout(resolve, 0));
    assert.strictEqual(
      this.doc.activeElement,
      rowNamed(dialog, 'docs').querySelector('[data-field="active"]'),
      'focus moves to the remaining inactive row'
    );

    await write(dialog, () => change(this.win, rowNamed(dialog, 'docs').querySelector('[data-field="active"]'), true));
    await new Promise(resolve => this.win.setTimeout(resolve, 0));
    assert.strictEqual(rows(dialog).length, 0, 'last matching row is filtered out');
    assert.strictEqual(this.doc.activeElement, dialog.elFilter, 'focus falls back to the active filter dropdown');
  });

  QUnit.test('recovers focus when renaming a row filters it out of search', async function (assert) {
    const dialog = await openDialog(this);
    dialog.elSearch.value = 'u';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    assert.deepEqual(names(dialog), ['urgent', 'bug', 'feature', 'question'], 'search matches four items');

    rowNamed(dialog, 'bug').querySelector('[data-act="edit"]').click();
    dialog.dlg.querySelector('.cd-edit').value = 'defect';
    await write(dialog, () => dialog.dlg.querySelector('[data-act="save"]').click());
    await new Promise(resolve => this.win.setTimeout(resolve, 0));
    assert.notOk(rowNamed(dialog, 'defect'), 'renamed item no longer matches search');
    assert.strictEqual(
      this.doc.activeElement,
      rowNamed(dialog, 'feature').querySelector('[data-act="edit"]'),
      'focus moves to the neighboring row edit button'
    );

    dialog.elSearch.value = 'defect';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    assert.deepEqual(names(dialog), ['defect'], 'only the renamed item matches');

    rowNamed(dialog, 'defect').querySelector('[data-act="edit"]').click();
    dialog.dlg.querySelector('.cd-edit').value = 'patch';
    await write(dialog, () => dialog.dlg.querySelector('[data-act="save"]').click());
    await new Promise(resolve => this.win.setTimeout(resolve, 0));
    assert.strictEqual(rows(dialog).length, 0, 'last search match is filtered out');
    assert.notOk(dialog.elSearchBar.inert, 'search bar is unlocked before focusing');
    assert.strictEqual(this.doc.activeElement, dialog.elSearch, 'focus falls back to the search input');
  });

  QUnit.test('drags only by the handle so item names stay selectable and copyable', async function (assert) {
    const dialog = await openDialog(this);
    assert.ok(rows(dialog).every(row => !row.draggable), 'rows themselves are not draggable');
    assert.ok(rows(dialog).every(row => row.querySelector('.cd-handle').draggable), 'drag handles are draggable');

    const nameEl = rowNamed(dialog, 'urgent').querySelector('.cd-name');
    const range = this.doc.createRange();
    range.selectNodeContents(nameEl);
    const sel = this.win.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    assert.strictEqual(sel.toString(), 'urgent', 'item name text can be selected for copying');

    const nameDrag = new this.win.Event('dragstart', { bubbles: true, cancelable: true });
    nameEl.dispatchEvent(nameDrag);
    assert.strictEqual(dialog.dragId, null, 'dragging the item name does not start a row reorder');

    const bugRow = rowNamed(dialog, 'bug');
    const urgentRow = rowNamed(dialog, 'urgent');
    const handle = bugRow.querySelector('.cd-handle');
    const dt = new this.win.DataTransfer();
    const start = new this.win.DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt });
    handle.dispatchEvent(start);
    assert.strictEqual(dialog.dragId, bugRow.dataset.id, 'dragging the handle starts a row reorder');

    const rect = urgentRow.getBoundingClientRect();
    await write(dialog, () => {
      urgentRow.dispatchEvent(new this.win.DragEvent('dragover', { bubbles: true, cancelable: true, clientY: rect.top + 1, dataTransfer: dt }));
      urgentRow.dispatchEvent(new this.win.DragEvent('drop', { bubbles: true, cancelable: true, clientY: rect.top + 1, dataTransfer: dt }));
    });
    assert.deepEqual(names(dialog), ['bug', 'urgent', 'feature', 'docs', 'question'], 'dropping reorders the row');

    dialog.elSearch.value = 'bug';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    assert.notOk(rowNamed(dialog, 'bug').querySelector('.cd-handle').draggable, 'drag handle is disabled while filtered');
  });

  QUnit.test('read-only rows support keyboard selection, metadata viewing, and text copying', async function (assert) {
    const dialog = await openDialog(this, 'R/O');
    const visible = rows(dialog);
    assert.strictEqual(visible[0].tabIndex, 0, 'first read-only row is reachable by Tab');
    assert.ok(visible.slice(1).every(r => r.tabIndex === -1), 'other rows use roving tabindex -1');

    visible[0].focus();
    assert.ok(visible[0].classList.contains('cd-selected'), 'focusing a read-only row selects it');
    assert.ok(dialog.elDetails.textContent.startsWith('urgent · Registered:'), 'metadata details appear for the focused row');

    visible[0].dispatchEvent(new this.win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    assert.strictEqual(this.doc.activeElement, visible[1], 'ArrowDown moves focus to the next read-only row');
    assert.strictEqual(visible[1].tabIndex, 0, 'roving tabindex follows the selected row');
    assert.strictEqual(visible[0].tabIndex, -1, 'previous row leaves the Tab stop');
    assert.ok(dialog.elDetails.textContent.startsWith('bug · Registered:'), 'metadata updates on arrow navigation');

    visible[1].dispatchEvent(new this.win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    assert.strictEqual(dialog.editingId, null, 'Enter does not edit in read-only mode');

    const sel = this.win.getSelection();
    const nameRange = this.doc.createRange();
    nameRange.selectNodeContents(visible[1].querySelector('.cd-name'));
    sel.removeAllRanges();
    sel.addRange(nameRange);
    assert.strictEqual(sel.toString(), 'bug', 'read-only row name can be selected and copied');

    const detailsRange = this.doc.createRange();
    detailsRange.selectNodeContents(dialog.elDetails);
    sel.removeAllRanges();
    sel.addRange(detailsRange);
    assert.ok(sel.toString().includes('Used by: 7'), 'read-only metadata text can be selected and copied');
  });

  QUnit.test('removes up/down tabstops and supports Enter edit, Alt+Arrow reorder, and Ctrl+F search without F2', async function (assert) {
    const dialog = await openDialog(this);
    const moveButtons = [...dialog.dlg.querySelectorAll('[data-act="up"], [data-act="down"]')];
    assert.ok(moveButtons.length > 0, 'move buttons exist');
    assert.ok(moveButtons.every(b => b.tabIndex === -1), 'up/down buttons are removed from Tab order');

    const bugRow = rowNamed(dialog, 'bug');
    bugRow.focus();
    bugRow.dispatchEvent(new this.win.KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
    assert.strictEqual(dialog.editingId, null, 'F2 does not start editing');

    bugRow.dispatchEvent(new this.win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    assert.strictEqual(dialog.editingId, bugRow.dataset.id, 'Enter on a focused row starts editing');
    const ctrlFEditing = new this.win.KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
    dialog.dlg.dispatchEvent(ctrlFEditing);
    assert.ok(ctrlFEditing.defaultPrevented, 'Ctrl+F is captured while open');
    assert.notStrictEqual(this.doc.activeElement, dialog.elSearch, 'Ctrl+F does not focus inert search while editing');
    dialog.dlg.dispatchEvent(new this.win.Event('cancel', { cancelable: true }));

    rowNamed(dialog, 'bug').focus();
    await write(dialog, () => {
      rowNamed(dialog, 'bug').dispatchEvent(new this.win.KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }));
    });
    await new Promise(resolve => this.win.setTimeout(resolve, 0));
    assert.deepEqual(names(dialog), ['bug', 'urgent', 'feature', 'docs', 'question'], 'Alt+ArrowUp moves the row up');
    assert.strictEqual(this.doc.activeElement, rowNamed(dialog, 'bug'), 'focus stays on the moved row');

    await write(dialog, () => {
      rowNamed(dialog, 'bug').dispatchEvent(new this.win.KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    });
    await new Promise(resolve => this.win.setTimeout(resolve, 0));
    assert.deepEqual(names(dialog), ['urgent', 'bug', 'feature', 'docs', 'question'], 'Alt+ArrowDown moves the row down');

    const ctrlF = new this.win.KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
    rowNamed(dialog, 'bug').dispatchEvent(ctrlF);
    assert.ok(ctrlF.defaultPrevented, 'Ctrl+F prevents browser find');
    assert.strictEqual(this.doc.activeElement, dialog.elSearch, 'Ctrl+F focuses the search input');
  });

  QUnit.test('refresh button cancels an active edit, clears search, and reloads from the server', async function (assert) {
    const dialog = await openDialog(this);
    assert.notOk(dialog.elRefresh.disabled, 'refresh button is enabled after initial load');

    await this.win.fetch('./api/catalog?action=insert', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: 'remote' })
    });
    assert.notOk(rowNamed(dialog, 'remote'), 'remote change is not yet in the dialog');

    dialog.elSearch.value = 'question';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    rowNamed(dialog, 'question').querySelector('[data-act="edit"]').click();
    dialog.dlg.querySelector('.cd-edit').value = 'unsaved edit';
    assert.ok(dialog.elSearchBar.inert && dialog.elAdd.inert, 'editing locks search and add');

    await dialog.refresh();
    assert.strictEqual(dialog.editingId, null, 'refresh cancels the active edit');
    assert.strictEqual(dialog.filter, '', 'refresh clears the search filter');
    assert.strictEqual(dialog.elSearch.value, '', 'refresh clears the search input');
    assert.notOk(dialog.elSearchBar.inert || dialog.elAdd.inert, 'search and add unlock after refresh');
    assert.ok(rowNamed(dialog, 'remote'), 'refresh loads new server rows');
    assert.ok(rowNamed(dialog, 'question'), 'unsaved edit was discarded');
    assert.strictEqual(this.doc.activeElement, dialog.elRefresh, 'focus returns to the refresh button');

    const mockFetch = this.win.fetch;
    this.win.console.error = () => {};
    this.win.fetch = async () => new this.win.Response('err', { status: 500 });
    rowNamed(dialog, 'question').querySelector('[data-act="edit"]').click();
    const refreshing = dialog.refresh();
    await new Promise(resolve => this.win.setTimeout(resolve, 30));
    assert.notOk(dialog.dlg.querySelector('.cd-edit'), 'edit row repaints back to normal immediately before error dialog closes');
    assert.ok(dialog.msgDlg.open, 'refresh error is shown to the user');
    dialog.msgOk.click();
    await refreshing;
    this.win.fetch = mockFetch;
    assert.ok(dialog.dlg.open, 'refresh failure keeps the dialog open');
    assert.strictEqual(dialog.editingId, null, 'edit remains cancelled after a failed refresh');
    assert.strictEqual(this.doc.activeElement, dialog.elRefresh, 'focus returns to refresh button after error');
  });

  QUnit.test('blocks editing or modifying another row until Save or Cancel', async function (assert) {
    const requests = [];
    const mockFetch = this.win.fetch;
    this.win.fetch = (...args) => {
      requests.push(new URL(args[0], this.win.location.href).searchParams.get('action'));
      return mockFetch(...args);
    };

    const dialog = await openDialog(this);
    const questionId = rowNamed(dialog, 'question').dataset.id;
    rowNamed(dialog, 'question').querySelector('[data-act="edit"]').click();

    const bugRow = rowNamed(dialog, 'bug');
    const editingRow = dialog.dlg.querySelector(`li[data-id="${questionId}"]`);
    assert.ok(bugRow.inert, 'other rows are inert while editing a row');
    assert.notOk(editingRow.inert, 'the row being edited stays interactive');

    bugRow.querySelector('[data-act="edit"]').click();
    bugRow.querySelector('.cd-name').dispatchEvent(new this.win.MouseEvent('dblclick', { bubbles: true }));
    bugRow.querySelector('[data-act="delete"]').click();
    change(this.win, bugRow.querySelector('[data-field="active"]'), false);

    assert.strictEqual(dialog.editingId, questionId, 'cannot switch edit to another row while editing');
    assert.notOk(dialog.msgDlg.open, 'cannot trigger delete on another row while editing');
    assert.deepEqual(requests, ['list'], 'no write requests sent for other rows while editing');

    dialog.dlg.querySelector('[data-act="cancel"]').click();
    assert.notOk(rowNamed(dialog, 'bug').inert, 'other rows unlock after Cancel');

    const bugId = rowNamed(dialog, 'bug').dataset.id;
    rowNamed(dialog, 'bug').querySelector('[data-act="edit"]').click();
    assert.strictEqual(dialog.editingId, bugId, 'another row can be edited after Cancel');
    dialog.dlg.querySelector('.cd-edit').value = 'defect';
    await write(dialog, () => dialog.dlg.querySelector('[data-act="save"]').click());
    assert.ok(rows(dialog).every(r => !r.inert), 'all rows unlock after Save');
  });

  QUnit.test('API URLs with existing query parameters keep POST and append action cleanly', async function (assert) {
    const calls = [];
    const mockFetch = this.win.fetch;
    this.win.fetch = (input, init) => {
      calls.push({ url: String(input), method: init.method });
      return mockFetch(input, init);
    };

    const dialog = await openDialog(this, 'R/W', './api/catalog?tenant=acme&v=2');
    dialog.elInput.value = 'Query test';
    await write(dialog, () => dialog.elAdd.querySelector('button').click());

    assert.strictEqual(calls.length, 2, 'sent list and insert calls');
    assert.ok(calls.every(c => c.method === 'POST'), 'all calls including list use POST');
    assert.ok(calls.every(c => (c.url.match(/\?/g) || []).length === 1), 'no URL contains multiple question marks');
    const listUrl = new this.win.URL(calls[0].url, this.win.location.href);
    const insertUrl = new this.win.URL(calls[1].url, this.win.location.href);
    assert.strictEqual(listUrl.searchParams.get('tenant'), 'acme', 'preserves existing query params on list');
    assert.strictEqual(listUrl.searchParams.get('action'), 'list', 'sets action=list');
    assert.strictEqual(insertUrl.searchParams.get('tenant'), 'acme', 'preserves existing query params on insert');
    assert.strictEqual(insertUrl.searchParams.get('action'), 'insert', 'sets action=insert');
  });

  QUnit.test('applies database css class to the entry name span in both R/O and R/W modes', async function (assert) {
    const ro = await openDialog(this, 'R/O');
    const roUrgent = rowNamed(ro, 'urgent').querySelector('.cd-name');
    const roFeature = rowNamed(ro, 'feature').querySelector('.cd-name');
    assert.ok(roUrgent.classList.contains('red'), 'R/O entry name span has its css class');
    assert.strictEqual(this.win.getComputedStyle(roUrgent).backgroundColor, 'rgb(254, 226, 226)', 'R/O entry renders with designer class background');
    assert.strictEqual(roFeature.className, 'cd-name', 'empty css adds no extra class');
    ro.destroy();

    const rw = await openDialog(this, 'R/W');
    assert.ok(rowNamed(rw, 'urgent').querySelector('.cd-name').classList.contains('red'), 'R/W entry name span has its css class');
    await write(rw, () => change(this.win, rowNamed(rw, 'feature').querySelector('[data-field="css"]'), 'blue'));
    const rwFeature = rowNamed(rw, 'feature').querySelector('.cd-name');
    assert.ok(rwFeature.classList.contains('blue'), 'changing the dropdown applies the new css class to the entry name span');
    assert.strictEqual(this.win.getComputedStyle(rwFeature).backgroundColor, 'rgb(219, 234, 254)', 'updated entry renders in the new class');
    rw.destroy();

    const mockFetch = this.win.fetch;
    this.win.fetch = async (...args) => {
      const response = await mockFetch(...args);
      if (new URL(args[0], this.win.location.href).searchParams.get('action') !== 'list') return response;
      const reply = await response.json();
      reply.rows[0].css = 'badge red cd-hack cd';
      return new this.win.Response(JSON.stringify(reply), { status: response.status, headers: response.headers });
    };
    const multi = await openDialog(this, 'R/O');
    const span = rowNamed(multi, 'urgent').querySelector('.cd-name');
    assert.ok(span.classList.contains('badge') && span.classList.contains('red'), 'supports multiple space-separated css classes');
    assert.notOk(span.classList.contains('cd-hack') || span.classList.contains('cd'), 'skips cd/cd-* tokens to protect widget classes');
  });

  QUnit.test('scopes widget CSS to dialog.cd so host page elements are unaffected', async function (assert) {
    const stray = this.doc.createElement('div');
    stray.className = 'cd-row';
    stray.textContent = 'Host content';
    this.doc.body.append(stray);
    const style = this.win.getComputedStyle(stray);
    assert.strictEqual(style.display, 'block', 'host element with .cd-row does not receive widget flex layout');
    assert.strictEqual(style.borderTopStyle, 'none', 'host element with .cd-row does not receive widget border');
  });

  QUnit.test('row values not declared in meta.fields are ignored, including since and sort_order', async function (assert) {
    const mockFetch = this.win.fetch;
    this.win.fetch = async (...args) => {
      const response = await mockFetch(...args);
      if (new URL(args[0], this.win.location.href).searchParams.get('action') !== 'list') return response;
      const reply = await response.json();
      Object.assign(reply.rows[0], { since: '2026-01-15', sort_order: 9000 });
      return new this.win.Response(JSON.stringify(reply), { status: response.status, headers: response.headers });
    };
    const dialog = await openDialog(this, 'R/O', './api/category');
    assert.ok(dialog.elDetails.hidden, 'no status bar without declared fields');
    assert.notOk('since' in rowNamed(dialog, 'Hardware').dataset || 'sort_order' in rowNamed(dialog, 'Hardware').dataset, 'the row does not expose them');
  });

  /** Lets a test change every reply; returns the write requests sent by the dialog. */
  function editReplies(context, edit) {
    const mockFetch = context.win.fetch;
    const requests = [];
    context.win.fetch = async (...args) => {
      const action = new URL(args[0], context.win.location.href).searchParams.get('action');
      if (action !== 'list') requests.push({ action, body: JSON.parse(args[1].body) });
      const reply = await (await mockFetch(...args)).json();
      edit(reply, action);
      return new context.win.Response(JSON.stringify(reply), { status: 200 });
    };
    return requests;
  }

  QUnit.test('the rows always come in `rows`', async function (assert) {
    editReplies(this, reply => { reply.meta.listKey = 'catalog'; reply.catalog = []; });
    const dialog = await openDialog(this);
    assert.strictEqual(rows(dialog).length, 5, 'meta.listKey has no effect');
  });

  QUnit.test('fields missing from a row are ignored', async function (assert) {
    editReplies(this, (reply, action) => {
      if (action === 'list') ['active', 'css', 'icon', 'since'].forEach(key => { delete reply.rows[0][key]; });
    });
    const viewer = await openDialog(this, 'R/O');
    assert.ok(rowNamed(viewer, 'urgent'), 'the Active filter does not hide the row');
    assert.notOk(rowNamed(viewer, 'urgent').classList.contains('cd-inactive'), 'missing active is not inactive');
    assert.notOk(rowNamed(viewer, 'urgent').querySelector('.cd-badge'), 'and has no Inactive label');
    viewer.destroy();
    const editor = await openDialog(this);
    assert.strictEqual(rowNamed(editor, 'urgent').querySelectorAll('[data-field]').length, 0, 'no controls for missing fields');
    assert.strictEqual(rowNamed(editor, 'bug').querySelectorAll('[data-field]').length, 3, 'other rows keep theirs');
  });

  QUnit.test('only "Yes" checks a bool, and the checkbox sends "Yes" or "No"', async function (assert) {
    const requests = editReplies(this, (reply, action) => {
      if (action === 'list') [true, 'NO', '1', null].forEach((value, i) => { reply.rows[i].active = value; });
    });
    const dialog = await openDialog(this);
    const checked = rows(dialog).filter(row => row.querySelector('[data-field="active"]').checked);
    assert.deepEqual(checked.map(row => row.dataset.id), ['5'], 'anything else is off');
    await write(dialog, () => change(this.win, rowNamed(dialog, 'urgent').querySelector('[data-field="active"]'), true));
    assert.deepEqual(requests[0].body, { catalog_id: 1, active: 'Yes' }, 'the enum is sent whatever the row held');
  });

  QUnit.test('sortable: a new item goes last and its position is sent', async function (assert) {
    const requests = editReplies(this, (reply, action) => { if (action === 'insert') reply.position = 1; });
    let dialog = await openDialog(this);
    dialog.elInput.value = 'alpha';
    await write(dialog, () => dialog.elAdd.querySelector('button').click());
    assert.deepEqual(requests[0].body, { label: 'alpha', position: 6 }, 'the client sends the position');
    const expected = ['urgent', 'bug', 'feature', 'docs', 'question', 'alpha'];
    assert.deepEqual(names(dialog), expected, 'last, whatever position the reply carries');
    dialog.destroy();
    dialog = await openDialog(this);
    assert.deepEqual(names(dialog), expected, 'same place after reopening');
  });

  QUnit.test('not sortable: alphabetical after loading, adding and renaming, without reordering', async function (assert) {
    const requests = editReplies(this, (reply, action) => { if (action === 'list') reply.meta.sortable = false; });
    const dialog = await openDialog(this);
    assert.deepEqual(names(dialog), ['bug', 'docs', 'feature', 'question', 'urgent'], 'the list is alphabetical');
    assert.strictEqual(dialog.dlg.querySelectorAll('.cd-handle, [data-act="up"], [data-act="down"]').length, 0, 'no reorder controls');
    dialog.elInput.value = 'Édition';
    await write(dialog, () => dialog.elAdd.querySelector('button').click());
    assert.deepEqual(requests[0].body, { label: 'Édition' }, 'no position is sent');
    assert.deepEqual(names(dialog), ['bug', 'docs', 'Édition', 'feature', 'question', 'urgent'], 'the new item is in place, ignoring case and accents');
    rowNamed(dialog, 'bug').querySelector('[data-act="edit"]').click();
    dialog.dlg.querySelector('.cd-edit').value = 'ticket';
    await write(dialog, () => dialog.dlg.querySelector('[data-act="save"]').click());
    assert.deepEqual(names(dialog), ['docs', 'Édition', 'feature', 'question', 'ticket', 'urgent'], 'a renamed item moves');
  });

  QUnit.test('the complete row in an insert or update reply is shown', async function (assert) {
    editReplies(this, (reply, action) => {
      if (action === 'insert') Object.assign(reply.row, { used: 41, sort_order: 6 });
      if (action === 'update') Object.assign(reply.row, { used: 42, css: 'blue' });
    });
    const dialog = await openDialog(this);
    dialog.elInput.value = 'fresh';
    await write(dialog, () => dialog.elAdd.querySelector('button').click());
    rowNamed(dialog, 'fresh').querySelector('.cd-name').click();
    assert.ok(dialog.elDetails.textContent.includes('Used by: 41'), 'insert merges the stored values');
    await write(dialog, () => change(this.win, rowNamed(dialog, 'fresh').querySelector('[data-field="active"]'), false));
    assert.ok(dialog.elDetails.textContent.includes('Used by: 42'), 'update merges them too');
    assert.strictEqual(rowNamed(dialog, 'fresh').querySelector('[data-field="css"]').value, 'blue', 'also fields that were not sent');
  });

  QUnit.test('blocks meta.reservedNames client-side and safely handles missing or empty values', async function (assert) {
    const mockFetch = this.win.fetch;
    const requests = [];
    let reservedMode = 'present';
    this.win.fetch = async (...args) => {
      const action = new URL(args[0], this.win.location.href).searchParams.get('action');
      requests.push(action);
      const response = await mockFetch(...args);
      if (action !== 'list') return response;
      const reply = await response.json();
      if (reservedMode === 'present') reply.meta.reservedNames = [' Admin ', 'Sistema', '', null, 42];
      else if (reservedMode === 'empty') reply.meta.reservedNames = [];
      else if (reservedMode === 'null') reply.meta.reservedNames = null;
      return new this.win.Response(JSON.stringify(reply), { status: response.status, headers: response.headers });
    };

    const dialog = await openDialog(this);
    dialog.elInput.value = 'Ádmín';
    dialog.elAdd.querySelector('button').click();
    assert.ok(dialog.msgDlg.open, 'adding a reserved name shows early client-side warning');
    assert.strictEqual(dialog.msgText.textContent, '“Ádmín” is a reserved name.', 'warning identifies the reserved name');
    assert.deepEqual(requests, ['list'], 'no insert request was sent for a reserved name');
    dialog.msgOk.click();
    await new Promise(resolve => this.win.setTimeout(resolve, 0));

    rowNamed(dialog, 'question').querySelector('[data-act="edit"]').click();
    dialog.dlg.querySelector('.cd-edit').value = 'SISTEMA';
    dialog.dlg.querySelector('[data-act="save"]').click();
    assert.ok(dialog.msgDlg.open, 'renaming to a reserved name shows early client-side warning');
    assert.strictEqual(dialog.msgText.textContent, '“SISTEMA” is a reserved name.', 'rename warning identifies the reserved name');
    assert.deepEqual(requests, ['list'], 'no update request was sent for a reserved name');
    dialog.msgOk.click();
    await new Promise(resolve => this.win.setTimeout(resolve, 0));
    assert.strictEqual(this.doc.activeElement, dialog.dlg.querySelector('.cd-edit'), 'focus returns to edit input');
    dialog.destroy();

    for (const mode of ['empty', 'null', 'missing']) {
      reservedMode = mode;
      const d = await openDialog(this);
      assert.strictEqual(d.reserved.size, 0, `reserved set is empty when meta.reservedNames is ${mode}`);
      d.destroy();
    }
  });
});
