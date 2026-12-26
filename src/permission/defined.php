<?php


try {
    $context = require __DIR__ . '/../common/context.php';
    $details = (bool)($context['details'] ?? true); // see api.php
    if(($context['sql'] ?? null) !== null) {
        Permiso::init($context['sql'], (string)($context['user_id'] ?? ''));
    }
} catch(Throwable $e) {
    error_log("[permission] " . $e);
    http_response_code(500);
    exit("<!DOCTYPE html><meta charset='UTF-8'><title>Defined permissions</title><p><strong>Error</strong></p><pre>$e</pre>");
}
if(Permiso::has(Permiso::MANAGE_PERMISSIONS, Permiso::NO_PERMISSION)) {
    http_response_code(403);
    exit('Sin Permisos');
}
?><!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Defined permissions</title>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/css/tabulator.min.css">
    <link rel="stylesheet" href="../tabulator_select/tabulator_select.css">
    <link rel="stylesheet" href="permission.css?v=<?= (int)@filemtime(__DIR__ . '/permission.css') ?>">
    <?php /* the user-classifier of the buttons of the table: clasificame is the sibling feature, ../clasificame/src/ */ ?>
    <link rel="stylesheet" href="../clasificame/src/clasificador.css"><link rel="stylesheet" href="../clasificame/src/clasificador_tabs.css">
    <script src="https://cdn.jsdelivr.net/npm/sortablejs@1.15.2/Sortable.min.js" defer></script>
    <script src="../clasificame/src/clasificador.js" defer></script><script src="../clasificame/src/clasificador_tabs.js" defer></script>
</head>
<body class="rjperm-page">
<main class="rjperm-main">
    <h1>Defined permissions</h1>
    <p><a href="./">The permissions of each user</a></p>
    <div id="rjpermTable"></div>
</main>
<script src="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/js/tabulator.min.js"></script>
<script src="../tabulator_select/tabulator_select.js"></script>
<script src="permission.js?v=<?= (int)@filemtime(__DIR__ . "/permission.js") ?>"></script>
<?php /* the clasificame scripts of the head with defer: they run before DOMContentLoaded, so the table init waits for it */ ?>
<script>document.addEventListener('DOMContentLoaded', () => rjPermDefined.init(document.getElementById('rjpermTable')));</script>
</body>
</html>
