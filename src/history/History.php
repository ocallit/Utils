<?php
/**
 * The history of one record: what Ocallit\Sqler\Historian wrote in <table>_hist, as a table the user can read and copy (Word, Excel).
 *
 *   echo History::view($sql, 'permission_user', ['user_id' => '42', 'permission_name' => 'articles'],
 *       fields: ['permission' => ['icon' => '🔑', 'color' => 'blue', 'label' => 'Permission', 'callable' => History::money(...), 'callback' => fn($before, $after, $changes, $field) => [...]]],   // see render()
 *       ignore: ['nick'],                                                  // fields that never show, besides the internal list below
 *       limit: 100,                                                        // the most recent 100 entries
 *       only: ['price', 'items.price']);                                   // only the changes to these fields ('items.price': the price of every child line), even if ignored
 *   History::entries(...)                                                  // the same as data (to answer JSON)
 *   History::fieldChanges(...)                                             // which saves added, modified or deleted each field (Historian::getFieldChanges)
 *
 * Values show formatted by Historian (see its $fieldFormat): numbers, dates, datetimes and times, by the column type (DatabaseMetadata, when the project initialized it)
 * or else by what the value looks like. The keys of a field in `fields` that do it: format ('#,##0.00' or a php date() format), decimals, commas, type; 'callable' and 'options' win.
 *
 * - The primary key is given in the order Historian was told (the order of the primary key columns of the table).
 * - Most recent first, and when there is a limit the most recent entries are the ones that show.
 * - The first entry of the record is "Created" (when the table's history starts with an insert; when it starts with an update, as the parameter table's does,
 *   it is "First recorded": the values the record had after that first change, what it was before is not known) (date, nick, the values it was created with). Every later entry shows date and time to the minute,
 *   nick, action, motive and the fields that changed (before and after). An entry where nothing but ignored fields changed is skipped.
 *   A delete is always shown, it is an event even when no field changed.
 * - Ignored fields: Historian's own (last_changed, last_changed_by, ultimo_cambio, ultimo_cambio_por, last_change, last_change_by), IGNORE below, and $ignore.
 * - Each save is one block: date, nick, action and motive once on the left, then a row per field (before, after). A field that had no value before shows "Added" in Before.
 * - Words: History::$words, the english word => its translation.
 * - Nothing to show (no history table, no entries): '' / [].
 * The table name comes from code, never from a request.
 */

use Ocallit\Sqler\DatabaseMetadata;
use Ocallit\Sqler\Historian;
use Ocallit\Sqler\SqlExecutor;
use Ocallit\Sqler\SqlUtils;

class History extends Historian {
    /** audit columns that are never a change worth showing, besides the ones Historian ignores by itself */
    public const IGNORE = ['updated_at', 'updated_by', 'modified_at', 'modified_by', 'created_at', 'created_by', 'alta_db', 'alta_por'];

    protected const ACTIONS = ['insert' => 'Created', 'update' => 'Updated', 'delete' => 'Deleted', 'first' => 'First recorded']; // action => the english word (the key of $words)
    /** the words of this screen are the keys, in english; the value is the translation: History::$words = ['Saved' => 'Guardado', 'Added' => 'Agregado', ...]. A word that is not in it shows as is */
    public static array $words = [];

    /** @var array<string, array> the `fields` of entries(), per field name */
    protected array $fields = [];

    protected const COLORS = ['red', 'green', 'amber', 'orange', 'yellow', 'blue', 'gray', 'grey'];

    /** the translation of an english word; what is not in $words shows as is. {name} in the word is replaced by $vars['name'] */
    public static function t(string $word, array $vars = []): string {
        $text = self::$words[$word] ?? $word;
        foreach($vars as $name => $value)
            $text = str_replace('{' . $name . '}', (string)$value, $text);
        return $text;
    }

    protected static function isBlank(mixed $value): bool {
        return $value === null || $value === '' || $value === [];
    }


    /** d/MMM/y HH:mm, 24 hour clock */
    public static function formatDate(string $date): string {
        $time = strtotime($date);
        return $time === false ? $date : strtr(date('d/M/Y H:i', $time), Historian::$Words); // Historian::$Words: ['Jan' => 'Ene', ...]
    }

