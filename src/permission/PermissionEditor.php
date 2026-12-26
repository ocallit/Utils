<?php
/**
 * View and edit the permissions of the users. Load only when needed.
 *
 *   $editor = new PermissionEditor($sqlExecutor, $actingUserId, $actingNick, $usersSelect);
 *   $editor->rows($userId, section: 'Content')        // every defined permission of that section with the key the user has and the keys to choose from
 *   $editor->grants(section: 'Content')               // the permission_user rows of every user, for the main page
 *   $editor->users('an')                              // the users to choose from (the select), by nick
 *   $editor->save($userId, [['permission_name' => 'articles', 'permission' => 'R/W'], ...])
 *
 * $usersSelect: the project's SELECT that returns the users, columns user_id and nick, e.g. "SELECT CAST(id AS CHAR) AS user_id, nick FROM users WHERE active = 1".
 * A fixed string of the code, never from a request. One row per user, the user_id in the form the project always uses (trimmed, same case).
 * The access of the acting user is the key of the permission 'permissions' (Edit: reads and changes permission_user, R/O: reads, None: nothing).
 * The editor never deletes: a user is demoted to the no permission key. A user cannot change their own key of 'permissions' (an editor stays Edit). A user that is not in the
 * select is left alone: nothing is written and nothing fails. The nick written comes from the select, never from the browser.
 * Last save wins. Every change is kept in permission_user_hist (Historian).
 */

use Ocallit\Sqler\Historian;
use Ocallit\Sqler\QueryBuilder;
use Ocallit\Sqler\SqlExecutor;

class PermissionEditor {
    protected SqlExecutor $sql;
    protected string $userId;
    protected string $nick;
    protected string $usersSelect;

    /**
     * @param string $userId the user that is using the permission pages
     * @param string $nick the nick of that user, kept in last_changed_by
     * @param string $usersSelect a single SELECT that returns the columns user_id and nick of the users
     */
    public function __construct(SqlExecutor $sql, string $userId, string $nick, string $usersSelect) {
        $this->sql = $sql;
        $this->userId = trim($userId);
        $this->nick = mb_substr(trim($nick), 0, 32);
        $select = rtrim(trim($usersSelect), "; \t\n\r");
        if(!preg_match('/^select\s/i', $select) || str_contains($select, ';'))
            throw new LogicException('The users select must be a single SELECT that returns the columns user_id and nick');
        $this->usersSelect = $select;
        Permiso::init($sql, $this->userId); // who reads and who edits: Permiso::mayReadPermissions() and Permiso::mayEditPermissions()
    }

    /**
     * The users to choose from: the select, filtered by the nick (contains) or the exact user_id, by nick.
     * @return list<array{user_id: string, nick: string}>
     */
    public function users(string $search = '', int $limit = 20): array {
        if(!Permiso::mayReadPermissions())
            return [];
        $search = trim($search);
        $like = '%' . addcslashes($search, '\\%_') . '%';
        $rows = $this->sql->array("SELECT u.`user_id`, u.`nick` FROM ({$this->usersSelect}) u WHERE u.`nick` LIKE ? OR u.`user_id` = ? ORDER BY u.`nick`, u.`user_id` LIMIT " . max(1, min($limit, 100)),
          [$like, $search]);
        return array_map(fn($r) => ['user_id' => (string)$r['user_id'], 'nick' => (string)$r['nick']], $rows);
    }

    /**
     * The user in the select, null when it is not there (it was deleted, deactivated, not a user). The user_id must be exactly the one of the select.
     * @return array{user_id: string, nick: string}|null
     */
    public function user(string $userId): ?array {
        $userId = trim($userId);
        if($userId === '')
            return null;
        $row = $this->sql->row("SELECT u.`user_id`, u.`nick` FROM ({$this->usersSelect}) u WHERE u.`user_id` = ? LIMIT 1", [$userId]);
        return (!empty($row) && (string)$row['user_id'] === $userId) ? ['user_id' => $userId, 'nick' => (string)$row['nick']] : null;
    }

