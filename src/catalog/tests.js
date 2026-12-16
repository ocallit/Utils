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
    const completed = new Promise(resolve => dialog.dlg.addEventListener('catalogchange', resolve, { once: true }));
    action();
    return completed;
  }

  function openFromButton(context, button) {
    return new Promise(resolve => {
      const observer = new context.win.MutationObserver(() => {
        const dialog = button.catalogDialog;
        if (dialog && dialog.loaded && dialog.elList.querySelector('.cd-row')) {
          observer.disconnect();
          resolve(dialog);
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

  QUnit.test('hosting buttons open separate catalogs and reuse their dialogs', async function (assert) {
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

    const categories = await openFromButton(this, categoryButton);
    assert.ok(categories.dlg.open, 'Categories button opens its dialog');
    assert.notStrictEqual(categories, tags, 'different buttons have separate instances');
    assert.deepEqual(names(categories), ['Hardware', 'Software', 'Services'], 'Categories button loads its own catalog');
    assert.ok(categories.elAdd.hidden, 'Categories respects the mock user permission');
    closeFromButton(categories);

    const reopened = await openFromButton(this, tagButton);
    assert.strictEqual(reopened, tags, 'the Tags button reuses its instance');
    assert.ok(reopened.dlg.open, 'the reused dialog is open');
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
    assert.strictEqual(reopened, dialog, 'the button reuses its dialog');
    assert.ok(rowNamed(reopened, 'No reorder test'), 'the item is reloaded from the mock');
    assert.strictEqual(reopened.dlg.querySelectorAll('.cd-handle, [data-act="up"], [data-act="down"]').length, 0, 'reorder controls stay absent after reopening');
    assert.deepEqual(requests, ['list', 'insert', 'list'], 'reopening also sends no reorder request');
  });

  QUnit.test('loads the list and respects read-only modes', async function (assert) {
    const editor = await openDialog(this);
    assert.deepEqual(names(editor), ['urgent', 'bug', 'feature', 'docs', 'question'], 'editor sees the server order');
    assert.strictEqual(editor.dlg.querySelector('h2').textContent, 'Tags', 'title comes from server metadata');
    assert.notOk(editor.elAdd.hidden, 'editor can add items');
    editor.dlg.close();

    const viewer = await openDialog(this, 'R/O');
    assert.deepEqual(names(viewer), ['urgent', 'bug', 'feature', 'question'], 'viewer initially sees active tags');
    assert.ok(viewer.elAdd.hidden, 'viewer cannot add items');
    assert.strictEqual(viewer.dlg.querySelectorAll('[data-act="edit"]').length, 0, 'viewer has no edit actions');
    assert.ok(viewer.dlg.querySelector('[data-field="active"]').disabled, 'viewer cannot change fields');
    viewer.dlg.close();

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
    const dialog = await openDialog(this);
    dialog.elInput.value = 'Review';
    await write(dialog, () => dialog.elAdd.querySelector('button').click());
    assert.ok(rowNamed(dialog, 'Review'), 'new item appears');
    assert.ok(rowNamed(dialog, 'Review').querySelector('[data-field="active"]').checked, 'server default is displayed');

    rowNamed(dialog, 'Review').querySelector('[data-act="edit"]').click();
    dialog.dlg.querySelector('.cd-edit').value = 'Reviewed';
    await write(dialog, () => dialog.dlg.querySelector('[data-act="save"]').click());
    assert.ok(rowNamed(dialog, 'Reviewed'), 'renamed item appears');
    assert.notOk(rowNamed(dialog, 'Review'), 'old name is gone');
    dialog.dlg.close();
    await dialog.open();
    assert.ok(rowNamed(dialog, 'Reviewed'), 'name is retained by the mock API after reopening');
  });

  QUnit.test('updates editable fields and reloads their values', async function (assert) {
    const dialog = await openDialog(this);
    await write(dialog, () => change(this.win, rowNamed(dialog, 'docs').querySelector('[data-field="active"]'), true));
    assert.ok(rowNamed(dialog, 'docs').querySelector('[data-field="active"]').checked, 'checkbox reflects the saved value');
    await write(dialog, () => change(this.win, rowNamed(dialog, 'docs').querySelector('[data-field="css"]'), 'red'));
    assert.strictEqual(rowNamed(dialog, 'docs').querySelector('[data-field="css"]').value, 'red', 'select reflects the saved value');
    dialog.dlg.close();
    await dialog.open();
    assert.ok(rowNamed(dialog, 'docs').querySelector('[data-field="active"]').checked, 'checkbox value survives reopening');
    assert.strictEqual(rowNamed(dialog, 'docs').querySelector('[data-field="css"]').value, 'red', 'select value survives reopening');
  });

  QUnit.test('sets active to no and yes and applies the active filter', async function (assert) {
    const dialog = await openDialog(this);
    await write(dialog, () => change(this.win, rowNamed(dialog, 'question').querySelector('[data-field="active"]'), false));
    assert.notOk(rowNamed(dialog, 'question').querySelector('[data-field="active"]').checked, 'active can be set to no');
    assert.strictEqual(rowNamed(dialog, 'question').dataset.active, 'false', 'row reflects the inactive value');
    change(this.win, dialog.elFilter, 'no');
    assert.deepEqual(names(dialog), ['docs', 'question'], 'inactive filter includes the changed item');
    dialog.dlg.close();
    await dialog.open();
    assert.notOk(rowNamed(dialog, 'question').querySelector('[data-field="active"]').checked, 'no survives reopening');

    await write(dialog, () => change(this.win, rowNamed(dialog, 'question').querySelector('[data-field="active"]'), true));
    assert.ok(rowNamed(dialog, 'question').querySelector('[data-field="active"]').checked, 'active can be set to yes');
    assert.strictEqual(rowNamed(dialog, 'question').dataset.active, 'true', 'row reflects the active value');
    change(this.win, dialog.elFilter, 'yes');
    assert.ok(rowNamed(dialog, 'question'), 'active filter includes the changed item');
    dialog.dlg.close();
    await dialog.open();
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
    dialog.dlg.close();

    const categories = await openDialog(this, 'R/O', './api/category');
    assert.ok(categories.elDetails.hidden, 'details are hidden for a catalog without extra fields');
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

    const dialog = await openDialog(this);
    const urgentDate = new this.win.Date('2025-11-03T09:12:00Z').toLocaleDateString(undefined, { dateStyle: 'medium' });
    const urgent = rowNamed(dialog, 'urgent');
    assert.ok(urgent.querySelector('[data-field="active"]').checked, 'active control is shown');
    urgent.querySelector('.cd-name').click();
    assert.strictEqual(dialog.elDetails.textContent, `urgent · Registered: ${urgentDate}`, 'details show the date without a usage count');
    await write(dialog, () => change(this.win, rowNamed(dialog, 'urgent').querySelector('[data-field="active"]'), false));
    assert.notOk(rowNamed(dialog, 'urgent').querySelector('[data-field="active"]').checked, 'active can be changed');
    dialog.dlg.close();
    await dialog.open();
    assert.notOk(rowNamed(dialog, 'urgent').querySelector('[data-field="active"]').checked, 'active change survives reopening');
    rowNamed(dialog, 'urgent').querySelector('.cd-name').click();
    assert.strictEqual(dialog.elDetails.textContent, `urgent · Registered: ${urgentDate}`, 'date remains available after reopening');
  });

  QUnit.test('reorders an item and reloads the order', async function (assert) {
    const dialog = await openDialog(this);
    await write(dialog, () => rowNamed(dialog, 'bug').querySelector('[data-act="up"]').click());
    assert.deepEqual(names(dialog), ['bug', 'urgent', 'feature', 'docs', 'question'], 'item moves up');
    dialog.dlg.close();
    await dialog.open();
    assert.deepEqual(names(dialog), ['bug', 'urgent', 'feature', 'docs', 'question'], 'order survives reopening');
  });

  QUnit.test('deletes an unused item after confirmation', async function (assert) {
    const dialog = await openDialog(this);
    rowNamed(dialog, 'question').querySelector('[data-act="delete"]').click();
    assert.ok(dialog.msgDlg.open, 'confirmation is shown');
    await write(dialog, () => dialog.msgOk.click());
    assert.notOk(rowNamed(dialog, 'question'), 'deleted item disappears');
    dialog.dlg.close();
    await dialog.open();
    assert.notOk(rowNamed(dialog, 'question'), 'item stays deleted after reopening');
  });
});