    /**
     * @param array<string, scalar> $primaryKey column => value of the record, in the order of Historian's primary key
     * @param string[] $only only the changes to these fields count, a name or 'collection.field' ('items.price'), they win over $ignore; empty: all fields but the ignored
     * @param array<string, array> $fields how a field shows (see render()); here only the keys Historian formats with (format, decimals, commas, type, separator, decimalPoint) count
     * @return array<array{history_id: int, kind: string, action: string, motive: string, date: string, user_nick: string, changes: list<array{field: string, label: string, before: mixed, after: mixed, before_text: string, after_text: string}>, before: array, after: array}>
     *   most recent first; kind: created, changed or deleted
     */
    public static function entries(SqlExecutor $sql, string $table, array $primaryKey, array $ignore = [], int $limit = 100, array $only = [], array $fields = []): array {
        if(!preg_match('/^[A-Za-z0-9_]+$/', $table) || $primaryKey === [] || $limit < 1)
            return [];
        $history = new static($sql, $table, array_keys($primaryKey), array_merge(self::IGNORE, $ignore));
        $history->fields = $fields;
        try {
            $history->setMetadata(DatabaseMetadata::getInstance()); // the column types decide how a value shows, when the project initialized it
        } catch(RuntimeException) {
        }
        try {
            return $history->collect(array_values($primaryKey), $limit, $only);
        } catch(mysqli_sql_exception $e) {
            if($sql->is_last_error_table_not_found())
                return []; // nothing was ever written
            throw $e;
        }
    }

    /**
     * @param array<string, array{icon?: string, color?: string}> $fields field name => how it shows
     * @return string html table, '' when there is nothing to show
     */
    public static function view(SqlExecutor $sql, string $table, array $primaryKey, array $fields = [], array $ignore = [], int $limit = 100, array $only = []): string {
        return self::render(self::entries($sql, $table, $primaryKey, $ignore, $limit, $only, $fields), $fields);
    }

    /**
     * Which saves added, modified or deleted each field of the record (Historian::getFieldChanges), oldest first. added: the field went from no value to a value,
     * deleted: from a value to none, modified: any other change; the first save counts as added. $only as in entries(): 'items.price' reports under that key.
     * @return array<string, array{added: list<array{history_id: int, date: string, user_nick: string}>, modified: list<array>, deleted: list<array>}> field => saves
     */
    public static function fieldChanges(SqlExecutor $sql, string $table, array $primaryKey, array $ignore = [], array $only = []): array {
        if(!preg_match('/^[A-Za-z0-9_]+$/', $table) || $primaryKey === [])
            return [];
        $history = new static($sql, $table, array_keys($primaryKey), array_merge(self::IGNORE, $ignore));
        try {
            $records = $history->getChangedRecords($primaryKey, $only);
        } catch(mysqli_sql_exception $e) {
            if($sql->is_last_error_table_not_found())
                return [];
            throw $e;
        }
        $fields = [];
        foreach($history->getFieldChanges($records, $only) as $field => $kinds)
            foreach($kinds as $kind => $historyIds)
                $fields[$field][$kind] = array_map(fn($id) => ['history_id' => (int)$id, 'date' => self::formatDate((string)$records[$id]['date']), 'user_nick' => (string)$records[$id]['user_nick']], $historyIds);
        return $fields;
    }

    // ---------------------------------------------------------------- deleted records

    /** the first varchar column that is not part of the primary key, in the order of the table definition; '' when there is none */
    public static function labelField(SqlExecutor $sql, string $table): string {
        return (string)$sql->firstValue("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?"
          . " AND DATA_TYPE = 'varchar' AND COLUMN_KEY <> 'PRI' ORDER BY ORDINAL_POSITION LIMIT 1", [$table], '');
    }

