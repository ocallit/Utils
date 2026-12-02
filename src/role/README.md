# role

Who can do what, by role: the developers define permissions (the `permission` table of `../permission/`: `Articles: R/W, R/O, Nada`), the business owner creates roles (`Editors`, `Viewers`), puts users in them and gives each role a key of each permission. A user has, of each permission, the strongest key its roles give.
A feature of the project: it lives at `src/role/` and stands on `src/common/` (database, context), `src/permission/` (the definitions of the permissions, `Permission.php` and `permission.sql`), `src/history/`, `src/tabulator/` and `ocallit/sqler`; its users dialog uses `src/clasificame/`. Rules: `../common/README.md`.

**A program uses roles or permissions by user, never both.** With roles the code asks `Role::can()`, `permission_user` is not read. Everything the permission feature has, this one has by role, plus creating roles and putting users in them.

1. The tables are created by themselves the first time they are read and do not exist (needs a database user that can CREATE), with the accent and case insensitive collation of the server; the permission tables too when they are missing. Or run `permission.sql` and then `role.sql` by hand. `role.sql` also inserts the permission `roles` and role 1, Administrators, with user 1 in it (see below).
2. In `../common/context.php` set `users_table`, `users_id_field` and `users_nick_field`: the users table of the project, its id column and its nick column (they may be the same column). The feature reads the users from it, never from the browser. The sample context points to `users_example`, which `key_example.php` creates.
3. Developers define permissions with INSERT in `permission` (see `../permission/README.md`).
4. Code asks (no editor loaded):
   ```php
   Role::init($sql, $currentUserId, '/role/');     // who is the user, where this directory is served
   Role::user_permission('articles');             // 'R/W', 'R/O', ... the strongest key the roles of the current user give
   Role::user_permission('articles', $userId);    // of another user
   Role::can('articles', 'R/O');                  // R/O or stronger (the keys go strongest first)
   Role::hasPermission('articles', 'R/O');        // exactly R/O; hasPermission('articles', ['R/W', 'R/O']): exactly one of them (an empty array: false)
   Role::roles_of($userId);                       // [role_id => role name]
   Role::access();                                // what the current user can do in the role pages: Edit, R/O or None
   ```
   Compare with the keys that give something (`=== 'R/W'`, `=== 'Yes'`), never with the key that means no permission.
5. `../history/deleted.php` and `api.php` (the deleted records) and `../clasificame/src/index.php` (the groups) ask no permission: each has a `true` that the project replaces with its own check.

## Who can use the role pages

The permission `roles` (inserted by `role.sql`) rules this feature, through the roles: **Edit** creates and changes roles, puts users in them and gives them permissions; **R/O** only sees; **None** does not even see them (no key button, no page, the API says Not allowed).

- **Role 1, Administrators,** is special: it cannot be deleted, it always gives `roles: Edit` (a save that lowers it is refused), and a user cannot take themself out of it. So somebody can always edit roles. `role.sql` creates it and puts `user_id` 1 in it. Another first administrator, or the first one when your ids are not 1: `INSERT INTO role_user (role_id, user_id, nick) VALUES (1, '<id>', '<nick>');`.
- `Role::forget_user()` does not remove the last user of role 1, and `Role::delete_role()` does not delete role 1, unless `$force = true`.

## The rules

- `role`: `role_id`, `role` (the name for the user, unique, case and accent insensitive, up to 64 characters), `description` (a text the user writes to know what the role is about), `last_changed`, `last_changed_by`.
- `role_user`: one row per user and role: `role_id`, `user_id` (an opaque string of up to 255 characters, case sensitive, always in the same form, trimmed), `nick` (of the user when it was written, from the users table, stays if the user is deleted), `last_changed`, `last_changed_by`. Taking a user out of a role deletes the row (history action delete, motive `taken out of the role`).
- `permission_role`: one row per role and permission: `role_id`, `permission_name`, `permission` (the key), `last_changed`, `last_changed_by`. Never deleted by the editor: a role that stops giving a permission holds the no permission key (history says `demoted`). A key that is not (any more) one of the keys of the permission is read as the no permission key, never an error.
- **The strongest wins:** `Role::user_permission()` takes, among the keys the roles of the user give, the one that comes first in `allowed_values`. No role gives it: the no permission key. Permission not defined: `Nada`.
- A user that is not in the users table is left alone: a save for it writes nothing and fails with nothing (the dialog says so). The rows it already has stay (the tables show them with the nick they were written with, marked).
- Every change is kept by `Ocallit\Sqler\Historian` in `role_hist`, `role_user_hist` and `permission_role_hist`. `role.sql` creates those tables too. The 🕘 button of every row shows the history of that row (`../history/`, `RoleEditor::history()`). Deleting a role writes the history (delete) of the role, its users and its permissions first, then deletes (the foreign keys cascade): the deleted records screen `../history/deleted.php?table=role` (also `role_user`, `permission_role`; they are in `history_tables` of `../common/context.php`) lists them with the values they had.

## Developers

```php
Role::check();                                   // reports what is wrong: role 1 missing or without Edit of 'roles' or without users, keys given that are not keys; also Permission::check()
Role::forget_user($userId, 'dev', 'user deleted');  // when a user is deleted: history (delete) of its role_user rows, then delete them
Role::delete_role(3, 'dev');                     // history of role, role_user and permission_role (delete), then delete
```
Deleting with plain SQL leaves no history: the foreign keys (`ON DELETE CASCADE`) write none.

