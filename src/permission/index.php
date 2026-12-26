<?php
$startupError = '';
$details = true; // see the context key 'details'
try {
    $context = require __DIR__ . '/../common/context.php';
    $details = (bool)($context['details'] ?? true); // see api.php
    if(($context['sql'] ?? null) !== null)
        Permiso::init($context['sql'], (string)($context['user_id'] ?? ''));
} catch(Throwable $e) {
    error_log('[permission] ' . $e);
    $startupError = ($e instanceof mysqli_sql_exception && in_array($e->getCode(), [2002, 2003, 2006, 2013, 1044, 1045, 1049], true) ? "Error: can't connect to the database." : 'Error reading permissions.') . ($details ? "\n\n" . $e : '');
}
if($startupError !== '') {
    http_response_code(500);
    exit('<!DOCTYPE html><meta charset="UTF-8"><title>Permissions</title><p><strong>' . htmlspecialchars(strtok($startupError, "\n"), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '</strong></p>'
      . ($details ? '<pre>' . htmlspecialchars($startupError, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '</pre>' : ''));
}
if(!Permiso::mayReadPermissions()) { // Edit or R/O of the permission 'permissions'
    http_response_code(403);
    exit('Not allowed');
}
?><!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Permissions</title>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/css/tabulator.min.css">
    <link rel="stylesheet" href="../tabulator_select/tabulator_select.css">
    <link rel="stylesheet" href="permission.css?v=<?= (int)@filemtime(__DIR__ . '/permission.css') ?>">
    <link rel="stylesheet" href="./../history/history.css">
    <?php /* the user-classifier of the buttons of the table: clasificame is the sibling feature, ../clasificame/src/ */ ?>
    <link rel="stylesheet" href="./../clasificame/src/clasificador.css"><link rel="stylesheet" href="../clasificame/src/clasificador_tabs.css">
    <script src="https://cdn.jsdelivr.net/npm/sortablejs@1.15.2/Sortable.min.js" defer></script>
    <script src="./../clasificame/src/clasificador.js" defer></script><script src="../clasificame/src/clasificador_tabs.js" defer></script>
</head>
<body>
<main class="rjperm-main">
    <h1>Permissions</h1>
    <p><a href="users.php">Users and their permissions</a> · <a href="defined.php">The defined permissions: assign users to them</a></p>
    <div id="rjpermTable"></div>
</main>
<script src="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/js/tabulator.min.js"></script>
<script src="./../tabulator_select/tabulator_select.js"></script>
<script src="permission.js?v=<?= time() ?>"></script>
<?php /* the clasificame scripts of the head with defer: they run before DOMContentLoaded, so the table init waits for it */ ?>
<script>document.addEventListener('DOMContentLoaded', () => rjPermTable.init(document.getElementById('rjpermTable')));</script>
</body>
</html>
