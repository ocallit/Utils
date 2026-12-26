<?php
/**
 * View and edit the roles: the roles themselves, the users in them and the permissions they give. Load only when needed.
 *
 *   $editor = new RoleEditor($sqlExecutor, $actingUserId, $actingNick, 'users', 'id', 'nick');
 *   $editor->roles()                                   // every role with how many users and permissions it has
 *   $editor->saveRole(['role_id' => 0, 'role' => 'Editors', 'description' => '...'])
 *   $editor->deleteRole(3)
 *   $editor->roleUsers() / rolePermissions() / permissionRoles() / userRoles()   // the four views of the page
 *   $editor->assignments(role: ['Editors'])            // the user-classifier: the users in and out of each role
 *   $editor->assignSave([['role_id' => 3, 'user_id' => '42', 'member' => true], ...])
 *   $editor->permissionsOf(3)                          // every defined permission with the key the role gives, to edit them
 *   $editor->savePermissions(3, [['permission_name' => 'articles', 'permission' => 'R/W'], ...])
 *   $editor->userDialog('42', section: 'Content')      // the key: the roles of a user and the permissions they give
 *   $editor->saveUserRoles('42', [1, 3])
 *
 * The users come from the project's users table: its name, the column of the id and the column of the nick (they may be the same column).
 * Fixed strings of the code, never from a request. The user_id is compared in the form the project always uses (trimmed, same case).
 * The access of the acting user is the key of the permission 'roles' through its roles (Edit: reads and changes, R/O: reads, None: nothing).
 * Rules: role 1 (Administrators) is not deleted, keeps Edit of 'roles', and a user cannot take themself out of it. A role name is unique.
 * A user that is not in the users table is left alone: nothing is written and nothing fails. The nick written comes from the table, never from the browser.
 * Last save wins. Every change is kept by Historian in role_hist, role_user_hist and permission_role_hist.
 */

use Ocallit\Sqler\Historian;
use Ocallit\Sqler\QueryBuilder;
use Ocallit\Sqler\SqlExecutor;

class RoleEditor {

    /** the tables whose history the page shows, with their primary key */
    protected const HISTORY = ['role' => ['role_id'], 'role_user' => ['role_id', 'user_id'], 'permission_role' => ['role_id', 'permission_name']];

    protected SqlExecutor $sql;
    protected string $userId;
    protected string $nick;
    protected string $usersSelect;

    /**
     * @param string $userId the user that is using the role pages
     * @param string $nick the nick of that user, kept in last_changed_by
     * @param string $usersTable the users table of the project, $usersIdField its id column, $usersNickField its nick column (may be the same column)
     */
    public function __construct(SqlExecutor $sql, string $userId, string $nick, string $usersTable, string $usersIdField, string $usersNickField) {
        $this->sql = $sql;
        $this->userId = trim($userId);
        $this->nick = mb_substr(trim($nick), 0, 32);
        foreach([$usersTable, $usersIdField, $usersNickField] as $identifier)
            if(!preg_match('/^[A-Za-z0-9_]+$/', $identifier))
                throw new LogicException('The users table, its id column and its nick column must be plain identifiers');
        $this->usersSelect = "SELECT CAST(`$usersIdField` AS CHAR) AS `user_id`, CAST(`$usersNickField` AS CHAR) AS `nick` FROM `$usersTable`";
        Role::init($sql, $this->userId, Role::url()); // who reads and who edits: Permiso::mayReadPermissions() and Permiso::mayEditPermissions()
    }

    // ---------------------------------------------------------------- the users

    /**
     * The users to choose from: the users table, filtered by the nick (contains) or the exact user_id, by nick.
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
     * The user in the table, null when it is not there. The user_id must be exactly the one of the table.
     * @return array{user_id: string, nick: string}|null
     */
    public function user(string $userId): ?array {
        $userId = trim($userId);
        if($userId === '')
            return null;
        $row = $this->sql->row("SELECT u.`user_id`, u.`nick` FROM ({$this->usersSelect}) u WHERE u.`user_id` = ? LIMIT 1", [$userId]);
        return (!empty($row) && (string)$row['user_id'] === $userId) ? ['user_id' => $userId, 'nick' => mb_substr((string)$row['nick'], 0, 32)] : null;
    }

    /** The nick to show for a user: the one in the table, else the last one written in role_user, else '' */
    public function nickOf(string $userId): string {
        $known = $this->user($userId);
        if($known !== null)
            return $known['nick'];
        $row = $this->sql->row("SELECT `nick` FROM `role_user` WHERE `user_id` = ? AND `nick` <> '' LIMIT 1", [trim($userId)]);
        return (string)($row['nick'] ?? '');
    }

