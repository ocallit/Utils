<?php
/**
 * Permissions of the users: read them, and the developer tools. Self contained: copy this directory to a project that has Ocallit\Sqler 1.50.0+.
 *
 * A permission that is not assigned is the no permission key (the last key of allowed_values, or permission.no_permission when it is set).
 * A blank or unknown saved key is the no permission key too, never an error. Names are case and accent insensitive.
 * Never compare with the no permission key, compare with the keys that grant something ('R/W', 'Yes').
 * The tables are created when they do not exist, with the ai_ci collation of the server (Sqler's collationAiCi()).
 */

use Ocallit\Sqler\Historian;
use Ocallit\Sqler\SqlExecutor;



class Permission {
    /** The permission that rules this feature: its keys are what a user can do in the permission pages. Inserted by permission.sql */
    public const ADMIN = 'permissions';
    /** Its keys: Edit assigns permissions, R/O sees them, None does not even see them */
    
    /** What user_permission() answers for a permission that is not defined */


    protected static ?SqlExecutor $sql = null;
    protected static string $userId = '';
    protected static string $url = '/permission/';
    /** @var array<string, array|null>|null permission name key => definition, null when its allowed_values is not valid */
    protected static ?array $definitions = null;
    /** @var array<string, array<string, string>> user id => [permission name key => saved key] */
    protected static array $grants = [];

    /** Static only: it is never instantiated */
    private function __construct() {}

    /**
     * @param string $userId the user that is using the application now: what user_permission() answers for when no user is given
     * @param string $url where this directory is served, for the css and js links
     */
    public static function init(SqlExecutor $sql, string $userId = '', string $url = '/permission/'): void {
        self::$sql = $sql;
        self::$userId = $userId;
        self::$url = rtrim($url, '/') . '/';
        self::flush();
    }





    /**
     * True when the user has $at_least_key or a stronger key of that permission (the keys go strongest first). False when the permission or the key
     * is not defined. can('articles', <the no permission key>) is always true.
     */
    public static function can(string $permission_name, string $at_least_key, ?string $user_id = null): bool {
        $definition = self::permission_definition($permission_name);
        if($definition === null)
            return false;
        $keys = array_column($definition['values'], 'key');
        $needed = array_search($at_least_key, $keys, true);
        $has = array_search(Permiso::permission($permission_name, $user_id), $keys, true);
        return $needed !== false && $has !== false && $has <= $needed;
    }



// --------------------------------------------------------------------------------------------------------

    /** Forget what was read, the next question goes to the database. */
    public static function flush(): void {
        self::$definitions = null;
        self::$grants = [];
    }

    /** Case and accent insensitive key, as the collation of the table compares */
    public static function normalize(string $name): string {
        if(class_exists('Normalizer'))
            $name = Normalizer::normalize($name, Normalizer::FORM_D) ?: $name;
        return mb_strtolower(preg_replace('/\p{Mn}/u', '', $name));
    }

    // ---------------------------------------------------------------- reading


    /**
     * @return array{permission_name: string, section: string, subsection: string, label: string, description: string,
     *   values: list<array{key: string, label: string, icon: string, color: string, short_description: string, long_description: string}>,
     *   no_permission: string}|null null when the permission is not defined or its allowed_values is not a valid list of keys
     */
    public static function permission_definition(string $permission_name): ?array {
        return self::definitions()[$permission_name] ?? null;
    }

    /**
     * The values of allowed_values: a JSON list of objects with a key; label missing is the key, the other fields missing are ''.
     * @return list<array{key: string, label: string, icon: string, color: string, short_description: string, long_description: string}>|null
     *   null when it is not valid JSON, it is empty, an item has no key or a key is repeated
     */
    protected static function parseValues(?string $json): ?array {
        $list = ($json === null || $json === '') ? null : json_decode($json, true);
        if(!is_array($list) || $list === [] || !array_is_list($list))
            return null;
        $values = [];
        $seen = [];
        foreach($list as $item) {
            if(!is_array($item) || !isset($item['key']) || !(is_string($item['key']) || is_int($item['key'])))
                return null;
            $key = (string)$item['key'];
            if(isset($seen[$key]))
                return null;
            $seen[$key] = true;
            $text = fn(string $field) => is_scalar($item[$field] ?? null) ? (string)$item[$field] : '';
            $values[] = [
              'key' => $key,
              'label' => isset($item['label']) && is_scalar($item['label']) && (string)$item['label'] !== '' ? (string)$item['label'] : $key,
              'icon' => $text('icon'),
              'color' => $text('color'),
              'short_description' => $text('short_description'),
              'long_description' => $text('long_description'),
            ];
        }
        return $values;
    }


    /** The key a saved value means: itself when it is one of the keys, else the no permission key (not assigned, blank, renamed key). */
    public static function effective(?string $saved, array $definition): string {
        return ($saved !== null && in_array($saved, array_column($definition['values'], 'key'), true)) ? $saved : $definition['no_permission'];
    }

    /** A row of permission as permission_definition() answers, null when its allowed_values is not valid */
    public static function definitionOf(array $row): ?array {
        return [
          'permission_name' => $row['permission_name'],
          'section' => (string)($row['section'] ?? ''),
          'subsection' => (string)($row['subsection'] ?? ''),
          'label' => (string)($row['label'] ?? ''),
          'description' => (string)($row['description'] ?? ''),
          'values' => $row['allowed_values'],
          'no_permission' => $row['no_permission'] ?? array_key_last($row['allowed_values']),
        ];
    }

    protected static function definitions(): array {
        if(self::$definitions !== null)
            return self::$definitions;

        self::$definitions = [];
        foreach(self::$sql->array("SELECT * FROM `permission`") as $row)
            self::$definitions[$row['permission_name']] = self::definitionOf($row);
        return self::$definitions;
    }




    // ---------------------------------------------------------------- errors

    /**
     * What happened, short, for the user: "Error: can't connect to the database." or "Error reading permissions." / "Error writing permissions.".
     * The exception itself goes to the log and, unless the context says details false, to the reply (see api.php).
     * @param string $doing reading or writing
     */
    public static function explain(Throwable $e, string $doing = 'reading'): string {
        if($e instanceof mysqli_sql_exception && in_array($e->getCode(), [2002, 2003, 2006, 2013, 1044, 1045, 1049], true))
            return "Error: can't connect to the database.";
        return "Error $doing permissions.";
    }
}
