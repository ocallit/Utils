# permission

Who can do what: a permission is defined by the developers (`Articles: R/W, R/O, Nada`, `Export data: Yes, No`) and the business owner gives each user one of its keys.
A feature of the project: it lives at `src/permission/` and stands on `src/common/` (database, context) and `ocallit/sqler`; its group dialog uses `src/clasificame/`. Rules: `../common/README.md`.

1. The tables are created by themselves the first time they are read and do not exist (needs a database user that can CREATE), with the accent and case insensitive collation of the server (`SqlExecutor::collationAiCi()`). Or run `permission.sql` by hand. It also inserts the permission `permissions` and the first administrator, `user_id` 1 (see below).
2. Replace the `USER` block of `../common/context.php` (the one context of the project, with the database credentials of `../common/database.php`) with the project's session code: the `nick` and the `user_id` of the user that is using the application, and `users_select` (see below). Rules of the project: see `../common/README.md`.
3. Developers define permissions with INSERT (`permission_name`, `section`, `subsection`, `label`, `description`, `allowed_values`, see below).
4. Code asks (no editor loaded):
   ```php
   Permission::init($sql, $currentUserId, '/permission/'); // who is the user, where this directory is served
   Permiso::permission('articles');          // 'R/W', 'R/O', ... the key of the current user
   Permiso::permission('articles', $userId); // of another user
   
   
   Permission::permission_definition('articles');    // section, subsection, label, description, values (key, label, icon, color, short_description, long_description), no_permission
   Permission::access();                             // what the current user can do in the permission pages: Edit, R/O or None
   ```
   Compare with the keys that give something (`=== 'R/W'`, `=== 'Yes'`), never with the key that means no permission, it is not the same in every permission.

## Who can use the permission pages

