<?php
/**
 * Read only, static access to the parameters.
 * The whole table is read once, lazily, on first use and cached for the duration of the php request.
 *
 *   Parameter::init($sqlExecutor, Parameter::EDIT, '/parameter/');  // once, at bootstrap: the user's permission (R/O, Edit, anything else is None), url of this directory
 *   Parameter::value('timeout', 'second')        // typed value converted to the unit asked (time units): 1 minute -> 60. Without unit: as stored
 *   Parameter::param('timeout')                  // the whole row or null
 *   Parameter::get('article_auto_publish', 3)    // string|default
 *   Parameter::typed('article_auto_publish', 3)  // int|float|DateTimeImmutable|bool|array|string|default
 *   Parameter::label('x'), Parameter::units('x'), Parameter::row('x')
 *   Parameter::section('Articles', 'Publishing', true)
 *   Parameter::range('oil_price')          // ['crit_min'=>, 'warn_min'=>, 'warn_max'=>, 'crit_max'=>] typed, null = not set. null when capture is Value
 *   Parameter::level('oil_price', 87.5)    // ['code' => OK|WARN_LOW|WARN_HIGH|CRIT_LOW|CRIT_HIGH|NO_RANGE, 'reason', 'data']
 *   Parameter::gear(section: 'Articles', subsection: 'Publishing', parameter: ['a', 'b'], label: 'Settings', tooltip: '...')  // all optional; gear button that opens the dialog, '' when the permission is None
 *   Parameter::assets()                    // css and js links, once per page. gear() adds them if you did not
 *
 * Missing parameter, NULL or '' value returns $default (null by default). The editor stores '' for an empty value, developers may insert NULL; both are the same.
 * Names, sections and subsections are case and accent insensitive.
 */

use Ocallit\Sqler\SqlExecutor;

class Parameter {
    public const NONE = 'None';
    public const READ_ONLY = 'R/O';
    public const EDIT = 'Edit';

    public const BOUNDS = ['crit_min', 'warn_min', 'warn_max', 'crit_max']; // in the order they must be
    /** capture => the bounds the user fills */
    public const CAPTURE = ['Value' => [], 'Warn' => ['warn_min', 'warn_max'], 'Critical' => ['crit_min', 'crit_max'], 'Warn & Critical' => self::BOUNDS];

    protected static ?SqlExecutor $sql = null;
    protected static ?array $rows = null;
    protected static string $permission = self::NONE;
    protected static string $url = '/parameter/';
    protected static bool $assetsSent = false;

    /** @param string $permission R/O, Edit, anything else is None. @param string $url where this directory is served, for the css and js links */
    public static function init(SqlExecutor $sql, string $permission = self::NONE, string $url = '/parameter/'): void {
        self::$sql = $sql;
        self::$rows = null;
        self::$permission = in_array($permission, [self::READ_ONLY, self::EDIT], true) ? $permission : self::NONE;
        self::$url = rtrim($url, '/') . '/';
    }

    public static function permission(): string {
        return self::$permission;
    }