    /** The nick to show for a user: the one in the select, else the last one written in permission_user, else '' */
    public function nickOf(string $userId): string {
        $known = $this->user($userId);
        if($known !== null)
            return $known['nick'];
        $row = $this->sql->row("SELECT `nick` FROM `permission_user` WHERE `user_id` = ? AND `nick` <> '' LIMIT 1", [trim($userId)]);
        return (string)($row['nick'] ?? '');
    }

    /**
     * Every defined permission of the filter (alphabetical by section, subsection, label) with what the user has.
     * Filters as Permiso::definitionsFiltered(): ((section AND subsection) OR permission names), all optional, '' is no filter, none: all.
     * @return list<array> permission_name, section, subsection, label, description, values (key, label, icon, color, short_description, long_description),
     *   no_permission, key (what the user has: what the permission means), saved (what permission_user holds, null: no row), unknown (saved is
     *   neither blank nor one of the keys: read as the no permission key), nick, last_changed, last_changed_by; invalid true: its allowed_values is not valid
     */
    public function rows(string $user_id, string|array $section = '', string|array $subsection = '', string|array $permission = ''): array {
        if(!Permiso::mayReadPermissions())
            return [];
        $mine = $this->sql->arrayKeyed("SELECT `permission_name`, `permission`, `nick`, `last_changed`, `last_changed_by` FROM `permission_user` WHERE `user_id` = ?",
          'permission_name', [trim($user_id)]);
        $rows = [];
        foreach(Permiso::definitionsFiltered($section, $subsection, $permission) as $name => $definition) {
            $saved = $mine[$name]['permission'] ?? null;
            $keys = array_column($definition['allowed_values'], 'key');
            $invalid = $keys === [];
            $rows[] = [
              'permission_name' => $name,
              'section' => $definition['section'],
              'subsection' => $definition['subsection'],
              'label' => $definition['label'] !== '' ? $definition['label'] : $name,
              'description' => (string)$definition['description'],
              'saved' => $saved,
              'nick' => (string)($mine[$name]['nick'] ?? ''),
              'last_changed' => $mine[$name]['last_changed'] ?? null,
              'last_changed_by' => $mine[$name]['last_changed_by'] ?? null,
              'invalid' => $invalid,
              'values' => $definition['allowed_values'],
              'no_permission' => $invalid ? '' : $definition['no_permission'],
              'key' => $invalid ? '' : Permiso::validOrNoPermission($definition, (string)$saved),
              'unknown' => !$invalid && $saved !== null && $saved !== '' && !in_array($saved, $keys, true),
            ];
        }
        return $rows;
    }