    // ---------------------------------------------------------------- the roles (CRUD)

    /**
     * Every role, by name, with how many users are in it and how many permissions it gives (a key other than the no permission key).
     * @return list<array> role_id, role, description, users, permissions, is_admin, last_changed, last_changed_by
     */
    public function roles(): array {
        if(!Permiso::mayReadPermissions())
            return [];
        $roles = Role::ensureTable(fn() => $this->sql->array("SELECT r.*, (SELECT COUNT(*) FROM `role_user` ru WHERE ru.`role_id` = r.`role_id`) AS `users` FROM `role` r ORDER BY r.`role`"));
        $given = $this->givenByRole();
        return array_map(fn($r) => [
          'role_id' => (int)$r['role_id'],
          'role' => $r['role'],
          'description' => (string)$r['description'],
          'users' => (int)$r['users'],
          'permissions' => count($given[(int)$r['role_id']] ?? []),
          'is_admin' => (int)$r['role_id'] === Role::ADMIN_ROLE,
          'last_changed' => $r['last_changed'],
          'last_changed_by' => $r['last_changed_by'],
        ], $roles);
    }

    /** @return array{role_id: int, role: string, description: string, is_admin: bool}|null */
    public function role(int $roleId): ?array {
        if(!Permiso::mayReadPermissions())
            return null;
        $row = Role::ensureTable(fn() => $this->sql->row("SELECT * FROM `role` WHERE `role_id` = ?", [$roleId]));
        return empty($row) ? null : ['role_id' => (int)$row['role_id'], 'role' => $row['role'], 'description' => (string)$row['description'], 'is_admin' => (int)$row['role_id'] === Role::ADMIN_ROLE];
    }

    /**
     * Creates (role_id 0 or missing) or changes a role. The name is required, up to 64 characters, unique (case and accent insensitive).
     * @return array{ok: bool, errors: array<string, string>, role_id?: int}
     */
    public function saveRole(array $in): array {
        if(!Permiso::mayEditPermissions())
            return ['ok' => false, 'errors' => ['*' => 'Not allowed']];
        $roleId = (int)($in['role_id'] ?? 0);
        $name = trim(preg_replace('/\s+/u', ' ', (string)($in['role'] ?? '')));
        $description = trim((string)($in['description'] ?? ''));
        $errors = [];
        if($name === '')
            $errors['role'] = 'Write the name of the role';
        elseif(mb_strlen($name) > 64)
            $errors['role'] = 'Up to 64 characters';
        else {
            $same = Role::ensureTable(fn() => $this->sql->row("SELECT `role_id` FROM `role` WHERE `role` = ?", [$name]));
            if(!empty($same) && (int)$same['role_id'] !== $roleId)
                $errors['role'] = 'There is already a role with this name';
        }
        $existing = $roleId > 0 ? $this->sql->row("SELECT * FROM `role` WHERE `role_id` = ?", [$roleId]) : [];
        if($roleId > 0 && empty($existing))
            $errors['*'] = 'The role does not exist any more';
        if($errors !== [])
            return ['ok' => false, 'errors' => $errors];
        if(!empty($existing) && $existing['role'] === $name && (string)$existing['description'] === $description)
            return ['ok' => true, 'errors' => [], 'role_id' => $roleId]; // nothing changed

        $qb = new QueryBuilder(false);
        $values = ['role' => $name, 'description' => $description, 'last_changed' => 'NOW()', 'last_changed_by' => $this->nick];
        $this->sql->begin('role save');
        try {
            if(empty($existing)) {
                $insert = $qb->insert('role', $values);
                $this->sql->query($insert['query'], $insert['parameters']);
                $roleId = $this->sql->last_insert_id();
            } else {
                $update = $qb->update('role', $values, ['role_id' => $roleId]);
                $this->sql->query($update['query'], $update['parameters']);
            }
            $this->sql->commit('role save');
        } catch(Throwable $e) {
            $this->sql->rollback('role save');
            throw $e;
        }
        $row = $this->sql->row("SELECT * FROM `role` WHERE `role_id` = ?", [$roleId]);
        (new Historian($this->sql, 'role', ['role_id']))->register(empty($existing) ? 'insert' : 'update', ['role_id' => $roleId], $row, $this->nick);
        Role::flush();
        return ['ok' => true, 'errors' => [], 'role_id' => $roleId];
    }

