<?php

declare(strict_types=1);

use Ocallit\Sqler\SqlExecutor;

/**
 * Send the complete category tree as a flat list. The caller supplies the
 * project's SqlExecutor and handles authentication, authorization and errors.
 */
function categoryTreeJson(SqlExecutor $sql): void
{
    $categories = $sql->array(
        'SELECT category_id, parent_id, category, active, icon, class, sort_order, since FROM category'
    );

    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['category' => $categories], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
}