The permission `permissions` (inserted by `permission.sql`) rules this feature: **Edit** assigns permissions (sees every user's and changes them), **R/O** only sees them, **None** does not even see them (no key button, no page, the API says Not allowed). So the project gives nothing about access: it is what the user holds, like any other permission. It is a permission like the others: it is given in the dialog or with an INSERT.

- **The first administrator** is `user_id` 1, inserted by `permission.sql` (`INSERT IGNORE`: what you changed stays). Another one, or the first one when your ids are not 1: `INSERT INTO permission_user (user_id, permission_name, permission, nick) VALUES ('<id>', 'permissions', 'Edit', '<nick>');` from phpMyAdmin or wherever you run SQL. After that the administrators add others in the pages. `Permission::check()` tells when nobody holds Edit.
- **A user cannot lower their own key of `permissions`** (Edit to R/O or None): the server refuses it, so the last administrator cannot lock everybody out from the pages. Only this permission has that rule; an administrator can change their other permissions and can lower or raise anybody else's. An administrator can give any key of any permission, whatever their own.
- `PermissionEditor::forget_user()` and `PermissionEditor::delete_permission()` do not remove the last user that can assign permissions (nor delete `permissions`) unless `$force = true`.

## The users

The editor receives `users_select`, a single SELECT of the project that returns the users with the columns `user_id` and `nick`, one row per user: `SELECT CAST(id AS CHAR) AS user_id, nick FROM users WHERE active = 1`. A fixed string of the code, never from a request (it must be one SELECT, without `;`). The `user_id` in the form the project always uses (trimmed, same case, a binary uuid converted): it is compared exactly. Do not join your users table with the permission tables in SQL (their collations differ), the feature asks the select by itself.

- The picker of the main page ("Add user…") searches that select by nick, to give permissions to a user that has no row yet.
- The nick written in `permission_user.nick` is the one of the select, never one sent by the browser. The title of the dialog uses it too.
- **A user that is not in the select is left alone**: a save for it writes nothing and fails with nothing (the dialog says "This user is not in the list of users"). The rows it already has stay as they are (the main page shows them, with the nick they were written with).

## The rules

- `allowed_values` is a JSON list, strongest first, **the last key is the one with no permission** (`Nada`, `No`): `[{"key":"R/W","label":"Edit","icon":"✎","color":"green","short_description":"Create and edit","long_description":"..."},{"key":"R/O","label":"View"},{"key":"Nada","color":"red"}]`. `key` is what the program uses. `label` missing is the key, the other fields missing are `''`. `color`: `red`, `green`, `amber`, `blue`, `gray` or `#rgb`/`#rrggbb`. `icon` is text (an emoji). A repeated key or an item without key makes the permission invalid: it is treated as not defined (`Permission::check()` says so).
- A user without a row, a blank saved key, and a key that is not (any more) in `allowed_values` all mean **the no permission key**, never an error. A permission that is not defined is `Nada`. A blank is a real key only when the definition lists `""`.
- `permission.no_permission` is the no permission key. The developer does not have to insert it: `Permission::check()` fills it with the last key. Once it is set it **wins**: a key added at the end of `allowed_values` later does not become the no permission key (everybody without a row would suddenly have it). `check()` reports that difference so the developer decides (put the new key before the no permission key, or change the column).
- `permission_user` has one row per user and permission: `user_id`, `permission_name`, `permission` (the key), `nick` (of the user when it was written, stays if the user is deleted), `last_changed`, `last_changed_by`. `user_id` is an opaque string of up to 255 characters (an int, a UUID, a Firebase uid), case sensitive: always pass it in the same form, trimmed.
- The editor never deletes: to take a permission away it writes the no permission key (the row stays, the history says `demoted`). A user without a row that is given the no permission key gets no row. When the editor saves a user it also rewrites that user's blank rows with the no permission key.
- Every change is kept by `Ocallit\Sqler\Historian` in `permission_user_hist` (and `permission_hist` for what `check()` writes). `permission.sql` creates those tables too, with a `pk` wide enough for a long user id.

## Developers

```php

$editor->forget_user($userId, 'user deleted');  // when a user is deleted: history (delete) of its rows, then delete them
$editor->delete_permission('articles');       // history of permission_user and permission (delete), then delete (the grants go with it)
```
Deleting a user's rows or a permission with plain SQL leaves no history: the foreign key (`ON DELETE CASCADE`) writes none. These helpers are not reachable from `api.php`.

## The key

`Permiso::key()` prints a key button that opens the dialog with the permissions of a user. All keys are optional: `user_id` (none: the current user), `section`, `subsection`, `permission` (a name or a list), `label` (text beside the icon), `tooltip`. `''` is not filtered. Returns `''` when the access is `None`, and adds the `permission.css` and `permission.js` links the first time (or put `<?= Permission::assets() ?>` in the head).

```php
<?= Permiso::buttonPermissionsForUser(user_id: $user['id']) ?>                                                   // all of that user's permissions
<?= Permiso::buttonPermissionsForUser(user_id: $user['id'], section: 'Content') ?>                               // one section
<?= Permiso::buttonPermissionsForUser(user_id: $user['id'], permission: ['articles', 'billing'], label: 'Roles') ?>
```

A user with `R/O` of `permissions` gets a key that opens the dialog read only (a plain table, one row per permission, with Copy table and Export CSV, that pastes clean into Word or Excel); with `Edit` the key is red and the dialog edits (one choice per permission, radio buttons or a select when there are more than five keys; the colors, icons and short descriptions of `allowed_values` show). The server decides what a user can really do, the key can only ask for less. Without PHP, load `permission.css` and `permission.js` and use any element:

```html
<button type="button" data-rjperm-filter='{"user_id":"42","section":"Content"}'>Permissions</button>
```

`"mode":"view"` in it makes it read only. Everything of this feature is prefixed `rjperm`: css classes and variables `rjperm-*`, html attribute `data-rjperm-filter`, js globals `rjPermDialog` and `rjPermTable`, event `rjperm:saved` (fired after a save, a page that shows permissions can reload on it). One click listener on `document` looks for the attribute; the page is not scanned.

`key_example.php` inserts sample permissions and grants (`ON DUPLICATE KEY UPDATE`, what you change stays), shows the read only key (ana), the red edit key (admin) and the missing key (lucia, None), what `user_permission()` and `can()` answer and what `check()` did. `index.php` is the main page (Tabulator): the user picker and the permissions given to every user, with search, column filters (`>5 <b =x !=x !x a..c`), sort, Export CSV; the button of a row opens the dialog of that user and permission. `defined.php` lists the defined permissions (Tabulator) with a button per permission that opens the clasificame dialog to put the users in its keys; the first button of a row of `index.php` and `Permiso::keyUsers()` open the same dialog. The js and css links carry `?v=<file time>` so a browser never keeps an old `permission.js` (an old one ignores the buttons of a new page without any error).

## The users of a permission (clasificame)

The other way round: instead of the permissions of a user, the users of a permission, with the clasificame widget (`../clasificame/`, tabbed: one tab per permission, the users in the keys of it, drag or use the row buttons, one Save for all the tabs).

- **Main page**: each row of the table has, in the first column (the `#` row number is the second), two more buttons: 👥 views the users of that permission (read only), ✎ (only with `Edit`) assigns them.
- **Key**: `Permiso::keyUsers(section: 'Reports')` prints a key (same filters as `key()` without `user_id`, plus `label`, `tooltip`) that opens the tabs for the permissions of the filter. Without PHP: `data-rjperm-assign='{"section":"Reports"}'` or `rjPermAssign.open({permission: ['articles']})`.
- It needs the clasificame files and SortableJS: the page includes the links itself (`index.php` and `key_example.php` show them), once, together with SortableJS: `Permiso::key()` and `keyUsers()` print only the button. clasificame is always `../clasificame/src/` from this directory: its `clasificador.js`, `clasificador.css`, `clasificador_tabs.js` and `clasificador_tabs.css` are all in that one folder.
- Groups of users (choose a group, "Send the group to…" a key, Edit group, New group) are in every tab. They are clasificame's (`ClasificaGrupo`, `../clasificame/src/index.php`, `item_type` `usuarios`, tables `clasifica_grupo` and `clasifica_grupo_item`), so any part of the system can use the same groups. Anyone that sees the dialog uses them; every user can create, change and delete them: `../clasificame/src/index.php` passes `true` and depends on no permission feature; a website that wants to restrict it puts its own check there.
- API: `assign` (users and keys of the filtered permissions) and `assign_save` (`changes`: `permission_name`, `user_id`, `permission`). The rules are the same as in the user dialog (a user cannot lower their own key of `permissions`). Saving is one transaction per user, not for all: if one fails the others are saved and the tab stays unsaved, saving again is safe.

## When something fails

The page and the dialog say it short: `Error: can't connect to the database.`, `Error reading permissions.`, `Error writing permissions.` (also `Error: can't reach the server.`, `Error: the table library (Tabulator) did not load.`). Every failure ends with `(ref 1a2b3c4d)`, the PHP error log has the full exception under `[permission 1a2b3c4d]`, and the reply carries the exception (type, message, file, line, trace) under "What to tell us" with a "Copy error report" button, because developers often cannot read the server logs. `'details' => false` in the context hides it. PHP errors are never printed in the response, they would break the JSON.

## The tables

The main page (`index.php`, the grants) and the defined permissions page (`defined.php`) have the select column of `../tabulator/` (rjTabSelect): mark rows, see only the marked / unmarked ones, totals of the marked rows over Nick / Permission (count) and Users (sum). Both pages load `tabulator_select.css` and `tabulator_select.js` after Tabulator. The grants table is indexed by `rjid` (`user_id` + `permission_name`, built in `permission.js`), the defined one by `permission_name`.
