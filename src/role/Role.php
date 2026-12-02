<?php
/**
 * Roles of the users: a user has the permissions its roles give. Read them, and the developer tools. Self contained: copy this directory (and
 * the permission directory it reads the definitions from) to a project that has Ocallit\Sqler 1.50.0+. A program uses roles OR permissions by
 * user (Permission::can), never both.
 *
 *   Role::init($sqlExecutor, $currentUserId, '/role/');  // once, at bootstrap: who is the user, where this directory is served
 *   Role::user_permission('articles')             // the key the user has through its roles: the strongest. The no permission key when no role gives it, 'Nada' when not defined
 *   Role::user_permission('articles', $userId)    // of another user
 *   Role::can('articles', 'R/O')                  // true when the user has R/O or stronger (the keys go strongest first)
 *   Role::hasPermission('articles', ['R/W', 'R/O'])  // true when the user has exactly one of those keys (a string: exactly that key; an empty array: false)
 *   Role::roles_of($userId)                       // the roles of a user: [role_id => role name]
 *   Role::key(user_id: $id, section: 'Content')   // the key button that opens the dialog: the roles of that user and the permissions they give (Edit changes the roles)
 *   Role::keyUsers(role: ['Editors'])             // the other key: a dialog (clasificame, one tab per role) that puts the users in the roles
 *   Role::assets()                                // css and js links, once per page. key() adds them if you did not
 *   Role::check()                                 // developers: reports what is wrong (role 1, the keys given, Permission::check())
 *   Role::delete_role($roleId, $by)               // developers: history of role, role_user and permission_role, then delete (role 1 only with $force)
 *   Role::forget_user($userId, $by)               // developers: when a user is deleted, history and delete of its role_user rows
 *
 * The definitions of the permissions are the permission table (Permission::permission_definition()). A key that a role gives that is not one of
 * the keys of the permission is read as the no permission key, never an error. Role 1 (Administrators) cannot be deleted, keeps Edit of 'roles' and
 * a user cannot take themself out of it. The tables are created when they do not exist (role.sql, then permission.sql if its tables are missing too).
 */

use Ocallit\Sqler\Historian;
use Ocallit\Sqler\SqlExecutor;

class Role {
    /** The permission that rules this feature: its keys are what a user can do in the role pages. Inserted by role.sql */
    public const ADMIN = 'roles';
    /** The role that always has Edit of it, that cannot be deleted, that a user cannot leave by themself */
    public const ADMIN_ROLE = 1;
    /** What user_permission() answers for a permission that is not defined */
    public const NADA = Permiso::NO_PERMISSION;

    protected static ?SqlExecutor $sql = null;
    protected static string $userId = '';
    protected static string $url = '/role/';
    protected static bool $assetsSent = false;
    protected static bool $assetsAssignSent = false;
    /** @var array<string, array<int, string>> user id => [role_id => role] */
    protected static array $roles = [];
    /** @var array<string, array<string, list<string>>> user id => [permission name key => the keys its roles give] */
    protected static array $grants = [];

    /** Static only: it is never instantiated */
    private function __construct() {}

    /**
     * @param string $userId the user that is using the application now: what user_permission() answers for when no user is given
     * @param string $url where this directory is served, for the css and js links
     */
    public static function init(SqlExecutor $sql, string $userId = '', string $url = '/role/'): void {
        self::$sql = $sql;
        self::$userId = trim($userId);
        self::$url = rtrim($url, '/') . '/';
        Permiso::init($sql, self::$userId);
        self::flush();
    }

    /** Forget what was read, the next question goes to the database. */
    public static function flush(): void {
        self::$roles = [];
        self::$grants = [];
        Permiso::clearCache();
    }

    public static function url(): string {
        return self::$url;
    }

    public static function userId(): string {
        return self::$userId;
    }

    // ---------------------------------------------------------------- reading

    /**
     * The key the user has for a permission: the strongest of the keys its roles give (the keys go strongest first).
     * @param string|null $user_id null: the current user (init)
     * @return string the key: no role gives it, blank or not one of the keys: the no permission key. Permission not defined: 'Nada'
     */
    public static function user_permission(string $permission_name, ?string $user_id = null): string {
        $definition = Permission::permission_definition($permission_name);
        if($definition === null)
            return self::NADA;
        $user = trim($user_id ?? self::$userId);
        $given = $user === '' ? [] : (self::grantsOf($user)[Permission::normalize($permission_name)] ?? []);
        return self::strongest($given, $definition);
    }

