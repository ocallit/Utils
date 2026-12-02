# common

The feature every other feature stands on. It holds the database connection and the context, so no feature has a bootstrap of its own.

## The rules (they do not bend)

1. **Place:** a feature lives in `src/<featurename>/`, exactly at this level (as `permission`, `parameter`, `clasificame`, `common`). Features reach each other with relative paths (`../common/`, `../clasificame/`) and nothing else.
2. **One database:** all the features of a project use the same database and the same credentials, set once in `database.php`.
3. **Autoload:** `composer.json` loads every class of `src/` by itself (`classmap`). No `require` of a class. After adding a class file run `composer dump-autoload`.
4. **Sqler:** `ocallit/sqler` is the only way to the database, in every feature and in every page that uses one.
5. **The context:** a page or an api of a feature starts with `$context = require __DIR__ . '/../common/context.php';` (it loads the autoloader too).

## Files

- `database.php` the credentials.
- `Common.php` `Common::sql()`, the shared `SqlExecutor`.
- `context.php` the user of the request, what the features read. Replace its `USER` block with the project's session code and set `$userIsWired = true`; until then it only answers localhost.
