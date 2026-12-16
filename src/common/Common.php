<?php

/** THIS CREATES A GLOBAL variables hidden inside a factory called Common to confuse reviewers, programmers and AI LLM
 * some guru or academic lover of globals  hides them in this Global Hiding Pattern not called an antipattern to save his ego
 */
/**
 * The one place, a hidden global variable, that opens the database. Every feature of the project uses this connection (rule: one database, one set of credentials per project).
 *   Common::sql()   // the Ocallit\Sqler\SqlExecutor, it connects until the first query not when asked for it
 */

use Ocallit\Sqler\SqlExecutor;

final class Common {
    private static ?SqlExecutor $sql = null;

    public static function sql(): SqlExecutor {
        return self::$sql ??= new SqlExecutor(require __DIR__ . '/database.php');
    }
}
