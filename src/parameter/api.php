<?php
/** JSON endpoint. POST application/json {action: 'list'|'save'|'history', ...} */
ini_set('display_errors', '0'); // a PHP warning must not break the JSON, it goes to the error log
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function parameterReply(array $data, int $status = 200): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

$details = true; // see the context key 'details' below
$peek = json_decode((string)file_get_contents('php://input'), true, 16); // only to know if it is reading or writing when it fails, the real checks come later
$doing = (is_array($peek) && ($peek['action'] ?? '') === 'save') ? 'writing' : 'reading'; // for Parameter::explain()
// a fatal error (not an exception, e.g. a missing class at compile time) ends the script without a reply: answer JSON, PHP already logged it
register_shutdown_function(function() use (&$details, &$doing) {
    $error = error_get_last();
    if($error === null || !in_array($error['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_RECOVERABLE_ERROR], true))
        return;
    $reply = ['error' => "Error $doing parameters."];
    if($details)
        $reply['detail'] = ['type' => 'fatal', 'message' => $error['message'], 'file' => $error['file'], 'line' => $error['line']];
    http_response_code(500);
    echo json_encode($reply, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
});
try {
    $context = require __DIR__ . '/../common/context.php';
    $details = (bool)($context['details'] ?? true);
    if(($context['sql'] ?? null) !== null)
        Parameter::init($context['sql'], (string)($context['permission'] ?? Parameter::NONE));
    if(($context['sql'] ?? null) === null)
        parameterReply(['error' => 'Parameters are not configured (no SqlExecutor in $context)'], 500);
    $editor = new ParameterEditor($context['sql'], (string)$context['nick'], (string)$context['permission']);
    if($editor->permission() === ParameterEditor::NONE)
        parameterReply(['error' => 'Not allowed'], 403);
    // CSRF: a cross site form cannot send application/json
    if($_SERVER['REQUEST_METHOD'] !== 'POST' || stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0)
        parameterReply(['error' => 'POST application/json required'], 400);
    $in = json_decode(file_get_contents('php://input'), true, 16, JSON_THROW_ON_ERROR);

    switch($in['action'] ?? '') {
        case 'list':
            $filter = is_array($in['filter'] ?? null) ? $in['filter'] : [];
            $wanted = fn(string $key) => (is_string($filter[$key] ?? null) || is_array($filter[$key] ?? null)) ? $filter[$key] : '';
            parameterReply([
              'permission' => $editor->permission(),
              'units' => $editor->units(),
              'rows' => $editor->rows($wanted('section'), $wanted('subsection'), $wanted('parameter')),
            ]);
        case 'history': // what changed in a parameter, the history feature's table
            parameterReply(['html' => $editor->history(is_string($in['parameter'] ?? null) ? $in['parameter'] : '')]);
        case 'save':
            $result = $editor->save(is_array($in['changes'] ?? null) ? $in['changes'] : []);
            parameterReply($result, $result['ok'] || !isset($result['errors']['*']) ? 200 : 403);
        default:
            parameterReply(['error' => 'Unknown action'], 400);
    }
} catch(Throwable $e) {
    $ref = bin2hex(random_bytes(4)); // the same ref is in the error log, to find the exception behind "Server error"
    error_log("[parameter $ref] " . $e);
    $reply = ['error' => (class_exists('Parameter', false) ? Parameter::explain($e, $doing) : "Error $doing parameters.") . " (ref $ref)", 'ref' => $ref];
    if($details)
        $reply['detail'] = ['type' => get_class($e), 'message' => $e->getMessage(), 'file' => $e->getFile(), 'line' => $e->getLine(), 'trace' => $e->getTraceAsString()];
    parameterReply($reply, 500);
}
