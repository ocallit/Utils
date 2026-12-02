<?php
/** JSON endpoint of the deleted records screen. POST application/json {action: 'deleted'|'record', table, ...} */
ini_set('display_errors', '0'); // a PHP warning must not break the JSON, it goes to the error log
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function historyReply(array $data, int $status = 200): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

$details = true; // see the context key 'details'
try {
    $context = require __DIR__ . '/../common/context.php';
    $details = (bool)($context['details'] ?? true);
    $allowed = true; // every user. A website that wants to restrict who sees the deleted records replaces the true with its own check: this feature depends on no other
    if(!$allowed)
        historyReply(['error' => 'Not allowed'], 403);
    // CSRF: a cross site form cannot send application/json
    if($_SERVER['REQUEST_METHOD'] !== 'POST' || stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0)
        historyReply(['error' => History::t('POST application/json required')], 400);
    $in = json_decode(file_get_contents('php://input'), true, 16, JSON_THROW_ON_ERROR);
    $tables = is_array($context['history_tables'] ?? null) ? $context['history_tables'] : []; // the only tables that may be asked, see context.php
    $table = is_string($in['table'] ?? null) ? $in['table'] : '';
    if(!isset($tables[$table]))
        historyReply(['error' => History::t('Unknown table')], 400);
    switch($in['action'] ?? '') {
        case 'deleted':
            $found = History::deleted($context['sql'], $table, (string)($tables[$table]['label'] ?? ''), (int)($in['page'] ?? 1), (int)($in['size'] ?? 25));
            historyReply(['data' => $found['rows'], 'last_page' => $found['last_page'], 'total' => $found['total']]);
        case 'record':
            historyReply(['html' => History::deletedRecord($context['sql'], $table, (int)($in['history_id'] ?? 0))]);
        default:
            historyReply(['error' => History::t('Unknown action')], 400);
    }
} catch(Throwable $e) {
    $ref = bin2hex(random_bytes(4)); // the same ref is in the error log
    error_log("[history $ref] " . $e);
    $reply = ['error' => History::t('Error reading the history (ref {ref})', ['ref' => $ref]), 'ref' => $ref];
    if($details)
        $reply['detail'] = ['type' => get_class($e), 'message' => $e->getMessage(), 'file' => $e->getFile(), 'line' => $e->getLine(), 'trace' => $e->getTraceAsString()];
    historyReply($reply, 500);
}