    /**
     * Deletes a role with its users and permissions (history first). Role 1 (Administrators) is never deleted here.
     * @return array{ok: bool, errors: array<string, string>, users?: int}
     */
    public function deleteRole(int $roleId): array {
        if(!Permiso::mayEditPermissions())
            return ['ok' => false, 'errors' => ['*' => 'Not allowed']];
        if($roleId === Role::ADMIN_ROLE)
            return ['ok' => false, 'errors' => ['*' => 'Administrators cannot be deleted']];
        $users = Role::delete_role($roleId, $this->nick);
        if($users < 0)
            return ['ok' => false, 'errors' => ['*' => 'The role does not exist any more']];
        return ['ok' => true, 'errors' => [], 'users' => $users];
    }

    // ---------------------------------------------------------------- the four views

    /**
     * Roles › users: the role_user rows, every user of every role.
     * @return list<array> role_id, role, is_admin, user_id, nick, last_changed, last_changed_by
     */
    public function roleUsers(): array {
        if(!Permiso::mayReadPermissions())
            return [];
        $rows = Role::ensureTable(fn() => $this->sql->array("SELECT r.`role_id`, r.`role`, ru.`user_id`, ru.`nick`, ru.`last_changed`, ru.`last_changed_by`"
          . " FROM `role_user` ru JOIN `role` r ON r.`role_id` = ru.`role_id` ORDER BY r.`role`, ru.`nick`, ru.`user_id`"));
        $nicks = $this->nicksOf(array_column($rows, 'user_id'));
        return array_map(fn($r) => [
          'role_id' => (int)$r['role_id'], 'role' => $r['role'], 'is_admin' => (int)$r['role_id'] === Role::ADMIN_ROLE,
          'user_id' => $r['user_id'], 'nick' => $nicks[$r['user_id']] ?? $r['nick'], 'known' => isset($nicks[$r['user_id']]),
          'last_changed' => $r['last_changed'], 'last_changed_by' => $r['last_changed_by'],
        ], $rows);
    }

    /**
     * Roles › permissions: the permission_role rows, what each role gives, with what each key means.
     * @return list<array> role_id, role, permission_name, section, subsection, label, saved, key, key_label, color, icon, is_none, unknown, last_changed, last_changed_by
     */
    public function rolePermissions(): array {
        if(!Permiso::mayReadPermissions())
            return [];
        $query = "SELECT pr.`role_id`, r.`role`, pr.`permission_name`, pr.`permission` AS saved, pr.`last_changed`, pr.`last_changed_by`,"
          . " p.`section`, p.`subsection`, p.`label`, p.`allowed_values`, p.`no_permission`"
          . " FROM `permission_role` pr JOIN `role` r ON r.`role_id` = pr.`role_id` JOIN `permission` p ON p.`permission_name` = pr.`permission_name`"
          . " ORDER BY r.`role`, p.`section`, p.`subsection`, p.`label`";
        $rows = [];
        foreach(Role::ensureTable(fn() => $this->sql->array($query)) as $row)
            $rows[] = ['role_id' => (int)$row['role_id'], 'role' => $row['role'], 'is_admin' => (int)$row['role_id'] === Role::ADMIN_ROLE] + $this->keyRow($row);
        return $rows;
    }

    /**
     * Permissions › roles: every defined permission with the roles that give it a key other than the no permission key.
     * @return list<array> permission_name, section, subsection, label, description, roles (list of role_id, role, key, key_label, color, icon), roles_text, invalid
     */
    public function permissionRoles(): array {
        if(!Permiso::mayReadPermissions())
            return [];
        $permissions = Role::ensureTable(fn() => $this->sql->array("SELECT p.* FROM `permission` p ORDER BY p.`section`, p.`subsection`, p.`label`, p.`permission_name`"));
        $given = [];
        foreach($this->sql->array("SELECT pr.`role_id`, r.`role`, pr.`permission_name`, pr.`permission` FROM `permission_role` pr JOIN `role` r ON r.`role_id` = pr.`role_id` ORDER BY r.`role`") as $row)
            $given[$row['permission_name']][] = $row;
        $rows = [];
        foreach($permissions as $row) {
            $definition = $this->definitionAcompleta($row);
            $roles = [];
            foreach($given[$row['permission_name']] ?? [] as $g) {
                if($definition === null)
                    continue;
                $key = Permiso::validOrNoPermission($row, (string)$g['permission']);
                if($key === $definition['no_permission'])
                    continue;
                $value = $this->valueOf($definition, $key);
                $roles[] = ['role_id' => (int)$g['role_id'], 'role' => $g['role'], 'key' => $key, 'key_label' => $value['label'] ?? $key, 'color' => $value['color'] ?? '', 'icon' => $value['icon'] ?? ''];
            }
            $rows[] = [
              'permission_name' => $row['permission_name'],
              'section' => $row['section'],
              'subsection' => $row['subsection'],
              'label' => $row['label'] !== '' ? $row['label'] : $row['permission_name'],
              'description' => (string)$row['description'],
              'values' => $definition['values'] ?? [],
              'roles' => $roles,
              'roles_text' => implode(' · ', array_map(fn($r) => $r['role'] . ': ' . $r['key_label'], $roles)),
              'invalid' => $definition === null,
            ];
        }
        return $rows;
    }

