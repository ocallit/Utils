<?php
/**
 * JSON endpoint. POST application/json {action, ...}. Needs Edit or R/O of the permission 'permissions'; save and assign_save need Edit.
 *
 * Action        Writes  Used by                                  What it does
 * list          no      buttonPermissionsForUser (user dialog)   the permissions of ONE user with the key the user has and the keys to choose from
 * save          YES     buttonPermissionsForUser (user dialog)   saves the keys of ONE user for MANY permissions, all or nothing for that user
 * assign        no      buttonPermission (clasificame dialog)    the permissions of the filter, each with its users in the key they have
 * assign_save   YES     buttonPermission (clasificame dialog)    saves MANY users x MANY permissions: runs save() once per user, so one user failing does not undo the others
 * grants        no      tabulator, main page (index.php)         one row per user and permission given: who has which key, nick, who changed it and when
 * definitions   no      tabulator, defined.php                   one row per defined permission: its keys and how many users have a key other than the no permission key
 * history       no      tabulator rows, both pages               the history (Historian) of one user and one permission, as html
 * users         no      user picker of the main page             the users to choose from, searched by nick
 */
ini_set('display_errors', '0'); // a PHP warning must not break the JSON, it goes to the error log
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function permissionReply(array $data, int $status = 200): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

$details = true; // see the context key 'details' below
$peek = json_decode((string)file_get_contents('php://input'), true, 16); // only to know if it is reading or writing when it fails, the real checks come later
$doing = (is_array($peek) && in_array($peek['action'] ?? '', ['save', 'assign_save'], true)) ? 'writing' : 'reading'; // the error message of the catch below says what was being done
// a fatal error (not an exception, e.g. a missing class at compile time) ends the script without a reply: answer JSON, PHP already logged it
register_shutdown_function(function() use (&$details, &$doing) {
    $error = error_get_last();
    if($error === null || !in_array($error['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_RECOVERABLE_ERROR], true))
        return;
    $reply = ['error' => "Error $doing permissions."];
    if($details)
        $reply['detail'] = ['type' => 'fatal', 'message' => $error['message'], 'file' => $error['file'], 'line' => $error['line']];
    http_response_code(500);
    echo json_encode($reply, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
});
try {
    $context = require __DIR__ . '/../common/context.php';
    $details = (bool)($context['details'] ?? true);
    if(($context['sql'] ?? null) !== null)
        Permiso::init($context['sql'], (string)($context['user_id'] ?? ''));
    if(($context['sql'] ?? null) === null)
        permissionReply(['error' => 'Permissions are not configured (no SqlExecutor in $context)'], 500);
    $editor = new PermissionEditor($context['sql'], (string)$context['user_id'], (string)$context['nick'], (string)$context['users_select']);
    if(!Permiso::mayReadPermissions())
        permissionReply(['error' => 'Not allowed'], 403);
    $access = Permiso::mayEditPermissions() ? Permiso::EDIT : Permiso::READ_ONLY; // what permission.js reads as data.access
    // CSRF: a cross site form cannot send application/json
    if($_SERVER['REQUEST_METHOD'] !== 'POST' || stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0)
        permissionReply(['error' => 'POST application/json required'], 400);
    $in = json_decode(file_get_contents('php://input'), true, 16, JSON_THROW_ON_ERROR);

    $filter = is_array($in['filter'] ?? null) ? $in['filter'] : [];
    $wanted = fn(string $key) => (is_string($filter[$key] ?? null) || is_array($filter[$key] ?? null)) ? $filter[$key] : '';
    // the user whose permissions are asked or changed: not given, the user that is using the application
    $userId = is_string($in['user_id'] ?? null) && trim($in['user_id']) !== '' ? trim($in['user_id']) : (string)($context['user_id'] ?? '');
    switch($in['action'] ?? '') {
        case 'list': // the permissions of one user, for the user dialog (buttonPermissionsForUser)
            permissionReply([
              'access' => $access,
              'user_id' => $userId,
              'nick' => $editor->nickOf($userId),
              'known' => $editor->user($userId) !== null, // false: not in the users select, a save leaves it alone
              'rows' => $editor->rows($userId, $wanted('section'), $wanted('subsection'), $wanted('permission')),
            ]);
        case 'grants': // one row per user and permission given, for the tabulator of the main page
            permissionReply([
              'access' => $access,
              'rows' => $editor->grants($wanted('section'), $wanted('subsection'), $wanted('permission'), is_string($in['user_id'] ?? null) ? $in['user_id'] : ''),
            ]);
        case 'definitions': // the defined permissions and their number of users, for the tabulator of defined.php
            permissionReply(['access' => $access, 'rows' => $editor->definitions($wanted('section'), $wanted('subsection'), $wanted('permission'))]);
        case 'assign': // the users in each key of the permissions of the filter, for the clasificame dialog (buttonPermission)
            permissionReply(['access' => $access] + $editor->assignments($wanted('section'), $wanted('subsection'), $wanted('permission')));
        case 'assign_save': // WRITES: many users x many permissions from the clasificame dialog; errors are readable lines, "nick, permission: what is wrong"
            $result = $editor->assignSave(is_array($in['changes'] ?? null) ? $in['changes'] : []);
            permissionReply($result, $result['ok'] || $result['errors'] !== ['Not allowed'] ? 200 : 403);
        case 'history': // what changed in the permission of one user, the history feature's table as html
            permissionReply(['html' => $editor->history($userId, is_string($in['permission_name'] ?? null) ? $in['permission_name'] : '')]);
        case 'users': // the users to choose from, for the picker of the main page
            permissionReply(['users' => $editor->users(is_string($in['search'] ?? null) ? $in['search'] : '')]);
        case 'save': // WRITES: one user, many permissions, from the user dialog (buttonPermissionsForUser); errors are keyed by permission name, '*' for the whole request
            $result = $editor->save($userId, is_array($in['changes'] ?? null) ? $in['changes'] : []);
            permissionReply($result, $result['ok'] || !isset($result['errors']['*']) ? 200 : 403);
        default:
            permissionReply(['error' => 'Unknown action'], 400);
    }
} catch(Throwable $e) {
    error_log('[permission] ' . $e);
    $connectionErrors = [2002, 2003, 2006, 2013, 1044, 1045, 1049]; // cannot reach, lost, refused or unknown database
    $reply = ['error' => $e instanceof mysqli_sql_exception && in_array($e->getCode(), $connectionErrors, true) ? "Error: can't connect to the database." : "Error $doing permissions."];
    if($details)
        $reply['detail'] = ['type' => get_class($e), 'message' => $e->getMessage(), 'file' => $e->getFile(), 'line' => $e->getLine(), 'trace' => $e->getTraceAsString()];
    permissionReply($reply, 500);
}