    /**
     * True when the user has $at_least_key or a stronger key of that permission (the keys go strongest first). False when the permission or the key
     * is not defined. can('articles', <the no permission key>) is always true.
     */
    public static function can(string $permission_name, string $at_least_key, ?string $user_id = null): bool {
        $definition = Permission::permission_definition($permission_name);
        if($definition === null)
            return false;
        $keys = array_column($definition['values'], 'key');
        $needed = array_search($at_least_key, $keys, true);
        $has = array_search(self::user_permission($permission_name, $user_id), $keys, true);
        return $needed !== false && $has !== false && $has <= $needed;
    }

    /**
     * True when the key the user has is $permission (a string), or one of the values of $permission (an array; its keys are ignored). An empty
     * array is false. Exact keys, not "at least" (that is can()): hasPermission('articles', 'R/O') is false for a user with 'R/W'.
     * hasPermission('articles', <the no permission key>) is true for a user without the permission, as user_permission() answers it.
     */
    public static function hasPermission(string $permission_name, string|array $permission, ?string $user_id = null): bool {
        $has = self::user_permission($permission_name, $user_id);
        return is_array($permission) ? in_array($has, array_values($permission), true) : $has === $permission;
    }

    /**
     * The roles of a user.
     * @return array<int, string> role_id => role name, in the order of the names
     */
    public static function roles_of(?string $user_id = null): array {
        $user = trim($user_id ?? self::$userId);
        if($user === '')
            return [];
        if(isset(self::$roles[$user]))
            return self::$roles[$user];
        $sql = self::sql();
        $rows = $sql->array("SELECT r.`role_id`, r.`role` FROM `role_user` ru JOIN `role` r ON r.`role_id` = ru.`role_id` WHERE ru.`user_id` = ? ORDER BY r.`role`", [$user]);
        self::$roles[$user] = [];
        foreach($rows as $row)
            self::$roles[$user][(int)$row['role_id']] = (string)$row['role'];
        return self::$roles[$user];
    }

    /** The strongest of the keys given (each read as Permiso::validOrNoPermission(): unknown is the no permission key); none: the no permission key */
    public static function strongest(array $given, array $definition): string {
        $keys = array_column($definition['values'], 'key');
        $best = array_search($definition['no_permission'], $keys, true);
        if($best === false)
            $best = count($keys);
        foreach($given as $key) {
            $i = array_search(Permiso::validOrNoPermission($definition, (string)$key), $keys, true);
            if($i !== false && $i < $best)
                $best = $i;
        }
        return $keys[$best] ?? $definition['no_permission'];
    }

    /** @return array<string, list<string>> permission name key => the keys the roles of the user give: one query, kept for the request */
    protected static function grantsOf(string $userId): array {
        if(isset(self::$grants[$userId]))
            return self::$grants[$userId];
        $sql = self::sql();
        self::$grants[$userId] = [];
        $rows = $sql->array("SELECT pr.`permission_name`, pr.`permission` FROM `role_user` ru JOIN `permission_role` pr ON pr.`role_id` = ru.`role_id` WHERE ru.`user_id` = ?", [$userId]);
        foreach($rows as $row)
            self::$grants[$userId][Permission::normalize($row['permission_name'])][] = (string)$row['permission'];
        return self::$grants[$userId];
    }

    protected static function sql(): SqlExecutor {
        return self::$sql ?? throw new LogicException('Role::init($sqlExecutor, $userId) must be called before reading roles');
    }

    // ---------------------------------------------------------------- the tables

    /**
     * Runs $query; when it fails because a table does not exist, creates the tables (createTable()) and runs it once more.
     * Nothing is asked of the database when the tables are there. The connection is the one of init().
     * @throws mysqli_sql_exception any other failure, and a failure to create the tables (e.g. the database user cannot CREATE)
     */
    public static function ensureTable(callable $query): mixed {
        $sql = self::sql();
        try {
            return $query();
        } catch(mysqli_sql_exception $e) {
            if(!$sql->is_last_error_table_not_found())
                throw $e;
        }
        self::createTable();
        return $query();
    }

