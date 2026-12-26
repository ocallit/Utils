<?php
/** @noinspection PhpUnused */
/** @noinspection PhpRedundantOptionalArgumentInspection */

use Ocallit\Sqler\SqlExecutor;

class Permiso {
    public const string MANAGE_PERMISSIONS = 'permissions';
    public const string NO_PERMISSION = 'Nada';
    public const string READ_ONLY = 'R/O';
    public const string EDIT = 'Edit';

    // icons of the buttons, viewBox 0 0 40 24: what it opens (user + key: the permissions of a user, key + group: the users of a permission), then the mode (pencil: edit, eye: view)
    protected const ICON_USER = '<circle cx="5" cy="7" r="3"/><path d="M.8 20v-1.2A4 4 0 0 1 4.8 15h.4a4 4 0 0 1 4 3.8V20"/>';
    protected const ICON_KEY_RIGHT = '<circle cx="14.5" cy="15.5" r="3"/><path d="M16.8 13.2 25 5M22.2 7.8l2.2 2.2M20 10l1.8 1.8"/>';
    protected const ICON_KEY_LEFT = '<circle cx="4" cy="15.5" r="3"/><path d="M6.3 13.2 12.5 7M10 9.5l2 2M8.2 11.3l1.6 1.6"/>';
    protected const ICON_GROUP = '<g transform="translate(12.5 5.5) scale(.66)" stroke-width="3"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></g>';
    protected const ICON_EDIT = '<path d="M30.5 19l.9-3.6 6.2-6.2 2.7 2.7-6.2 6.2z"/>';
    protected const ICON_VIEW = '<path d="M30 12c1.5-3 3.4-4.5 4.8-4.5s3.3 1.5 4.8 4.5c-1.5 3-3.4 4.5-4.8 4.5s-3.3-1.5-4.8-4.5z"/><circle cx="34.8" cy="12" r="1.5"/>';

    protected static ?SqlExecutor $sqlExecutor = null;

    protected static string $userId = '';
    /** user id => the valid key of MANAGE_PERMISSIONS: the only thing kept, for mayEditPermissions() and mayReadPermissions() */
    protected static array $usersMayViewEditPermissionsCache = [];

    protected static Collator $collator;

    /** Static only: it is never instantiated */
    private function __construct() {}

    /**
     * @param string $userId the user that is using the application now: the userId when not given
     */
    public static function init(SqlExecutor $sqlExecutor, string $userId = '', string $locale = 'es-MX'): void {
        self::$sqlExecutor = $sqlExecutor;
        self::$userId = $userId;
        self::setCollator($locale);
        self::clearCache();
    }

    /**
     * Get $permissionName value for $userId: the key the user has, always one of the keys of the permission.
     * A user without a row, a blank or stale key (not in allowed_values), or an undefined permission is the no permission key.
     *
     * @param string $permissionName
     * @param string $userId = '' defaults to init defined user
     * @return string $permissionName value for $userId
     */
    public static function permission(string $permissionName, string $userId = ''): string {
        $method = __METHOD__;
        $row = self::$sqlExecutor->row(
          "SELECT /*$method*/ p.allowed_values, p.no_permission, IFNULL(pu.permission, '') AS permission FROM `permission` p
           LEFT JOIN `permission_user` pu ON pu.permission_name = p.permission_name AND pu.user_id = ?
           WHERE p.permission_name = ?",
          [$userId === '' ? self::$userId : $userId, $permissionName]
        );
        if(empty($row))
            return self::NO_PERMISSION; // not defined
        return self::validOrNoPermission($row, $row['permission']);
    }

    public static function has(string $permissionName, string|array $permission, string $userId = ''): bool {
        $has = self::permission($permissionName, $userId);
        if(is_array($permission))
            return self::in_array_insensitive($has, $permission);
        return self::$collator->compare($has, $permission) === 0;
    }