    /**
     * Users › roles: every user of the users table (up to 5000) with the roles it is in, and the users that are in a role but not in the table any more.
     * @return list<array> user_id, nick, known, roles (list of role_id, role), roles_text, roles_count
     */
    public function userRoles(): array {
        if(!Permiso::mayReadPermissions())
            return [];
        $members = [];
        $rows = Role::ensureTable(fn() => $this->sql->array("SELECT ru.`user_id`, ru.`nick`, r.`role_id`, r.`role` FROM `role_user` ru JOIN `role` r ON r.`role_id` = ru.`role_id` ORDER BY r.`role`"));
        foreach($rows as $row)
            $members[$row['user_id']][] = ['role_id' => (int)$row['role_id'], 'role' => $row['role'], 'nick' => $row['nick']];
        $out = [];
        foreach($this->sql->array("SELECT u.`user_id`, u.`nick` FROM ({$this->usersSelect}) u ORDER BY u.`nick`, u.`user_id` LIMIT 5000") as $u) {
            $id = (string)$u['user_id'];
            $out[] = $this->userRolesRow($id, (string)$u['nick'], true, $members[$id] ?? []);
            unset($members[$id]);
        }
        foreach($members as $id => $roles) // in a role, not in the table: the nick role_user kept
            $out[] = $this->userRolesRow((string)$id, $roles[0]['nick'], false, $roles);
        return $out;
    }

    protected function userRolesRow(string $id, string $nick, bool $known, array $roles): array {
        $list = array_map(fn($r) => ['role_id' => $r['role_id'], 'role' => $r['role']], $roles);
        return ['user_id' => $id, 'nick' => $nick, 'known' => $known, 'roles' => $list, 'roles_text' => implode(' · ', array_column($list, 'role')), 'roles_count' => count($list)];
    }

    // ---------------------------------------------------------------- the users of a role (clasificame)

    /**
     * For the user-classifier: the roles of the filter and every user of the table with the roles it is in.
     * @param string|array $role role name(s) or id(s), '' every role
     * @return array{users: list<array{user_id: string, nick: string}>, roles: list<array{role_id: int, role: string, description: string, is_admin: bool, members: list<string>}>}
     */
    public function assignments(string|array $role = ''): array {
        if(!Permiso::mayReadPermissions())
            return ['users' => [], 'roles' => []];
        [$where, $parameters] = $this->roleFilter($role);
        $roles = [];
        foreach(Role::ensureTable(fn() => $this->sql->array("SELECT r.* FROM `role` r" . ($where === '' ? '' : " WHERE $where") . " ORDER BY r.`role`", $parameters)) as $row) {
            $members = array_column($this->sql->array("SELECT `user_id` FROM `role_user` WHERE `role_id` = ?", [(int)$row['role_id']]), 'user_id');
            $roles[] = ['role_id' => (int)$row['role_id'], 'role' => $row['role'], 'description' => (string)$row['description'], 'is_admin' => (int)$row['role_id'] === Role::ADMIN_ROLE,
              'members' => array_map('strval', $members)];
        }
        $users = array_map(fn($r) => ['user_id' => (string)$r['user_id'], 'nick' => (string)$r['nick']],
          $this->sql->array("SELECT u.`user_id`, u.`nick` FROM ({$this->usersSelect}) u ORDER BY u.`nick`, u.`user_id` LIMIT 5000"));
        return ['users' => $users, 'roles' => $roles, 'user_id' => $this->userId];
    }

