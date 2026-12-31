<?php
/** @noinspection PhpUnused */

/** @noinspection PhpRedundantOptionalArgumentInspection */

namespace Ocallit\Utils;

use RuntimeException;
use Ocallit\Sqler\SqlExecutor;


class SqlRunnner {
    protected SqlExecutor $sqlExecutor;
    public  function runSqlCommands(string $filePath): void {
        $script = file_get_contents($filePath);
        if($script === false)
            throw new RuntimeException("$filePath was not found next");
        foreach(self::normalizeStatement($script, $this->sqlExecutor->collationAiCi()) as $statement)
            $this->sqlExecutor->query($statement);
    }

    protected static function normalizeStatement(string $script, string $collation): array {
        // remove comments
        $script = preg_replace('/^\s*--.*$/m', '', $script);
        $script = preg_replace('/\/\/.*$/m', '', $script);
        // correct coallition
        $script = str_replace('utf8mb4_unicode_ci', $collation, $script);
        return array_values(array_filter(array_map('trim', preg_split('/;\s*(?:\n|$)/', $script))));
    }

    public function serverInfo(): array {
        if ($this->serverInfo !== null) {
            return $this->serverInfo;
        }
        $row = $this->row('SELECT VERSION() AS version, @@version_comment AS comment');
        return $this->serverInfo = SqlUtils::parseServerVersion(
            (string)($row['version'] ?? ''),
            (string)($row['comment'] ?? '')
        );
    }

    public static function parseServerVersion(string $raw, string $comment = ''): array {
        $raw = trim($raw);
        $hasMariaPrefix = (bool)preg_match('/^5\.5\.5-(?=\d)/', $raw);
        $isMariaDb = $hasMariaPrefix
            || stripos($raw, 'mariadb') !== false
            || stripos($comment, 'mariadb') !== false;

        $numbers = $hasMariaPrefix ? substr($raw, 6) : $raw;
        preg_match('/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/', $numbers, $match);

        $major = (int)($match[1] ?? 0);
        $minor = (int)($match[2] ?? 0);
        $patch = (int)($match[3] ?? 0);

        return [
            'type'    => $isMariaDb ? 'mariadb' : 'mysql',
            'version' => "$major.$minor.$patch",
            'major'   => $major,
            'minor'   => $minor,
            'patch'   => $patch,
            'raw'     => $raw,
        ];
    }

    public static function convertGeneratedColumnsToMariaDb(string $sql, array $serverInfo): string {
        if (($serverInfo['type'] ?? 'mysql') !== 'mariadb') {
            return $sql;
        }

        $version = $serverInfo['version'] ?? '0.0.0';
        $isLegacy = version_compare($version, '10.2.0', '<');

        // 1. Replace MySQL JSON shorthand operators inside or outside generated columns
        $sql = preg_replace(
            '/(`?[a-zA-Z_][a-zA-Z0-9_]*`?)\s*->>\s*(\'(?:\\\\.|[^\'\\\\])*\')/',
            'JSON_UNQUOTE(JSON_EXTRACT($1, $2))',
            $sql
        );
        $sql = preg_replace(
            '/(`?[a-zA-Z_][a-zA-Z0-9_]*`?)\s*->\s*(\'(?:\\\\.|[^\'\\\\])*\')/',
            'JSON_EXTRACT($1, $2)',
            $sql
        );

        // 2. For MariaDB < 10.2.0: drop "GENERATED ALWAYS" and rename "STORED" -> "PERSISTENT"
        if ($isLegacy) {
            $sql = preg_replace_callback(
                '/(?:(\bGENERATED\s+ALWAYS\s+))?\bAS\s*(\((?:[^()\'"]+|\'(?:\\\\.|[^\'\\\\])*\'|"(?:\\\\.|[^"\\\\])*"|(?2))*\))(?:\s+(VIRTUAL|STORED)\b)?/i',
                static function (array $m): string {
                    if ($m[1] === '' && ($m[3] ?? '') === '') {
                        return $m[0]; // Ignore non-generated AS (...) blocks like CTEs
                    }
                    $storage = strtoupper($m[3] ?? '');
                    if ($storage === 'STORED') {
                        $storage = 'PERSISTENT';
                    }
                    return 'AS ' . $m[2] . ($storage !== '' ? ' ' . $storage : '');
                },
                $sql
            );
        }

        return $sql;
    }