    /**
     * $permission when it is one of the keys of allowed_values of $definition, else the no permission key:
     * no_permission when set, else NO_PERMISSION. Blank (no row), a renamed or removed key, and an invalid allowed_values are all invalid.
     * The order of the keys means nothing. Reads nothing from the database.
     *
     * @param array $definition a row of permission, or a definition(): allowed_values (JSON text or decoded) and no_permission are used
     * @param string $permission what permission_user holds, '' when the user has no row
     */
    public static function validOrNoPermission(array $definition, string $permission = ''): string {
        $noPermission = ($definition['no_permission'] ?? null) ?: self::NO_PERMISSION;
        if($permission === '')
            return $noPermission;
        foreach(self::allowedValuesOf($definition) as $allowed)
            if(is_array($allowed) && isset($allowed['key']) && self::$collator->compare((string)$allowed['key'] ?? '', $permission) === 0)
                return (string)$allowed['key']; // the key as the definition spells it
        return $noPermission;
    }

    /**
     * The definition of $permissionName: its row of the permission table with allowed_values decoded (a list of key, label, icon, color,
     * short_description, long_description) and no_permission solved (NO_PERMISSION when the table has none). [] when it is not defined.
     *
     * @param string $permissionName
     * @return array
     */
    public static function definition(string $permissionName): array {
        $method = __METHOD__;
        $row = self::$sqlExecutor->row("SELECT /*$method*/ * FROM `permission` WHERE permission_name = ?", [$permissionName]);
        return empty($row) ? [] : self::solveDefinition($row);
    }

    /**
     * Every definition, as definition() answers each, indexed by permission_name, ordered by section, subsection, label
     *
     * @return array<string, array>
     */
    public static function definitionsAll(): array {
        return self::definitionsFiltered();
    }

    /**
     * The definitions of the sections and subsections asked, plus the permission names asked, as definitionsAll() answers them:
     * ((section IN (...) AND subsection IN (...)) OR permission_name IN (...)). Each filter is one name or a list of names; '' or [] is not in the
     * where. Nothing given: all of them. Only names: just those. Section and names: the section and those names, even when outside the section.
     *
     * @param string|array $section
     * @param string|array $subsection
     * @param string|array $permissionName
     * @return array<string, array>
     */
    public static function definitionsFiltered(string|array $section = '', string|array $subsection = '', string|array $permissionName = ''): array {
        $parameters = [];
        $in = function(string $column, string|array $wanted) use (&$parameters): string {
            $wanted = array_values(array_filter(is_string($wanted) ? [$wanted] : $wanted, fn($w) => is_string($w) && $w !== ''));
            if($wanted === [])
                return '';
            array_push($parameters, ...$wanted);
            return "`$column` IN (" . implode(',', array_fill(0, count($wanted), '?')) . ")";
        };
        $sectionWhere = implode(' AND ', array_filter([$in('section', $section), $in('subsection', $subsection)]));
        $where = implode(' OR ', array_filter([$sectionWhere === '' ? '' : "($sectionWhere)", $in('permission_name', $permissionName)]));
        $method = __METHOD__;
        $rows = self::$sqlExecutor->arrayKeyed(
          "SELECT /*$method*/ * FROM `permission`" . ($where === '' ? '' : " WHERE $where") . " ORDER BY `section`, `subsection`, `label`, `permission_name`",
          'permission_name', $parameters
        );
        return array_map(fn(array $row) => self::solveDefinition($row), $rows);
    }

    public static function clearCache(): void {
        self::$usersMayViewEditPermissionsCache = [];
    }

    /** A row of permission with allowed_values decoded (an item without key is dropped, label missing is the key, the other fields missing are '') and no_permission solved */
    protected static function solveDefinition(array $row): array {
        $values = [];
        foreach(self::allowedValuesOf($row) as $allowed)
            if(is_array($allowed) && isset($allowed['key']))
                $values[] = [
                  'key' => (string)$allowed['key'],
                  'label' => ((string)($allowed['label'] ?? '')) !== '' ? (string)$allowed['label'] : (string)$allowed['key'],
                  'icon' => (string)($allowed['icon'] ?? ''),
                  'color' => (string)($allowed['color'] ?? ''),
                  'short_description' => (string)($allowed['short_description'] ?? ''),
                  'long_description' => (string)($allowed['long_description'] ?? ''),
                ];
        $row['allowed_values'] = $values;
        $row['no_permission'] = ($row['no_permission'] ?? null) ?: self::NO_PERMISSION;
        return $row;
    }