    /**
     * Saves what the user-classifier changed: one setMembership() per change; a change that fails does not stop the others, sending it again is safe.
     * @param array $changes [['role_id' =>, 'user_id' =>, 'member' => bool], ...]
     * @return array{ok: bool, errors: list<string>, changed: list<string>} errors are readable: "role, nick: what is wrong"
     */
    public function assignSave(array $changes): array {
        if(!Permiso::mayEditPermissions())
            return ['ok' => false, 'errors' => ['Not allowed'], 'changed' => []];
        $errors = [];
        $changed = [];
        foreach($changes as $change) {
            if(!is_array($change))
                continue;
            $roleId = (int)($change['role_id'] ?? 0);
            $userId = trim((string)($change['user_id'] ?? ''));
            $result = $this->setMembership($roleId, $userId, (bool)($change['member'] ?? false));
            if($result['error'] !== '')
                $errors[] = $result['role'] . ', ' . ($this->nickOf($userId) ?: $userId) . ': ' . $result['error'];
            elseif($result['changed'])
                $changed[] = $roleId . "\t" . $userId;
        }
        return ['ok' => $errors === [], 'errors' => $errors, 'changed' => $changed];
    }

    /**
     * Puts a user in a role or takes it out (history). A user that is not in the users table is left alone (nothing written, no error).
     * The acting user cannot take themself out of role 1 (Administrators).
     * @return array{changed: bool, error: string, role: string}
     */
    protected function setMembership(int $roleId, string $userId, bool $member): array {
        $role = $this->sql->row("SELECT * FROM `role` WHERE `role_id` = ?", [$roleId]);
        if(empty($role))
            return ['changed' => false, 'error' => 'Unknown role', 'role' => 'role ' . $roleId];
        if($userId === '')
            return ['changed' => false, 'error' => 'No user', 'role' => $role['role']];
        if(!$member && $roleId === Role::ADMIN_ROLE && $userId === $this->userId)
            return ['changed' => false, 'error' => 'You cannot take yourself out of Administrators', 'role' => $role['role']];
        $known = $this->user($userId);
        $existing = $this->sql->row("SELECT * FROM `role_user` WHERE `role_id` = ? AND `user_id` = ?", [$roleId, $userId]);
        if($member === !empty($existing))
            return ['changed' => false, 'error' => '', 'role' => $role['role']]; // as asked already
        if($member && $known === null)
            return ['changed' => false, 'error' => '', 'role' => $role['role']]; // not in the users table: not touched
        $historian = new Historian($this->sql, 'role_user', ['role_id', 'user_id']);
        if($member) {
            $insert = (new QueryBuilder(false))->insert('role_user', ['role_id' => $roleId, 'user_id' => $userId, 'nick' => $known['nick'], 'last_changed' => 'NOW()', 'last_changed_by' => $this->nick]);
            $this->sql->query($insert['query'], $insert['parameters']);
            $row = $this->sql->row("SELECT * FROM `role_user` WHERE `role_id` = ? AND `user_id` = ?", [$roleId, $userId]);
            $historian->register('insert', ['role_id' => $roleId, 'user_id' => $userId], $row, $this->nick);
        } else {
            $this->sql->query("DELETE FROM `role_user` WHERE `role_id` = ? AND `user_id` = ?", [$roleId, $userId]);
            $historian->register('delete', ['role_id' => $roleId, 'user_id' => $userId], $existing, $this->nick, 'taken out of the role');
        }
        Role::flush();
        return ['changed' => true, 'error' => '', 'role' => $role['role']];
    }

    // ---------------------------------------------------------------- the permissions of a role

    /**
     * Every defined permission (alphabetical by section, subsection, label) with the key the role gives, to edit them.
     * @return list<array> permission_name, section, subsection, label, description, values, no_permission, key, saved (null: no row), unknown, invalid, last_changed, last_changed_by
     */
    public function permissionsOf(int $roleId): array {
        if(!Permiso::mayReadPermissions())
            return [];
        $query = "SELECT p.*, pr.`permission` AS saved, pr.`last_changed`, pr.`last_changed_by` FROM `permission` p"
          . " LEFT JOIN `permission_role` pr ON pr.`permission_name` = p.`permission_name` AND pr.`role_id` = ?"
          . " ORDER BY p.`section`, p.`subsection`, p.`label`, p.`permission_name`";
        $rows = [];
        foreach(Role::ensureTable(fn() => $this->sql->array($query, [$roleId])) as $row) {
            $out = $this->keyRow($row) + ['description' => (string)$row['description']];
            $definition = $this->definitionAcompleta($row);
            $out['invalid'] = $definition === null;
            $out['values'] = $definition['values'] ?? [];
            $out['no_permission'] = $definition['no_permission'] ?? '';
            $rows[] = $out;
        }
        return $rows;
    }