    /**
     * The records that were deleted (hard delete: the values are in <table>_hist), the most recent deletion first, one page. A record that was created
     * again afterwards is not a deleted record.
     * @param string $labelField the field of the record that names it; '' : labelField(), the first varchar that is not a primary key; none: the id
     * @return array{rows: list<array{history_id: int, date: string, user_nick: string, id: string, label: string}>, total: int, last_page: int}
     */
    public static function deleted(SqlExecutor $sql, string $table, string $labelField = '', int $page = 1, int $size = 25): array {
        $none = ['rows' => [], 'total' => 0, 'last_page' => 1];
        if(!preg_match('/^[A-Za-z0-9_]+$/', $table) || !preg_match('/^[A-Za-z0-9_]*$/', $labelField))
            return $none;
        $size = max(1, min($size, 200));
        $page = max(1, $page);
        $hist = $table . '_hist';
        $where = "h.`action` = 'delete' AND h.history_id = (SELECT MAX(h2.history_id) FROM `$hist` h2 WHERE h2.pk = h.pk)";
        try {
            $total = (int)$sql->firstValue("SELECT COUNT(*) FROM `$hist` h WHERE $where", [], '0');
            $found = $sql->array("SELECT h.history_id, h.pk, h.`date`, h.user_nick, h.`record` FROM `$hist` h WHERE $where"
              . " ORDER BY h.`date` DESC, h.history_id DESC LIMIT ?, ?", [($page - 1) * $size, $size]);
        } catch(mysqli_sql_exception $e) {
            if($sql->is_last_error_table_not_found())
                return $none;
            throw $e;
        }
        $labelField = $labelField !== '' ? $labelField : self::labelField($sql, $table);
        $rows = [];
        foreach($found as $row) {
            $record = json_decode((string)$row['record'], true) ?: [];
            $id = str_replace("\t", ' / ', (string)$row['pk']);
            $label = $labelField !== '' ? self::text($record[$labelField] ?? null) : '';
            $rows[] = ['history_id' => (int)$row['history_id'], 'date' => self::formatDate((string)$row['date']), 'user_nick' => (string)$row['user_nick'],
              'id' => $id, 'label' => $label !== '' ? $label : $id];
        }
        return ['rows' => $rows, 'total' => $total, 'last_page' => max(1, (int)ceil($total / $size))];
    }

    /** the values a deleted record had when it was deleted, a table of field and value (the field names through toLabel); '' when it is not found */
    public static function deletedRecord(SqlExecutor $sql, string $table, int $historyId): string {
        if(!preg_match('/^[A-Za-z0-9_]+$/', $table))
            return '';
        try {
            $row = $sql->row("SELECT `record` FROM `{$table}_hist` WHERE history_id = ? AND `action` = 'delete'", [$historyId]);
        } catch(mysqli_sql_exception $e) {
            if($sql->is_last_error_table_not_found())
                return '';
            throw $e;
        }
        if(empty($row))
            return '';
        $html = '<table class="rjhist-table"><thead><tr><th scope="col">' . self::h(self::t('Field')) . '</th><th scope="col">' . self::h(self::t('Value')) . '</th></tr></thead><tbody>';
        foreach(json_decode((string)$row['record'], true) ?: [] as $field => $value)
            $html .= '<tr><td>' . self::h(SqlUtils::toLabel((string)$field)) . '</td><td>' . self::h(self::text($value)) . '</td></tr>';
        return $html . '</tbody></table>';
    }

    /** the name of a field of a child line is its last part: 'items.10.numero' is numero */
    protected function isIdentifierName(string $field): bool {
        return parent::isIdentifierName(substr(strrchr('.' . $field, '.'), 1));
    }

    /** the entries of the record, newest first, the $limit most recent */
    protected function collect(array $primaryKeyValues, int $limit, array $only = []): array {
        $primaryKey = array_combine($this->primaryKeys, $primaryKeyValues);
        $rows = $this->getChangedRecords($primaryKey, $only); // oldest first, only the saves that changed something (a delete always), the first one is always there
        $entries = [];
        $older = null;
        foreach($rows as $row) {
            $entry = $this->entry($row, $older, $only);
            $older = $row;
            if($entry !== null)
                $entries[] = $entry;
        }
        return array_reverse(array_slice($entries, -$limit));
    }

    /** @return array|null null: nothing changed (only ignored fields) */
    protected function entry(array $row, ?array $older, array $only = []): ?array {
        $record = $row['record'];
        if($older === null) { // the oldest entry: everything in it is new. An insert is the creation, anything else is the first thing that was recorded
            $changes = array_values(array_filter($this->flatten($this->differFields([], $record, $only)), fn($c) => $c['after'] !== '' && $c['after'] !== []));
            $kind = $row['action'] === 'delete' ? 'deleted' : ($row['action'] === 'insert' ? 'created' : 'first');
        } else {
            $changes = $this->flatten($this->differFields($older['record'], $record, $only));
            $kind = $row['action'] === 'delete' ? 'deleted' : 'changed';
        }
        foreach($changes as $i => $change) { // what Historian shows: numbers, dates and times formatted
            foreach(['before', 'after'] as $side)
                $changes[$i][$side . '_text'] = self::text(is_array($change[$side]) ? $change[$side] : $this->formatted($change['field'], $change[$side], $this->fields[$change['field']] ?? []));
        }
        if($changes === [] && $kind !== 'deleted')
            return null;
        return [
          'history_id' => (int)$row['history_id'],
          'kind' => $kind,
          'action' => $kind === 'first' ? 'first' : (string)$row['action'],
          'motive' => (string)$row['motive'],
          'date' => self::formatDate((string)$row['date']),
          'user_nick' => (string)$row['user_nick'],
          'changes' => $changes,
          'before' => $older['record'] ?? [], // the whole record before and after this save: what a field callback compares
          'after' => $record,
        ];
    }

