<?php
/**
 * Edit "CRUD" for parameters. Load only when needed.
 *
 *   $editor = new ParameterEditor($sqlExecutor, $userNick, ParameterEditor::EDIT);
 *
 * Permissions: None (nothing), R/O (reads), Edit (reads and changes value and units; units only to one of the parameter's valid_units).
 * Parameters are defined by developers (INSERT); there is no define/delete here.
 * Secret parameters are never returned to R/O users. Last save wins. Every change is kept in parameter_hist (Historian).
 */

use Ocallit\Sqler\Historian;
use Ocallit\Sqler\QueryBuilder;
use Ocallit\Sqler\SqlExecutor;


class ParameterEditor {
    public const NONE = Parameter::NONE;
    public const READ_ONLY = Parameter::READ_ONLY;
    public const EDIT = Parameter::EDIT;

    protected const LEVEL = [self::NONE => 0, self::READ_ONLY => 1, self::EDIT => 2];
    protected const COLUMNS_READ = ['parameter', 'label', 'description', 'section', 'subsection', 'value', 'units', 'crit_min', 'warn_min', 'warn_max', 'crit_max', 'last_modified', 'last_modified_by'];
    protected const BOUNDS = Parameter::BOUNDS;
    protected const COLUMNS_EDIT = ['type', 'capture', 'decimals', 'options', 'min', 'max', 'required', 'secret'];

    protected SqlExecutor $sql;
    protected QueryBuilder $qb;
    protected string $nick;
    protected string $permission;
    protected int $level;

    public function __construct(SqlExecutor $sql, string $userNick, string $permission) {
        $this->sql = $sql;
        $this->qb = new QueryBuilder();
        $this->nick = mb_substr($userNick, 0, 32);
        $this->level = self::LEVEL[$permission] ?? 0;
        $this->permission = $this->level > 0 ? $permission : self::NONE;
    }

    public function permission(): string {
        return $this->permission;
    }

    /** Allowed units, read from the table schema (units ENUM) */
    public function units(): array {
        $type = Parameter::ensureTable($this->sql, fn() => $this->sql->row("SHOW COLUMNS FROM `parameter` LIKE 'units'"))['Type'] ?? '';
        preg_match_all("/'((?:[^']|'')*)'/", $type, $m);
        return array_map(fn($s) => str_replace("''", "'", $s), $m[1]);
    }

    /**
     * The units the editor can choose for a parameter: its valid_units (JSON list, in that order). NULL or blank (or not a list): for type timeUnit
     * the time units (Parameter::timeUnits()), for any other type the unit is fixed, the only choice is the current units (the default of the units
     * ENUM is the blank unit). Entries that are not in the units ENUM are ignored.
     * "" in the list is the blank unit.
     * @param array $def parameter row, needs units and valid_units
     * @param array|null $allUnits units() when the caller already has it
     */
    public function unitChoices(array $def, ?array $allUnits = null): array {
        $allUnits ??= $this->units();
        $list = ($def['valid_units'] ?? '') === '' ? null : json_decode($def['valid_units'], true);
        if(!is_array($list))
            $list = ($def['type'] ?? '') === 'timeUnit' ? Parameter::timeUnits() : [(string)($def['units'] ?? '')];
        return array_values(array_unique(array_filter(array_map('strval', $list), fn($unit) => in_array($unit, $allUnits, true))));
    }