    /**
     * The permission_user rows of every user (or of one user) for the main page, with what each means. Filters as rows().
     * Sorted as the table shows them: section, subsection, label, nick.
     * @return list<array> user_id, nick, permission_name, section, subsection, label, description, saved, key, key_label, color, icon, is_none, unknown, last_changed, last_changed_by
     */
    public function grants(string|array $section = '', string|array $subsection = '', string|array $permission = '', string $user_id = ''): array {
        if(!Permiso::mayReadPermissions())
            return [];
        $definitions = Permiso::definitionsFiltered($section, $subsection, $permission);
        if($definitions === [])
            return [];
        $parameters = array_map('strval', array_keys($definitions));
        $where = "`permission_name` IN (" . implode(',', array_fill(0, count($parameters), '?')) . ")";
        if(trim($user_id) !== '') {
            $where .= " AND `user_id` = ?";
            $parameters[] = trim($user_id);
        }
        $rows = [];
        foreach($this->sql->array("SELECT `user_id`, `nick`, `permission_name`, `permission` AS saved, `last_changed`, `last_changed_by` FROM `permission_user`"
          . " WHERE $where ORDER BY `nick`, `user_id`", $parameters) as $row) {
            $definition = $definitions[$row['permission_name']] ?? null;
            if($definition === null)
                continue;
            $invalid = $definition['allowed_values'] === [];
            $key = $invalid ? '' : Permiso::validOrNoPermission($definition, (string)$row['saved']);
            $i = array_search($key, array_column($definition['allowed_values'], 'key'), true);
            $value = $i === false ? null : $definition['allowed_values'][$i];
            $rows[] = [
              'user_id' => $row['user_id'],
              'nick' => $row['nick'],
              'permission_name' => $row['permission_name'],
              'section' => $definition['section'],
              'subsection' => $definition['subsection'],
              'label' => $definition['label'] !== '' ? $definition['label'] : $row['permission_name'],
              'description' => (string)($definition['description'] ?? ''),
              'saved' => $row['saved'],
              'key' => $key,
              'key_label' => $value['label'] ?? $key,
              'color' => $value['color'] ?? '',
              'icon' => $value['icon'] ?? '',
              'is_none' => !$invalid && $key === $definition['no_permission'],
              'unknown' => !$invalid && $row['saved'] !== '' && $row['saved'] !== $key,
              'last_changed' => $row['last_changed'],
              'last_changed_by' => $row['last_changed_by'],
            ];
        }
        $order = array_flip(array_map('strval', array_keys($definitions))); // the definitions come sorted by section, subsection, label
        usort($rows, fn(array $a, array $b) => $order[$a['permission_name']] <=> $order[$b['permission_name']]); // stable: the nick order of the query stays inside each permission
        return $rows;
    }

    /**
     * Every defined permission of the filter for the page that lists them: what it is, its keys and how many users have a key other than the no permission key.
     * Filters as rows().
     * @return list<array> permission_name, section, subsection, label, description, values, no_permission, users (count), invalid (its allowed_values is not valid)
     */
    public function definitions(string|array $section = '', string|array $subsection = '', string|array $permission = ''): array {
        if(!Permiso::mayReadPermissions())
            return [];
        $holders = []; // permission name => [saved key => users]
        foreach($this->sql->array("SELECT `permission_name`, `permission`, COUNT(*) AS `users` FROM `permission_user` GROUP BY `permission_name`, `permission`") as $row)
            $holders[$row['permission_name']][$row['permission']] = (int)$row['users'];
        $rows = [];
        foreach(Permiso::definitionsFiltered($section, $subsection, $permission) as $name => $definition) {
            $users = 0;
            foreach($holders[$name] ?? [] as $saved => $count)
                if(Permiso::validOrNoPermission($definition, (string)$saved) !== $definition['no_permission'])
                    $users += $count;
            $rows[] = [
              'permission_name' => $name,
              'section' => $definition['section'],
              'subsection' => $definition['subsection'],
              'label' => $definition['label'] !== '' ? $definition['label'] : $name,
              'description' => (string)$definition['description'],
              'values' => $definition['allowed_values'],
              'no_permission' => $definition['allowed_values'] === [] ? '' : $definition['no_permission'],
              'users' => $users,
              'invalid' => $definition['allowed_values'] === [],
            ];
        }
        return $rows;
    }

    /** The history of the permission of a user (what permission_user_hist holds) as the table of the history feature; '' when nothing changed */
    public function history(string $user_id, string $permission_name): string {
        if(!Permiso::mayReadPermissions())
            return '';
        return History::view($this->sql, 'permission_user', ['user_id' => trim($user_id), 'permission_name' => $permission_name],
          ['permission' => ['icon' => '🔑', 'color' => 'blue']], ['user_id', 'permission_name', 'nick']);
    }

