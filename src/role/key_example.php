<?php
/**
 * Example of the keys. Open it in the browser next to index.php. The key of a user that can edit roles (Edit of 'roles' through its roles) is
 * red, the key of a user that can only see them (R/O) is not, a user with None gets no key at all.
 * The user that is using the page is the one the context gives to api.php: here Role::init is called for several users only to show the keys.
 * It creates the sample users table the context points to (users_example: id, nick), sample permissions (the same as permission/key_example.php),
 * two roles and their users and permissions (what you change later stays) so that the examples work.
 */
use Ocallit\Sqler\QueryBuilder;

$error = '';
$report = [];
$users = [ // user ids of every shape: integer, UUID, Firebase uid. The first, 1, is the administrator that role.sql puts in role 1
  '1' => 'admin',
  '42' => 'ana',
  'a1b2c3d4-0000-4000-8000-000000000001' => 'raul',
  'Xk3Lq9ZpV2mN8rT1yU4wE6bC0aD7' => 'lucia',
];
$ids = array_keys($users); // admin, ana, raul, lucia
$answers = [];
try {
    $context = require __DIR__ . '/../common/context.php';
    if(($context['sql'] ?? null) === null)
        throw new LogicException('no sql in the context');
    $sql = $context['sql'];
    $qb = new QueryBuilder(false); // false: ON DUPLICATE KEY UPDATE col=VALUES(col), works on MariaDB and MySQL 5.7+
    Role::init($sql, $ids[0], './');
    Role::ensureTable(fn() => $sql->firstValue("SELECT 1 FROM `role` LIMIT 1")); // creates the role and permission tables when they are missing
    // the sample users table of the context (users_example): a real project has its own users table
    $sql->query("CREATE TABLE IF NOT EXISTS `users_example` (`id` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL PRIMARY KEY, `nick` VARCHAR(32) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    foreach($users as $id => $nick) {
        $insert = $qb->insert('users_example', ['id' => $id, 'nick' => $nick], true, ['id']);
        $sql->query($insert['query'], $insert['parameters']);
    }
    // what a developer inserts: permissions (no no_permission, Role::check() below fills it)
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
    ];
    foreach($definitions as $definition) {
        $insert = $qb->insert('permission', $definition, true, ['no_permission']);
        $sql->query($insert['query'], $insert['parameters']);
    }
    // two roles, what they give and who is in them (only created: what you change later stays)
    $roles = [
      2 => ['role' => 'Editors', 'description' => 'Write the articles and download the reports.', 'gives' => ['articles' => 'R/W', 'export_data' => 'Yes', 'roles' => 'R/O'], 'users' => [$ids[1], $ids[2]]],
      3 => ['role' => 'Viewers', 'description' => 'See the articles and the billing.', 'gives' => ['articles' => 'R/O', 'billing' => 'R/O'], 'users' => [$ids[1], $ids[3]]],
    ];
    foreach($roles as $roleId => $role) {
        $insert = $qb->insert('role', ['role_id' => $roleId, 'role' => $role['role'], 'description' => $role['description'], 'last_changed_by' => 'example'], true, ['role', 'description', 'last_changed', 'last_changed_by']); // a no-op update of role_id: what you change later stays
        $sql->query($insert['query'], $insert['parameters']);
        foreach($role['gives'] as $name => $key) {
            $insert = $qb->insert('permission_role', ['role_id' => $roleId, 'permission_name' => $name, 'permission' => $key, 'last_changed_by' => 'example'], true, ['permission_name', 'permission', 'last_changed', 'last_changed_by']);
            $sql->query($insert['query'], $insert['parameters']);
        }
        foreach($role['users'] as $userId) {
            $insert = $qb->insert('role_user', ['role_id' => $roleId, 'user_id' => $userId, 'nick' => $users[$userId], 'last_changed_by' => 'example'], true, ['user_id', 'nick', 'last_changed', 'last_changed_by']);
            $sql->query($insert['query'], $insert['parameters']);
        }
    }
    $report = Role::check();
    foreach($users as $id => $nick) {
        Role::init($sql, $id, './');
        $answers[$nick] = ['roles' => implode(', ', Role::roles_of()) ?: '(none)', 'access' => Permiso::mayEditPermissions() ? 'Edit' : (Permiso::mayReadPermissions() ? 'R/O' : 'Nada'), 'articles' => Role::user_permission('articles'),
          'can R/O' => Role::can('articles', 'R/O') ? 'yes' : 'no', 'can R/W' => Role::can('articles', 'R/W') ? 'yes' : 'no', 'billing' => Role::user_permission('billing')];
    }
} catch(Throwable $e) {
    error_log('[role example] ' . $e);
    $error = (class_exists('Role', false) ? Role::explain($e) : 'Error reading roles.') . "\n\n" . $e; // an example for developers: the whole exception
}
$h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
?><!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Role keys</title>
    <link rel="stylesheet" href="../history/history.css">
    <style>body { font: 15px/1.5 system-ui, sans-serif; margin: 24px; } table { border-collapse: collapse; } td, th { border: 1px solid #ccc; padding: 4px 10px; text-align: left; } pre { white-space: pre-wrap; }</style>
</head>
<body>
<h1>The role keys</h1>
<?php if($error !== ''): ?>
    <p><strong><?= $h(strtok($error, "\n")) ?></strong></p><pre><?= $h($error) ?></pre>
<?php else: ?>
    <p>Ana is in Editors (Edit of articles, R/O of roles: a plain key) and Viewers. Admin is in Administrators (Edit of roles: a red key). Raul is an Editor, Lucia only a Viewer (no access to the roles: no key).
        The key opens the roles of a user and what they give; the second key the users of the roles.</p>
    <table>
        <tr><th>User</th><th>Roles</th><th>Access to the role pages</th><th>articles</th><th>can R/O</th><th>can R/W</th><th>billing</th><th>Key: all</th><th>Key: Content</th><th>Users of the roles</th></tr>
        <?php foreach($users as $id => $nick): Role::init($sql, $id, './'); ?>
            <tr>
                <td><?= $h($nick) ?></td>
                <?php foreach($answers[$nick] as $answer): ?><td><?= $h((string)$answer) ?></td><?php endforeach; ?>
                <td><?= Role::key(user_id: $id) ?></td>
                <td><?= Role::key(user_id: $id, section: 'Content', label: 'Content') ?></td>
                <td><?= Role::keyUsers(label: 'Users') ?></td>
            </tr>
        <?php endforeach; ?>
    </table>
    <p>The dialogs act as <strong>admin</strong> (the user of the context): the server decides, a key can only ask for less.</p>
    <h2>Role::check()</h2>
    <pre><?= $h(json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)) ?></pre>
    <p><a href="index.php">The role pages</a></p>
<?php endif; ?>
</body>
</html>