    /**
     * Same filters as Parameter::gear(): all optional, a name or a list of names, case and accent insensitive, '' is no filter, none: all.
     * @param string|array $section Group
     * @param string|array $subsection Subgroup
     * @param string|array $parameter Parameter name(s)
     * @return array rows with only the columns the permission may see
     */
    public function rows(string|array $section = '', string|array $subsection = '', string|array $parameter = ''): array {
        if($this->level < 1)
            return [];
        $where = [];
        foreach(['section' => $section, 'subsection' => $subsection, 'parameter' => $parameter] as $key => $wanted) {
            $wanted = array_values(array_filter(is_string($wanted) ? [$wanted] : $wanted, fn($w) => is_string($w) && $w !== ''));
            if($wanted !== [])
                $where[$key] = $wanted;
        }
        if($this->level < self::LEVEL[self::EDIT])
            $where['secret'] = 'No';
        $canEdit = $this->level >= self::LEVEL[self::EDIT];
        $w = $this->qb->where($where);
        $query = "SELECT * FROM `parameter`" .
          ($w['query'] === '' ? '' : " WHERE $w[query]") . " ORDER BY `section`,`subsection`,`label`";
        $columns = array_flip($canEdit ? array_merge(self::COLUMNS_READ, self::COLUMNS_EDIT) : self::COLUMNS_READ);
        $allUnits = $canEdit ? $this->units() : [];
        $rows = [];
        foreach(Parameter::ensureTable($this->sql, fn() => $this->sql->array($query, $w['parameters'])) as $row) {
            if(!$canEdit)
                $row['value'] = $this->displayValue($row);
            $choices = $canEdit ? ['unit_choices' => $this->unitChoices($row, $allUnits)] : [];
            $rows[] = array_intersect_key($row, $columns) + $choices;
        }
        return $rows;
    }

    /**
     * @param array $changes [['parameter' => name, 'value' => string|array(set), 'units' => string(optional)], ...]
     *   Parameters with capture Warn, Critical or Warn & Critical take their warn_min, warn_max, crit_min, crit_max instead of value
     * @return array{ok: bool, errors: array<string,string>, changed?: string[]} All or nothing: nothing is written when any change has an error
     */
    public function save(array $changes): array {
        if($this->level < self::LEVEL[self::EDIT])
            return ['ok' => false, 'errors' => ['*' => 'Not allowed']];

        $allUnits = $this->units();
        $errors = [];
        $updates = [];
        foreach($changes as $change) {
            $name = (string)($change['parameter'] ?? '');
            $def = $this->sql->row("SELECT * FROM `parameter` WHERE `parameter` = ?", [$name]);
            if(empty($def)) {
                $errors[$name] = 'Unknown parameter';
                continue;
            }
            $name = $def['parameter'];
            $units = array_key_exists('units', $change) ? (string)$change['units'] : $def['units'];
            if($units !== $def['units'] && !in_array($units, $this->unitChoices($def, $allUnits), true)) {
                $errors[$name] = 'Invalid units';
                continue;
            }
            $bounds = [];
            if(Parameter::capture($def) !== 'Value') {
                [$error, $bounds] = $this->normalizeRange($def, $change);
                $value = '';
            } else
                [$error, $value] = $this->normalize($def, $change['value'] ?? null);
            if($error !== null) {
                $errors[$name] = $error;
                continue;
            }
            $boundsChanged = !empty(array_diff_assoc($bounds, array_intersect_key($def, $bounds)));
            $oldValue = $def['value'] ?? ''; // NULL (inserted by a developer) and '' are the same
            if($value === $oldValue && $units === $def['units'] && !$boundsChanged)
                continue;
            $updates[$name] = ['value' => $value, 'units' => $units, 'valueChanged' => $value !== $oldValue || $boundsChanged] + $bounds;
        }
        if(!empty($errors))
            return ['ok' => false, 'errors' => $errors];
        if(empty($updates))
            return ['ok' => true, 'errors' => [], 'changed' => []];

        $this->sql->begin('parameter save');
        try {
            foreach($updates as $name => $set) {
                unset($set['valueChanged']);
                $set['last_modified'] = 'NOW()';
                $set['last_modified_by'] = $this->nick;
                $update = $this->qb->update('parameter', $set, ['parameter' => $name]);
                $this->sql->query($update['query'], $update['parameters']);
            }
            $this->sql->commit('parameter save');
        } catch(Throwable $e) {
            $this->sql->rollback('parameter save');
            throw $e;
        }

        // after commit: Historian may CREATE its table, which commits implicitly
        $historian = new Historian($this->sql, 'parameter', ['parameter'], ['last_modified', 'last_modified_by']);
        foreach($updates as $name => $set) {
            $row = $this->sql->row("SELECT * FROM `parameter` WHERE `parameter` = ?", [$name]);
            if($row['secret'] === 'Yes') { // history only says that the value changed, never what it was or is
                try {
                    $last = $historian->getNLastChanges(['parameter' => $name], 1)[0]['record']['secret_changed_at'] ?? '';
                } catch(Throwable) {
                    $last = '';
                }
                $row['value'] = '(secret)';
                if(Parameter::capture($row) !== 'Value')
                    foreach(self::BOUNDS as $bound)
                        $row[$bound] = ($row[$bound] ?? '') === '' ? '' : '(secret)';
                $row['secret_changed_at'] = $set['valueChanged'] ? date('Y-m-d H:i:s') : $last;
            }
            $historian->register('update', ['parameter' => $name], $row, $this->nick);
        }
        Parameter::flush();
        return ['ok' => true, 'errors' => [], 'changed' => array_keys($updates)];
    }