    /**
     * For the user-classifier (clasificame): the permissions of the filter with the keys to choose from, and every user of the select with the key
     * each one has of each permission. Permissions with an invalid definition are left out (the dialog cannot assign them). Filters as rows().
     * @return array{users: list<array{user_id: string, nick: string}>, permissions: list<array>} each permission: permission_name, section, subsection,
     *   label, description, values, no_permission, grants (list of [user_id, key] of the users that have a row)
     */
    public function assignments(string|array $section = '', string|array $subsection = '', string|array $permission = ''): array {
        if(!Permiso::mayReadPermissions())
            return ['users' => [], 'permissions' => []];
        $definitions = array_filter(Permiso::definitionsFiltered($section, $subsection, $permission), fn(array $definition) => $definition['allowed_values'] !== []);
        $grants = []; // permission name => list of [user_id, key]
        if($definitions !== []) {
            $names = array_map('strval', array_keys($definitions));
            foreach($this->sql->array("SELECT `user_id`, `permission_name`, `permission` FROM `permission_user` WHERE `permission_name` IN ("
              . implode(',', array_fill(0, count($names), '?')) . ")", $names) as $grant)
                if(isset($definitions[$grant['permission_name']]))
                    $grants[$grant['permission_name']][] = [(string)$grant['user_id'], Permiso::validOrNoPermission($definitions[$grant['permission_name']], (string)$grant['permission'])];
        }
        $permissions = [];
        foreach($definitions as $name => $definition)
            $permissions[] = [
              'permission_name' => $name,
              'section' => $definition['section'],
              'subsection' => $definition['subsection'],
              'label' => $definition['label'] !== '' ? $definition['label'] : $name,
              'description' => (string)$definition['description'],
              'values' => $definition['allowed_values'],
              'no_permission' => $definition['no_permission'],
              'grants' => $grants[$name] ?? [],
            ];
        $users = array_map(fn($r) => ['user_id' => (string)$r['user_id'], 'nick' => (string)$r['nick']],
          $this->sql->array("SELECT u.`user_id`, u.`nick` FROM ({$this->usersSelect}) u ORDER BY u.`nick`, u.`user_id` LIMIT 5000"));
        return ['users' => $users, 'permissions' => $permissions];
    }

    /**
     * Saves what the user-classifier changed: one save() per user, so each user is all or nothing but not all of them together; sending it again is safe.
     * @param array $changes [['permission_name' =>, 'user_id' =>, 'permission' => key], ...]
     * @return array{ok: bool, errors: list<string>, changed: list<string>} errors are readable: "nick, permission: what is wrong"
     */
    public function assignSave(array $changes): array {
        if(!Permiso::mayEditPermissions())
            return ['ok' => false, 'errors' => ['Not allowed'], 'changed' => []];
        $byUser = [];
        foreach($changes as $change)
            if(is_array($change))
                $byUser[trim((string)($change['user_id'] ?? ''))][] = ['permission_name' => $change['permission_name'] ?? '', 'permission' => $change['permission'] ?? null];
        $errors = [];
        $changed = [];
        foreach($byUser as $userId => $userChanges) {
            $result = $this->save((string)$userId, $userChanges);
            $who = $this->nickOf((string)$userId) ?: $userId;
            foreach($result['errors'] as $name => $message)
                $errors[] = $who . ($name === '*' ? '' : ', ' . $name) . ': ' . $message;
            if($result['ok'])
                array_push($changed, ...($result['changed'] ?? []));
        }
        return ['ok' => $errors === [], 'errors' => $errors, 'changed' => array_values(array_unique($changed))];
    }

