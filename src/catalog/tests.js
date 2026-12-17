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

  async function openDialog(context, mode = 'R/W', api = './api/tag', options = {}) {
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

  QUnit.test('hosting buttons open separate catalogs and create new dialogs', async function (assert) {
    const tagButton = this.doc.querySelector('[data-catalog="./api/tag"][data-mode="R/W"]:not([data-reorder])');
    const categoryButton = this.doc.querySelector('[data-catalog="./api/category"]');
    const tags = await openFromButton(this, tagButton);
    assert.ok(tags.dlg.open, 'Tags button opens its dialog');
    assert.deepEqual(names(tags), ['urgent', 'bug', 'feature', 'docs', 'question'], 'Tags button loads tags');
    tags.elInput.value = 'Button test';
    await write(tags, () => tags.elAdd.querySelector('button').click());
    assert.ok(rowNamed(tags, 'Button test'), 'Tags button allows adding an item');
    closeFromButton(tags);
    assert.notOk(tags.dlg.open, 'Close button closes Tags');
    assert.notOk(tags.dlg.isConnected, 'closed Tags dialog is removed');
    assert.notOk(tagButton.catalogDialog, 'button does not retain the closed instance');

    const categories = await openFromButton(this, categoryButton);
    assert.ok(categories.dlg.open, 'Categories button opens its dialog');
    assert.notStrictEqual(categories.dlg, tags.dlg, 'different buttons have separate dialogs');
    assert.deepEqual(names(categories), ['Hardware', 'Software', 'Services'], 'Categories button loads its own catalog');
    assert.ok(categories.elAdd.hidden, 'Categories respects the mock user permission');
    closeFromButton(categories);

    const reopened = await openFromButton(this, tagButton);
    assert.notStrictEqual(reopened.dlg, tags.dlg, 'the Tags button creates a new dialog');
    assert.ok(reopened.dlg.open, 'the new dialog is open');
    assert.ok(rowNamed(reopened, 'Button test'), 'reopening reloads the Tags catalog from the mock');
    assert.deepEqual(names(categories), ['Hardware', 'Software', 'Services'], 'opening Tags leaves Categories unchanged');
  });

  QUnit.test('the no-reordering button still allows normal edits', async function (assert) {
    const button = this.doc.querySelector('[data-catalog="./api/tag"][data-reorder="off"]');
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
    const button = this.doc.querySelector('[data-catalog="./api/tag"][data-mode="R/W"]:not([data-reorder])');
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
    const button = this.doc.querySelector('[data-catalog="./api/tag"][data-mode="R/W"]:not([data-reorder])');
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
    const dialog = new this.win.CatalogDialog({ api: './api/tag', mode: 'R/W' });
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
    const dialog = new this.win.CatalogDialog({ api: './api/tag', mode: 'R/W' });
    const opening = dialog.open();
    dialog.destroy();
    releaseList();
    await opening;
    assert.strictEqual(errors.length, 1, 'late list error is logged once');
    assert.strictEqual(errors[0][1].message, 'list connection lost', 'the original error is included');
    assert.strictEqual(this.doc.querySelectorAll('dialog').length, 0, 'the error does not reopen a dialog');
  });

  QUnit.test('a failed fallback reload after insert is logged', async function (assert) {
    const mockFetch = this.win.fetch;
    let listCalls = 0;
    this.win.fetch = async (...args) => {
      const action = new URL(args[0], this.win.location.href).searchParams.get('action');
      const response = await mockFetch(...args);
      if (action === 'list' && ++listCalls === 2) return new this.win.Response('', { status: 500 });
      if (action === 'insert') {
        const reply = await response.json();
        delete reply.id;
        return new this.win.Response(JSON.stringify(reply), { status: 200 });
      }
      return response;
    };
    let resolveLog;
    const logged = new Promise(resolve => { resolveLog = resolve; });
    this.win.console.error = (...args) => resolveLog(args);
    const dialog = await openDialog(this);
    const changed = new Promise(resolve => this.doc.addEventListener('catalogchange', resolve, { once: true }));
    dialog.elInput.value = 'Fallback test';
    dialog.elAdd.querySelector('button').click();
    const error = await logged;
    assert.strictEqual(error[1].message, 'HTTP 500', 'fallback reload error is logged');
    assert.ok(dialog.msgDlg.open, 'fallback reload failure is shown');
    dialog.destroy();
    await changed;
  });

  QUnit.test('Escape closes immediately while a rename is being saved', async function (assert) {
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
    assert.notOk(dialog.dlg.isConnected, 'Escape removes the dialog during the write');
    releaseWrite();
    await changed;
    const reopened = await openDialog(this);
    assert.ok(rowNamed(reopened, 'New question'), 'rename still completes after the dialog closes');
  });

  QUnit.test('Escape destroys the dialog and missing options use defaults', async function (assert) {
    const button = this.doc.createElement('button');
    button.dataset.catalog = './api/tag';
    this.doc.body.append(button);
    const dialog = await openFromButton(this, button);
    assert.ok(dialog.elAdd.hidden, 'missing mode defaults to read-only');
    const cancel = new this.win.Event('cancel', { cancelable: true });
    dialog.dlg.dispatchEvent(cancel);
    assert.ok(cancel.defaultPrevented, 'widget handles Escape');
    assert.notOk(dialog.dlg.isConnected, 'main dialog is removed');
    assert.strictEqual(this.doc.querySelectorAll('dialog.cd-msg').length, 0, 'message dialog is removed');
    assert.notOk(this.doc.documentElement.classList.contains('cd-lock'), 'page scroll lock is released');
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
    const button = this.doc.querySelector('[data-catalog="./api/tag"][data-mode="R/W"]:not([data-reorder])');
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
    assert.strictEqual(editor.dlg.querySelector('h2').textContent, 'Tags', 'title comes from server metadata');
    assert.notOk(editor.elAdd.hidden, 'editor can add items');
    editor.destroy();

    const viewer = await openDialog(this, 'R/O');
    assert.deepEqual(names(viewer), ['urgent', 'bug', 'feature', 'question'], 'viewer initially sees active tags');
    assert.ok(viewer.elAdd.hidden, 'viewer cannot add items');
    assert.strictEqual(viewer.dlg.querySelectorAll('[data-act="edit"]').length, 0, 'viewer has no edit actions');
    assert.ok(viewer.dlg.querySelector('[data-field="active"]').disabled, 'viewer cannot change fields');
    viewer.destroy();

    const categories = await openDialog(this, 'R/W', './api/category');
    assert.deepEqual(names(categories), ['Hardware', 'Software', 'Services'], 'loads a second catalog');
    assert.ok(categories.elAdd.hidden, 'server can restrict a requested editor to read-only');
  });

  QUnit.test('searches and filters the list', async function (assert) {
    const dialog = await openDialog(this);
    dialog.elSearch.value = 'BUG';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    assert.deepEqual(names(dialog), ['bug'], 'search ignores case');
    dialog.elSearch.value = '';
    dialog.elSearch.dispatchEvent(new this.win.Event('input', { bubbles: true }));
    change(this.win, dialog.elFilter, 'no');
    assert.deepEqual(names(dialog), ['docs'], 'filter shows inactive tags');
    change(this.win, dialog.elFilter, 'yes');
    assert.deepEqual(names(dialog), ['urgent', 'bug', 'feature', 'question'], 'filter shows active tags');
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
    assert.strictEqual(rowNamed(dialog, 'question').dataset.active, 'false', 'row reflects the inactive value');
    change(this.win, dialog.elFilter, 'no');
    assert.deepEqual(names(dialog), ['docs', 'question'], 'inactive filter includes the changed item');
    dialog.destroy();
    dialog = await openDialog(this);
    assert.notOk(rowNamed(dialog, 'question').querySelector('[data-field="active"]').checked, 'no survives reopening');

    await write(dialog, () => change(this.win, rowNamed(dialog, 'question').querySelector('[data-field="active"]'), true));
    assert.ok(rowNamed(dialog, 'question').querySelector('[data-field="active"]').checked, 'active can be set to yes');
    assert.strictEqual(rowNamed(dialog, 'question').dataset.active, 'true', 'row reflects the active value');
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
        { key: 'small', type: 'number', label: 'Small' }
      );
      Object.assign(reply[reply.meta.listKey][0], {
        large_count: '9007199254740993', exact_decimal: '-12345.678900',
        whole: 1234567, amount: 1234.5, small: 1e-7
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
    assert.ok(details.includes('Small: 0.0000001'), 'a number expressed in scientific notation is displayed accurately');
    const values = dialog.items.find(item => item.name === 'urgent').f;
    assert.strictEqual(values.large_count, '9007199254740993', 'large value remains a string');
    assert.strictEqual(values.exact_decimal, '-12345.678900', 'decimal value remains an unchanged string');
    assert.strictEqual(values.whole, 1234567, 'integer remains a number');
    assert.strictEqual(values.amount, 1234.5, 'decimal remains a number');
  });

  QUnit.test('accepts underscore field keys and ignores hyphenated keys', async function (assert) {
    const mockFetch = this.win.fetch;
    this.win.fetch = async (...args) => {
      const response = await mockFetch(...args);
      if (new URL(args[0], this.win.location.href).searchParams.get('action') !== 'list') return response;
      const reply = await response.json();
      reply.meta.fields.push(
        { key: 'created_by', type: 'text', label: 'Created by' },
        { key: 'created-by', type: 'text', label: 'Invalid key' }
      );
      Object.assign(reply[reply.meta.listKey][0], { created_by: 'Alice', 'created-by': 'Bob' });
      return new this.win.Response(JSON.stringify(reply), { status: response.status, headers: response.headers });
    };
    const dialog = await openDialog(this);
    const row = rowNamed(dialog, 'urgent');
    row.querySelector('.cd-name').click();
    assert.ok(dialog.elDetails.textContent.includes('Created by: Alice'), 'underscore field is displayed');
    assert.strictEqual(row.getAttribute('data-created_by'), 'Alice', 'underscore field is available on the row');
    assert.notOk(dialog.elDetails.textContent.includes('Invalid key'), 'hyphenated field is ignored');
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
      reply[reply.meta.listKey].forEach(row => { delete row.used; });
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
});