    /**
     * The history of a parameter (what parameter_hist holds) as the table of the history feature; '' when nothing changed.
     * Only the value, units and thresholds show. A secret parameter has no history for a user that cannot edit.
     */
    public function history(string $parameter): string {
        if($this->level < 1)
            return '';
        if($this->level < self::LEVEL[self::EDIT] && $this->sql->firstValue("SELECT `secret` FROM `parameter` WHERE `parameter` = ?", [$parameter], 'Yes') !== 'No')
            return '';
        $fields = [];
        foreach(['value', 'units', ...self::BOUNDS] as $field)
            $fields[$field] = ['icon' => '✎', 'color' => 'blue'];
        return History::view($this->sql, 'parameter', ['parameter' => $parameter], $fields, ['parameter', 'label', 'description', 'section', 'subsection', 'valid_units',
          'type', 'capture', 'decimals', 'min', 'max', 'required', 'options', 'secret', 'secret_changed_at', 'last_modified', 'last_modified_by']);
    }

    /** R/O users get no type information: enum and set values are sent as their labels */
    protected function displayValue(array $row): ?string {
        if($row['value'] === null || ($row['type'] !== 'enum' && $row['type'] !== 'set'))
            return $row['value'];
        $options = json_decode((string)$row['options'], true);
        $labels = is_array($options) && !array_is_list($options) ? $options : [];
        $values = $row['type'] === 'set' ? (json_decode($row['value'], true) ?: []) : [$row['value']];
        return implode(', ', array_map(fn($v) => $labels[$v] ?? $v, $values));
    }

    /** Valid option values of an enum / set parameter. options: ["a","b"] or {"a":"Label A"} */
    public static function optionValues(?string $json): array {
        $options = ($json === null || $json === '') ? null : json_decode($json, true);
        if(!is_array($options))
            return [];
        return array_map('strval', array_is_list($options) ? $options : array_keys($options));
    }

    /**
     * Validate a raw value against the parameter definition and return its canonical text.
     * @return array{0: ?string, 1: ?string} [error message or null, canonical value ('' when empty, the editor never stores NULL)]
     */
    protected function normalize(array $def, mixed $raw): array {
        $type = $def['type'];
        if($type === 'set') {
            if(is_string($raw))
                $raw = json_decode($raw, true);
            $v = is_array($raw) ? array_values(array_unique(array_map('strval', $raw))) : [];
            $isEmpty = count($v) === 0;
        } else {
            if(is_array($raw))
                return ['Invalid value', null];
            $v = trim((string)($raw ?? ''));
            $isEmpty = $v === '';
        }
        if($isEmpty)
            return $def['required'] === 'Required' ? ['Value is required', null] : [null, ''];

        $min = ($def['min'] ?? '') === '' ? null : (string)$def['min'];
        $max = ($def['max'] ?? '') === '' ? null : (string)$def['max'];

        switch($type) {
            case 'Number':
            case 'timeUnit':
                return $this->normalizeNumber($def, $v, $min, $max);

            case 'Date':
            case 'Datetime':
            case 'Time':
                if($type === 'Datetime') {
                    $v = str_replace('T', ' ', $v);
                    if(strlen($v) === 16)
                        $v .= ':00';
                } elseif($type === 'Time' && strlen($v) === 5) {
                    $v .= ':00';
                }
                $format = ['Date' => 'Y-m-d', 'Datetime' => 'Y-m-d H:i:s', 'Time' => 'H:i:s'][$type];
                $d = DateTime::createFromFormat('!' . $format, $v);
                if(!$d || $d->format($format) !== $v)
                    return ["Not a valid $type ($format)", null];
                if($min !== null && strcmp($v, $min) < 0)
                    return ["Must be $min or later", null];
                if($max !== null && strcmp($v, $max) > 0)
                    return ["Must be $max or earlier", null];
                return [null, $v];

            case 'YesNo':
            case 'NoYes':
                $v = ucfirst(strtolower($v));
                return in_array($v, ['Yes', 'No'], true) ? [null, $v] : ['Must be Yes or No', null];

            case 'enum':
                return in_array($v, self::optionValues($def['options']), true) ? [null, $v] : ['Not one of the options', null];

            case 'set':
                $options = self::optionValues($def['options']);
                if(array_diff($v, $options))
                    return ['Not one of the options', null];
                return [null, json_encode(array_values(array_intersect($options, $v)))];

            default: // string: min, max are length limits
                $length = mb_strlen($v);
                if($min !== null && is_numeric($min) && $length < (int)$min)
                    return ["At least $min characters", null];
                if($max !== null && is_numeric($max) && $length > (int)$max)
                    return ["At most $max characters", null];
                return [null, $v];
        }
    }

