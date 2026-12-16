<?php
/**
 * THE context of the project: what every feature needs to know about the request. A feature does one thing:
 *   $context = require __DIR__ . '/../common/context.php';
 * It loads Composer's autoloader, so every class of every feature is available afterwards (composer.json: classmap of src/).
 *
 * Returns:
 *   sql           the Ocallit\Sqler\SqlExecutor of the project (Common::sql())
 *   user_id       the id of the user that is using the application, in the form the project always uses (trimmed, same case)
 *   nick          the nick of that user
 *   users_select ELIMINATE SOON  a single SELECT that returns the users, columns user_id and nick. A fixed string of the code, never from a request (permission feature)
 *   users_table, users_id_field, users_nick_field   the users table of the project, its id column and its nick column (role feature; they may be the same column)
 *   permission    what the user can do with the parameters feature: None, R/O or Edit
 *   history_tables ELIMINATE SOON the tables whose deleted records history/deleted.php may show: table => ['title' => what the screen says, 'label' => the field of the record that names it, '' (or missing): the first varchar that is not a primary key]. A fixed array of the code, never from a request. Their history must be written by Ocallit\Sqler\Historian (<table>_hist)
 *   details SHOULD BE CALLED DEBUG? THIS MUST BE ELIMINATED A NICE SOOTHING ERROR SENT TO THE USER SO THEY KNOW THERE WAS A PROBLEM AND WAHT IT W      the error replies carry the exception (type, message, file, line, trace) so the user can report it. false hides it
 *
 * TODO the project: replace the block marked USER with the session code, then set $userIsWired = true. Until then every user is the administrator,
 * so the context refuses any request that does not come from localhost (or the CLI).
 */
require_once __DIR__ . '/../../vendor/autoload.php';

use Ocallit\Sqler\DatabaseMetadata;

$userIsWired = false;

if(!$userIsWired && PHP_SAPI !== 'cli' && !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)) {
    http_response_code(403);
    exit('The user of the session is not wired in src/common/context.php: only localhost is allowed');
}

// USER: begin
$user_id = '1';    // the first administrator that permission.sql inserts
$nick = 'admin';

// Terrible I do not like this part of the User block block
$users_select = "SELECT '1' AS user_id, 'admin' AS nick UNION ALL SELECT '42', 'ana' UNION ALL SELECT 'a1b2c3d4-0000-4000-8000-000000000001', 'raul'"
  . " UNION ALL SELECT 'Xk3Lq9ZpV2mN8rT1yU4wE6bC0aD7', 'lucia'"; // the examples have no users table: "SELECT CAST(id AS CHAR) AS user_id, nick FROM users WHERE active = 1"
$permission = 'Edit';
$users_table = 'users_example';  // the role feature reads the users from a table: role/key_example.php creates this sample one. The project: 'users', 'id', 'nick'
$users_id_field = 'id';
$users_nick_field = 'nick';
// USER: end

try {
    DatabaseMetadata::getInstance();
} catch(RuntimeException) {
    DatabaseMetadata::initialize(Common::sql()); // the column types decide how Historian formats a value (history/): decimals, dates, text
}

return [
  'sql' => Common::sql(),
  'user_id' => $user_id,
  'nick' => $nick,
    // TERRIBLE this I do not any of the properties from here downward!
  'users_select' => $users_select,
  'users_table' => $users_table,
  'users_id_field' => $users_id_field,
  'users_nick_field' => $users_nick_field,
  'permission' => $permission,
  'history_tables' => [
    'permission_user' => ['title' => 'Permissions removed from users', 'label' => 'nick'],
    'permission' => ['title' => 'Deleted permissions', 'label' => 'label'],
    'role' => ['title' => 'Deleted roles', 'label' => 'role'],
    'role_user' => ['title' => 'Users taken out of roles', 'label' => 'nick'],
    'permission_role' => ['title' => 'Permissions taken from roles', 'label' => 'permission_name'],
  ],
  'details' => true,
];