    /** allowed_values of a permission row or a definition: decoded already, or the JSON text of the table. [] when it is not a valid JSON */
    protected static function allowedValuesOf(array $definition): array {
        $allowed = $definition['allowed_values'] ?? '[]';
        if(!is_array($allowed)) // solveDefinition() already decoded it
            $allowed = json_decode((string)$allowed, true);
        return is_array($allowed) ? $allowed : [];
    }



    //region Edit Permissions who may view or edit and paint wired buttons **********************************
    /** True for who edits permissions (Edit of MANAGE_PERMISSIONS). $userId '' is the init user */
    public static function mayEditPermissions(string $userId = ''): bool {
        return self::$collator->compare(self::usersMayViewEditPermissions($userId), self::EDIT) === 0;
    }

    /** True for who sees permissions: Edit or R/O of MANAGE_PERMISSIONS. $userId '' is the init user */
    public static function mayReadPermissions(string $userId = ''): bool {
        return self::in_array_insensitive(self::usersMayViewEditPermissions($userId), [self::EDIT, self::READ_ONLY]);
    }

    /** What the user has of MANAGE_PERMISSIONS, read once per user: the two may...Permissions() ask it many times in a page */
    protected static function usersMayViewEditPermissions(string $userId): string {
        $userId = $userId === '' ? self::$userId : $userId;
        return self::$usersMayViewEditPermissionsCache[$userId] ??= self::permission(self::MANAGE_PERMISSIONS, $userId);
    }


