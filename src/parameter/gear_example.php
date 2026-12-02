<?php
/**
 * Example of the gear. Open it in the browser next to index.php. The gear of the Edit permission is red, the read only one is not.
 * The permission that really counts is the one the context gives to api.php (the dialog edits or only views accordingly):
 * here Parameter::init is called twice only to show both gears.
 */
$error = '';
try {
    $context = require __DIR__ . '/../common/context.php';
    if(($context['sql'] ?? null) === null)
        throw new LogicException('no sql in the context');
    // The sample parameters of the examples. Every load inserts them when missing; when they exist only the definition is refreshed:
    // the value, units, thresholds and who edited it last are what the user typed and stay.
    $qb = new Ocallit\Sqler\QueryBuilder(false); // false: ON DUPLICATE KEY UPDATE col=VALUES(col), works on MariaDB and MySQL 5.7+
    $keepWhatTheUserEdited = ['value', 'units', 'warn_min', 'warn_max', 'crit_min', 'crit_max', 'last_modified', 'last_modified_by'];
    $samples = [
      ['parameter' => 'article_auto_publish', 'label' => 'Days before an article is published', 'description' => "An article waits this long in draft before it is published by itself.\nType 0 to publish at once.",
        'section' => 'Articles', 'subsection' => 'Publishing', 'type' => 'timeUnit', 'value' => '3', 'units' => 'day', 'min' => '0', 'max' => '365'],
      ['parameter' => 'article_page_size', 'label' => 'Articles per page', 'description' => 'How many articles the lists show.',
        'section' => 'Articles', 'subsection' => 'Listing', 'type' => 'Number', 'value' => '10', 'min' => '1', 'max' => '100'],
      ['parameter' => 'article_comments', 'label' => 'Readers can comment',
        'section' => 'Articles', 'subsection' => 'Listing', 'type' => 'YesNo', 'value' => 'Yes'],
      ['parameter' => 'article_default_sort', 'label' => 'Default sort of the lists',
        'section' => 'Articles', 'subsection' => 'Listing', 'type' => 'enum', 'value' => 'newest', 'options' => '{"newest":"Newest first","oldest":"Oldest first","title":"By title"}'],
      ['parameter' => 'oil_price_alert', 'label' => 'Oil price alert', 'description' => 'Warning and critical thresholds of the oil price. Inclusive: at or below, at or above.',
        'section' => 'Fuel', 'type' => 'Number', 'decimals' => 2, 'capture' => 'Warn & Critical', 'units' => 'USD', 'min' => '0',
        'crit_min' => '40.00', 'warn_min' => '55.00', 'warn_max' => '95.00', 'crit_max' => '120.00'],
      // Ranges: what the user captures are the thresholds, not a value. capture Critical, Warn or Warn & Critical; any one threshold is enough
      ['parameter' => 'server_temperature', 'label' => 'Server room temperature', 'description' => "Critical when the room is too cold or too hot: at or below crit_min, at or above crit_max.",
        'section' => 'Monitoring', 'type' => 'Number', 'decimals' => 1, 'capture' => 'Critical', 'crit_min' => '5.0', 'crit_max' => '35.0'],
      ['parameter' => 'queue_backlog', 'label' => 'Jobs waiting in the queue', 'description' => 'Just a critical maximum: critical at or above crit_max, no lower limit.',
        'section' => 'Monitoring', 'type' => 'Number', 'capture' => 'Critical', 'crit_max' => '1000'],
      ['parameter' => 'api_key', 'label' => 'Key of the news service', 'description' => 'Only users that can edit see it.',
        'section' => 'Articles', 'subsection' => 'Publishing', 'type' => 'string', 'value' => 'abc-123', 'secret' => 'Yes', 'max' => '64'],
    ];
    foreach($samples as $sample) {
        $insert = $qb->insert('parameter', $sample + ['last_modified_by' => 'example'], true, $keepWhatTheUserEdited);
        Parameter::ensureTable($context['sql'], fn() => $context['sql']->query($insert['query'], $insert['parameters'])); // creates the table when it is missing
    }
} catch(Throwable $e) {
    error_log('[parameter example] ' . $e);
    $error = (class_exists('Parameter', false) ? Parameter::explain($e) : 'Error reading parameters.') . "\n\n" . $e; // an example for developers: the whole exception
}
$h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
?><!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Parameter gear examples</title>
    <style>body { font: 15px/1.5 system-ui, sans-serif; max-width: 720px; margin: 24px auto; padding: 0 16px; } code { background: #f2f4f7; padding: 1px 4px; border-radius: 3px; }</style>
</head>
<body>
<h1>Parameter gear examples</h1>
<?php if($error !== ''): ?>
    <p><strong><?= $h(strtok($error, "\n")) ?></strong></p>
    <pre style="white-space: pre-wrap"><?= $h($error) ?></pre>
<?php else:
    $sql = $context['sql']; ?>

    <h2>Read only (permission R/O)</h2>
    <?php Parameter::init($sql, Parameter::READ_ONLY, './'); ?>
    <p>Section Articles <?= Parameter::gear(section: 'Articles') ?> &nbsp; <code>Parameter::gear(section: 'Articles')</code></p>
    <p>Subsection <?= Parameter::gear(section: 'Articles', subsection: 'Publishing', label: 'Publishing') ?> &nbsp; <code>Parameter::gear(section: 'Articles', subsection: 'Publishing', label: 'Publishing')</code></p>

    <h2>Write (permission Edit, red)</h2>
    <?php Parameter::init($sql, Parameter::EDIT, './'); ?>
    <p>Section Articles <?= Parameter::gear(section: 'Articles') ?> &nbsp; <code>Parameter::gear(section: 'Articles')</code></p>
    <p>Some parameters <?= Parameter::gear(parameter: ['article_auto_publish', 'article_page_size'], tooltip: 'Edit the page settings') ?> &nbsp; <code>Parameter::gear(parameter: [...], tooltip: '...')</code></p>

    <h2>Ranges: warning and critical thresholds</h2>
    <p>Critical (both limits), warning and critical (all four), and only a critical maximum
        <?= Parameter::gear(parameter: ['server_temperature', 'oil_price_alert', 'queue_backlog'], label: 'Ranges', tooltip: 'Edit the thresholds') ?>
        <code>Parameter::gear(parameter: ['server_temperature', 'oil_price_alert', 'queue_backlog'], label: 'Ranges')</code></p>
    <p>What the code asks, <code>Parameter::level($name, $actual)</code> (limits are inclusive: at or below the minimum, at or above the maximum):</p>
    <table border="1" cellpadding="4" cellspacing="0">
        <tr><th>Parameter</th><th>Actual</th><th>Level</th><th>Reason</th></tr>
        <?php foreach(['server_temperature' => [2, 5, 20, 35], 'oil_price_alert' => [30, 50, 80, 100, 130], 'queue_backlog' => [10, 999, 1000]] as $name => $actuals)
            foreach($actuals as $actual): $level = Parameter::level($name, $actual); ?>
            <tr><td><?= $h($name) ?></td><td><?= $actual ?></td><td><strong><?= $h($level['code']) ?></strong></td><td><?= $h($level['reason']) ?></td></tr>
        <?php endforeach; ?>
    </table>

    <h2>Without PHP</h2>
    <p><button type="button" class="rjparam-gear" data-rjparam-filter='{"section":"Articles"}' aria-label="Parameters" title="Parameters">Settings</button>
        <code>data-rjparam-filter='{"section":"Articles"}'</code> (load <code>parameter.css</code> and <code>parameter.js</code>)</p>
<?php endif; ?>
</body>
</html>
