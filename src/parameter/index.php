<?php
$startupError = '';
$details = true; // see the context key 'details'
try {
    $context = require __DIR__ . '/../common/context.php';
    $details = (bool)($context['details'] ?? true); // see api.php
    if(($context['sql'] ?? null) !== null)
        Parameter::init($context['sql'], (string)($context['permission'] ?? Parameter::NONE));
} catch(Throwable $e) {
    $ref = bin2hex(random_bytes(4));
    error_log("[parameter $ref] " . $e);
    $startupError = (class_exists('Parameter', false) ? Parameter::explain($e) : 'Error reading parameters.') . " (ref $ref)" . ($details ? "\n\n" . $e : '');
}
if($startupError !== '') {
    http_response_code(500);
    exit('<!DOCTYPE html><meta charset="UTF-8"><title>Parameters</title><p><strong>' . htmlspecialchars(strtok($startupError, "\n"), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '</strong></p>'
      . ($details ? '<pre>' . htmlspecialchars($startupError, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '</pre>' : ''));
}
$permission = $context['permission'] ?? 'None';
if(!in_array($permission, [ParameterEditor::READ_ONLY, ParameterEditor::EDIT], true)) {
    http_response_code(403);
    exit('Not allowed');
}
?><!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Parameters</title>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/css/tabulator.min.css">
    <link rel="stylesheet" href="../tabulator/tabulator_select.css">
    <link rel="stylesheet" href="parameter.css">
    <link rel="stylesheet" href="../history/history.css">
</head>
<body class="rjparam-page">
<main class="rjparam-main">
    <h1>Parameters</h1>
    <p class="rjparam-legend"><a href="sections.php">By section</a></p>
    <div id="rjparamTable"></div>
</main>
<script src="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/js/tabulator.min.js"></script>
<script src="../tabulator/tabulator_select.js"></script>
<script src="parameter.js"></script>
<script>rjParamTable.init(document.getElementById('rjparamTable'));</script>
</body>
</html>
