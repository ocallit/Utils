<?php
$startupError = '';
$details = true;
try {
    $context = require __DIR__ . '/../common/context.php';
    $details = (bool)($context['details'] ?? true);
    if(($context['sql'] ?? null) !== null)
        Permiso::init($context['sql'], (string)($context['user_id'] ?? ''));
} catch(Throwable $e) {
    error_log('[permission] ' . $e);
    $startupError = ($e instanceof mysqli_sql_exception && in_array($e->getCode(), [2002, 2003, 2006, 2013, 1044, 1045, 1049], true) ? "Error: can't connect to the database." : 'Error reading permissions.') . ($details ? "\n\n" . $e : '');
}
if($startupError !== '') {
    http_response_code(500);
    exit('<!DOCTYPE html><meta charset="UTF-8"><title>Users and permissions</title><p><strong>' . htmlspecialchars(strtok($startupError, "\n"), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '</strong></p>'
      . ($details ? '<pre>' . htmlspecialchars($startupError, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '</pre>' : ''));
}
if(!Permiso::mayReadPermissions()) {
    http_response_code(403);
    exit('Not allowed');
}
?><!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Users and permissions</title>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/css/tabulator.min.css">
    <link rel="stylesheet" href="../tabulator_select/tabulator_select.css">
    <link rel="stylesheet" href="permission.css?v=<?= (int)@filemtime(__DIR__ . '/permission.css') ?>">
</head>
<body class="rjperm-page rjperm-users-page">
<main class="rjperm-main">
    <h1>Users and permissions</h1>
    <p><a href="index.php">Permissions by assignment</a> · <a href="defined.php">Defined permissions</a></p>
    <div id="rjpermUsers"></div>
</main>
<script src="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/js/tabulator.min.js"></script>
<script src="../tabulator_select/tabulator_select.js"></script>
<script src="permission.js?v=<?= (int)@filemtime(__DIR__ . '/permission.js') ?>"></script>
<script>document.addEventListener('DOMContentLoaded', () => rjPermUsers.init(document.getElementById('rjpermUsers')));</script>
</body>
</html>
