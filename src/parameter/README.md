# parameter

One set of parameters per app. Copy this directory into a project.

1. The `parameter` table is created by itself the first time it is read and does not exist (needs a database user that can CREATE), with the accent and case insensitive collation of the server (MySQL 8.0.1+: `utf8mb4_0900_ai_ci`, older MySQL and MariaDB: `utf8mb4_unicode_ci`; Sqler's `collationAiCi()`, an older Sqler uses `utf8mb4_unicode_ci`). Or run `parameter.sql` by hand.
2. Replace the `USER` block of `../common/context.php` (the one context of the project, with the database credentials of `../common/database.php`) with the project's session code: the user's nick and the `permission` (`None`, `R/O`, `Edit`). Rules of the project: see `../common/README.md`.
3. Code reads values (no editor loaded):
   ```php
   Parameter::init($sql, Parameter::EDIT, '/parameter/'); // the user's permission: R/O, Edit (anything else is None), and where this directory is served
   Parameter::value('timeout', 'second'); // typed value in the unit asked: timeout is 1 minute -> 60. No unit: as stored
   Parameter::param('timeout');         // the whole row (or null)
   Parameter::get('x', $default);    // string
   Parameter::typed('x', $default);  // int|float|DateTimeImmutable|bool|array|string
   Parameter::section('Articles', 'Publishing', true);
   Parameter::range('oil_price');    // ['crit_min'=>, 'warn_min'=>, 'warn_max'=>, 'crit_max'=>] numbers, null when not set
   Parameter::level('oil_price', $x); // ['code' => 'OK'|'WARN_LOW'|'WARN_HIGH'|'CRIT_LOW'|'CRIT_HIGH'|'NO_RANGE', 'reason', 'data']
   ```
   Column `capture` (`Value`, `Warn`, `Critical`, `Warn & Critical`, default `Value`; any type except enum and set) says what the user captures: the single value, or instead of it the thresholds `warn_min`, `warn_max` (Warn), `crit_min`, `crit_max` (Critical), or all four. Thresholds are of the parameter type (`string`: lengths) and follow `decimals`, `min`, `max` and `units`. At least one is required (`required = 'Optional'` allows none); given ones must satisfy crit_min <= warn_min <= warn_max <= crit_max. Limits are inclusive: a value at or below `*_min`, at or above `*_max` is past it; critical is checked first. `Parameter::level()` decides, callers act on it.
4. `parameter/index.php` is the main page (Tabulator), `parameter/sections.php` the same parameters as a tree (sections › subsections › parameters, Tabulator dataTree) with how many each one contains. `rjParamDialog.open({parameter}|{section}|{section, subsection})` opens the dialog from any page that loads `parameter.css` and `parameter.js`.

Developers define parameters with INSERT. Users with `Edit` change only value and units. Units come from the `units` ENUM of the table (add with ALTER TABLE). `secret = 'Yes'` hides a parameter from `R/O`, and its history records only that the value changed.
Storage: numbers with `.`, ISO dates, `Yes`/`No`, `set` as a JSON array, `options` as JSON (`["a","b"]` or `{"a":"Label"}`). Changes are kept in `parameter_hist` (Historian).

## Gear on a page

Any page can show a gear that opens the dialog with the parameters it needs. The dialog shows what the permission allows and exports it as CSV (secret parameters are never exported). It is modal.

```php
<?= Parameter::gear(section: 'Articles') ?>
<?= Parameter::gear(section: 'Articles', subsection: 'Publishing') ?>
<?= Parameter::gear(parameter: ['article_auto_publish', 'article_page_size'], label: 'Page settings', tooltip: 'Edit this page settings') ?>
```

`gear(string|array $section = '', string|array $subsection = '', string|array $parameter = '', string $label = '', string $tooltip = '')`: all optional, `''` is not filtered, none: all parameters; each filter is a name or a list of names. `label` is text beside the icon, `tooltip` the hover text. Returns `''` when the permission is None. The `parameter.css` and `parameter.js` links are added by the first call only (flag), or put `<?= Parameter::assets() ?>` in the head.

Without PHP, load `parameter.css` and `parameter.js` and use any element (keys section, subsection, parameter, all optional):

```html
<button type="button" data-rjparam-filter='{"section":"Articles","subsection":"Publishing"}'>Settings</button>
```

One click listener on `document` looks for `data-rjparam-filter`; the page is not scanned. Everything of this feature is prefixed `rjparam`: css classes and variables `rjparam-*`, html attribute `data-rjparam-filter`, js globals `rjParamDialog` and `rjParamTable`, event `rjparam:saved`. Search for `rjparam` to find all uses.

The link to the whole list is `parameter/index.php` (search, column filters, sort, Export CSV, click a row to view or edit). After a save the document fires `rjparam:saved`; a page that shows parameter values can listen to it and reload.

Empty is `''`: the editor stores `''` (never NULL) when a user clears a value or a threshold, an error if the parameter is `Required`. A NULL inserted by a developer reads and shows as `''`, and `Parameter::get()` and `typed()` return the default for both.

Units: the `units` ENUM has one value for each unit (`second`, `minute`, `hour`, `day`, `month`, `year`, `USD`, ...; never `sec` or `seconds` too). The column `valid_units` of a parameter is a JSON list of the units its editor chooses from, e.g. `'["second","minute","hour"]'` (`""` in the list is the blank unit); NULL or blank: for a parameter of type `timeUnit` the choices are the time units (`second`, `minute`, `hour`, `day`, `month`, `year`; it is not copied into the column, so the list lives in one place), for any other type the unit is fixed (the `units` column, blank by default) and the editor cannot change it. The editor must pick one of the listed units: with more than one choice the dialog shows a combo next to the number (the current unit selected), with one or none the unit is shown as text. Meant to make time units easy to enter (the user writes the number, picks the unit) and other units clearer, e.g. `USD`.

Units conversion (`Parameter::value($name, $unit)`, `Parameter::convert($value, $from, $to)`): `second`, `minute`, `hour`, `day` convert exactly; `month` and `year` only between themselves (12 months = 1 year), because their length in days varies. Any other conversion (`USD` to `second`, `minute` to `month`, a parameter that is not a Number) throws `InvalidArgumentException`: it is a coding error, not an empty value. A missing or empty parameter returns the default, unconverted.

## When something fails

The page and the dialog say it short: `Error: can't connect to the database.`, `Error reading parameters.`, `Error writing parameters.` (also `Error: can't reach the server.`, `Error: the table library (Tabulator) did not load.`). The words are in `Parameter::explain()`.

Every failure ends with `(ref 1a2b3c4d)`, and the PHP error log has the full exception under `[parameter 1a2b3c4d]` (where the log is: the `error_log` setting of php.ini, Apache's error log when not set; XAMPP: `apache/logs/error.log`). PHP errors are never printed in the response, they would break the JSON.

The error reply carries the exception (type, message, file, line, trace) because developers often cannot read the server logs: the page shows it under "What to tell us" with a "Copy error report" button (text with the message, ref, page, time, browser and the technical details), and the browser console has it. `'details' => false` in the `$context` hides it. If the server did not answer JSON, the report holds what it answered (an empty answer is a PHP fatal or parse error: only the server log has it).

## Main page (`index.php`) and the example of the gear

`gear_example.php` shows the gear: read only (permission R/O, normal color) and write (Edit, red), with and without PHP.

The table: actions first (Edit or View, and ⓘ that pops up the description), row number, section, subsection, label, parameter and type (users that can edit), value, units, last edited, edited by. Sort (Shift + click for several columns), move columns, search box, Export CSV (the rows as filtered). Column filters: text (contains), `>5 >=5 <b <=b =x !=x` (numbers compare as numbers, anything else alphabetically ignoring case and accents: `aba` < `boat`), `!x` (does not contain), `a..c` (between, both included).

The dialog of a user that can edit shows the min and max under the input and who last edited it and when; no export there (the view dialog has Export CSV).

## The dialog

A modal dialog with a title bar (drag it to move the dialog, × closes, Esc too) that the user can resize from its bottom right corner. The parameters are compact cards that flow in rows (flex, wrap), each group (section › subsection) in its own box; ranges and sets take a whole row. A long list scrolls inside the dialog while the title and the buttons stay in sight. The description is behind the ⓘ of the card.

The gear says if it is read only or to edit: `Parameter::gear()` of a user with R/O opens the dialog read only (text, no input nor select, even if the server would let that user edit, as in `gear_example.php`), of a user with Edit to edit. The server decides what a user can really do; the gear can only ask for less. Without PHP add `"mode":"view"` to `data-rjparam-filter`.

The main page table has the select column of `../tabulator/` (rjTabSelect): mark rows, see only the marked / unmarked ones, count of the marked rows over Label. `index.php` loads `tabulator_select.css` and `tabulator_select.js` after Tabulator.