    public static function convertJsonColumnsToMariaDb(string $sql, array $serverInfo): string {
        if (($serverInfo['type'] ?? 'mysql') !== 'mariadb') {
            return $sql;
        }

        $version        = $serverInfo['version'] ?? '0.0.0';
        $colType        = version_compare($version, '10.2.7', '>=') ? 'JSON' : 'LONGTEXT';
        $hasJsonFuncs   = version_compare($version, '10.2.3', '>=');
        $hasTextDefault = version_compare($version, '10.2.1', '>=');

        $sq = "'(?:\\\\.|''|[^'\\\\])*'";
        $dq = '"(?:\\\\.|""|[^"\\\\])*"';
        $bt = '`(?:``|[^`])*`';

        // Skip quoted strings and SQL comments so "foo JSON" inside a COMMENT is ignored
        $skip = "(?:$sq|$dq|/\\*.*?\\*/|(?:--|#)[^\\r\\n]*)(*SKIP)(*F)";

        $outerPattern = "/$skip|(?<![\\w`])($bt|[a-zA-Z_][a-zA-Z0-9_]*)\\s+\\bJSON\\b((?:[^,()'\"`]+|$sq|$dq|$bt|(\\((?:[^()'\"`]+|$sq|$dq|$bt|(?3))*\\)))*)/is";

        return preg_replace_callback(
            $outerPattern,
            static function (array $m) use ($colType, $hasJsonFuncs, $hasTextDefault, $sq, $dq, $bt): string {
                $col  = $m[1];
                $tail = $m[2];

                // Skip CAST(x AS JSON) and stored routine RETURNS JSON
                if (in_array(strtoupper(trim($col, '`')), ['AS', 'RETURNS', 'RETURN'], true)) {
                    return $m[0];
                }

                // Skip quoted strings in the column tail so COMMENT "DEFAULT '[]'" is untouched
                $tailPattern = "/(?:$sq|$dq|$bt)(*SKIP)(*F)|\\s+\\bDEFAULT\\s+(?:(NULL)|(\\((?:[^()'\"`]+|$sq|$dq|$bt|(?2))*\\))|($sq)|($dq)|([a-zA-Z_][a-zA-Z0-9_]*\\s*\\((?:[^()'\"`]+|$sq|$dq|$bt|(?6))*\\)))/i";

                // Use a balanced-paren group for bare function calls like DEFAULT JSON_ARRAY(1, 2)
                $tailPattern = "/(?:$sq|$dq|$bt)(*SKIP)(*F)|\\s+\\bDEFAULT\\s+(?:(NULL)|(\\((?:[^()'\"`]+|$sq|$dq|$bt|(?2))*\\))|($sq)|($dq)|([a-zA-Z_][a-zA-Z0-9_]*\\s*(\\((?:[^()'\"`]+|$sq|$dq|$bt|(?6))*\\))))/i";

                $tail = preg_replace_callback(
                    $tailPattern,
                    static function (array $d) use ($hasJsonFuncs, $hasTextDefault, $sq, $dq): string {
                        if (($d[1] ?? '') !== '') {
                            return ' DEFAULT NULL';
                        }
                        if (!$hasTextDefault) {
                            return ''; // MariaDB before 10.2.1 forbids non-NULL DEFAULT on LONGTEXT
                        }

                        // Plain string literal (single- or double-quoted)
                        if (($d[3] ?? '') !== '' || ($d[4] ?? '') !== '') {
                            return ' DEFAULT ' . self::normalizeJsonLiteral($d[3] !== '' ? $d[3] : $d[4]);
                        }

                        // Parenthesized expression (unwrap nested outer parens) or bare function call
                        $expr = ($d[2] ?? '') !== ''
                            ? self::unwrapOuterParens($d[2])
                            : trim($d[5] ?? '');

                        if (preg_match('/^JSON_ARRAY\s*\(\s*\)$/i', $expr)) {
                            return " DEFAULT '[]'";
                        }
                        if (preg_match('/^JSON_OBJECT\s*\(\s*\)$/i', $expr)) {
                            return " DEFAULT '{}'";
                        }

                        // mysqldump / SHOW CREATE TABLE: (_utf8mb4'[]') or (CAST(_utf8mb4'{}' AS JSON))
                        if (preg_match("/^(?:CAST\\s*\\(\\s*)?(?:_[a-zA-Z0-9_]+)?($sq|$dq)(?:\\s+AS\\s+JSON\\s*\\))?$/i", $expr, $lit)) {
                            return ' DEFAULT ' . self::normalizeJsonLiteral($lit[1]);
                        }

                        // Strip unsupported JSON_* functions on MariaDB 10.2.1–10.2.2
                        if (!$hasJsonFuncs && preg_match('/\bJSON_/i', $expr)) {
                            return '';
                        }

                        return ' DEFAULT (' . $expr . ')';
                    },
                    $tail
                ) ?? $tail;

                return $col . ' ' . $colType . $tail;
            },
            $sql
        ) ?? $sql;
    }

    private static function normalizeJsonLiteral(string $literal): string {
        $quote = $literal[0];
        $inner = substr($literal, 1, -1);

        if ($quote === '"') {
            $inner = str_replace(['\\"', '""'], '"', $inner);
        } else {
            $inner = str_replace(["\\'", "''"], "'", $inner);
        }

        $trimmed = trim($inner);
        if (preg_match('/^\[\s*\]$/', $trimmed)) {
            return "'[]'";
        }
        if (preg_match('/^\{\s*\}$/', $trimmed)) {
            return "'{}'";
        }

        return "'" . str_replace("'", "\\'", $inner) . "'";
    }

    private static function unwrapOuterParens(string $expr): string {
        $expr = trim($expr);

        while (str_starts_with($expr, '(') && str_ends_with($expr, ')')) {
            $len   = strlen($expr);
            $depth = 0;
            $quote = null;
            $wraps = true;

            for ($i = 0; $i < $len; $i++) {
                $ch = $expr[$i];
                if ($quote !== null) {
                    if ($ch === '\\') {
                        $i++;
                    } elseif ($ch === $quote) {
                        if ($i + 1 < $len && $expr[$i + 1] === $quote) {
                            $i++; // Escaped '' or ""
                        } else {
                            $quote = null;
                        }
                    }
                    continue;
                }

                if ($ch === "'" || $ch === '"') {
                    $quote = $ch;
                } elseif ($ch === '(') {
                    $depth++;
                } elseif ($ch === ')') {
                    $depth--;
                    if ($depth === 0 && $i < $len - 1) {
                        $wraps = false; // Closes before the end, e.g. (a) + (b)
                        break;
                    }
                }
            }

            if (!$wraps || $depth !== 0) {
                break;
            }
            $expr = trim(substr($expr, 1, -1));
        }

        return $expr;
    }

}