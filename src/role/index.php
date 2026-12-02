<?php
$startupError = '';
$details = true; // see the context key 'details'
try {
    $context = require __DIR__ . '/../common/context.php';
    $details = (bool)($context['details'] ?? true); // see api.php
    if(($context['sql'] ?? null) !== null)
        Role::init($context['sql'], (string)($context['user_id'] ?? ''), './'); // this page is in the directory of the feature
} catch(Throwable $e) {
    $ref = bin2hex(random_bytes(4));
    error_log("[role $ref] " . $e);
    $startupError = (class_exists('Role', false) ? Role::explain($e) : 'Error reading roles.') . " (ref $ref)" . ($details ? "\n\n" . $e : '');
}
if($startupError !== '') {
    http_response_code(500);
    exit('<!DOCTYPE html><meta charset="UTF-8"><title>Roles</title><p><strong>' . htmlspecialchars(strtok($startupError, "\n"), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '</strong></p>'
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
    <title>Roles</title>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/css/tabulator.min.css">
    <link rel="stylesheet" href="../tabulator/tabulator_select.css">
    <link rel="stylesheet" href="role.css?v=<?= (int)@filemtime(__DIR__ . "/role.css") ?>">
    <link rel="stylesheet" href="../history/history.css">
    <?php /* the user-classifier of the buttons of the tables: clasificame is the sibling feature, ../clasificame/src/ */ ?>
    <?= Role::assetsAssign() ?>
</head>
<body class="rjrole-page">
<main class="rjrole-main">
    <h1>Roles</h1>
    <div id="rjrolePage"></div>
</main>
<script src="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/js/tabulator.min.js"></script>
<script src="../tabulator/tabulator_select.js"></script>
<script src="role.js?v=<?= (int)@filemtime(__DIR__ . "/role.js") ?>"></script>
<?php /* assetsAssign() above sent the clasificame scripts with defer: they run before DOMContentLoaded, so the page init waits for it */ ?>
<script>document.addEventListener('DOMContentLoaded', () => rjRolePage.init(document.getElementById('rjrolePage')));</script>
</body>
</html>