    /**
     * Gives the role the keys asked. Nothing is deleted: a role that stops giving a permission holds the no permission key (a row without one is not written).
     * Role 1 (Administrators) cannot lose Edit of 'roles'.
     * @param array $changes [['permission_name' => name, 'permission' => key], ...]
     * @return array{ok: bool, errors: array<string, string>, changed?: string[]} All or nothing: nothing is written when any change has an error
     */
    public function savePermissions(int $roleId, array $changes): array {
        if(!Permiso::mayEditPermissions())
            return ['ok' => false, 'errors' => ['*' => 'Not allowed']];
        $role = Role::ensureTable(fn() => $this->sql->row("SELECT * FROM `role` WHERE `role_id` = ?", [$roleId]));
        if(empty($role))
            return ['ok' => false, 'errors' => ['*' => 'The role does not exist any more']];
        $errors = [];
        $writes = []; // permission name => ['key' =>, 'row' => existing or null, 'action' =>, 'motive' =>]
        foreach($changes as $change) {
            $name = (string)($change['permission_name'] ?? '');
            $permission = $this->sql->row("SELECT * FROM `permission` WHERE `permission_name` = ?", [$name]);
            $definition = empty($permission) ? null : $this->definitionAcompleta($permission);
            if($definition === null) {
                $errors[$name] = empty($permission) ? 'Unknown permission' : 'The definition of this permission is not valid';
                continue;
            }
            $name = $permission['permission_name'];
            $key = $change['permission'] ?? null;
            if(!is_string($key) || !in_array($key, array_column($definition['values'], 'key'), true)) {
                $errors[$name] = 'Not one of the options';
                continue;
            }
            if($roleId === Role::ADMIN_ROLE && Permission::normalize($name) === Permission::normalize(Role::ADMIN) && $key !== Permiso::EDIT) {
                $errors[$name] = 'Administrators always edit roles';
                continue;
            }
            $existing = $this->sql->row("SELECT * FROM `permission_role` WHERE `role_id` = ? AND `permission_name` = ?", [$roleId, $name]);
            if(empty($existing)) {
                if($key === $definition['no_permission'])
                    continue; // nothing to keep
                $writes[$name] = ['key' => $key, 'row' => null, 'action' => 'insert', 'motive' => ''];
            } elseif($existing['permission'] !== $key)
                $writes[$name] = ['key' => $key, 'row' => $existing, 'action' => 'update', 'motive' => $key === $definition['no_permission'] ? 'demoted' : ''];
        }
        if($errors !== [])
            return ['ok' => false, 'errors' => $errors];
        if($writes === [])
            return ['ok' => true, 'errors' => [], 'changed' => []];

        $qb = new QueryBuilder(false);
        $this->sql->begin('permission_role save');
        try {
            foreach($writes as $name => $write) {
                $insert = $qb->insert('permission_role', ['role_id' => $roleId, 'permission_name' => $name, 'permission' => $write['key'], 'last_changed' => 'NOW()', 'last_changed_by' => $this->nick],
                  true, ['role_id', 'permission_name']);
                $this->sql->query($insert['query'], $insert['parameters']);
            }
            $this->sql->commit('permission_role save');
        } catch(Throwable $e) {
            $this->sql->rollback('permission_role save');
            throw $e;
        }
        $historian = new Historian($this->sql, 'permission_role', ['role_id', 'permission_name']);
        foreach($writes as $name => $write) {
            $row = $this->sql->row("SELECT * FROM `permission_role` WHERE `role_id` = ? AND `permission_name` = ?", [$roleId, $name]);
            $historian->register($write['action'], ['role_id' => $roleId, 'permission_name' => $name], $row, $this->nick, $write['motive']);
        }
        Role::flush();
        return ['ok' => true, 'errors' => [], 'changed' => array_keys($writes)];
    }

    // ---------------------------------------------------------------- the key: the roles of a user and what they give

