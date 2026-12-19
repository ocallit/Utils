(async () => {
  'use strict';
  const result = document.getElementById('results'), host = document.getElementById('tree');
  let count = 0;
  function assert(value, message) { if (!value) throw new Error(message); count++; }
  function entry(id) { return tree.nodes.get(id); }
  let expand, collapse; const events = [];
  host.addEventListener('categoryexpand', e => { expand = e; events.push(['expand', e.detail.categoryId]); });
  host.addEventListener('categorycollapse', e => { collapse = e; events.push(['collapse', e.detail.categoryId]); });
  const tree = new CategoryTree({ container: host, api: './api/category-tree', sort: 'custom', title: 'Product categories' });
  try {
    await tree.load();
    assert(tree.nodes.size === 6, 'complete hierarchy loaded');
    assert(!expand && !collapse, 'loading does not emit toggle events');
    assert(host.querySelector('.ct-tree > ul > li') && entry('hardware').li.querySelector('ul > li'), 'hierarchy uses nested lists');
    assert(entry('computers').body.hidden && entry('laptops').body.hidden, 'initially collapsed');
    assert(tree.toolbar.querySelector('.ct-title').textContent === 'Product categories', 'custom title shown');
    assert([...tree.level.options].map(option => option.value).join(',') === ',1,2,3', 'level choices reach deepest leaf');
    assert(entry('hardware').li.getAttribute('data-categoryid') === 'hardware' && !entry('hardware').li.hasAttribute('data-category-id'), 'exact category ID attribute exists');
    assert(entry('hardware').li.querySelector('.ct-icon').textContent === '🖥️' && entry('hardware').li.querySelector('.ct-icon').classList.contains('hardware-icon'), 'record icon and CSS class applied to icon');
    const extra = document.createElement('button'); extra.textContent = 'Host action'; tree.actions.append(extra);
    assert(tree.toolbar.contains(extra), 'host can add an optional action');
    assert(host.querySelector('.ct-tree > ul').firstElementChild.dataset.categoryid === 'hardware', 'custom order is used');
    entry('hardware').button.click();
    assert(expand?.detail.categoryId === 'hardware' && expand.detail.category.category === 'Hardware' && expand.bubbles && expand.detail.expanded, 'parent expand event includes record and bubbles');
    assert(expand.detail.content === entry('hardware').content && expand.detail.element === entry('hardware').li, 'event exposes the parent content slot and list item');
    assert(entry('hardware').button.getAttribute('aria-expanded') === 'true' && !entry('hardware').body.hidden, 'parent visibly expanded');
    entry('hardware').content.textContent = 'Parent content';
    entry('computers').button.click();
    entry('laptops').button.click();
    assert(expand.detail.categoryId === 'laptops' && !entry('laptops').body.hidden, 'leaf also emits expand');
    entry('laptops').content.textContent = 'Laptop content';
    entry('hardware').button.click();
    assert(collapse?.detail.categoryId === 'hardware' && !collapse.detail.expanded && collapse.detail.content === entry('hardware').content, 'collapse event identifies the clicked category');
    assert(entry('hardware').body.hidden && entry('hardware').button.getAttribute('aria-expanded') === 'false', 'branch visibly collapsed');
    assert(!entry('computers').body.hidden && entry('laptops').content.textContent === 'Laptop content', 'descendant state and content are retained');
    entry('hardware').button.click();
    assert(entry('hardware').content.textContent === 'Parent content' && !entry('computers').body.hidden, 'reopening restores parent and descendants');
    events.length = 0;
    tree.collapseButton.click();
    assert([...tree.nodes.values()].every(item => item.body.hidden), 'collapse all closes every category');
    assert(events.length === 3 && events[0][1] === 'laptops' && events.at(-1)[1] === 'hardware', 'collapse all emits events for changed categories, children first');
    events.length = 0;
    tree.level.value = '2'; tree.level.dispatchEvent(new Event('change', { bubbles: true }));
    assert([...tree.nodes.values()].every(item => item.body.hidden === (item.depth > 2)), 'level selector expands exactly through level two');
    assert(events.length === 5 && events[0][1] === 'hardware' && tree.level.value === '', 'level selector emits events and can be reused');
    events.length = 0; tree.expandButton.click();
    assert([...tree.nodes.values()].every(item => !item.body.hidden) && events.length === 1 && events[0][1] === 'laptops', 'expand all opens remaining leaves and emits an event');
    events.length = 0; tree.expandButton.click();
    assert(events.length === 0, 'unchanged nodes do not emit duplicate events');
    events.length = 0; tree.expandToLevel(1);
    assert([...tree.nodes.values()].every(item => item.body.hidden === (item.depth > 1)) && events.length === 3, 'expand to level one collapses deeper categories');
    events.length = 0; tree.collapseAll();
    assert([...tree.nodes.values()].every(item => item.body.hidden) && events.length === 3, 'collapse all also works through public API');
    assert(entry('services').li.dataset.active === 'No', 'inactive categories are retained');
    assert((await fetch('./unhandled')).status === 404, 'demo intercepts unknown requests');
    await tree.load();
    assert(tree.toolbar.contains(extra) && tree.level.options.length === 4, 'reload retains optional actions and updates levels');
    const base = { category: 'Name', active: 'Yes', icon: '', class: '', sort_order: 1 };
    assert((() => { try { CategoryTree.validate([{ ...base, category_id: 'a', parent_id: 'missing' }]); return false; } catch { return true; } })(), 'missing parent rejected');
    assert((() => { try { CategoryTree.validate([{ ...base, category_id: 'a', parent_id: 'b' }, { ...base, category_id: 'b', parent_id: 'a' }]); return false; } catch { return true; } })(), 'cycles rejected');
    assert((() => { try { CategoryTree.validate([{ ...base, category_id: 'a', parent_id: null }, { ...base, category_id: 'a', parent_id: null }]); return false; } catch { return true; } })(), 'duplicate IDs rejected');
    CategoryTree.validate([{ ...base, category_id: 'x', parent_id: null, sort_order: '9000' }]);
    assert(true, 'driver numeric strings accepted');
    tree.render([
      { ...base, category_id: 'parent', parent_id: null, category: 'Parent', sort_order: '0' },
      { ...base, category_id: 'z', parent_id: 'parent', category: 'Item 10', sort_order: '2' },
      { ...base, category_id: 'm', parent_id: 'parent', category: 'Item 2', sort_order: 2 },
      { ...base, category_id: 'b', parent_id: 'parent', category: 'café 2', sort_order: 2 },
      { ...base, category_id: 'a', parent_id: 'parent', category: 'CAFE 2', sort_order: '2' },
      { ...base, category_id: 'first', parent_id: 'parent', category: 'Z', sort_order: 1 }
    ]);
    const childOrder = [...tree.nodes.get('parent').body.querySelector('ul').children].map(x => x.dataset.categoryid);
    assert(childOrder.join() === 'first,a,b,m,z', 'nested siblings sort by position, natural name, and exact ID');
    tree.destroy();
    assert(host.childElementCount === 0 && !host.classList.contains('category-tree'), 'destroy removes tree');
    const mockFetch = window.fetch;
    window.fetch = async () => new Response(JSON.stringify({ category: [] }), { status: 200 });
    const empty = new CategoryTree({ container: host, api: './empty' }); await empty.load();
    assert(empty.collapseButton.disabled && empty.expandButton.disabled && empty.level.disabled, 'empty tree disables bulk controls');
    empty.destroy(); window.fetch = mockFetch;
    result.textContent = `PASS: ${count} checks`;
  } catch (error) { tree.destroy(); result.textContent = `FAIL: ${error.stack || error}`; console.error(error); }
})();