    protected function decode(string $json): array {
        $record = json_decode($json, true, 512, JSON_THROW_ON_ERROR | JSON_BIGINT_AS_STRING);
        if(!is_array($record))
            throw new UnexpectedValueException('History record must decode to an array.');
        return $this->normalizeRecordText($record);
    }

    /**
     * Historian's diff nests the differences of a field that holds an array: one row per leaf, the field named "Field › Sub".
     * @return list<array{field: string, label: string, before: mixed, after: mixed}>
     */
    protected function flatten(array $diff, string $field = '', string $label = ''): array {
        $rows = [];
        foreach($diff as $name => $value) {
            $path = $field === '' ? (string)$name : "$field.$name";
            $text = $label === '' ? SqlUtils::toLabel((string)$name) : $label . ' › ' . SqlUtils::toLabel((string)$name);
            if(is_array($value) && array_keys($value) === ['before', 'after']) {
                if(self::text($value['before']) === self::text($value['after']))
                    continue; // null and blank are the same to the reader
                $rows[] = ['field' => $path, 'label' => $text, 'before' => $value['before'], 'after' => $value['after']];
            } elseif(is_array($value))
                array_push($rows, ...$this->flatten($value, $path, $text));
        }
        return $rows;
    }

    // ---------------------------------------------------------------- html