    /**
     * Returns a wired button to edit or view the permission for usre $userId
     *
     * @param string|array $section
     * @param string|array $subsection
     * @param string|array $permission
     * @param string $label
     * @param string $tooltip
     * @param string $userId = '' defaults to init defined user
     * @return string
     */
    public static function buttonPermissionsForUser(string|array $section = '', string|array $subsection = '', string|array $permission = '',
                                                    string       $label = '', string $tooltip = '', string $userId = ''): string {
        if(!self::mayReadPermissions($userId))
            return '';
        $editable = self::mayEditPermissions($userId);
        $data = ['mode' => $editable ? 'edit' : 'view']; // what this key promises: the dialog is read only for R/O

        foreach(['section' => $section, 'subsection' => $subsection, 'permission' => $permission] as $name => $value) {
            if(is_array($value))
                $value = array_values(array_map('strval', $value));
            if($value !== '' && $value !== [])
                $data[$name] = $value;
        }
        $h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $tooltip = $tooltip !== '' ? $tooltip : ($editable ? 'Edit the permissions of this user' : 'View the permissions of this user');
        return '<button type="button" class="rjperm-key' . ($editable ? ' rjperm-key-edit' : '') . '" data-rjperm-filter="'
          . $h(json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)) . '" aria-label="' . $h($label !== '' ? $label . ': ' . $tooltip : $tooltip)
          . '" title="' . $h($tooltip) . '">'
          . '<svg viewBox="0 0 40 24" width="33" height="20" aria-hidden="true" focusable="false">' . self::ICON_USER . self::ICON_KEY_RIGHT . ($editable ? self::ICON_EDIT : self::ICON_VIEW) . '</svg>'
          . ($label !== '' ? '<span class="rjperm-key-label">' . $h($label) . '</span>' : '') . '</button>';
    }

    /**
     * Returns a wired button that opens a dialog (clasificame, tabbed) to assign users to the permissions of the filter, one tab per permission:
     * Edit of MANAGE_PERMISSIONS assigns (red key), R/O sees. '' when the user may not read permissions. No filter: every permission.
     *
     * @param string|array $section
     * @param string|array $subsection
     * @param string|array $permission
     * @param string $label
     * @param string $tooltip
     * @param string $userId = '' defaults to init defined user
     * @return string
     */
    public static function buttonPermission(string|array $section = '', string|array $subsection = '', string|array $permission = '',
                                            string       $label = '', string $tooltip = '', string $userId = ''): string {
        if(!self::mayReadPermissions($userId))
            return '';
        $editable = self::mayEditPermissions($userId);
        $data = ['mode' => $editable ? 'edit' : 'view'];
        foreach(['section' => $section, 'subsection' => $subsection, 'permission' => $permission] as $name => $value) {
            if(is_array($value))
                $value = array_values(array_map('strval', $value));
            if($value !== '' && $value !== [])
                $data[$name] = $value;
        }
        $h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $tooltip = $tooltip !== '' ? $tooltip : ($editable ? 'Assign users to these permissions' : 'View the users of these permissions');
        return '<button type="button" class="rjperm-key' . ($editable ? ' rjperm-key-edit' : '') . '" data-rjperm-assign="'
          . $h(json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)) . '" aria-label="' . $h($label !== '' ? $label . ': ' . $tooltip : $tooltip)
          . '" title="' . $h($tooltip) . '">'
          . '<svg viewBox="0 0 40 24" width="33" height="20" aria-hidden="true" focusable="false">' . self::ICON_KEY_LEFT . self::ICON_GROUP . ($editable ? self::ICON_EDIT : self::ICON_VIEW) . '</svg>'
          . ($label !== '' ? '<span class="rjperm-key-label">' . $h($label) . '</span>' : '') . '</button>';
    }
    //endregion


    //region Utility methods *********************************************************************************
    protected static function in_array_insensitive(string $key, array $array): bool {
        if(in_array($key, $array))
            return true;
        foreach($array as $v)
            if(self::$collator->compare($v, $key) === 0)
                return true;
        return false;
    }

    protected static function setCollator($locale): void {
        self::$collator = new Collator($locale);
        //   self::$collator->setAttribute(Collator::STRENGTH, Collator::PRIMARY);
        //   self::$collator->setAttribute(Collator::CASE_FIRST, Collator::ON);
    //    self::$collator->setAttribute(Collator::NUMERIC_COLLATION, Collator::ON);
    }
    //endregion


    //region Create tables *************************************************************

    /**
     * Runs $query; when it fails because a permission table does not exist, creates the tables (createTable()) and runs it once more.
     * Nothing is asked of the database when the tables are there. The connection is the one of init().
     * @throws mysqli_sql_exception any other failure, and a failure to create the tables (e.g. the database user cannot CREATE)
     */
    public static function ensureTable(callable $query): mixed {
        try {
            return $query();
        } catch(mysqli_sql_exception $e) {
            if(!self::$sqlExecutor->is_last_error_table_not_found())
                throw $e;
        }
        self::createTable();
        return $query();
    }

    /**
     * Creates the tables of permission.sql, with the utf8mb4 collation that ignores accents and case that this server has
     * (utf8mb4_0900_ai_ci on MySQL 8.0.1+, utf8mb4_unicode_ci on older MySQL and MariaDB: SqlExecutor::collationAiCi(), Sqler 1.50.0+).
     */
    protected static function createTable(): void {
        $script = file_get_contents(__DIR__ . '/permission.sql');
        if($script === false)
            throw new RuntimeException('permission.sql was not found next to Permission.php');
        foreach(self::createTableStatements($script, self::$sqlExecutor->collationAiCi()) as $statement)
            self::$sqlExecutor->query($statement);
    }

    /**
     * The statements of permission.sql without its comments, with $collation instead of utf8mb4_unicode_ci. permission.sql stays the one place of
     * the table definitions, and still runs by hand.
     * @return string[]
     */
    protected static function createTableStatements(string $script, string $collation): array {
        if(!preg_match('/^[a-z0-9_]+$/', $collation))
            throw new InvalidArgumentException("Not a collation name: $collation");
        $script = preg_replace('/^\s*--.*$/m', '', $script);
        $script = str_replace('utf8mb4_unicode_ci', $collation, $script);
        return array_values(array_filter(array_map('trim', preg_split('/;\s*(?:\n|$)/', $script))));
    }
    //endregion

}
