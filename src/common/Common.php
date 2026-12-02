<?php
/**
 * The one place that opens the database. Every feature of the project uses this connection (rule: one database, one set of credentials per project).
 *   Common::sql()   // the Ocallit\Sqler\SqlExecutor, connects on its first query
 */

use Ocallit\Sqler\SqlExecutor;

final class Common {
    private static ?SqlExecutor $sql = null;

    public static function sql(): SqlExecutor {
        return self::$sql ??= new SqlExecutor(require __DIR__ . '/database.php');
    }
}