    /**
     * Gives the user the keys asked. Nothing is deleted: to take a permission away the key is the no permission key.
     * A key must be one of the keys of the permission (blank only if the definition lists it). A user without a row that is given the no permission
     * key gets no row (nothing to keep). The blank rows of the user (a blank is read as the no permission key) are rewritten with that key.
     * A user that is not in the users select is left alone: nothing is written, nothing fails (skipped is true). A user cannot change their own key of
     * the permission 'permissions' (who can assign permissions): that is an error.
     * @param string $user_id
     * @param array $changes [['permission_name' => name, 'permission' => key], ...]
     * @return array{ok: bool, errors: array<string,string>, changed?: string[], skipped?: bool} All or nothing: nothing is written when any change has an error
     */
    public function save(string $user_id, array $changes): array {
        if(!Permiso::mayEditPermissions())
            return ['ok' => false, 'errors' => ['*' => 'Not allowed']];
        $user_id = trim($user_id);
        if($user_id === '')
            return ['ok' => false, 'errors' => ['*' => 'No user']];
        $known = $this->user($user_id);
        if($known === null)
            return ['ok' => true, 'errors' => [], 'changed' => [], 'skipped' => true]; // not in the select: not touched
        $userNick = mb_substr($known['nick'], 0, 32);

        $errors = [];
        $writes = [];     // permission name => ['definition' =>, 'key' =>, 'row' => existing row or null, 'motive' => ]
        foreach($changes as $change) {
            $name = (string)($change['permission_name'] ?? '');
            $definition = Permiso::definition($name);
            if($definition === [] || $definition['allowed_values'] === []) {
                $errors[$name] = $definition === [] ? 'Unknown permission' : 'The definition of this permission is not valid';
                continue;
            }
            $name = $definition['permission_name'];
            $key = $change['permission'] ?? null;
            if(!is_string($key) || !in_array($key, array_column($definition['allowed_values'], 'key'), true)) {
                $errors[$name] = 'Not one of the options';
                continue;
            }
            $existing = $this->sql->row("SELECT * FROM `permission_user` WHERE `user_id` = ? AND `permission_name` = ?", [$user_id, $name]);
            if($user_id === $this->userId && strcasecmp($name, Permiso::MANAGE_PERMISSIONS) === 0 && $key !== Permiso::EDIT) { // an editor keeps their own Edit of this one: not R/O, not Nada
                $errors[$name] = 'You cannot change your own permission to assign permissions';
                continue;
            }
            if(empty($existing)) {
                if($key === $definition['no_permission'])
                    continue; // nothing to keep
                $writes[$name] = ['key' => $key, 'row' => null, 'action' => 'insert', 'motive' => ''];
            } elseif($existing['permission'] !== $key) {
                $writes[$name] = ['key' => $key, 'row' => $existing, 'action' => 'update', 'motive' => $key === $definition['no_permission'] ? 'demoted' : ''];
            }
        }
        if(!empty($errors))
            return ['ok' => false, 'errors' => $errors];

        // blank rows of the user are read as the no permission key: write that key (unless the definition lists the blank as a key)
        $blanks = $this->sql->array("SELECT * FROM `permission_user` WHERE `user_id` = ? AND `permission` = ''", [$user_id]);
        $blankDefinitions = $blanks === [] ? [] : Permiso::definitionsFiltered(permissionName: array_map('strval', array_column($blanks, 'permission_name')));
        foreach($blanks as $blank) {
            $name = $blank['permission_name'];
            $definition = $blankDefinitions[$name] ?? null;
            if($definition === null || $definition['allowed_values'] === [] || isset($writes[$name]) || in_array('', array_column($definition['allowed_values'], 'key'), true))
                continue;
            $writes[$name] = ['key' => $definition['no_permission'], 'row' => $blank, 'action' => 'update', 'motive' => 'blank permission rewritten as the no permission key'];
        }
        if(empty($writes))
            return ['ok' => true, 'errors' => [], 'changed' => []];

        $qb = new QueryBuilder(false); // ON DUPLICATE KEY UPDATE col = VALUES(col): works on MySQL 5.7+ and MariaDB
        $this->sql->begin('permission save');
        try {
            foreach($writes as $name => $write) {
                $insert = $qb->insert('permission_user', [
                  'user_id' => $user_id,
                  'permission_name' => $name,
                  'permission' => $write['key'],
                  'nick' => $userNick !== '' ? $userNick : (string)($write['row']['nick'] ?? ''),
                  'last_changed' => 'NOW()',
                  'last_changed_by' => $this->nick,
                ], true, ['user_id', 'permission_name']);
                $this->sql->query($insert['query'], $insert['parameters']);
            }
            $this->sql->commit('permission save');
        } catch(Throwable $e) {
            $this->sql->rollback('permission save');
            throw $e;
        }

        // after commit, Historian may have to create its table
        $historian = new Historian($this->sql, 'permission_user', ['user_id', 'permission_name']);
        foreach($writes as $name => $write) {
            $row = $this->sql->row("SELECT * FROM `permission_user` WHERE `user_id` = ? AND `permission_name` = ?", [$user_id, $name]);
            $historian->register($write['action'], ['user_id' => $user_id, 'permission_name' => $name], $row, $this->nick, $write['motive']);
        }
        Permiso::clearCache();
        return ['ok' => true, 'errors' => [], 'changed' => array_keys($writes)];
    }

