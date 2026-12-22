/* qUnit tests version 1.0.0 */
/* Comprehensive QUnit 3.0.0 browser test suite for CategoryDialog. */
(function () {
  'use strict';

  // Preserve deterministic test order and allow generous timeouts for multi-step mock API tests.
  QUnit.config.reorder = false;
  QUnit.config.testTimeout = 30000;

  // Capture structured QUnit 3.0.0 run summary for headless/CI coverage runners.
  const qunitSuites = [];
  QUnit.on('testEnd', details => {
    qunitSuites.push({
      name: details.fullName.join(' › '),
      passed: details.status === 'passed',
      ms: Math.round(details.runtime || 0),
      checks: (details.assertions || []).map(a => ({
        ok: Boolean(a.passed),
        message: a.message || (a.passed ? 'passed' : `Expected ${a.expected}, got ${a.actual}`)
      }))
    });
  });
  QUnit.on('runEnd', details => {
    window.__QUNIT_RESULTS__ = {
      passed: details.status === 'passed',
      totalSuites: details.testCounts.total,
      failedSuites: details.testCounts.failed,
      totalChecks: qunitSuites.reduce((sum, s) => sum + s.checks.filter(c => c.ok).length, 0),
      suites: qunitSuites
    };
  });

  const baseFetch = window.fetch;

  // Wrap fetch to stringify sort_order on responses, testing numeric/string normalization.
  const stringifiedSortFetch = async (...args) => {
    const response = await baseFetch(...args);
    if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) return response;
    const data = await response.json();
    if (Array.isArray(data.category)) data.category.forEach(r => { r.sort_order = String(r.sort_order); });
    if (Array.isArray(data.positions)) data.positions.forEach(r => { r.sort_order = String(r.sort_order); });
    if (data.row && 'sort_order' in data.row) data.row.sort_order = String(data.row.sort_order);
    return new Response(JSON.stringify(data), { status: response.status, headers: response.headers });
  };

  window.fetch = stringifiedSortFetch;

  function row(dialog, id) {
    return [...dialog.list.querySelectorAll('[data-id]')].find(x => x.dataset.id === id);
  }

  function waitEvent(name) {
    return new Promise(resolve => document.addEventListener(name, resolve, { once: true }));
  }

  function change() {
    return waitEvent('categorychange');
  }

  function tick(ms = 0) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function api(action, body, endpoint = 'category') {
    return (await fetch(`./api/${endpoint}?action=${action}`, { method: 'POST', body: JSON.stringify(body) })).json();
  }

  async function addViaUi(dialog, { name, parentId = null, active = 'Yes', icon = '', cssClass = '' }) {
    if (parentId) row(dialog, parentId).querySelector('[data-act="add"]').click();
    else dialog.add.click();
    dialog.nameInput.value = name;
    dialog.activeInput.checked = active === 'Yes';
    dialog.iconInput.value = icon;
    dialog.classInput.value = cssClass;
    const saved = change();
    dialog.okButton.click();
    await saved;
    return dialog.items.find(x => x.category === name && x.parent_id === parentId);
  }

  async function deleteViaUi(dialog, id) {
    row(dialog, id).querySelector('[data-act="delete"]').click();
    const saved = change();
    dialog.okButton.click();
    await saved;
  }

  async function cleanupAfterTest() {
    const leaked = [...document.querySelectorAll('dialog.cat[open], dialog.cat-msg[open]')];
    for (const dlg of leaked) {
      try { dlg.close(); } catch {}
    }
    if (leaked.length) await tick(10);
    window.fetch = stringifiedSortFetch;
  }

  function fixture() {
    return document.getElementById('qunit-fixture');
  }

  // =========================================================================
  // Module 1: Common usage — Edit
  // =========================================================================
  QUnit.module('Common usage: Edit', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('Edit and save (all fields, Yes/No active, no-op save, persistence)', async assert => {
      const sent = [];
      window.fetch = async (input, init = {}) => {
        const action = new URL(input, location.href).searchParams.get('action');
        if (init.body) {
          try { sent.push({ action, body: JSON.parse(init.body) }); } catch {}
        }
        return stringifiedSortFetch(input, init);
      };

      const actions = [];
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W', onChange: a => actions.push(a) });
      await dialog.open();

      row(dialog, 'computers').querySelector('[data-act="edit"]').click();
      dialog.nameInput.value = 'Workstations';
      dialog.activeInput.checked = false;
      dialog.iconInput.value = '🖥️';
      dialog.classInput.value = 'cat-edited primary-tag';
      let saved = change();
      dialog.okButton.click();
      await saved;

      const lastUpdate = sent.filter(x => x.action === 'update').at(-1);
      assert.strictEqual(lastUpdate?.body.active, 'No', 'edit & save sends active as "No" string');
      assert.strictEqual(lastUpdate?.body.category, 'Workstations', 'edit & save sends updated name');
      assert.strictEqual(lastUpdate?.body.icon, '🖥️', 'edit & save sends updated icon');
      assert.strictEqual(lastUpdate?.body.class, 'cat-edited primary-tag', 'edit & save sends updated CSS class');
      assert.strictEqual(row(dialog, 'computers').querySelector('.cat-name').textContent, 'Workstations', 'updated name renders in tree');
      assert.strictEqual(row(dialog, 'computers').dataset.active, 'No', 'updated inactive state renders on row');
      assert.ok(row(dialog, 'computers').querySelector('.cat-category-icon.cat-edited.primary-tag'), 'updated CSS classes apply to row icon');
      assert.ok(dialog.details.textContent.includes('Hardware / Workstations · Inactive · Class: cat-edited primary-tag'), 'details bar reflects edited values');
      assert.ok(actions.includes('update'), 'onChange callback fires on edit save');

      const updateCountBefore = sent.filter(x => x.action === 'update').length;
      row(dialog, 'computers').querySelector('[data-act="edit"]').click();
      dialog.okButton.click();
      await tick(20);
      assert.strictEqual(sent.filter(x => x.action === 'update').length, updateCountBefore, 'saving unchanged edit sends no network request');
      dialog.destroy();

      const reopened = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await reopened.open();
      const persisted = reopened.items.find(x => x.category_id === 'computers');
      assert.strictEqual(persisted.category, 'Workstations', 'edited name persists across reopen');
      assert.strictEqual(persisted.active, 'No', 'edited active state persists across reopen');
      assert.strictEqual(persisted.icon, '🖥️', 'edited icon persists across reopen');
      assert.strictEqual(persisted.class, 'cat-edited primary-tag', 'edited CSS class persists across reopen');

      row(reopened, 'computers').querySelector('[data-act="edit"]').click();
      reopened.nameInput.value = 'Computers';
      reopened.activeInput.checked = true;
      reopened.iconInput.value = '💻';
      reopened.classInput.value = '';
      saved = change();
      reopened.okButton.click();
      await saved;
      reopened.destroy();
    });

    QUnit.test('Edit and cancel (old name and values stay)', async assert => {
      let updateCalls = 0;
      window.fetch = async (input, init = {}) => {
        if (new URL(input, location.href).searchParams.get('action') === 'update') updateCalls++;
        return stringifiedSortFetch(input, init);
      };

      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      const before = { ...dialog.items.find(x => x.category_id === 'laptops') };
      row(dialog, 'laptops').querySelector('[data-act="edit"]').click();
      dialog.nameInput.value = 'Should Not Save';
      dialog.parentInput.value = '';
      dialog.activeInput.checked = false;
      dialog.iconInput.value = '🚫';
      dialog.classInput.value = 'should-not-apply';
      dialog.cancelButton.click();
      await tick(20);

      const afterCancel = dialog.items.find(x => x.category_id === 'laptops');
      assert.deepEqual(
        { category: afterCancel.category, parent_id: afterCancel.parent_id, active: afterCancel.active, icon: afterCancel.icon, class: afterCancel.class },
        { category: before.category, parent_id: before.parent_id, active: before.active, icon: before.icon, class: before.class },
        'Cancel button keeps old name, parent, active, icon, and class'
      );
      assert.strictEqual(row(dialog, 'laptops').querySelector('.cat-name').textContent, 'Laptops', 'tree still displays old name after Cancel');
      assert.strictEqual(updateCalls, 0, 'Cancel button sends zero update requests');

      row(dialog, 'laptops').querySelector('[data-act="edit"]').click();
      dialog.nameInput.value = 'Escape Cancelled';
      dialog.msg.dispatchEvent(new Event('cancel', { cancelable: true }));
      await tick(20);
      assert.strictEqual(dialog.items.find(x => x.category_id === 'laptops').category, 'Laptops', 'Escape cancel keeps old name');
      assert.strictEqual(updateCalls, 0, 'Escape cancel sends zero update requests');

      dialog.destroy();
    });

    QUnit.test('Edit all categories and check live & persisted state', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      const originals = dialog.items.map(item => ({ ...item }));
      const expectedEdits = new Map();

      for (let i = 0; i < originals.length; i++) {
        const orig = originals[i];
        const next = {
          category: `${orig.category} v2`,
          active: orig.active === 'Yes' ? 'No' : 'Yes',
          icon: '✅',
          class: `edited-${i}`
        };
        expectedEdits.set(orig.category_id, next);

        row(dialog, orig.category_id).querySelector('[data-act="edit"]').click();
        dialog.nameInput.value = next.category;
        dialog.activeInput.checked = next.active === 'Yes';
        dialog.iconInput.value = next.icon;
        dialog.classInput.value = next.class;
        const saved = change();
        dialog.okButton.click();
        await saved;
      }

      for (const [id, expected] of expectedEdits.entries()) {
        const r = row(dialog, id);
        assert.strictEqual(r?.querySelector('.cat-name').textContent, expected.category, `live row name matches for ${id}`);
        assert.strictEqual(r?.dataset.active, expected.active, `live row active (${expected.active}) matches for ${id}`);
        assert.strictEqual(r?.querySelector(`.cat-category-icon.${expected.class}`)?.textContent, expected.icon, `live row icon & class match for ${id}`);
        r.querySelector('.cat-name').click();
        assert.ok(dialog.details.textContent.includes(expected.category) && dialog.details.textContent.includes(`Class: ${expected.class}`), `details bar matches for ${id}`);
        assert.ok(!dialog.metadata.hidden && dialog.metadata.textContent.includes('Registered:'), `metadata bar displays for ${id}`);
      }
      dialog.destroy();

      const reopened = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await reopened.open();
      for (const [id, expected] of expectedEdits.entries()) {
        const item = reopened.items.find(x => x.category_id === id);
        assert.deepEqual(
          { category: item.category, active: item.active, icon: item.icon, class: item.class },
          expected,
          `persisted edit verified on reopen for ${id}`
        );
      }

      for (const orig of originals) {
        row(reopened, orig.category_id).querySelector('[data-act="edit"]').click();
        reopened.nameInput.value = orig.category;
        reopened.activeInput.checked = orig.active === 'Yes';
        reopened.iconInput.value = orig.icon;
        reopened.classInput.value = orig.class;
        const saved = change();
        reopened.okButton.click();
        await saved;
      }
      reopened.destroy();
    });
  });

  // =========================================================================
  // Module 2: Common usage — Add
  // =========================================================================
  QUnit.module('Common usage: Add', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('Add root and child categories (values ok)', async assert => {
      const sent = [];
      window.fetch = async (input, init = {}) => {
        const action = new URL(input, location.href).searchParams.get('action');
        if (init.body) {
          try { sent.push({ action, body: JSON.parse(init.body) }); } catch {}
        }
        return stringifiedSortFetch(input, init);
      };

      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      const net = await addViaUi(dialog, { name: 'Networking', parentId: null, active: 'No', icon: '🌐', cssClass: 'net-cat' });
      const rootInsert = sent.filter(x => x.action === 'insert').at(-1);
      assert.strictEqual(rootInsert?.body.parent_id, null, 'root insert sends parent_id: null');
      assert.strictEqual(rootInsert?.body.active, 'No', 'root insert sends active: "No"');
      assert.deepEqual(
        { parent_id: net.parent_id, active: net.active, icon: net.icon, class: net.class },
        { parent_id: null, active: 'No', icon: '🌐', class: 'net-cat' },
        'added root category stores all submitted values'
      );
      assert.strictEqual(dialog.siblings(null).at(-1).category_id, net.category_id, 'added root category appends last in root order');
      assert.strictEqual(row(dialog, net.category_id).querySelector('.cat-category-icon.net-cat').textContent, '🌐', 'added root category renders icon and CSS class');
      assert.ok(dialog.selected === net.category_id && dialog.details.textContent.includes('Networking · Inactive · Class: net-cat'), 'added root category is auto-selected in details bar');

      row(dialog, 'hardware').querySelector('[data-act="toggle"]').click();
      assert.notOk(row(dialog, 'computers'), 'parent collapsed before child add');
      const mon = await addViaUi(dialog, { name: 'Monitors', parentId: 'hardware', active: 'Yes', icon: '🖵', cssClass: 'display-cat' });
      assert.deepEqual(
        { parent_id: mon.parent_id, active: mon.active, icon: mon.icon, class: mon.class },
        { parent_id: 'hardware', active: 'Yes', icon: '🖵', class: 'display-cat' },
        'added child category stores all submitted values'
      );
      assert.strictEqual(row(dialog, mon.category_id)?.getAttribute('aria-level'), '2', 'parent auto-expands and renders added child at depth 2');
      assert.ok(dialog.details.textContent.includes('Hardware / Monitors · Active · Class: display-cat'), 'added child shows full path and class in details bar');
      dialog.destroy();

      const verify = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await verify.open();
      assert.ok(verify.items.some(x => x.category_id === net.category_id && x.category === 'Networking'), 'added root category persists on reopen');
      assert.ok(verify.items.some(x => x.category_id === mon.category_id && x.parent_id === 'hardware'), 'added child category persists on reopen');
      await deleteViaUi(verify, mon.category_id);
      await deleteViaUi(verify, net.category_id);
      verify.destroy();
    });

    QUnit.test('Add then edit', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      const created = await addViaUi(dialog, { name: 'Draft Category', active: 'Yes', icon: '🌱', cssClass: 'draft-style' });
      assert.ok(created, 'initial add succeeds');

      row(dialog, created.category_id).querySelector('[data-act="edit"]').click();
      dialog.nameInput.value = 'Final Category';
      dialog.parentInput.value = 'software';
      dialog.activeInput.checked = false;
      dialog.iconInput.value = '🌳';
      dialog.classInput.value = 'final-style';
      const saved = change();
      dialog.okButton.click();
      await saved;

      const updated = dialog.items.find(x => x.category_id === created.category_id);
      assert.deepEqual(
        { category: updated.category, parent_id: updated.parent_id, active: updated.active, icon: updated.icon, class: updated.class },
        { category: 'Final Category', parent_id: 'software', active: 'No', icon: '🌳', class: 'final-style' },
        'add-then-edit updates all fields in state'
      );
      assert.strictEqual(dialog.siblings('software').at(-1).category_id, created.category_id, 'moved newly added category goes last in destination');
      assert.strictEqual(row(dialog, created.category_id).querySelector('.cat-name').textContent, 'Final Category', 'add-then-edit renders new name');
      assert.ok(dialog.details.textContent.includes('Software / Final Category · Inactive · Class: final-style'), 'add-then-edit updates details bar path and state');

      await deleteViaUi(dialog, created.category_id);
      dialog.destroy();
    });
  });

  // =========================================================================
  // Module 3: Common usage — Move category with all children
  // =========================================================================
  QUnit.module('Common usage: Move category with all children', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('Move multi-level subtree below another category and back to top level (root)', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      assert.strictEqual(dialog.siblings('hardware').map(x => x.category_id).join(), 'computers,accessories', 'baseline Hardware has children Computers and Accessories');

      // A) Move Hardware (with 2 direct children + 1 grandchild) BELOW Services via Edit dialog
      row(dialog, 'hardware').querySelector('[data-act="edit"]').click();
      assert.false([...dialog.parentInput.options].some(o => ['hardware', 'computers', 'laptops', 'accessories'].includes(o.value)), 'self, children, and grandchildren excluded from parent picker');
      dialog.parentInput.value = 'services';
      let saved = change();
      dialog.okButton.click();
      await saved;

      assert.strictEqual(dialog.items.find(x => x.category_id === 'hardware').parent_id, 'services', 'Hardware moved below Services');
      assert.strictEqual(dialog.items.find(x => x.category_id === 'computers').parent_id, 'hardware', 'child Computers stays attached to Hardware');
      assert.strictEqual(dialog.items.find(x => x.category_id === 'accessories').parent_id, 'hardware', 'child Accessories stays attached to Hardware');
      assert.strictEqual(dialog.items.find(x => x.category_id === 'laptops').parent_id, 'computers', 'grandchild Laptops stays attached to Computers');
      assert.strictEqual(dialog.siblings('hardware').map(x => x.category_id).join(), 'computers,accessories', 'children preserve relative sibling order after subtree move');
      assert.strictEqual(row(dialog, 'hardware').getAttribute('aria-level'), '2', 'moved parent renders at depth 2 under Services');
      assert.strictEqual(row(dialog, 'computers').getAttribute('aria-level'), '3', 'moved child Computers renders at depth 3');
      assert.strictEqual(row(dialog, 'accessories').getAttribute('aria-level'), '3', 'moved child Accessories renders at depth 3');
      assert.strictEqual(row(dialog, 'laptops').getAttribute('aria-level'), '4', 'moved grandchild leaf renders at depth 4');

      row(dialog, 'laptops').querySelector('.cat-name').click();
      assert.ok(dialog.details.textContent.includes('Services / Hardware / Computers / Laptops'), 'grandchild path reflects new ancestor after move below another category');
      dialog.destroy();

      // Verify persistence on reopen
      const verifyBelow = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await verifyBelow.open();
      assert.strictEqual(verifyBelow.path(verifyBelow.items.find(x => x.category_id === 'laptops')), 'Services / Hardware / Computers / Laptops', 'subtree moved below Services persists on reopen');

      // B) Move Hardware (with all children + grandchild) TO TOP LEVEL (root) via Edit dialog
      row(verifyBelow, 'hardware').querySelector('[data-act="edit"]').click();
      assert.ok([...verifyBelow.parentInput.options].some(o => o.value === ''), 'Root (no parent) offered when moving subtree to top level');
      verifyBelow.parentInput.value = '';
      saved = change();
      verifyBelow.okButton.click();
      await saved;

      assert.strictEqual(verifyBelow.items.find(x => x.category_id === 'hardware').parent_id, null, 'Hardware moved to top level (parent_id: null)');
      assert.strictEqual(verifyBelow.siblings(null).at(-1).category_id, 'hardware', 'subtree moved to root goes last in root custom order');
      assert.strictEqual(verifyBelow.items.find(x => x.category_id === 'computers').parent_id, 'hardware', 'child Computers stays attached after moving to root');
      assert.strictEqual(verifyBelow.items.find(x => x.category_id === 'accessories').parent_id, 'hardware', 'child Accessories stays attached after moving to root');
      assert.strictEqual(verifyBelow.items.find(x => x.category_id === 'laptops').parent_id, 'computers', 'grandchild stays attached after moving subtree to root');
      assert.strictEqual(verifyBelow.siblings('hardware').map(x => x.category_id).join(), 'computers,accessories', 'children keep prior order after moving subtree to root');
      assert.strictEqual(row(verifyBelow, 'hardware').getAttribute('aria-level'), '1', 'Hardware renders at top level (depth 1)');
      assert.strictEqual(row(verifyBelow, 'computers').getAttribute('aria-level'), '2', 'child renders at depth 2 under root');
      assert.strictEqual(row(verifyBelow, 'laptops').getAttribute('aria-level'), '3', 'grandchild renders at depth 3 under root');
      verifyBelow.destroy();

      // Verify persistence on reopen, then promote nested parent Computers (+ Laptops) to top level
      const verifyRoot = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await verifyRoot.open();
      assert.strictEqual(verifyRoot.items.find(x => x.category_id === 'hardware').parent_id, null, 'subtree at top level persists on reopen');
      assert.strictEqual(verifyRoot.path(verifyRoot.items.find(x => x.category_id === 'laptops')), 'Hardware / Computers / Laptops', 'full subtree paths persist at top level');

      // C) Move nested intermediate parent Computers (with child Laptops) to top level via Edit dialog
      row(verifyRoot, 'computers').querySelector('[data-act="edit"]').click();
      verifyRoot.parentInput.value = '';
      saved = change();
      verifyRoot.okButton.click();
      await saved;

      assert.strictEqual(verifyRoot.items.find(x => x.category_id === 'computers').parent_id, null, 'nested parent Computers moved to top level');
      assert.strictEqual(row(verifyRoot, 'computers').getAttribute('aria-level'), '1', 'promoted parent renders at depth 1');
      assert.strictEqual(verifyRoot.siblings(null).at(-1).category_id, 'computers', 'promoted parent goes last in root order');
      assert.strictEqual(verifyRoot.items.find(x => x.category_id === 'laptops').parent_id, 'computers', 'child Laptops stays attached to Computers');
      assert.strictEqual(row(verifyRoot, 'laptops').getAttribute('aria-level'), '2', 'child Laptops renders at depth 2');
      assert.strictEqual(verifyRoot.siblings('hardware').map(x => x.category_id).join(), 'accessories', 'original parent Hardware retains remaining sibling Accessories');

      // Restore Computers under Hardware (first sibling) and Hardware first in root
      row(verifyRoot, 'computers').querySelector('[data-act="edit"]').click();
      verifyRoot.parentInput.value = 'hardware';
      saved = change();
      verifyRoot.okButton.click();
      await saved;
      saved = change();
      row(verifyRoot, 'computers').querySelector('[data-act="up"]').click();
      await saved;
      saved = change();
      row(verifyRoot, 'hardware').querySelector('[data-act="up"]').click();
      await saved;
      saved = change();
      row(verifyRoot, 'hardware').querySelector('[data-act="up"]').click();
      await saved;
      assert.strictEqual(verifyRoot.siblings(null).map(x => x.category_id).join(), 'hardware,software,services', 'baseline root order cleanly restored');
      verifyRoot.destroy();
    });
  });

  // =========================================================================
  // Module 4: Common usage — Delete categories across all depths
  // =========================================================================
  QUnit.module('Common usage: Delete categories', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('Delete a leaf category (0 children)', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      const leaf = await addViaUi(dialog, { name: 'Disposable Leaf', parentId: 'software' });
      row(dialog, leaf.category_id).querySelector('.cat-name').click();
      assert.strictEqual(dialog.selected, leaf.category_id, 'leaf selected before delete');
      row(dialog, leaf.category_id).querySelector('[data-act="delete"]').click();
      assert.strictEqual(dialog.formText.textContent, 'Delete “Disposable Leaf”?', 'leaf delete confirmation has no child-promotion note');
      const saved = change();
      dialog.okButton.click();
      await saved;

      assert.false(dialog.items.some(x => x.category_id === leaf.category_id), 'deleted leaf removed from state');
      assert.notOk(row(dialog, leaf.category_id), 'deleted leaf removed from DOM');
      assert.strictEqual(dialog.selected, null, 'deleting selected leaf clears selection');
      dialog.destroy();
    });

    QUnit.test('Delete a category 1 level down (1 direct child promoted to root)', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      const p1 = await addViaUi(dialog, { name: 'Parent One Level' });
      const c1 = await addViaUi(dialog, { name: 'Promoted Solo Child', parentId: p1.category_id });
      row(dialog, p1.category_id).querySelector('[data-act="delete"]').click();
      assert.ok(dialog.formText.textContent.includes('1 direct child will become a root category.'), '1-child delete confirmation shows singular promotion note');
      const saved = change();
      dialog.okButton.click();
      await saved;

      assert.false(dialog.items.some(x => x.category_id === p1.category_id), '1-child parent deleted');
      assert.strictEqual(dialog.items.find(x => x.category_id === c1.category_id).parent_id, null, '1 direct child promoted to top level');
      assert.strictEqual(row(dialog, c1.category_id).getAttribute('aria-level'), '1', 'promoted solo child renders at depth 1');
      assert.strictEqual(dialog.siblings(null).at(-1).category_id, c1.category_id, 'promoted solo child goes last in root order');
      await deleteViaUi(dialog, c1.category_id);
      dialog.destroy();
    });

    QUnit.test('Delete a category 1 level down (2 direct children promoted in order)', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      const p2 = await addViaUi(dialog, { name: 'Parent Two Children' });
      const k1 = await addViaUi(dialog, { name: 'First Child', parentId: p2.category_id });
      const k2 = await addViaUi(dialog, { name: 'Second Child', parentId: p2.category_id });
      row(dialog, p2.category_id).querySelector('[data-act="delete"]').click();
      assert.ok(dialog.formText.textContent.includes('2 direct children will become root categories.'), '2-children delete confirmation shows plural promotion note');
      const saved = change();
      dialog.okButton.click();
      await saved;

      assert.false(dialog.items.some(x => x.category_id === p2.category_id), '2-children parent deleted');
      assert.strictEqual(dialog.items.find(x => x.category_id === k1.category_id).parent_id, null, 'first direct child promoted to top level');
      assert.strictEqual(dialog.items.find(x => x.category_id === k2.category_id).parent_id, null, 'second direct child promoted to top level');
      assert.strictEqual(dialog.siblings(null).slice(-2).map(x => x.category_id).join(), `${k1.category_id},${k2.category_id}`, 'both promoted children append last in root preserving their prior order');
      assert.strictEqual(row(dialog, k1.category_id).getAttribute('aria-level'), '1', 'first promoted child renders at depth 1');
      assert.strictEqual(row(dialog, k2.category_id).getAttribute('aria-level'), '1', 'second promoted child renders at depth 1');
      await deleteViaUi(dialog, k1.category_id);
      await deleteViaUi(dialog, k2.category_id);
      dialog.destroy();
    });

    QUnit.test('Delete a category 3 levels down (L0 -> L1 -> L2 -> L3)', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      const l0 = await addViaUi(dialog, { name: 'Chain L0' });
      const l1 = await addViaUi(dialog, { name: 'Chain L1', parentId: l0.category_id });
      const l2 = await addViaUi(dialog, { name: 'Chain L2', parentId: l1.category_id });
      const l3 = await addViaUi(dialog, { name: 'Chain L3', parentId: l2.category_id });
      assert.strictEqual(row(dialog, l3.category_id).getAttribute('aria-level'), '4', '3-levels-down chain renders 4 levels deep before delete');
      assert.strictEqual(dialog.path(l3), 'Chain L0 / Chain L1 / Chain L2 / Chain L3', 'full 4-level path rendered before delete');

      row(dialog, l0.category_id).querySelector('[data-act="delete"]').click();
      assert.ok(dialog.formText.textContent.includes('1 direct child will become a root category.'), '3-levels-down delete notes direct child promotion');
      const saved = change();
      dialog.okButton.click();
      await saved;

      assert.false(dialog.items.some(x => x.category_id === l0.category_id), 'L0 parent deleted');
      assert.strictEqual(dialog.items.find(x => x.category_id === l1.category_id).parent_id, null, 'L1 promoted to top level');
      assert.strictEqual(row(dialog, l1.category_id).getAttribute('aria-level'), '1', 'L1 renders at depth 1');
      assert.strictEqual(dialog.items.find(x => x.category_id === l2.category_id).parent_id, l1.category_id, 'L2 stays attached under L1');
      assert.strictEqual(row(dialog, l2.category_id).getAttribute('aria-level'), '2', 'L2 renders at depth 2');
      assert.strictEqual(dialog.items.find(x => x.category_id === l3.category_id).parent_id, l2.category_id, 'L3 stays attached under L2');
      assert.strictEqual(row(dialog, l3.category_id).getAttribute('aria-level'), '3', 'L3 renders at depth 3');
      assert.strictEqual(dialog.path(dialog.items.find(x => x.category_id === l3.category_id)), 'Chain L1 / Chain L2 / Chain L3', 'deepest leaf path shifts up cleanly after deleting top ancestor');
      dialog.destroy();

      const verify = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await verify.open();
      assert.false(verify.items.some(x => x.category_id === l0.category_id), 'deleted L0 stays gone on reopen');
      assert.strictEqual(verify.path(verify.items.find(x => x.category_id === l3.category_id)), 'Chain L1 / Chain L2 / Chain L3', 'promoted 3-level subtree persists on reopen');
      await deleteViaUi(verify, l3.category_id);
      await deleteViaUi(verify, l2.category_id);
      await deleteViaUi(verify, l1.category_id);
      verify.destroy();
    });
  });

  // =========================================================================
  // Module 5: Backend rejections (Add, Update, Delete)
  // =========================================================================
  QUnit.module('Backend rejections', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('Backend rejects Add (insert) preserving form fields', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      window.fetch = async (input, init = {}) => {
        if (new URL(input, location.href).searchParams.get('action') === 'insert') {
          return new Response(JSON.stringify({ result: false, message: 'Server rejected add.' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return stringifiedSortFetch(input, init);
      };

      const countBefore = dialog.items.length;
      const errEvent = waitEvent('categoryerror');
      dialog.add.click();
      dialog.nameInput.value = 'Blocked Add';
      dialog.iconInput.value = '🚀';
      dialog.classInput.value = 'blocked-add';
      dialog.okButton.click();
      const ev = await errEvent;
      await tick();

      assert.strictEqual(ev.detail.action, 'insert', 'backend add rejection dispatches categoryerror with action=insert');
      assert.strictEqual(ev.detail.message, 'Server rejected add.', 'backend add rejection includes server message');
      assert.ok(dialog.msg.open && dialog.formError.textContent === 'Server rejected add.', 'backend add rejection displays inline error');
      assert.strictEqual(dialog.nameInput.value, 'Blocked Add', 'backend add rejection preserves entered name');
      assert.strictEqual(dialog.iconInput.value, '🚀', 'backend add rejection preserves entered icon');
      assert.strictEqual(dialog.classInput.value, 'blocked-add', 'backend add rejection preserves entered CSS class');
      assert.strictEqual(dialog.items.length, countBefore, 'backend add rejection does not add item to tree');
      dialog.cancelButton.click();
      dialog.destroy();
    });

    QUnit.test('Backend rejects Update (Edit dialog & Active checkbox)', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      window.fetch = async (input, init = {}) => {
        if (new URL(input, location.href).searchParams.get('action') === 'update') {
          return new Response(JSON.stringify({ result: false, message: 'Server rejected update.' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return stringifiedSortFetch(input, init);
      };

      let errEvent = waitEvent('categoryerror');
      row(dialog, 'laptops').querySelector('[data-act="edit"]').click();
      dialog.nameInput.value = 'Rejected Rename';
      dialog.iconInput.value = '⚠️';
      dialog.okButton.click();
      let ev = await errEvent;
      await tick();

      assert.strictEqual(ev.detail.action, 'update', 'backend edit rejection dispatches categoryerror');
      assert.ok(dialog.msg.open && dialog.formError.textContent === 'Server rejected update.', 'backend edit rejection displays inline error');
      assert.strictEqual(dialog.nameInput.value, 'Rejected Rename', 'backend edit rejection preserves edited name');
      assert.strictEqual(dialog.iconInput.value, '⚠️', 'backend edit rejection preserves edited icon');
      assert.strictEqual(dialog.items.find(x => x.category_id === 'laptops').category, 'Laptops', 'backend edit rejection keeps original name in tree');
      dialog.cancelButton.click();

      errEvent = waitEvent('categoryerror');
      row(dialog, 'services').querySelector('.cat-check').click();
      ev = await errEvent;
      await tick();

      assert.strictEqual(ev.detail.action, 'update', 'backend active-toggle rejection dispatches categoryerror');
      assert.strictEqual(dialog.formTitle.textContent, 'Not allowed', 'backend active-toggle rejection shows Not allowed modal');
      assert.strictEqual(dialog.formText.textContent, 'Server rejected update.', 'backend active-toggle rejection shows server reason');
      assert.strictEqual(dialog.items.find(x => x.category_id === 'services').active, 'No', 'backend active-toggle rejection keeps state unchanged');
      assert.false(row(dialog, 'services').querySelector('.cat-check').checked, 'backend active-toggle rejection keeps checkbox unchecked');
      dialog.okButton.click();
      dialog.destroy();
    });

    QUnit.test('Backend rejects Delete (real root-duplicate conflict & generic refusal)', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      // Real mock rule: promoting child "Services" duplicates existing root "Services"
      const dupChild = await addViaUi(dialog, { name: 'Services', parentId: 'hardware' });
      let errEvent = waitEvent('categoryerror');
      row(dialog, 'hardware').querySelector('[data-act="delete"]').click();
      dialog.okButton.click();
      let ev = await errEvent;
      await tick();

      assert.strictEqual(ev.detail.action, 'delete', 'real backend delete conflict dispatches categoryerror');
      assert.ok(ev.detail.message.includes('duplicate an existing root category'), 'real backend delete conflict includes duplicate-root reason');
      assert.strictEqual(dialog.formTitle.textContent, 'Not allowed', 'real backend delete conflict shows Not allowed modal');
      assert.ok(dialog.items.some(x => x.category_id === 'hardware'), 'rejected delete leaves parent intact');
      assert.strictEqual(dialog.items.find(x => x.category_id === dupChild.category_id).parent_id, 'hardware', 'rejected delete performs no partial child promotion');
      dialog.okButton.click();
      await deleteViaUi(dialog, dupChild.category_id);

      // Generic server refusal on delete
      window.fetch = async (input, init = {}) => {
        if (new URL(input, location.href).searchParams.get('action') === 'delete') {
          return new Response(JSON.stringify({ result: false, message: 'Category is currently in use.' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return stringifiedSortFetch(input, init);
      };
      errEvent = waitEvent('categoryerror');
      row(dialog, 'laptops').querySelector('[data-act="delete"]').click();
      dialog.okButton.click();
      ev = await errEvent;
      await tick();

      assert.strictEqual(ev.detail.action, 'delete', 'generic backend delete rejection dispatches categoryerror');
      assert.strictEqual(ev.detail.message, 'Category is currently in use.', 'generic backend delete rejection forwards server message');
      assert.strictEqual(dialog.formTitle.textContent, 'Not allowed', 'generic backend delete rejection shows Not allowed dialog');
      assert.ok(dialog.items.some(x => x.category_id === 'laptops') && Boolean(row(dialog, 'laptops')), 'generic backend delete rejection keeps category intact');
      dialog.okButton.click();
      dialog.destroy();
    });
  });

  // =========================================================================
  // Module 6: Status bar metadata & formatting
  // =========================================================================
  QUnit.module('Status bar metadata', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('Displays and switches metadata for root categories, intermediate parents & leaves (R/W & R/O)', async assert => {
      for (const mode of ['R/W', 'R/O']) {
        const dialog = new CategoryDialog({ api: './api/category', mode });
        await dialog.open();

        row(dialog, 'hardware').querySelector('.cat-name').click();
        assert.ok(dialog.details.textContent.includes('Hardware · Active'), `[${mode}] root selection updates details line`);
        assert.ok(!dialog.metadata.hidden && dialog.metadata.textContent.includes('Registered:') && dialog.metadata.textContent.includes('Used by: 12'), `[${mode}] root selection displays root metadata (Used by: 12)`);

        row(dialog, 'computers').querySelector('.cat-name').click();
        assert.ok(dialog.details.textContent.includes('Hardware / Computers · Active'), `[${mode}] intermediate parent selection updates details line`);
        assert.ok(!dialog.metadata.hidden && dialog.metadata.textContent.includes('Registered:') && dialog.metadata.textContent.includes('Used by: 0'), `[${mode}] intermediate parent displays metadata (Used by: 0)`);

        row(dialog, 'laptops').querySelector('.cat-name').click();
        assert.ok(dialog.details.textContent.includes('Hardware / Computers / Laptops · Active'), `[${mode}] leaf selection updates details line`);
        assert.ok(!dialog.metadata.hidden && dialog.metadata.textContent.includes('Registered:') && dialog.metadata.textContent.includes('Used by: 0'), `[${mode}] leaf selection displays leaf metadata`);

        row(dialog, 'hardware').querySelector('.cat-name').click();
        assert.ok(dialog.metadata.textContent.includes('Used by: 12'), `[${mode}] switching back from leaf to root restores Used by: 12`);

        dialog.destroy();
      }
    });

    QUnit.test('Formats text, precision numbers, bool, select, date, datetime & hides when empty', async assert => {
      window.fetch = async (...args) => {
        const response = await stringifiedSortFetch(...args);
        if (new URL(args[0], location.href).searchParams.get('action') !== 'list') return response;
        const reply = await response.json();
        reply.meta.fields = [
          { key: 'custom_note', type: 'text', label: 'Note' },
          { key: 'exact_number', type: 'number', label: 'Exact' },
          { key: 'sci_small', type: 'number', label: 'Small' },
          { key: 'sci_big', type: 'number', label: 'Big' },
          { key: 'bad_num', type: 'number', label: 'BadNum' },
          { key: 'huge_exp', type: 'number', label: 'HugeExp' },
          { key: 'flag_no', type: 'bool', label: 'FlagNo' },
          { key: 'flag_yes', type: 'bool', label: 'FlagYes' },
          { key: 'flag_bool', type: 'bool', label: 'FlagBool' },
          { key: 'tier', type: 'select', label: 'Tier', options: [{ value: 'pro', label: 'Pro Plan' }] },
          { key: 'tier_unknown', type: 'select', label: 'TierRaw', options: [] },
          { key: 'updated_at', type: 'datetime', label: 'Updated' },
          { key: 'bad_date', type: 'date', label: 'BadDate' },
          { key: 'editable_bool', type: 'bool', label: 'IgnoredRowCtrl', editable: true },
          { key: 'missing', type: 'text', label: 'Missing' },
          { key: 'invalid-key', type: 'text', label: 'Invalid' }
        ];
        Object.assign(reply.category[0], {
          custom_note: '<b>plain text</b>',
          exact_number: '9007199254740993.50',
          sci_small: '1.5e-3',
          sci_big: '-2.5e4',
          bad_num: 'not-a-number',
          huge_exp: '1e2000',
          flag_no: 'No',
          flag_yes: 'Yes',
          flag_bool: false,
          tier: 'pro',
          tier_unknown: 'legacy',
          updated_at: '2026-03-15T14:30:00Z',
          bad_date: 'not-a-date',
          editable_bool: true,
          'invalid-key': 'ignored'
        });
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };

      const extra = new CategoryDialog({ api: './api/category', mode: 'R/O' });
      await extra.open();
      row(extra, 'hardware').querySelector('.cat-name').click();
      const meta = extra.metadata.textContent;
      assert.ok(meta.includes('Note: <b>plain text</b>') && !extra.metadata.querySelector('b'), 'arbitrary metadata is rendered as plain text');
      assert.ok(meta.includes('Exact: 9,007,199,254,740,993.50'), 'metadata numbers preserve arbitrary precision');
      assert.ok(meta.includes('Small: 0.0015') && meta.includes('Big: -25,000'), 'scientific notation formatted accurately');
      assert.ok(meta.includes('BadNum: not-a-number') && meta.includes('HugeExp: 1e2000'), 'non-numeric & extreme exponents fall back safely');
      assert.ok(meta.includes('FlagNo: No') && meta.includes('FlagYes: Yes') && meta.includes('FlagBool: No'), 'bool metadata formats Yes/No strings & booleans');
      assert.ok(meta.includes('Tier: Pro Plan') && meta.includes('TierRaw: legacy'), 'select metadata resolves label and falls back to raw value');
      assert.ok(meta.includes('Updated:') && meta.includes('BadDate: not-a-date'), 'datetime and invalid date fallback formatted');
      assert.false(meta.includes('IgnoredRowCtrl') || meta.includes('Missing') || meta.includes('Invalid'), 'editable bool/select, missing values, and invalid fields omitted');
      extra.destroy();

      window.fetch = async (...args) => {
        const response = await stringifiedSortFetch(...args);
        if (new URL(args[0], location.href).searchParams.get('action') !== 'list') return response;
        const reply = await response.json();
        delete reply.meta;
        reply.category = [];
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
      const plain = new CategoryDialog({ api: './api/category', mode: 'R/O' });
      await plain.open();
      assert.true(plain.metadata.hidden, 'metadata line hides when no fields are declared');
      assert.strictEqual(plain.list.querySelector('.cat-empty')?.textContent, 'No categories yet.', 'empty tree displays empty message');
      assert.true(plain.expandAllBtn.hidden && plain.collapseAllBtn.hidden, 'expand/collapse-all hidden when no parents exist');
      plain.destroy();
    });
  });

  // =========================================================================
  // Module 7: Core tree, sorting, validation & mock API contract
  // =========================================================================
  QUnit.module('Core tree, sorting, validation & API contract', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('Tree load, normalization, tie-breaking, active Yes/No, dblclick & mock API contract', async assert => {
      const sentPayloads = [];
      window.fetch = async (input, init = {}) => {
        if (init.body) {
          try { sentPayloads.push(JSON.parse(init.body)); } catch {}
        }
        return stringifiedSortFetch(input, init);
      };

      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      assert.strictEqual(dialog.items.length, 7, 'loads 7 initial categories');
      assert.true(dialog.canWrite, 'writable dialog has canWrite=true');
      assert.true(dialog.items.every(item => Number.isInteger(item.sort_order)), 'string positions are normalized to integers on load');
      assert.ok(dialog.dlg.querySelector('.cat-add [data-act="add-root"]'), 'writable mode mounts add root bar');
      assert.ok(dialog.msg.querySelector('.cat-form-fields'), 'writable mode mounts edit form fields');

      const sample = [
        { category_id: 'z', category: 'Item 10', sort_order: '2' },
        { category_id: 'm', category: 'Item 2', sort_order: 2 },
        { category_id: 'b', category: 'café 2', sort_order: 2 },
        { category_id: 'a', category: 'CAFE 2', sort_order: '2' },
        { category_id: 'first', category: 'Z', sort_order: '1' }
      ];
      assert.strictEqual(
        sample.sort((a, b) => dialog.compare(a, b)).map(x => x.category_id).join(),
        'first,a,b,m,z',
        'position, natural name, and exact ID break ties'
      );

      const baseItem = dialog.items[0];
      assert.false(dialog.validTree([{ ...baseItem, sort_order: '1.5' }]), 'invalid fractional sort_order rejected');
      assert.false(dialog.validTree([{ ...baseItem, sort_order: 65536 }]), 'out-of-range sort_order rejected');
      assert.false(dialog.validTree([{ ...baseItem, active: true }]), 'boolean active rejected by validTree');
      assert.false(dialog.validTree([baseItem, { ...baseItem }]), 'duplicate category_id rejected');
      assert.false(dialog.validTree([{ ...baseItem, parent_id: 'missing-parent' }]), 'dangling parent_id rejected');
      assert.false(
        dialog.validTree([
          { ...baseItem, category_id: 'x', parent_id: 'y' },
          { ...baseItem, category_id: 'y', parent_id: 'x' }
        ]),
        'cyclic tree rejected by validTree'
      );
      assert.notOk(dialog.list.querySelector('[draggable="true"]') || dialog.rootDrop, 'dragging controls removed');

      assert.ok(row(dialog, 'computers').querySelector('[data-act="add"]'), 'child can add another level');
      assert.strictEqual(dialog.path(dialog.items.find(x => x.category_id === 'laptops')), 'Hardware / Computers / Laptops', 'loads nested categories');
      assert.strictEqual(row(dialog, 'services').dataset.active, 'No', 'inactive category is displayed');

      sentPayloads.length = 0;
      const servicesCheck = row(dialog, 'services').querySelector('.cat-check');
      servicesCheck.focus();
      let saved = change();
      servicesCheck.click();
      await saved;
      assert.strictEqual(sentPayloads.at(-1)?.active, 'Yes', 'active checkbox sends "Yes" string');
      assert.strictEqual(dialog.items.find(x => x.category_id === 'services').active, 'Yes', 'active checkbox saves');
      assert.strictEqual(document.activeElement, row(dialog, 'services').querySelector('.cat-check'), 'active checkbox keeps focus across render');

      row(dialog, 'hardware').querySelector('[data-act="toggle"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      assert.false(dialog.msg.open, 'dblclick on row button does not open edit dialog');
      row(dialog, 'laptops').querySelector('.cat-name').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      assert.ok(dialog.msg.open && dialog.formTitle.textContent === 'Edit category', 'dblclick on row name opens edit dialog');
      dialog.cancelButton.click();

      // Move nested leaf to root and back under child
      row(dialog, 'laptops').querySelector('[data-act="edit"]').click();
      dialog.parentInput.value = '';
      saved = change();
      dialog.okButton.click();
      await saved;
      assert.strictEqual(dialog.items.find(x => x.category_id === 'laptops').parent_id, null, 'a nested leaf can move to root');

      row(dialog, 'laptops').querySelector('[data-act="edit"]').click();
      dialog.parentInput.value = 'computers';
      saved = change();
      dialog.okButton.click();
      await saved;
      assert.strictEqual(dialog.items.find(x => x.category_id === 'laptops').parent_id, 'computers', 'a leaf can move under a child');

      // Mock API contract checks
      const current = dialog.items.find(x => x.category_id === 'computers');
      const payload = { category_id: current.category_id, category: current.category, parent_id: null, active: 'No', icon: '⭐', class: 'test-icon' };
      assert.false((await api('update', { ...payload, active: false })).result, 'mock rejects boolean active');
      assert.true((await api('update', payload)).result, 'mock accepts fields');
      const data = await api('list', { mode: 'R/W' });
      const persisted = data.category.find(x => x.category_id === 'computers');
      assert.deepEqual({ icon: persisted.icon, class: persisted.class, active: persisted.active }, { icon: '⭐', class: 'test-icon', active: 'No' }, 'mock retains fields');
      assert.false((await api('update', { ...payload, parent_id: 'laptops' })).result, 'server rejects cycles');
      const hardware = data.category.find(x => x.category_id === 'hardware');
      assert.true((await api('update', { ...hardware, parent_id: 'software' })).result, 'server allows moving a parent with children');
      const access = data.category.find(x => x.category_id === 'accessories');
      assert.false((await api('update', { ...access, parent_id: 'software' })).result, 'server rejects duplicate sibling');
      assert.false((await api('update', payload, 'restricted')).result, 'server enforces write permission');
      assert.strictEqual((await fetch('./unhandled')).status, 404, 'mock intercepts unrelated fetch');

      await dialog.reload();
      assert.strictEqual(dialog.items.find(x => x.category_id === 'computers').icon, '⭐', 'reload refreshes from server');
      dialog.destroy();
    });
  });

  // =========================================================================
  // Module 8: Read-only mode, ARIA tree, keyboard navigation & focus
  // =========================================================================
  QUnit.module('Read-only mode, ARIA tree & keyboard navigation', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('Read-only omits add/edit, prevents stacked dialogs, supports keyboard navigation & restores focus', async assert => {
      const opener = document.createElement('button');
      opener.textContent = 'Focus return target';
      fixture().append(opener);
      opener.focus();

      const viewer = new CategoryDialog({ api: './api/category', mode: 'R/O' });
      await viewer.open();

      assert.false(viewer.canWrite, 'read-only sets canWrite=false');
      assert.true(row(viewer, 'computers').querySelector('.cat-check').disabled, 'read-only disables active checkbox');
      assert.strictEqual(row(viewer, 'computers').querySelector('.test-icon').textContent, '⭐', 'icon and class render after reopen');
      assert.notOk(viewer.dlg.querySelector('.cat-add') || viewer.dlg.querySelector('[data-act="add-root"]'), 'read-only omits add bar');
      assert.strictEqual(viewer.formFields, null, 'read-only omits edit form DOM');
      assert.notOk(viewer.msg.querySelector('.cat-form-fields'), 'read-only message dialog contains no edit fields');
      assert.notOk(viewer.list.querySelector('.cat-actions, [data-act="add"], [data-act="edit"], [data-act="delete"]'), 'read-only omits row add/edit/delete controls');

      const stacked = new CategoryDialog({ api: './api/category', mode: 'R/O' });
      await stacked.open();
      assert.strictEqual(document.querySelectorAll('dialog.cat[open]').length, 1, 'prevents stacked duplicate programmatic dialog');
      assert.false(stacked.dlg.open, 'second programmatic dialog does not open');
      stacked.destroy();

      const trigger = document.createElement('button');
      trigger.dataset.category = './api/category';
      trigger.dataset.mode = 'R/O';
      fixture().append(trigger);
      trigger.click();
      assert.strictEqual(document.querySelectorAll('dialog.cat[open]').length, 1, 'prevents stacked duplicate data-category dialog');

      const rows = [...viewer.list.querySelectorAll('.cat-row[data-id]')];
      assert.strictEqual(rows[0].getAttribute('role'), 'treeitem', 'rows use ARIA role="treeitem"');
      assert.strictEqual(rows[0].tabIndex, 0, 'first treeitem is keyboard tabbable in R/O');
      rows[0].focus();
      rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      assert.strictEqual(viewer.selected, rows[1].dataset.id, 'ArrowDown selects next row');
      rows[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      assert.strictEqual(viewer.selected, rows[0].dataset.id, 'ArrowUp selects previous row');
      rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      assert.strictEqual(viewer.selected, rows.at(-1).dataset.id, 'End selects last row');
      rows.at(-1).dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
      assert.strictEqual(viewer.selected, rows[0].dataset.id, 'Home selects first row');

      const laptopsRow = row(viewer, 'laptops');
      laptopsRow.focus();
      laptopsRow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      assert.strictEqual(viewer.selected, 'laptops', 'Enter selects leaf row in R/O');
      assert.ok(viewer.details.textContent.includes('Computers / Laptops'), 'focused leaf shows path in details bar');
      assert.ok(!viewer.metadata.hidden && viewer.metadata.textContent.includes('Registered:') && viewer.metadata.textContent.includes('Used by: 0'), 'focused leaf shows metadata in status bar');

      laptopsRow.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      assert.strictEqual(viewer.selected, 'computers', 'ArrowLeft from leaf moves to parent');
      row(viewer, 'computers').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      assert.notOk(row(viewer, 'laptops'), 'ArrowLeft on expanded parent collapses it');
      row(viewer, 'computers').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      assert.ok(row(viewer, 'laptops'), 'ArrowRight on collapsed parent expands it');
      row(viewer, 'computers').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      assert.strictEqual(viewer.selected, 'laptops', 'ArrowRight on expanded parent moves to first child');

      const toggleBtn = row(viewer, 'computers').querySelector('[data-act="toggle"]');
      toggleBtn.focus();
      toggleBtn.click();
      assert.strictEqual(document.activeElement, row(viewer, 'computers').querySelector('[data-act="toggle"]'), 'focus stays on toggle button after render');
      viewer.expandAllBtn.click();
      assert.ok(row(viewer, 'laptops'), 'Expand all reveals children');
      viewer.collapseAllBtn.click();
      assert.notOk(row(viewer, 'laptops'), 'Collapse all hides children');

      viewer.destroy();
      assert.strictEqual(document.activeElement, opener, 'destroy restores focus to opener element');

      const denied = new CategoryDialog({ api: './api/restricted', mode: 'R/W' });
      await denied.open();
      assert.false(denied.canWrite, 'restricted endpoint enforces read-only');
      assert.notOk(denied.dlg.querySelector('.cat-add'), 'server-enforced read-only omits add bar');
      assert.strictEqual(denied.formFields, null, 'server-enforced read-only omits edit form DOM');
      denied.destroy();
    });
  });

  // =========================================================================
  // Module 9: Validation, error recovery & timeouts
  // =========================================================================
  QUnit.module('Validation, error recovery & timeouts', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('Inline validation, Unicode code-point lengths, applyPositions & delete cancel', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      dialog.add.click();
      dialog.nameInput.value = '   ';
      dialog.okButton.click();
      await tick();
      assert.ok(dialog.msg.open && !dialog.formError.hidden && dialog.nameInput.getAttribute('aria-invalid') === 'true', 'empty/whitespace name shows inline error');
      dialog.nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      assert.ok(dialog.formError.hidden && !dialog.nameInput.hasAttribute('aria-invalid'), 'typing clears inline form error');

      dialog.nameInput.value = 'a'.repeat(33);
      dialog.okButton.click();
      await tick();
      assert.ok(dialog.formError.textContent.includes('32'), '>32 code-point name rejected inline');

      dialog.nameInput.value = 'Valid Name';
      dialog.iconInput.value = '⭐'.repeat(65);
      dialog.okButton.click();
      await tick();
      assert.ok(dialog.formError.textContent.includes('64') && dialog.iconInput.getAttribute('aria-invalid') === 'true', '>64 code-point icon rejected inline');

      dialog.iconInput.value = '';
      dialog.classInput.value = 'a'.repeat(129);
      dialog.okButton.click();
      await tick();
      assert.ok(dialog.formError.textContent.includes('128') && dialog.classInput.getAttribute('aria-invalid') === 'true', '>128 char CSS class rejected inline');

      dialog.classInput.value = '123-bad-class';
      dialog.okButton.click();
      await tick();
      assert.strictEqual(dialog.classInput.getAttribute('aria-invalid'), 'true', 'invalid CSS class sets aria-invalid');
      assert.strictEqual(dialog.nameInput.value, 'Valid Name', 'invalid CSS class preserves other inputs');

      dialog.classInput.value = '';
      dialog.nameInput.value = 'SÉRVIÇES';
      dialog.parentInput.value = '';
      dialog.okButton.click();
      await tick();
      assert.ok(dialog.formError.textContent.includes('already exists'), 'duplicate root name rejected inline');

      dialog.nameInput.value = '📁'.repeat(20);
      const saved = change();
      dialog.okButton.click();
      await saved;
      const emojiCat = dialog.items.find(x => x.category === '📁'.repeat(20));
      assert.ok(emojiCat, '20 emoji code points accepted despite >32 UTF-16 code units');

      const rootCount = dialog.siblings(null).length;
      assert.throws(
        () => dialog.applyPositions(Array.from({ length: rootCount }, (_, i) => ({ category_id: `unknown-${i}`, sort_order: i + 1 })), null),
        /invalid sibling positions/,
        'applyPositions rejects unknown IDs in same-length positions array'
      );

      row(dialog, emojiCat.category_id).querySelector('[data-act="delete"]').click();
      dialog.cancelButton.click();
      await tick();
      assert.ok(dialog.items.some(x => x.category_id === emojiCat.category_id), 'cancelling delete keeps category');
      await deleteViaUi(dialog, emojiCat.category_id);
      dialog.destroy();
    });

    QUnit.test('HTTP 500, reload failure, permission downgrade, native close, malformed list, incomplete positions & timeout', async assert => {
      const dialog = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await dialog.open();

      const boomErr = waitEvent('categoryerror');
      dialog.add.click();
      dialog.nameInput.value = 'boom';
      dialog.okButton.click();
      const boomDetail = (await boomErr).detail;
      await tick();
      assert.ok(boomDetail.action === 'insert' && boomDetail.message.includes('HTTP 500'), 'HTTP 500 dispatches categoryerror');
      assert.strictEqual(dialog.formTitle.textContent, 'Connection error', 'HTTP 500 shows Connection error dialog');
      dialog.okButton.click();

      window.fetch = async () => new Response('down', { status: 503 });
      const reloadPromise = dialog.reload();
      await tick(20);
      assert.strictEqual(dialog.formTitle.textContent, 'Connection error', 'reload failure shows Connection error');
      dialog.okButton.click();
      await reloadPromise;
      assert.true(dialog.active, 'reload failure keeps dialog open');

      dialog.collapsed.add('deleted-parent-id');
      window.fetch = async (input, init = {}) => {
        const res = await stringifiedSortFetch(input, init);
        const reply = await res.json();
        reply.permission = 'R/O';
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
      await dialog.reload();
      assert.false(dialog.collapsed.has('deleted-parent-id'), 'reload prunes stale collapsed IDs');
      assert.ok(!dialog.canWrite && !dialog.dlg.querySelector('.cat-add') && dialog.formFields === null, 'permission downgrade on reload removes add/edit DOM');

      const closed = new Promise(r => dialog.dlg.addEventListener('close', r, { once: true }));
      dialog.dlg.close();
      await closed;
      assert.true(dialog.destroyed, 'native dialog close event triggers destroy');

      window.fetch = async () => new Response(JSON.stringify({ category: null }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      const malformed = new CategoryDialog({ api: './api/category', mode: 'R/O' });
      const malformedOpen = malformed.open();
      await tick(20);
      assert.ok(malformed.msg.open && malformed.formText.textContent.includes('unexpected reply'), 'malformed list reply reports unexpected reply');
      malformed.okButton.click();
      await malformedOpen;
      assert.true(malformed.destroyed, 'malformed list reply destroys dialog');

      window.fetch = async () => new Response('down', { status: 500 });
      const broken = new CategoryDialog({ api: './api/category', mode: 'R/O' });
      const openPromise = broken.open();
      await tick(20);
      assert.strictEqual(broken.formTitle.textContent, 'Connection error', 'initial load error shows dialog');
      broken.okButton.click();
      await openPromise;
      assert.true(broken.destroyed, 'initial load failure destroys dialog');

      window.fetch = async (input, init = {}) => {
        const action = new URL(input, location.href).searchParams.get('action');
        const res = await stringifiedSortFetch(input, init);
        if (action !== 'insert') return res;
        const reply = await res.json();
        reply.positions = [];
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
      const badPos = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await badPos.open();
      badPos.add.click();
      badPos.nameInput.value = 'Incomplete Pos';
      const doneWrite = change();
      badPos.okButton.click();
      await tick(320);
      assert.strictEqual(badPos.formTitle.textContent, 'Unexpected reply', 'incomplete positions shows Unexpected reply warning');
      badPos.okButton.click();
      await doneWrite;
      assert.true(badPos.destroyed, 'incomplete positions destroys dialog');

      window.fetch = stringifiedSortFetch;
      const afterBadPos = (await api('list', { mode: 'R/W' })).category;
      const leftover = afterBadPos.find(x => x.category === 'Incomplete Pos');
      if (leftover) await api('delete', { category_id: leftover.category_id });

      window.fetch = (input, init = {}) => {
        const action = new URL(input, location.href).searchParams.get('action');
        if (action === 'update') {
          return new Promise((_, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          });
        }
        return stringifiedSortFetch(input, init);
      };
      const timeoutDlg = new CategoryDialog({ api: './api/category', mode: 'R/W', writeTimeoutMs: 40 });
      await timeoutDlg.open();
      const timeoutErr = waitEvent('categoryerror');
      row(timeoutDlg, 'services').querySelector('.cat-check').click();
      const tDetail = (await timeoutErr).detail;
      await tick();
      assert.ok(tDetail.message.includes('request timed out'), 'write timeout triggers categoryerror with timeout message');
      timeoutDlg.okButton.click();
      timeoutDlg.destroy();
    });
  });

  // =========================================================================
  // Module 10: Reordering, search filtering & list order independence
  // =========================================================================
  QUnit.module('Reordering, search filtering & list order', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('Sibling reorder, search disable, stale reorder, delete promotion & shuffled list', async assert => {
      const custom = new CategoryDialog({ api: './api/category', mode: 'R/W', sort: 'custom' });
      await custom.open();
      const softwareItems = () => custom.siblings('software').map(x => x.category_id);
      const before = softwareItems();
      assert.strictEqual(before.length, 2, 'software has 2 siblings');
      assert.ok(row(custom, before[1]).querySelector('[data-act="up"]'), 'custom mode offers sibling ordering');

      let saved = change();
      row(custom, before[1]).querySelector('[data-act="up"]').click();
      await saved;
      assert.strictEqual(softwareItems().join(), before.slice().reverse().join(), 'reorder up changes sibling order');
      assert.strictEqual(custom.items.find(x => x.category_id === 'accessories').parent_id, 'hardware', 'reorder does not alter descendants');

      saved = change();
      row(custom, before[1]).querySelector('[data-act="down"]').click();
      await saved;
      assert.strictEqual(softwareItems().join(), before.join(), 'reorder down restores sibling order');

      custom.search.value = 'software';
      custom.search.dispatchEvent(new Event('input', { bubbles: true }));
      assert.true([...custom.list.querySelectorAll('[data-act="up"], [data-act="down"]')].every(button => button.disabled), 'filtered sibling order cannot be changed');
      custom.search.value = 'zzzz-no-match';
      custom.search.dispatchEvent(new Event('input', { bubbles: true }));
      assert.strictEqual(custom.list.querySelector('.cat-empty')?.textContent, 'No matching categories.', 'zero search matches displays empty search message');
      custom.search.value = '';
      custom.search.dispatchEvent(new Event('input', { bubbles: true }));

      const original = custom.siblings('software').map(x => ({ category_id: x.category_id, sort_order: x.sort_order }));
      assert.false(
        (await api('reorder', { parent_id: 'software', expected: original.map(x => ({ ...x, sort_order: x.sort_order + 1 })), order: original.map(x => x.category_id) })).result,
        'stale reorder is refused'
      );

      const created = await addViaUi(custom, { name: 'AAA new', parentId: 'software' });
      assert.strictEqual(softwareItems().at(-1), created.category_id, 'new category goes last in custom order');

      row(custom, created.category_id).querySelector('[data-act="edit"]').click();
      custom.parentInput.value = 'hardware';
      saved = change();
      custom.okButton.click();
      await saved;
      assert.strictEqual(custom.siblings('hardware').at(-1).category_id, created.category_id, 'moved category goes last in destination');
      custom.destroy();

      const alpha = new CategoryDialog({ api: './api/category', mode: 'R/W' });
      await alpha.open();
      assert.strictEqual(alpha.siblings('hardware').at(-1).category_id, created.category_id, 'default order uses the saved positions');
      assert.ok(alpha.list.querySelector('[data-act="up"], [data-act="down"]'), 'default order allows sibling reordering');
      alpha.destroy();

      const locked = new CategoryDialog({ api: './api/category', mode: 'R/W', sort: 'custom', reorder: false });
      await locked.open();
      assert.notOk(locked.list.querySelector('[data-act="up"], [data-act="down"]'), 'reorder: false hides reorder controls');
      assert.strictEqual(locked.siblings('hardware').at(-1).category_id, created.category_id, 'reorder: false preserves saved order');
      locked.destroy();

      const readonly = new CategoryDialog({ api: './api/category', mode: 'R/O', sort: 'custom' });
      await readonly.open();
      assert.notOk(readonly.list.querySelector('[data-act="up"], [data-act="down"]'), 'read-only custom order cannot be modified');
      readonly.destroy();

      const promoted = new CategoryDialog({ api: './api/category', mode: 'R/W', sort: 'custom' });
      await promoted.open();
      await deleteViaUi(promoted, 'hardware');
      const rootsAfterDelete = promoted.siblings(null).map(item => item.category_id);
      assert.strictEqual(rootsAfterDelete.slice(-2).join(), `accessories,${created.category_id}`, 'promoted children go last in root in their prior order');
      promoted.destroy();

      window.fetch = async (...args) => {
        const response = await stringifiedSortFetch(...args);
        if (new URL(args[0], location.href).searchParams.get('action') !== 'list') return response;
        const reply = await response.json();
        reply.category.reverse();
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
      const shuffled = new CategoryDialog({ api: './api/category', mode: 'R/O', sort: 'custom' });
      await shuffled.open();
      assert.strictEqual(shuffled.siblings(null).map(item => item.category_id).join(), rootsAfterDelete.join(), 'list response order does not affect display');
      shuffled.destroy();
    });
  });

  // =========================================================================
  // Module 11: Dialog drag/resize, Escape close, abort-on-close & trigger
  // =========================================================================
  QUnit.module('Dialog lifecycle & declarative triggers', hooks => {
    hooks.afterEach(cleanupAfterTest);

    QUnit.test('data-category trigger, scroll lock, drag/resize, Escape close & abort-on-close', async assert => {
      const trigger = document.createElement('button');
      trigger.dataset.category = './api/category';
      trigger.dataset.mode = 'R/O';
      trigger.dataset.reorder = 'off';
      fixture().append(trigger);
      trigger.click();
      await tick(350);

      const openDlg = document.querySelector('dialog.cat[open]');
      assert.ok(openDlg && !openDlg.querySelector('.cat-add'), 'data-category opens read-only dialog without add bar');
      assert.true(document.documentElement.classList.contains('cat-lock'), 'opening dialog locks host page scrolling');

      window.dispatchEvent(new Event('resize'));
      assert.false(openDlg.classList.contains('cat-placed'), 'window resize preserves centering on undragged dialog');

      const head = openDlg.querySelector('.cat-head');
      head.setPointerCapture = () => {};
      head.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 100, bubbles: true }));
      head.dispatchEvent(new PointerEvent('pointermove', { button: 0, pointerId: 1, clientX: 240, clientY: 130, bubbles: true }));
      head.dispatchEvent(new PointerEvent('pointerup', { button: 0, pointerId: 1, clientX: 240, clientY: 130, bubbles: true }));
      assert.true(openDlg.classList.contains('cat-placed'), 'dragging dialog header transitions to placed coordinates');
      window.dispatchEvent(new Event('resize'));
      assert.ok(openDlg.style.left && openDlg.style.top, 'window resize clamps placed dialog coordinates');

      openDlg.dispatchEvent(new Event('cancel', { cancelable: true }));
      assert.notOk(document.querySelector('dialog.cat[open]'), 'Escape closes dialog');
      assert.false(document.documentElement.classList.contains('cat-lock'), 'Escape unlocks host page scroll');

      let aborted = false;
      window.fetch = (input, init = {}) => new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
      const earlyClose = new CategoryDialog({ api: './api/category', mode: 'R/O' });
      const pending = earlyClose.open();
      earlyClose.destroy();
      await pending;
      assert.true(aborted && earlyClose.destroyed, 'destroying during load aborts in-flight list fetch');
    });
  });
})();