    /**
     * Number canonical text: decimals of the definition, min and max limits.
     * @return array{0: ?string, 1: ?string} [error message or null, canonical value]
     */
    protected function normalizeNumber(array $def, string $v, ?string $min, ?string $max): array {
        if(!preg_match('/^-?\d+(\.\d+)?$/', $v))
            return ['Not a valid number (decimal point, no thousands separators)', null];
        $decimals = (int)$def['decimals'];
        if(preg_match('/\.(\d+)$/', $v, $m) && strlen(rtrim($m[1], '0')) > $decimals)
            return ["At most $decimals decimals", null];
        [$whole, $fraction] = explode('.', $v . '.');
        $isNegative = $whole[0] === '-';
        $whole = ltrim($whole, '-+0') ?: '0';
        $fraction = str_pad(rtrim($fraction, '0'), $decimals, '0');
        $number = $whole . ($decimals > 0 ? ".$fraction" : '');
        $v = ($isNegative && (float)$number != 0 ? '-' : '') . $number;
        if($min !== null && is_numeric($min) && (float)$v < (float)$min)
            return ["Must be at least $min", null];
        if($max !== null && is_numeric($max) && (float)$v > (float)$max)
            return ["Must be at most $max", null];
        return [null, $v];
    }

    /**
     * Thresholds of the capture mode (the others are cleared; a missing key keeps the stored one). Each is validated as the parameter type
     * with its min, max, decimals (string: a length). Given ones must be in order crit_min <= warn_min <= warn_max <= crit_max.
     * Required: at least one.
     * @return array{0: ?string, 1: array<string, string>} [error message or null, bound => canonical text, '' when not set]
     */
    protected function normalizeRange(array $def, array $change): array {
        $asBound = array_merge($def, ['required' => 'Optional']);
        if($def['type'] === 'string')
            $asBound = array_merge($asBound, ['type' => 'Number', 'decimals' => 0]); // string bounds are lengths, min and max too
        $filled = Parameter::CAPTURE[Parameter::capture($def)];
        $bounds = [];
        foreach(self::BOUNDS as $bound) {
            if(!in_array($bound, $filled, true)) {
                $bounds[$bound] = '';
                continue;
            }
            [$error, $bounds[$bound]] = $this->normalize($asBound, array_key_exists($bound, $change) ? $change[$bound] : $def[$bound]);
            if($error !== null)
                return ["$bound: $error", []];
        }
        $given = array_values(array_filter($bounds, fn($b) => $b !== ''));
        if(count($given) === 0)
            return $def['required'] === 'Required' ? ['At least one threshold is required', []] : [null, $bounds];
        $keys = array_map(fn($b) => Parameter::comparable($def['type'], $b), $given);
        $sorted = $keys;
        sort($sorted);
        if($keys !== $sorted)
            return ['Thresholds must be in order: critical low, warning low, warning high, critical high', []];
        return [null, $bounds];
    }
}
