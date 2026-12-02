<?php
/**
 * JSON endpoint. POST application/json {action, ...}:
 * roles | role_save | role_delete | role_users | role_permissions | permission_roles | user_roles | users | assign | assign_save |
 * permissions | permissions_save | user | user_save | history
 */
ini_set('display_errors', '0'); // a PHP warning must not break the JSON, it goes to the error log
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function roleReply(array $data, int $status = 200): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

const ROLE_WRITES = ['role_save', 'role_delete', 'assign_save', 'permissions_save', 'user_save'];
$details = true; // see the context key 'details' below
$peek = json_decode((string)file_get_contents('php://input'), true, 16); // only to know if it is reading or writing when it fails, the real checks come later
$doing = (is_array($peek) && in_array($peek['action'] ?? '', ROLE_WRITES, true)) ? 'writing' : 'reading'; // for Role::explain()
// a fatal error (not an exception, e.g. a missing class at compile time) ends the script without a reply: answer JSON, PHP already logged it
register_shutdown_function(function() use (&$details, &$doing) {
    $error = error_get_last();
    if($error === null || !in_array($error['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_RECOVERABLE_ERROR], true))
        return;
    $reply = ['error' => "Error $doing roles."];
    if($details)
        $reply['detail'] = ['type' => 'fatal', 'message' => $error['message'], 'file' => $error['file'], 'line' => $error['line']];
    http_response_code(500);
    echo json_encode($reply, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
});
try {
    $context = require __DIR__ . '/../common/context.php';
    $details = (bool)($context['details'] ?? true);
    if(($context['sql'] ?? null) === null)
        roleReply(['error' => 'Roles are not configured (no SqlExecutor in $context)'], 500);
    Role::init($context['sql'], (string)($context['user_id'] ?? ''), './');
    $editor = new RoleEditor($context['sql'], (string)$context['user_id'], (string)$context['nick'], (string)$context['users_table'], (string)$context['users_id_field'], (string)$context['users_nick_field']);
    if(!Permiso::mayReadPermissions())
        roleReply(['error' => 'Not allowed'], 403);
    // CSRF: a cross site form cannot send application/json
    if($_SERVER['REQUEST_METHOD'] !== 'POST' || stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0)
        roleReply(['error' => 'POST application/json required'], 400);
    $in = json_decode(file_get_contents('php://input'), true, 16, JSON_THROW_ON_ERROR);

    $filter = is_array($in['filter'] ?? null) ? $in['filter'] : [];
    $wanted = fn(string $key) => (is_string($filter[$key] ?? null) || is_array($filter[$key] ?? null)) ? $filter[$key] : '';
    // the user whose roles are asked or changed: not given, the user that is using the application
    $userId = is_string($in['user_id'] ?? null) && trim($in['user_id']) !== '' ? trim($in['user_id']) : (string)($context['user_id'] ?? '');
    $roleId = (int)($in['role_id'] ?? 0);
    $access = Permiso::mayEditPermissions() ? Permiso::EDIT : Permiso::READ_ONLY; // what role.js reads as data.access
    switch($in['action'] ?? '') {
        case 'roles':
            roleReply(['access' => $access, 'rows' => $editor->roles()]);
        case 'role_save':
            $result = $editor->saveRole(is_array($in['role'] ?? null) ? $in['role'] : []);
            roleReply($result, $result['ok'] || ($result['errors']['*'] ?? '') !== 'Not allowed' ? 200 : 403);
        case 'role_delete':
            $result = $editor->deleteRole($roleId);
            roleReply($result, $result['ok'] || ($result['errors']['*'] ?? '') !== 'Not allowed' ? 200 : 403);
        case 'role_users':
            roleReply(['access' => $access, 'rows' => $editor->roleUsers()]);
        case 'role_permissions':
            roleReply(['access' => $access, 'rows' => $editor->rolePermissions()]);
        case 'permission_roles':
            roleReply(['access' => $access, 'rows' => $editor->permissionRoles()]);
        case 'user_roles':
            roleReply(['access' => $access, 'rows' => $editor->userRoles()]);
        case 'users':
            roleReply(['users' => $editor->users(is_string($in['search'] ?? null) ? $in['search'] : '')]);
        case 'assign': // the users in and out of the roles of the filter, for the user-classifier
            roleReply(['access' => $access] + $editor->assignments($wanted('role')));
        case 'assign_save':
            $result = $editor->assignSave(is_array($in['changes'] ?? null) ? $in['changes'] : []);
            roleReply($result, $result['ok'] || $result['errors'] !== ['Not allowed'] ? 200 : 403);
        case 'permissions': // every permission with the key a role gives
            $role = $editor->role($roleId);
            if($role === null)
                roleReply(['error' => 'Unknown role'], 404);
            roleReply(['access' => $access, 'role' => $role, 'rows' => $editor->permissionsOf($roleId)]);
        case 'permissions_save':
            $result = $editor->savePermissions($roleId, is_array($in['changes'] ?? null) ? $in['changes'] : []);
            roleReply($result, $result['ok'] || !isset($result['errors']['*']) ? 200 : 403);
        case 'user': // the key: the roles of a user and the permissions they give
            roleReply(['access' => $access] + $editor->userDialog($userId, $wanted('section'), $wanted('subsection'), $wanted('permission')));
        case 'user_save':
            $result = $editor->saveUserRoles($userId, is_array($in['roles'] ?? null) ? $in['roles'] : []);
            roleReply($result, $result['ok'] || !isset($result['errors']['*']) ? 200 : 403);
        case 'history': // what changed in a row of role, role_user or permission_role, the history feature's table
            roleReply(['html' => $editor->history(is_string($in['table'] ?? null) ? $in['table'] : '', is_array($in['pk'] ?? null) ? $in['pk'] : [])]);
        default:
            roleReply(['error' => 'Unknown action'], 400);
    }
} catch(Throwable $e) {
    $ref = bin2hex(random_bytes(4)); // the same ref is in the error log, to find the exception behind "Server error"
    error_log("[role $ref] " . $e);
    $reply = ['error' => (class_exists('Role', false) ? Role::explain($e, $doing) : "Error $doing roles.") . " (ref $ref)", 'ref' => $ref];
    if($details)
        $reply['detail'] = ['type' => get_class($e), 'message' => $e->getMessage(), 'file' => $e->getFile(), 'line' => $e->getLine(), 'trace' => $e->getTraceAsString()];
    roleReply($reply, 500);
}
