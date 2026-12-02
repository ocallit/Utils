<?php
/** The deleted records of a table (hard deletes: their values are in <table>_hist). deleted.php?table=permission_user, the tables are the context key history_tables (common/context.php) */
$h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
$details = true; // see the context key 'details'
try {
    $context = require __DIR__ . '/../common/context.php';
    $details = (bool)($context['details'] ?? true);
    $allowed = true; // every user. A website that wants to restrict who sees the deleted records replaces the true with its own check: this feature depends on no other
    $tables = is_array($context['history_tables'] ?? null) ? $context['history_tables'] : []; // the only tables that may be asked, see context.php
} catch(Throwable $e) {
    $ref = bin2hex(random_bytes(4));
    error_log("[history $ref] " . $e);
    http_response_code(500);
    exit('<!DOCTYPE html><meta charset="UTF-8"><title>' . $h(History::t('History')) . '</title><p><strong>' . $h(History::t('Error reading the history (ref {ref})', ['ref' => $ref])) . '</strong></p>' . ($details ? '<pre>' . $h((string)$e) . '</pre>' : ''));
}
if(!$allowed) {
    http_response_code(403);
    exit(History::t('Not allowed'));
}
$table = is_string($_GET['table'] ?? null) ? $_GET['table'] : '';
?><!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title><?= $h(History::t('Deleted records')) ?></title>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/css/tabulator.min.css">
    <link rel="stylesheet" href="history.css?v=<?= (int)@filemtime(__DIR__ . '/history.css') ?>">
</head>
<body class="rjhist-page">
<main class="rjhist-main">
<?php if(isset($tables[$table])): ?>
    <h1><?= $h((string)$tables[$table]['title']) ?></h1>
    <p><a href="deleted.php"><?= $h(History::t('Other deleted records')) ?></a></p>
    <div id="rjhistDeleted"></div>
<?php else: ?>
    <h1><?= $h(History::t('Deleted records')) ?></h1>
    <ul><?php foreach($tables as $name => $definition): ?>
        <li><a href="deleted.php?table=<?= $h(rawurlencode((string)$name)) ?>"><?= $h((string)$definition['title']) ?></a></li>
    <?php endforeach; ?></ul>
<?php endif; ?>
</main>
<?php if(isset($tables[$table])): ?>
<script src="https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.0/dist/js/tabulator.min.js"></script>
<script src="history.js?v=<?= (int)@filemtime(__DIR__ . '/history.js') ?>"></script>
<script>rjHistDeleted.init(document.getElementById('rjhistDeleted'), <?= json_encode($table) ?>, <?= json_encode(History::$words, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP) ?>);</script>
<?php endif; ?>
</body>
</html>