    /**
     * The dialog of the key: every role (is the user in it, can it be left) and the permissions of the filter with the key the user has through
     * its roles and which roles give that key.
     * @return array{user_id: string, nick: string, known: bool, roles: list<array>, permissions: list<array>}
     */
    public function userDialog(string $user_id, string|array $section = '', string|array $subsection = '', string|array $permission = ''): array {
        $userId = trim($user_id);
        if(!Permiso::mayReadPermissions() || $userId === '')
            return ['user_id' => $userId, 'nick' => '', 'known' => false, 'roles' => [], 'permissions' => []];
        $mine = Role::roles_of($userId);
        $roles = [];
        foreach(Role::ensureTable(fn() => $this->sql->array("SELECT * FROM `role` ORDER BY `role`")) as $row) {
            $id = (int)$row['role_id'];
            $roles[] = ['role_id' => $id, 'role' => $row['role'], 'description' => (string)$row['description'], 'member' => isset($mine[$id]),
              'locked' => $id === Role::ADMIN_ROLE && $userId === $this->userId && isset($mine[$id])];
        }
        [$where, $parameters] = $this->permissionFilter(['section' => $section, 'subsection' => $subsection, 'permission_name' => $permission]);
        $given = []; // permission name => [[role, key]]
        if($mine !== []) {
            $in = implode(',', array_fill(0, count($mine), '?'));
            foreach($this->sql->array("SELECT pr.`role_id`, pr.`permission_name`, pr.`permission` FROM `permission_role` pr WHERE pr.`role_id` IN ($in)", array_keys($mine)) as $g)
                $given[$g['permission_name']][] = [$mine[(int)$g['role_id']], $g['permission']];
        }
        $permissions = [];
        $query = "SELECT p.* FROM `permission` p" . ($where === '' ? '' : " WHERE $where") . " ORDER BY p.`section`, p.`subsection`, p.`label`, p.`permission_name`";
        foreach($this->sql->array($query, $parameters) as $row) {
            $definition = $this->definitionAcompleta($row);
            $out = ['permission_name' => $row['permission_name'], 'section' => $row['section'], 'subsection' => $row['subsection'],
              'label' => $row['label'] !== '' ? $row['label'] : $row['permission_name'], 'description' => (string)$row['description'], 'invalid' => $definition === null];
            if($definition === null) {
                $permissions[] = $out + ['key' => '', 'key_label' => '', 'color' => '', 'icon' => '', 'short_description' => '', 'by' => [], 'values' => []];
                continue;
            }
            $pairs = $given[$row['permission_name']] ?? [];
            $key = Role::strongest(array_column($pairs, 1), $definition);
            $value = $this->valueOf($definition, $key);
            $by = [];
            foreach($pairs as [$role, $saved])
                if(Permiso::validOrNoPermission($row, (string)$saved) === $key && $key !== $definition['no_permission'])
                    $by[] = $role;
            $permissions[] = $out + ['key' => $key, 'key_label' => $value['label'] ?? $key, 'color' => $value['color'] ?? '', 'icon' => $value['icon'] ?? '',
              'short_description' => $value['short_description'] ?? '', 'by' => $by, 'values' => $definition['values']];
        }
        return ['user_id' => $userId, 'nick' => $this->nickOf($userId), 'known' => $this->user($userId) !== null, 'roles' => $roles, 'permissions' => $permissions];
    }