## The keys

`Role::key()` prints a key button that opens the dialog with the roles of a user and the permissions they give. All keys are optional: `user_id` (none: the current user), `section`, `subsection`, `permission` (the permissions shown), `label` (text beside the icon), `tooltip`. Returns `''` when the access is `None`, and adds the `role.css` and `role.js` links the first time (or put `<?= Role::assets() ?>` in the head).

```php
<?= Role::key(user_id: $user['id']) ?>                                           // the roles of that user and every permission
<?= Role::key(user_id: $user['id'], section: 'Content', label: 'Roles') ?>       // only the permissions of a section
<?= Role::keyUsers(role: ['Editors', 'Viewers'], label: 'Users') ?>             // the users of those roles (none: every role)
```

With `R/O` of `roles` the dialog is read only (the roles the user is in, and a table permission › key › given by which roles, with Export CSV); with `Edit` the key is red and the dialog changes the roles of the user (a checkbox per role; Administrators is locked for yourself). The server decides what a user can really do, the key can only ask for less. Without PHP, load `role.css` and `role.js` and use any element:

```html
<button type="button" data-rjrole-filter='{"user_id":"42","section":"Content"}'>Roles</button>
<button type="button" data-rjrole-assign='{"role":["Editors"]}'>Users of Editors</button>
```

`"mode":"view"` in it makes it read only. Everything of this feature is prefixed `rjrole`: css classes and variables `rjrole-*`, html attributes `data-rjrole-filter` and `data-rjrole-assign`, js globals `rjRolePage`, `rjRoleDialog`, `rjRoleUsers`, `rjRolePermissions`, `rjRoleEdit`, event `rjrole:saved` (fired after a save, a page that shows roles can reload on it). One click listener on `document` looks for the attributes; the page is not scanned.

`key_example.php` creates the sample users table, sample permissions, two roles with their users and permissions (what you change later stays), shows the keys of four users (red, plain and missing), what `user_permission()` and `can()` answer and what `check()` did.

## The page

`index.php`, five tabs, every one a Tabulator with the select column of `../tabulator/` (rjTabSelect: mark rows, see only the marked / unmarked ones, counts and sums of the marked rows), search, column filters (`>5 <b =x !=x !x a..c`), sort by several columns, Export CSV, and the 🕘 history of each row:

- **Roles**: New role (Edit), and per role ✎ change (name, description), 👥 the users (clasificame, below), 🔑 the permissions (a card per permission with its keys, like the permission dialog; read only: a plain table to copy), 🕘, ⓘ, 🗑 delete (never Administrators). Users and Permissions count what each role has and gives.
- **Roles › users**: one row per user in a role; 👥 assigns the users of that role, 🔑 the roles of that user.
- **Roles › permissions**: one row per permission a role gives, with the key colored; 🔑 edits the permissions of the role.
- **Permissions › roles**: every defined permission with the roles that give it (`Editors: Edit · Viewers: View`).
- **Users › roles**: every user of the users table (up to 5000) with its roles, plus the users that are in a role but not in the table any more; 🔑 changes the roles of the user.

The tabs are built when first opened and all reload after a save. The hash of the url keeps the tab (`index.php#user_roles`). The js and css links carry `?v=<file time>` so a browser never keeps an old `role.js`.

## The users of a role (clasificame)

The 👥 buttons and `Role::keyUsers()` open the clasificame widget (`../clasificame/`, tabbed: one tab per role, two lists, In the role and Not in the role, drag or use the row buttons, one Save for all the tabs). Yourself in Administrators is locked. It needs the clasificame files and SortableJS: `Role::assetsAssign()` sends the links (`keyUsers()` and `index.php` already do); clasificame is always `../clasificame/src/` from this directory. The groups of users (choose a group, send it to a list, edit, new) are clasificame's (`ClasificaGrupo`, `item_type` `usuarios`), shared by every part of the system; every user can create, change and delete them (`../clasificame/src/index.php` passes `true`: it depends on no permission or role feature).

- API: `assign` (users and roles of the filter) and `assign_save` (`changes`: `role_id`, `user_id`, `member`). Each change is saved on its own: if one fails the others are saved and the tab stays unsaved, saving again is safe.

## When something fails

The page and the dialogs say it short: `Error: can't connect to the database.`, `Error reading roles.`, `Error writing roles.` (also `Error: can't reach the server.`, `Error: the table library (Tabulator, rjTabSelect) did not load.`). Every failure ends with `(ref 1a2b3c4d)`, the PHP error log has the full exception under `[role 1a2b3c4d]`, and the reply carries the exception (type, message, file, line, trace) under "What to tell us" with a "Copy error report" button. `'details' => false` in the context hides it. PHP errors are never printed in the response, they would break the JSON.

## API (`api.php`, POST application/json)

`roles` · `role_save` (`role`: `role_id` 0 for a new one, `role`, `description`) · `role_delete` (`role_id`) · `role_users` · `role_permissions` · `permission_roles` · `user_roles` · `users` (`search`) · `assign` (`filter.role`) · `assign_save` (`changes`) · `permissions` (`role_id`) · `permissions_save` (`role_id`, `changes`: `permission_name`, `permission`) · `user` (`user_id`, `filter`: `section`, `subsection`, `permission`) · `user_save` (`user_id`, `roles`: ids) · `history` (`table`: `role` | `role_user` | `permission_role`, `pk`). Every reply of a view carries `access`.