    /**
     * Creates the tables of role.sql (and the permission tables first, permission_role refers to permission), with the utf8mb4 collation that
     * ignores accents and case that this server has (SqlExecutor::collationAiCi(), Sqler 1.50.0+).
     */
    public static function createTable(): void {
        $sql = self::sql();
        Permiso::createTable(); // CREATE TABLE IF NOT EXISTS and INSERT IGNORE: nothing changes when they are there
        $script = file_get_contents(__DIR__ . '/role.sql');
        if($script === false)
            throw new RuntimeException('role.sql was not found next to Role.php');
        foreach(Permiso::createTableStatements($script, $sql->collationAiCi()) as $statement)
            $sql->query($statement);
        Permiso::clearCache(); // role.sql inserted the permission 'roles': the definitions read before it must not be kept
    }

    // ---------------------------------------------------------------- developer tools

    /**
     * Looks at the roles and what they give; Permission::check() looks at the definitions (and fills no_permission). Nothing of the roles is changed.
     * @return array{fixed: string[], problems: string[]}
     */
    public static function check(bool $fix = true, string $by = 'System'): array {
        $sql = self::sql();
        $report = Permission::check($fix, $by);
        $roles = $sql->keyValue("SELECT `role_id`, `role` FROM `role` ORDER BY `role_id`");
        if(!isset($roles[self::ADMIN_ROLE]))
            $report['problems'][] = 'role ' . self::ADMIN_ROLE . ' (Administrators) does not exist: INSERT INTO role (role_id, role) VALUES (' . self::ADMIN_ROLE . ", 'Administrators')";
        $adminKey = (string)$sql->firstValue("SELECT `permission` FROM `permission_role` WHERE `role_id` = ? AND `permission_name` = ?", [self::ADMIN_ROLE, self::ADMIN], '');
        if($adminKey !== Permiso::EDIT)
            $report['problems'][] = 'role ' . self::ADMIN_ROLE . " does not give Edit of '" . self::ADMIN . "': nobody is sure to edit roles. INSERT INTO permission_role (role_id, permission_name, permission) VALUES (" . self::ADMIN_ROLE . ", '" . self::ADMIN . "', 'Edit')";
        if((int)$sql->firstValue("SELECT COUNT(*) FROM `role_user` WHERE `role_id` = ?", [self::ADMIN_ROLE], '0') === 0)
            $report['problems'][] = 'nobody is in role ' . self::ADMIN_ROLE . " (Administrators): INSERT INTO role_user (role_id, user_id, nick) VALUES (" . self::ADMIN_ROLE . ", '<id>', '<nick>')";
        foreach($sql->array("SELECT pr.`role_id`, pr.`permission_name`, pr.`permission`, p.`allowed_values`, p.`no_permission` FROM `permission_role` pr JOIN `permission` p ON p.`permission_name` = pr.`permission_name` ORDER BY pr.`role_id`, pr.`permission_name`") as $row) {
            $definition = Permission::definitionOf($row);
            if($definition === null)
                continue; // Permission::check() said it
            if(Permiso::validOrNoPermission($row, (string)$row['permission']) !== $row['permission'])
                $report['problems'][] = ($roles[$row['role_id']] ?? ('role ' . $row['role_id'])) . ", {$row['permission_name']}: gives '{$row['permission']}', not one of the keys: read as the no permission key";
        }
        self::flush();
        return $report;
    }

