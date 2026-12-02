<?php
/**
 * Example of the key. Open it in the browser next to index.php. The key of a user that can assign permissions (Edit of 'permissions') is red, the key of
 * a user that can only see them (R/O) is not, a user with None gets no key at all.
 * The user that is using the page is the one the context gives to api.php: here Permiso::init is called for ana (R/O) and for admin (Edit)
 * only to show both keys.
 * It inserts sample permissions and grants (ON DUPLICATE KEY UPDATE keeps what you changed) so that the examples work.
 */
use Ocallit\Sqler\QueryBuilder;

$error = '';
$report = [];
$users = [ // user ids of every shape: integer, UUID, Firebase
// uid. The first, 1, is the administrator that permission.sql inserts
  '1' => 'admin',
  '42' => 'ana',
  'a1b2c3d4-0000-4000-8000-000000000001' => 'raul',
  'Xk3Lq9ZpV2mN8rT1yU4wE6bC0aD7' => 'lucia',
];
$ids = array_keys($users); // admin, ana, raul, lucia
try {
    $context = require __DIR__ . '/../common/context.php';
    if(($context['sql'] ?? null) === null)
        throw new LogicException('no sql in the context');

    Permiso::init($context['sql'], $ids[0]);
    Permiso::init($context['sql'], (string)($context['user_id'] ?? ''));

    $qb = new QueryBuilder(false); // false: ON DUPLICATE KEY UPDATE col=VALUES(col), works on MariaDB and MySQL 5.7+

    $definitions = [
      ['permission_name' => 'articles', 'section' => 'Content', 'subsection' => 'Articles', 'label' => 'Articles', 'description' => 'What the user can do with the articles of the site.',
        'allowed_values' => json_encode([
          ['key' => 'R/W', 'label' => 'Edit', 'icon' => '✎', 'color' => 'green', 'short_description' => 'Create and edit', 'long_description' => 'Writes new articles and edits the existing ones.'],
          ['key' => 'R/O', 'label' => 'View', 'icon' => '👁', 'color' => 'blue', 'short_description' => 'Read only', 'long_description' => 'Sees the drafts and the history, changes nothing.'],
          ['key' => 'Nada', 'label' => 'No access', 'color' => 'red'],
        ], JSON_UNESCAPED_UNICODE)],
      ['permission_name' => 'export_data', 'section' => 'Reports', 'label' => 'Export data', 'description' => 'Download the reports as CSV.',
        'allowed_values' => '[{"key":"Yes","color":"green"},{"key":"No","color":"red"}]'],
      ['permission_name' => 'billing', 'section' => 'Reports', 'subsection' => 'Billing', 'label' => 'Billing',
        'allowed_values' => '[{"key":"Admin","color":"red","short_description":"Everything, refunds included"},{"key":"R/W","label":"Edit","color":"green"},{"key":"R/O","label":"View","color":"blue"},{"key":"Nada","color":"gray"}]'],
      ['permission_name' => 'security_level', 'section' => 'Admin', 'label' => 'Security level', 'description' => 'More than five keys: a select instead of buttons.',
        'allowed_values' => '[{"key":"L5"},{"key":"L4"},{"key":"L3"},{"key":"L2"},{"key":"L1"},{"key":"Nada","color":"gray"}]'],
    ];
    foreach($definitions as $definition) {
        $insert = $qb->insert('permission', $definition, true, ['no_permission']);
        Permiso::ensureTable(fn() => $context['sql']->query($insert['query'], $insert['parameters'])); // creates the tables when they are missing
    }
    $grants = [
      [$ids[0], 'articles', 'R/W'],
      [$ids[1], 'articles', 'R/O'], [$ids[1], 'export_data', 'No'], [$ids[1], 'billing', 'R/W'], [$ids[1], 'permissions', 'R/O'], // ana can see the permissions
      [$ids[2], 'articles', 'R/W'], [$ids[2], 'export_data', 'Yes'], [$ids[2], 'billing', 'Admin'],
      [$ids[3], 'articles', 'R/O'],
    ];
    foreach($grants as [$userId, $name, $key]) {
        $insert = $qb->insert('permission_user', ['user_id' => $userId, 'permission_name' => $name, 'permission' => $key, 'nick' => $users[$userId], 'last_changed_by' => 'example'],
          true, ['permission', 'nick', 'last_changed', 'last_changed_by']); // only creates the row: what you change later stays
        $context['sql']->query($insert['query'], $insert['parameters']);
    }
    Permiso::init($context['sql'], $ids[0]);
    $report = [];
} catch(Throwable $e) {
    error_log('[permission example] ' . $e);
    $error = ($e instanceof mysqli_sql_exception && in_array($e->getCode(), [2002, 2003, 2006, 2013, 1044, 1045, 1049], true) ? "Error: can't connect to the database." : 'Error reading permissions.') . "\n\n" . $e; // an example for developers: the whole exception
}
function h($s) { return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
?><!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Permission key examples</title>
    <style>body { font: 15px/1.5 system-ui, sans-serif; max-width: 860px; margin: 24px auto; padding: 0 16px; } code { background: #f2f4f7; padding: 1px 4px; border-radius: 3px; } td, th { text-align: left; }</style>
    <link rel="stylesheet" href="permission.css">
    <link rel="stylesheet" href="../clasificame/src/clasificador.css"><link rel="stylesheet" href="../clasificame/src/clasificador_tabs.css">
    <script src="https://cdn.jsdelivr.net/npm/sortablejs@1.15.2/Sortable.min.js" defer></script>
    <script src="../clasificame/src/clasificador.js" defer></script><script src="../clasificame/src/clasificador_tabs.js" defer></script>
    <script src="permission.js?v=<?= (int)@filemtime(__DIR__ . '/permission.js') ?>" defer></script>
</head>
<body>
<h1>Permission key examples</h1>
<?php if($error !== ''): ?>
    <p><strong><?= h(strtok($error, "\n")) ?></strong></p>
    <pre style="white-space: pre-wrap"><?= h($error) ?></pre>
<?php else: ?>

    <h2>Read only: a user that can see the permissions (R/O of 'permissions'), ana</h2>
   
    <p>Permissions of raul, section Content <?= Permiso::buttonPermissionsForUser(userId: $ids[2], section: 'Content') ?> &nbsp; <code>Permiso::key(userId: $id, section: 'Content')</code></p>
    <p>The same user, all of them <?= Permiso::buttonPermissionsForUser(userId: $ids[2], label: 'raul') ?> &nbsp; <code>Permiso::key(userId: $id, label: 'raul')</code></p>

    <h2>Write: a user that can assign permissions (Edit of 'permissions'), admin (red key)</h2>
    
    <p>Permissions of ana, section Reports <?= Permiso::buttonPermissionsForUser(userId: $ids[1], section: 'Reports') ?> &nbsp; <code>Permiso::key(userId: $id, section: 'Reports')</code></p>
    <p>Two permissions of lucia <?= Permiso::buttonPermissionsForUser(userId: $ids[3], permission: ['articles', 'billing'], tooltip: 'Edit what lucia can do') ?> &nbsp; <code>Permiso::key(userId: $id, permission: ['articles', 'billing'])</code></p>
    <p>Your own (no user_id: the current user), the permissions that rule this: <?= Permiso::buttonPermissionsForUser(subsection: 'Permissions') ?> &nbsp; <code>Permiso::key(subsection: 'Permissions')</code> (you cannot lower your own key of it)</p>

    <h2>The other key: the users of a permission (clasificame, tabbed)</h2>
    <p>Users of the Reports permissions, one tab each <?= Permiso::buttonPermission(section: 'Reports') ?> &nbsp; <code>Permiso::keyUsers(section: 'Reports')</code> (same filters as key(), without user_id)</p>
    <p>Two permissions <?= Permiso::buttonPermission(permission: ['articles', 'billing'], label: 'Assign users') ?> &nbsp; <code>Permiso::keyUsers(permission: ['articles', 'billing'])</code></p>

    <h2>No key: a user without access</h2>
    
    <p>lucia has None of 'permissions': <code>Permiso::key(...)</code> prints <strong>[<?= h(Permiso::buttonPermissionsForUser(userId: $ids[2])) ?>]</strong> (nothing).</p>
    



    <h2>Permiso::definition('articles')</h2>
    <pre><?= h(json_encode(Permiso::definition('articles'), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)) ?></pre>

    <h2>Permission check()</h2>
    <p>Fills the no_permission the developer did not insert and tells what is wrong. This run:</p>
    <pre><?= h(json_encode($report, JSON_PRETTY_PRINT)) ?></pre>

    <h2>Without PHP</h2>
    <p><button type="button" class="rjperm-key" data-rjperm-filter='{"user_id":"42","section":"Reports"}' aria-label="Permissions" title="Permissions">Permissions of ana</button>
        <code>data-rjperm-filter='{"user_id":"42","section":"Reports"}'</code> (load <code>permission.css</code> and <code>permission.js</code>; <code>"mode":"view"</code> makes it read only)</p>
    <p><button type="button" class="rjperm-key" data-rjperm-assign='{"section":"Reports"}' aria-label="Users" title="Users">Users of Reports</button>
        <code>data-rjperm-assign='{"section":"Reports"}'</code> (also loads <code>Permiso::</code>: Sortable, clasificame)</p>
<?php endif; ?>
</body>
</html>