    protected function definitionAcompleta(array $row): ?array {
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
    /**
     * Puts the user in exactly these roles (history of each change). The acting user cannot take themself out of role 1. A user that is not in
     * the users table is left alone (skipped true).
     * @param int[] $roleIds
     * @return array{ok: bool, errors: array<string, string>, changed?: int[], skipped?: bool}
     */
    public function saveUserRoles(string $user_id, array $roleIds): array {
        if(!Permiso::mayEditPermissions())
            return ['ok' => false, 'errors' => ['*' => 'Not allowed']];
        $userId = trim($user_id);
        if($userId === '')
            return ['ok' => false, 'errors' => ['*' => 'No user']];
        if($this->user($userId) === null)
            return ['ok' => true, 'errors' => [], 'changed' => [], 'skipped' => true];
        $wanted = array_values(array_unique(array_map('intval', $roleIds)));
        $errors = [];
        $changed = [];
        foreach(Role::ensureTable(fn() => $this->sql->array("SELECT `role_id` FROM `role`")) as $row) {
            $roleId = (int)$row['role_id'];
            $result = $this->setMembership($roleId, $userId, in_array($roleId, $wanted, true));
            if($result['error'] !== '')
                $errors[(string)$roleId] = $result['error'];
            elseif($result['changed'])
                $changed[] = $roleId;
        }
        return ['ok' => $errors === [], 'errors' => $errors, 'changed' => $changed];
    }

    // ---------------------------------------------------------------- history

    /** The history of a row of role, role_user or permission_role as the table of the history feature; '' when nothing changed or the table is not one of those */
    public function history(string $table, array $pk): string {
        if(!Permiso::mayReadPermissions() || !isset(self::HISTORY[$table]))
            return '';
        $key = [];
        foreach(self::HISTORY[$table] as $field)
            $key[$field] = $field === 'role_id' ? (int)($pk[$field] ?? 0) : trim((string)($pk[$field] ?? ''));
        $fields = ['role' => ['icon' => '👥', 'color' => 'blue'], 'description' => ['color' => 'gray'], 'permission' => ['icon' => '🔑', 'color' => 'blue']];
        return History::view($this->sql, $table, $key, $fields, ['nick']);
    }

    // ---------------------------------------------------------------- helpers

    /** a row of permission (+ saved, last_changed, last_changed_by) as the views show it: what the key given means */
    protected function keyRow(array $row): array {
        $definition = $this->definitionAcompleta($row + ['permission_name' => $row['permission_name']]);
        $saved = $row['saved'];
        $key = $definition === null ? '' : Permiso::validOrNoPermission($row, (string)$saved);
        $value = $definition === null ? null : $this->valueOf($definition, $key);
        return [
          'permission_name' => $row['permission_name'],
          'section' => $row['section'],
          'subsection' => $row['subsection'],
          'label' => $row['label'] !== '' ? $row['label'] : $row['permission_name'],
          'saved' => $saved,
          'key' => $key,
          'key_label' => $value['label'] ?? $key,
          'color' => $value['color'] ?? '',
          'icon' => $value['icon'] ?? '',
          'is_none' => $definition !== null && $key === $definition['no_permission'],
          'unknown' => $definition !== null && $saved !== null && $saved !== '' && $saved !== $key,
          'last_changed' => $row['last_changed'],
          'last_changed_by' => $row['last_changed_by'],
        ];
    }

    protected function valueOf(array $definition, string $key): ?array {
        $i = array_search($key, array_column($definition['values'], 'key'), true);
        return $i === false ? null : $definition['values'][$i];
    }

    /** @return array<int, list<string>> role_id => the permission names it gives (a key other than the no permission key) */
    protected function givenByRole(): array {
        $given = [];
        foreach($this->sql->array("SELECT pr.`role_id`, pr.`permission_name`, pr.`permission`, p.`allowed_values`, p.`no_permission` FROM `permission_role` pr JOIN `permission` p ON p.`permission_name` = pr.`permission_name`") as $row) {
            $definition = $this->definitionAcompleta($row);
            if($definition !== null && Permiso::validOrNoPermission($row, (string)$row['permission']) !== $definition['no_permission'])
                $given[(int)$row['role_id']][] = $row['permission_name'];
        }
        return $given;
    }

    /** @return array<string, string> user_id => nick, of the users of the table among the ids given */
    protected function nicksOf(array $userIds): array {
        $userIds = array_values(array_unique(array_map('strval', $userIds)));
        if($userIds === [])
            return [];
        $nicks = [];
        foreach(array_chunk($userIds, 500) as $chunk) {
            $in = implode(',', array_fill(0, count($chunk), '?'));
            foreach($this->sql->array("SELECT u.`user_id`, u.`nick` FROM ({$this->usersSelect}) u WHERE u.`user_id` IN ($in)", $chunk) as $row)
                $nicks[(string)$row['user_id']] = mb_substr((string)$row['nick'], 0, 32);
        }
        return $nicks;
    }

    /** WHERE of a role filter: names or ids, '' no filter. @return array{0: string, 1: array} */
    protected function roleFilter(string|array $role): array {
        $wanted = array_values(array_filter(is_array($role) ? $role : [$role], fn($w) => is_scalar($w) && (string)$w !== ''));
        if($wanted === [])
            return ['', []];
        $marks = implode(',', array_fill(0, count($wanted), '?'));
        return ["(r.`role` IN ($marks) OR r.`role_id` IN ($marks))", array_merge(array_map('strval', $wanted), array_map('strval', $wanted))];
    }

    /** WHERE of the permission filters (column of permission => wanted, '' no filter). @return array{0: string, 1: array} */
    protected function permissionFilter(array $filters): array {
        $where = [];
        $parameters = [];
        foreach($filters as $column => $wanted) {
            $wanted = array_values(array_filter(is_string($wanted) ? [$wanted] : $wanted, fn($w) => is_string($w) && $w !== ''));
            if($wanted === [])
                continue;
            $where[] = "p.`$column` IN (" . implode(',', array_fill(0, count($wanted), '?')) . ")";
            array_push($parameters, ...$wanted);
        }
        return [implode(' AND ', $where), $parameters];
    }
}