    /**
     * Deletes a role and, by the foreign keys, its users and its permissions. First the history of the three tables (action delete): the database
     * writes none when it cascades.
     * @param bool $force role 1 (Administrators) is not deleted unless forced
     * @return int the number of role_user rows deleted, -1 when the role does not exist
     */
    public static function delete_role(int $role_id, string $by, string $motive = '', bool $force = false): int {
        $sql = self::sql();
        $role = $sql->row("SELECT * FROM `role` WHERE `role_id` = ?", [$role_id]);
        if(empty($role))
            return -1;
        if(!$force && $role_id === self::ADMIN_ROLE)
            throw new LogicException('Role ' . self::ADMIN_ROLE . ' (Administrators) says who can edit roles: pass $force = true to delete it');
        $users = $sql->array("SELECT * FROM `role_user` WHERE `role_id` = ?", [$role_id]);
        $permissions = $sql->array("SELECT * FROM `permission_role` WHERE `role_id` = ?", [$role_id]);
        $sql->begin('role delete');
        try {
            $sql->query("DELETE FROM `role` WHERE `role_id` = ?", [$role_id]);
            $sql->commit('role delete');
        } catch(Throwable $e) {
            $sql->rollback('role delete');
            throw $e;
        }
        $motive = $motive !== '' ? $motive : 'role deleted';
        $userHistory = new Historian($sql, 'role_user', ['role_id', 'user_id']);
        foreach($users as $row)
            $userHistory->register('delete', ['role_id' => $role_id, 'user_id' => $row['user_id']], $row, $by, $motive);
        $permissionHistory = new Historian($sql, 'permission_role', ['role_id', 'permission_name']);
        foreach($permissions as $row)
            $permissionHistory->register('delete', ['role_id' => $role_id, 'permission_name' => $row['permission_name']], $row, $by, $motive);
        (new Historian($sql, 'role', ['role_id']))->register('delete', ['role_id' => $role_id], $role, $by, $motive);
        self::flush();
        return count($users);
    }

    /**
     * For when a user is deleted from the users table: writes the history (action delete) of every role_user row of the user, then deletes them.
     * @param bool $force the last user of role 1 (Administrators) is not forgotten unless forced
     * @return int the number of rows deleted
     */
    public static function forget_user(string $user_id, string $by, string $motive = '', bool $force = false): int {
        $sql = self::sql();
        $user_id = trim($user_id);
        $rows = $sql->array("SELECT * FROM `role_user` WHERE `user_id` = ?", [$user_id]);
        if(empty($rows))
            return 0;
        $admins = array_column($sql->array("SELECT `user_id` FROM `role_user` WHERE `role_id` = ?", [self::ADMIN_ROLE]), 'user_id');
        if(!$force && in_array($user_id, $admins, true) && count($admins) === 1)
            throw new LogicException("User $user_id is the last one in role " . self::ADMIN_ROLE . ' (Administrators): pass $force = true to forget it');
        $sql->begin('role forget user');
        try {
            $sql->query("DELETE FROM `role_user` WHERE `user_id` = ?", [$user_id]);
            $sql->commit('role forget user');
        } catch(Throwable $e) {
            $sql->rollback('role forget user');
            throw $e;
        }
        $historian = new Historian($sql, 'role_user', ['role_id', 'user_id']);
        foreach($rows as $row)
            $historian->register('delete', ['role_id' => $row['role_id'], 'user_id' => $row['user_id']], $row, $by, $motive !== '' ? $motive : 'user deleted');
        self::flush();
        return count($rows);
    }

    // ---------------------------------------------------------------- errors

    /**
     * What happened, short, for the user: "Error: can't connect to the database." or "Error reading roles." / "Error writing roles.".
     * The exception itself goes to the log and, unless the context says details false, to the reply (see api.php).
     * @param string $doing reading or writing
     */
    public static function explain(Throwable $e, string $doing = 'reading'): string {
        if($e instanceof mysqli_sql_exception && in_array($e->getCode(), [2002, 2003, 2006, 2013, 1044, 1045, 1049], true))
            return "Error: can't connect to the database.";
        return "Error $doing roles.";
    }

    // ---------------------------------------------------------------- the key button