    /** escapes text for html: what a field callback uses on every value it puts in a cell */
    public static function h(string $text): string {
        return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    /** a value as text: null is blank, booleans true and false, arrays json */
    public static function text(mixed $value): string {
        return match(true) {
            $value === null => '',
            is_bool($value) => $value ? 'true' : 'false',
            is_array($value) => (string)json_encode($value, JSON_UNESCAPED_UNICODE),
            default => (string)$value,
        };
    }

    /**
     * a table with one block per save: the stamp (date, who, action, motive) once, on the left, and one row per changed field: before and after. Reads on screen, on paper and in pdf
     * @param array<string, array{icon?: string, color?: string, label?: string, callable?: callable, options?: array<string, string>, callback?: callable}> $fields how a field shows, by field name:
     *   label    the name shown instead of toLabel() (goes through t())
     *   callable any callable(mixed $value): string, e.g. History::money(...) (also percent, date, datetime, bool); for display only
     *   options  value => text, for enum style fields: ['A' => 'Active', 'I' => 'Inactive'] (the text goes through t()); wins over callable
     *   callback callable(array $before, array $after, array $changes, string $field): list<array{string, string, string}> replaces the rows of the field (an array field: all of its
     *            sub fields). $before and $after are the whole records, $changes the leaf changes of the field. It returns rows of three cells, field, before and after, as HTML:
     *            THE CALLBACK ESCAPES whatever it puts in them (History::h()). It returns [] to hide the field.
     */
    public static function render(array $entries, array $fields = []): string {
        $body = '';
        foreach($entries as $entry) {
            $rows = static::rows($entry, $fields);
            if($rows === [] && $entry['kind'] !== 'deleted')
                continue; // every field of it was hidden
            $rows = $rows ?: [['', '', '']];
            $body .= '<tbody class="rjhist-entry"><tr>'
              . '<td class="rjhist-stamp" rowspan="' . count($rows) . '"><div class="rjhist-date">' . self::h($entry['date']) . '</div><div>' . self::h($entry['user_nick'])
              . '</div><div class="rjhist-action rjhist-kind-' . self::h($entry['kind']) . '">'
              . self::h(self::t(self::ACTIONS[$entry['action']] ?? SqlUtils::toLabel($entry['action']))) . '</div>'
              . ($entry['motive'] !== '' ? '<div class="rjhist-motive">' . self::h($entry['motive']) . '</div>' : '') . '</td>';
            foreach($rows as $i => $row)
                $body .= ($i > 0 ? '<tr>' : '') . '<td>' . $row[0] . '</td><td>' . $row[1] . '</td><td>' . $row[2] . '</td></tr>';
            $body .= '</tbody>';
        }
        if($body === '')
            return '';
        return '<table class="rjhist-table"><thead><tr><th scope="col">' . self::h(self::t('Saved')) . '</th><th scope="col">' . self::h(self::t('Field'))
          . '</th><th scope="col">' . self::h(self::t('Before')) . '</th><th scope="col">' . self::h(self::t('After')) . '</th></tr></thead>' . $body . '</table>';
    }

    /** the rows of an entry: three cells of html each (field, before, after). A field with a callback gives its rows to the callback, once for all its sub fields */
    protected static function rows(array $entry, array $fields): array {
        $rows = [];
        $called = [];
        foreach($entry['changes'] as $change) {
            $top = explode('.', $change['field'], 2)[0];
            $callback = $fields[$top]['callback'] ?? null;
            if($callback !== null && is_callable($callback)) {
                if(isset($called[$top]))
                    continue;
                $called[$top] = true;
                $group = array_values(array_filter($entry['changes'], fn($c) => explode('.', $c['field'], 2)[0] === $top));
                foreach($callback($entry['before'], $entry['after'], $group, $top) as $row)
                    $rows[] = [(string)($row[0] ?? ''), (string)($row[1] ?? ''), (string)($row[2] ?? '')];
                continue;
            }
            $callable = $fields[$change['field']]['callable'] ?? null;
            $options = $fields[$change['field']]['options'] ?? null;
            // it had no value before: for the user it was added, it did not change
            $own = $callable !== null || $options !== null || !isset($change['after_text']); // 'callable' and 'options' of the field win over Historian's formatting
            $beforeText = $own ? self::formatValue($change['before'], $callable, $options) : $change['before_text'];
            $before = $entry['kind'] === 'changed' && self::isBlank($change['before'])
              ? '<span class="rjhist-added">' . self::h(self::t('Added')) . '</span>' : self::h($beforeText);
            $rows[] = [self::fieldNode($change, $fields), $before, self::h($own ? self::formatValue($change['after'], $callable, $options) : $change['after_text'])];
        }
        return $rows;
    }

    /** @param array<string, string>|null $options value => text, for enum style fields (the text goes through t()) */
    public static function formatValue(mixed $value, ?callable $callable = null, ?array $options = null): string {
        $text = self::text($value);
        if(self::isBlank($value))
            return $text;
        if($options !== null && isset($options[$text]))
            return self::t((string)$options[$text]);
        return $callable === null ? $text : (string)$callable($value);
    }

    // ready made formats, any callable(mixed $value): string works the same: 'callable' => History::money(...)  or  [History::class, 'money']  or  'History::money'
    public static function money(mixed $value): string { return SqlUtils::bcformat(self::text($value)); }
    public static function percent(mixed $value): string { return is_numeric($value) ? SqlUtils::bcformat(self::text($value)) . '%' : self::text($value); }
    public static function date(mixed $value): string { return ($time = strtotime(self::text($value))) === false ? self::text($value) : date('d/M/Y', $time); }
    public static function datetime(mixed $value): string { return ($time = strtotime(self::text($value))) === false ? self::text($value) : date('d/M/Y H:i', $time); }
    public static function bool(mixed $value): string { return self::t(in_array(self::text($value), ['1', 'true'], true) ? 'Yes' : 'No'); }

    /** the label of the field (or the one it was given), with the icon and the color it was given */
    protected static function fieldNode(array $change, array $fields): string {
        $style = $fields[$change['field']] ?? null;
        $label = isset($style['label']) ? self::t((string)$style['label']) : $change['label'];
        if(!is_array($style))
            return self::h($label);
        $color = strtolower(trim((string)($style['color'] ?? '')));
        $class = in_array($color, self::COLORS, true) ? ' rjhist-' . ($color === 'grey' ? 'gray' : ($color === 'orange' || $color === 'yellow' ? 'amber' : $color)) : '';
        $inline = preg_match('/^#([0-9a-f]{3}|[0-9a-f]{6})$/', $color) ? ' style="color:' . $color . '"' : '';
        $icon = trim((string)($style['icon'] ?? ''));
        return '<span class="rjhist-field' . $class . '"' . $inline . '>' . ($icon !== '' ? self::h($icon) . ' ' : '') . self::h($label) . '</span>';
    }
}