    /** link and script tags for parameter.css and parameter.js, once per page. '' when the permission is None */
    public static function assets(): string {
        if(self::$assetsSent || self::$permission === self::NONE)
            return '';
        self::$assetsSent = true;
        $url = htmlspecialchars(self::$url, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        return '<link rel="stylesheet" href="' . $url . 'parameter.css"><script src="' . $url . 'parameter.js" defer></script>';
    }

    /**
     * Gear button that opens the parameters dialog. '' when the permission is None. The css and js links are added only by the first call on a page.
     * All filters optional, none: all parameters. '' means not filtered. Each is a name or a list of names, case and accent insensitive.
     * @param string|array $section Group, e.g. 'Articles'
     * @param string|array $subsection Subgroup, e.g. 'Publishing'
     * @param string|array $parameter Parameter name(s), e.g. ['article_auto_publish', 'article_page_size']
     * @param string $label Text shown beside the icon, '' icon only
     * @param string $tooltip Mouse hover text, default View parameters / Edit parameters
     */
    public static function gear(string|array $section = '', string|array $subsection = '', string|array $parameter = '', string $label = '', string $tooltip = ''): string {
        if(self::$permission === self::NONE)
            return '';
        $data = ['mode' => self::$permission === self::EDIT ? 'edit' : 'view']; // what this gear promises: the dialog is read only for R/O
        foreach(['section' => $section, 'subsection' => $subsection, 'parameter' => $parameter] as $key => $v) {
            if(is_array($v))
                $v = array_values(array_map('strval', $v));
            if($v !== '' && $v !== [])
                $data[$key] = $v;
        }
        $h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $tooltip = $tooltip !== '' ? $tooltip : (self::$permission === self::EDIT ? 'Edit parameters' : 'View parameters');
        return self::assets() . '<button type="button" class="rjparam-gear' . (self::$permission === self::EDIT ? ' rjparam-gear-edit' : '') . '" data-rjparam-filter="' . $h(json_encode((object)$data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE))
          . '" aria-label="' . $h($label !== '' ? $label : $tooltip) . '" title="' . $h($tooltip) . '">'
          . '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>' . ($label !== '' ? '<span class="rjparam-gear-label">' . $h($label) . '</span>' : '') . '</button>';
    }

    /**
     * What happened, short, for the user: "Error: can't connect to the database." or "Error reading parameters." / "Error writing parameters.".
     * The exception itself goes to the log and, for the users allowed to see it, to the reply (see api.php).
     * @param string $doing reading or writing
     */
    public static function explain(Throwable $e, string $doing = 'reading'): string {
        if($e instanceof mysqli_sql_exception && in_array($e->getCode(), [2002, 2003, 2006, 2013, 1044, 1045, 1049], true))
            return "Error: can't connect to the database.";
        return "Error $doing parameters.";
    }

    /**
     * Runs $query; when it fails because the parameter table does not exist, creates the table (createTable()) and runs it once more.
     * Nothing is asked of the database when the table is there.
     * @throws mysqli_sql_exception any other failure, and a failure to create the table (e.g. the database user cannot CREATE)
     */
    public static function ensureTable(SqlExecutor $sql, callable $query): mixed {
        try {
            return $query();
        } catch(mysqli_sql_exception $e) {
            if(!$sql->is_last_error_table_not_found())
                throw $e;
        }
        self::createTable($sql);
        return $query();
    }

    /**
     * Creates the parameter table from parameter.sql, with the utf8mb4 collation that ignores accents and case that this server has:
     * utf8mb4_0900_ai_ci on MySQL 8.0.1+, utf8mb4_unicode_ci on older MySQL and on MariaDB (SqlExecutor::collationAiCi() of Sqler).
     * A Sqler without that method gets utf8mb4_unicode_ci, which every server has.
     */
    public static function createTable(SqlExecutor $sql): void {
        $script = file_get_contents(__DIR__ . '/parameter.sql');
        if($script === false)
            throw new RuntimeException('parameter.sql was not found next to Parameter.php');
        $collation = method_exists($sql, 'collationAiCi') ? $sql->collationAiCi() : 'utf8mb4_unicode_ci';
        foreach(self::createTableStatements($script, $collation) as $statement)
            $sql->query($statement);
    }

    /**
     * The statements of parameter.sql without its comments, with $collation instead of utf8mb4_unicode_ci. parameter.sql stays the one place
     * of the table definition, and still runs by hand.
     * @return string[]
     */
    public static function createTableStatements(string $script, string $collation): array {
        if(!preg_match('/^[a-z0-9_]+$/', $collation))
            throw new InvalidArgumentException("Not a collation name: $collation");
        $script = preg_replace('/^\s*--.*$/m', '', $script);
        $script = str_replace('utf8mb4_unicode_ci', $collation, $script);
        return array_values(array_filter(array_map('trim', preg_split('/;\s*(?:\n|$)/', $script))));
    }

    /** Forget the cache, next read goes to the database. */
    public static function flush(): void {
        self::$rows = null;
    }

    /** Case and accent insensitive key */
    public static function key(string $name): string {
        if(class_exists('Normalizer'))
            $name = Normalizer::normalize($name, Normalizer::FORM_D) ?: $name;
        return mb_strtolower(preg_replace('/\p{Mn}/u', '', $name));
    }

    /** Seconds in each time unit that converts exactly. Month and year have no fixed length in days: they only convert between themselves */
    protected const SECONDS = ['second' => 1, 'minute' => 60, 'hour' => 3600, 'day' => 86400];
    protected const MONTHS = ['month' => 1, 'year' => 12];

    /** The time units, shortest first: second, minute, hour, day, month, year */
    public static function timeUnits(): array {
        return array_merge(array_keys(self::SECONDS), array_keys(self::MONTHS));
    }

    /**
     * Typed value, in the unit asked when one is given: value('timeout', 'second') is 60 when timeout is 1 minute. Whole results are int.
     * $default when missing, NULL or '' (no conversion). Unit names are the ones of the units ENUM, one for each: second, minute, hour, day, month, year.
     * @throws InvalidArgumentException when the parameter is not a Number or its units cannot be converted to $unit (e.g. USD to sec, minute to month)
     */
    public static function value(string $name, string $unit = '', mixed $default = null): mixed {
        $row = self::row($name);
        if($unit === '' || $row === null || ($row['value'] ?? '') === '')
            return self::typed($name, $default);
        if(!in_array($row['type'], ['Number', 'timeUnit'], true))
            throw new InvalidArgumentException("$name is not a Number, it cannot be converted to $unit");
        return self::convert(self::cast($row), $row['units'], $unit);
    }

    /** @throws InvalidArgumentException when the units are not the same and not both time units (or both month, year) */
    public static function convert(int|float $value, string $from, string $to): int|float {
        if($from === $to)
            return $value;
        foreach([self::SECONDS, self::MONTHS] as $scale) {
            if(isset($scale[$from], $scale[$to])) {
                $converted = round($value * $scale[$from] / $scale[$to], 10);
                return $converted == (int)$converted ? (int)$converted : $converted;
            }
        }
        throw new InvalidArgumentException("Cannot convert '$from' to '$to'");
    }

    /** @return array|null the whole parameter row or null when it does not exist */
    public static function param(string $name): ?array {
        return self::row($name);
    }

    /** @return array|null the whole parameter row or null when it does not exist */
    public static function row(string $name): ?array {
        return self::rows()[self::key($name)] ?? null;
    }

    /** @return mixed value as string, $default when missing, NULL or '' */
    public static function get(string $name, mixed $default = null): mixed {
        $value = self::row($name)['value'] ?? '';
        return $value === '' ? $default : $value;
    }

    /** @return mixed value casted to its type, $default when missing, NULL or '' */
    public static function typed(string $name, mixed $default = null): mixed {
        $row = self::row($name);
        if($row === null || ($row['value'] ?? '') === '')
            return $default;
        return self::cast($row);
    }

    public static function label(string $name, string $default = ''): string {
        return self::row($name)['label'] ?? $default;
    }

    public static function units(string $name, string $default = ''): string {
        return self::row($name)['units'] ?? $default;
    }

    /**
     * All parameters of a section, or of a section and subsection.
     * $section '' : every section. $subsection null or '': every subsection of the section (no filter).
     * @return array<string, array{label:string, value:mixed, units:string}> keyed by parameter name
     */
    public static function section(string $section, ?string $subsection = null, bool $typed = false): array {
        $out = [];
        $section = self::key($section);
        $subsection = ($subsection === null || $subsection === '') ? null : self::key($subsection);
        foreach(self::rows() as $row) {
            if($section !== '' && self::key($row['section']) !== $section)
                continue;
            if($subsection !== null && self::key($row['subsection']) !== $subsection)
                continue;
            $value = $row['value'] ?? '';
            $out[$row['parameter']] = [
              'label' => $row['label'],
              'value' => ($typed && $value !== '') ? self::cast($row) : $value,
              'units' => $row['units'],
            ];
        }
        return $out;
    }

    /** Value, Warn, Critical or Warn & Critical. enum and set are always Value */
    public static function capture(array $row): string {
        $capture = $row['capture'] ?? 'Value';
        return (isset(self::CAPTURE[$capture]) && !in_array($row['type'], ['enum', 'set'], true)) ? $capture : 'Value';
    }

    /** Orderable form of a canonical text: Number and string (bounds are lengths) float, dates and times ISO text, YesNo No < Yes */
    public static function comparable(string $type, string $v): float|int|string {
        return match ($type) {
            'Date', 'Datetime', 'Time' => $v,
            'YesNo', 'NoYes' => (int)($v === 'Yes'),
            default => (float)$v,
        };
    }

    /** Thresholds casted to the parameter type (string: length as int), null when not set. @return array<string, mixed>|null null when capture is Value */
    public static function range(string $name): ?array {
        $row = self::row($name);
        if($row === null || self::capture($row) === 'Value')
            return null;
        $out = [];
        foreach(self::BOUNDS as $bound) {
            $v = $row[$bound];
            $out[$bound] = ($v === null || $v === '') ? null : ($row['type'] === 'string' ? (int)$v : self::cast(array_merge($row, ['value' => $v])));
        }
        return $out;
    }

    /**
     * Decider: where a measured value stands against the thresholds. Pure, no I/O. Limits are inclusive: equal to a limit is past it.
     * $actual: number, DateTimeInterface, bool (YesNo, NoYes) or canonical text (dates ISO). string parameters: the text, its length is compared.
     * @return array{code:string, reason:string, data:?array{limit:mixed, actual:mixed, units:string}}
     */
    public static function level(string $name, mixed $actual): array {
        $row = self::row($name);
        $range = self::range($name);
        if($range === null)
            return ['code' => 'NO_RANGE', 'reason' => "$name has no thresholds", 'data' => null];
        $text = match (true) {
            $actual instanceof DateTimeInterface => $actual->format(['Date' => 'Y-m-d', 'Time' => 'H:i:s'][$row['type']] ?? 'Y-m-d H:i:s'),
            is_bool($actual) => $actual ? 'Yes' : 'No',
            default => trim((string)$actual),
        };
        if($row['type'] === 'Datetime') // as the editor stores it: a space, not T, and seconds
            $text = str_replace('T', ' ', strlen($text) === 16 ? "$text:00" : $text);
        elseif($row['type'] === 'Time' && strlen($text) === 5)
            $text .= ':00';
        $key = $row['type'] === 'string' ? mb_strlen($text) : self::comparable($row['type'], $text);
        $shown = $row['type'] === 'string' ? "length $key" : $text;
        $checks = [
          ['crit_min', 'CRIT_LOW', true],
          ['crit_max', 'CRIT_HIGH', false],
          ['warn_min', 'WARN_LOW', true],
          ['warn_max', 'WARN_HIGH', false],
        ];
        foreach($checks as [$bound, $code, $isMin]) {
            if($range[$bound] === null)
                continue;
            $limit = self::comparable($row['type'], $row[$bound]);
            if($isMin ? $key <= $limit : $key >= $limit)
                return [
                  'code' => $code,
                  'reason' => trim("$shown {$row['units']}") . ' is ' . ($isMin ? 'at or below' : 'at or above') . " $bound $row[$bound]",
                  'data' => ['limit' => $range[$bound], 'actual' => $actual, 'units' => $row['units']],
                ];
        }
        return ['code' => 'OK', 'reason' => 'Within thresholds', 'data' => null];
    }

    /** Number: int when decimals = 0 else float. Date, Datetime: DateTimeImmutable. YesNo, NoYes: bool. set: array. Time, enum, string: string */
    public static function cast(array $row): mixed {
        $v = $row['value'];
        if(($v ?? '') === '')
            return null;
        return match ($row['type']) {
            'Number', 'timeUnit' => ((int)$row['decimals'] === 0) ? (int)$v : (float)$v,
            'Date', 'Datetime' => date_create_immutable($v) ?: null,
            'YesNo', 'NoYes' => $v === 'Yes',
            'set' => json_decode($v, true) ?: [],
            default => $v,
        };
    }

    protected static function rows(): array {
        if(self::$rows !== null)
            return self::$rows;
        if(self::$sql === null)
            throw new LogicException('Parameter::init($sqlExecutor) must be called before reading parameters');
        self::$rows = [];
        foreach(self::ensureTable(self::$sql, fn() => self::$sql->array("SELECT * FROM `parameter` ORDER BY `section`, `subsection`, `label`")) as $row)
            self::$rows[self::key($row['parameter'])] = $row;
        return self::$rows;
    }
}