    /** link and script tags for role.css and role.js, once per page. '' when the access is None */
    public static function assets(): string {
        if(self::$assetsSent || !Permiso::mayReadPermissions())
            return '';
        self::$assetsSent = true;
        $url = htmlspecialchars(self::$url, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        return '<link rel="stylesheet" href="' . $url . 'role.css' . self::version('role.css') . '"><script src="' . $url . 'role.js' . self::version('role.js') . '" defer></script>';
    }

    /**
     * css and js links of clasificame (the widget that puts users in roles) and SortableJS, once per page. keyUsers() adds them if you did not.
     * clasificame is the sibling feature `src/clasificame/`: its files are at `../clasificame/src/` from the url of this directory, always.
     */
    public static function assetsAssign(): string {
        if(self::$assetsAssignSent || !Permiso::mayReadPermissions())
            return '';
        self::$assetsAssignSent = true;
        $url = htmlspecialchars(self::$url . '../clasificame/src/', ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        return '<link rel="stylesheet" href="' . $url . 'clasificador.css"><link rel="stylesheet" href="' . $url . 'clasificador_tabs.css">'
          . '<script src="https://cdn.jsdelivr.net/npm/sortablejs@1.15.2/Sortable.min.js" defer></script>'
          . '<script src="' . $url . 'clasificador.js" defer></script><script src="' . $url . 'clasificador_tabs.js" defer></script>';
    }

    /** ?v=file time of a file of this directory, so that the browser does not keep an old copy of the js or css */
    protected static function version(string $file): string {
        $time = @filemtime(__DIR__ . '/' . $file);
        return $time === false ? '' : '?v=' . $time;
    }

    /**
     * The other key: opens a dialog (clasificame, tabbed) to put users in the roles of the filter, one tab per role, the users in it and out of it:
     * R/O of 'roles' sees (read only), Edit assigns (the key is red). '' when the access is None. No filter: every role.
     * @param string|array $role role name(s) or id(s), e.g. ['Editors', 3]
     * @param string $label Text shown beside the icon, '' icon only
     * @param string $tooltip Mouse hover text, default View users / Assign users
     */
    public static function keyUsers(string|array $role = '', string $label = '', string $tooltip = ''): string {
        if(!Permiso::mayReadPermissions())
            return '';
        $editable = Permiso::mayEditPermissions();
        $data = ['mode' => $editable ? 'edit' : 'view'];
        $role = is_array($role) ? array_values(array_map('strval', $role)) : $role;
        if($role !== '' && $role !== [])
            $data['role'] = $role;
        $tooltip = $tooltip !== '' ? $tooltip : ($editable ? 'Assign users to the roles' : 'View the users of the roles');
        return self::assets() . self::assetsAssign() . self::button('data-rjrole-assign', $data, $editable, $label, $tooltip,
          '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>');
    }

    /**
     * Key button that opens the dialog with the roles of a user and the permissions they give (filtered): to see them, or with Edit to change the
     * roles of the user (the key is red). '' when the access is None. The css and js links are added only by the first call on a page.
     * The permission filters are optional, none: every permission. '' means not filtered. A name or a list of names, case and accent insensitive.
     * @param string $user_id The user whose roles are shown, '' the current user
     * @param string|array $section Group of the permissions shown, e.g. 'Content'
     * @param string|array $subsection Subgroup
     * @param string|array $permission Permission name(s), e.g. ['articles', 'export_data']
     * @param string $label Text shown beside the icon, '' icon only
     * @param string $tooltip Mouse hover text, default View roles / Edit roles
     */
    public static function key(string $user_id = '', string|array $section = '', string|array $subsection = '', string|array $permission = '',
      string $label = '', string $tooltip = ''): string {
        if(!Permiso::mayReadPermissions())
            return '';
        $editable = Permiso::mayEditPermissions();
        $data = ['mode' => $editable ? 'edit' : 'view']; // what this key promises: the dialog is read only for R/O
        if(trim($user_id) !== '')
            $data['user_id'] = trim($user_id);
        foreach(['section' => $section, 'subsection' => $subsection, 'permission' => $permission] as $name => $value) {
            if(is_array($value))
                $value = array_values(array_map('strval', $value));
            if($value !== '' && $value !== [])
                $data[$name] = $value;
        }
        $tooltip = $tooltip !== '' ? $tooltip : ($editable ? 'Edit roles' : 'View roles');
        return self::assets() . self::button('data-rjrole-filter', $data, $editable, $label, $tooltip,
          '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>');
    }

    protected static function button(string $attribute, array $data, bool $editable, string $label, string $tooltip, string $icon): string {
        $h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        return '<button type="button" class="rjrole-key' . ($editable ? ' rjrole-key-edit' : '') . '" ' . $attribute . '="'
          . $h(json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)) . '" aria-label="' . $h($label !== '' ? $label : $tooltip)
          . '" title="' . $h($tooltip) . '">'
          . '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">' . $icon . '</svg>'
          . ($label !== '' ? '<span class="rjrole-key-label">' . $h($label) . '</span>' : '') . '</button>';
    }
}
