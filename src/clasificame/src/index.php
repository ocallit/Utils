<?php
declare(strict_types=1);

// Groups of items for clasificador.js. POST action = list | create | update | delete (+ item_type). Answers {ok, data} or {ok: false, error_message}.
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

// CSRF: a form of another site cannot send this header as 'cross-site'
if (!in_array($_SERVER['HTTP_SEC_FETCH_SITE'] ?? 'same-origin', ['same-origin', 'none'], true)) {
    http_response_code(403);
    exit(json_encode(['ok' => false, 'error_message' => 'Not allowed.']));
}

try {
    $context = require __DIR__ . '/../../common/context.php';
    // who edits the groups: every user. A website that wants to restrict it replaces the true with its own check (a permission, a role...): this feature depends on no other
    $feature = new ClasificaGrupo($context['sql'], (string)$context['nick'], true);
    $result = match ($_POST['action'] ?? null) {
        'list'   => $feature->actionList($_POST),
        'create' => $feature->actionCreate($_POST),
        'update' => $feature->actionUpdate($_POST),
        'delete' => $feature->actionDelete($_POST),
        default  => ['ok' => false, 'error_message' => 'Unknown action.'],
    };
} catch (Throwable $e) {
    $ref = bin2hex(random_bytes(4));
    error_log("[clasificaGrupo $ref] " . $e);
    $result = ['ok' => false, 'error_message' => "Error with the groups (ref $ref)."];
}
echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