    /**
     * Deletes a permission and, by the foreign key, every grant of it. First the history of both tables (action delete): the database
     * writes none when it cascades. The permission 'permissions' (who can assign permissions) is never deleted.
     * @return int the number of grants deleted
     */
    public function delete_permission(string $permission_name, string $motive = ''): int {
        if(!Permiso::mayEditPermissions())
            throw new LogicException('Not allowed');
        $permission = $this->sql->row("SELECT * FROM `permission` WHERE `permission_name` = ?", [$permission_name]);
        if(empty($permission))
            return 0;
        if(strcasecmp($permission['permission_name'], Permiso::MANAGE_PERMISSIONS) === 0)
            throw new LogicException("'" . Permiso::MANAGE_PERMISSIONS . "' says who can assign permissions");
        $grants = $this->sql->array("SELECT * FROM `permission_user` WHERE `permission_name` = ?", [$permission['permission_name']]);
        $this->sql->begin('permission delete');
        try {
            $this->sql->query("DELETE FROM `permission` WHERE `permission_name` = ?", [$permission['permission_name']]);
            $this->sql->commit('permission delete');
        } catch(Throwable $e) {
            $this->sql->rollback('permission delete');
            throw $e;
        }
        $motive = $motive !== '' ? $motive : 'permission deleted';
        $userHistory = new Historian($this->sql, 'permission_user', ['user_id', 'permission_name']);
        foreach($grants as $grant)
            $userHistory->register('delete', ['user_id' => $grant['user_id'], 'permission_name' => $grant['permission_name']], $grant, $this->nick, $motive);
        (new Historian($this->sql, 'permission', ['permission_name']))->register('delete', ['permission_name' => $permission['permission_name']], $permission, $this->nick, $motive);
        Permiso::clearCache();
        return count($grants);
    }

    /**
     * For when a user is deleted from the users table: writes the history (action delete) of every permission_user row of the user, then deletes them.
     * @param bool $force the last user that can assign permissions (Edit of 'permissions') is not forgotten unless forced
     * @return int the number of rows deleted
     */
    public function forget_user(string $user_id, string $motive = '', bool $force = false): int {
        if(!Permiso::mayEditPermissions())
            throw new LogicException('Not allowed');
        $user_id = trim($user_id);
        $rows = $this->sql->array("SELECT * FROM `permission_user` WHERE `user_id` = ?", [$user_id]);
        if(empty($rows))
            return 0;
        $holders = $this->sql->array("SELECT `user_id` FROM `permission_user` WHERE `permission_name` = ? AND `permission` = ?", [Permiso::MANAGE_PERMISSIONS, Permiso::EDIT]);
        $holders = array_column($holders, 'user_id');
        if(!$force && in_array($user_id, $holders, true) && count($holders) === 1)
            throw new LogicException("User $user_id is the last user that can assign permissions: pass \$force = true to forget it");
        $this->sql->begin('permission forget user');
        try {
            $this->sql->query("DELETE FROM `permission_user` WHERE `user_id` = ?", [$user_id]);
            $this->sql->commit('permission forget user');
        } catch(Throwable $e) {
            $this->sql->rollback('permission forget user');
            throw $e;
        }
        $historian = new Historian($this->sql, 'permission_user', ['user_id', 'permission_name']);
        foreach($rows as $row)
            $historian->register('delete', ['user_id' => $row['user_id'], 'permission_name' => $row['permission_name']], $row, $this->nick, $motive !== '' ? $motive : 'user deleted');
        Permiso::clearCache();
        return count($rows);
    }
}
