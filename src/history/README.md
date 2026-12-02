# history

The history of one record, as a table the user can read and copy into Word or Excel. It reads what `Ocallit\Sqler\Historian` wrote in `<table>_hist`.

```php
echo History::view($sql, 'permission_user', ['user_id' => '42', 'permission_name' => 'articles'],
    fields: ['permission' => ['icon' => '🔑', 'color' => 'blue']],  // shown with an icon and a color
    ignore: ['nick'],                                                 // never shown
    limit: 100,                                                       // the most recent 100 entries
    only: ['price', 'items.price']);                                  // only changes to these fields, 'items.price' = the price of every child line
History::entries($sql, ...)   // the same as data, to answer JSON
History::fieldChanges($sql, $table, $pk, only: [...])   // which saves added / modified / deleted each field (who and when)
```

- Add `../history/history.css` to the page. The primary key is given in the order Historian was told (the primary key columns of the table).
- **Most recent first.** With a limit the most recent entries are the ones shown.
- **Created:** the oldest entry: date, nick of who created the record and the values it was created with (blank values left out).
- **Each change:** date and time to the minute (`14/Nov/2026 09:15`, 24 hour clock), nick, action (Created, Updated, Deleted), motive, and one row per changed field with its before and after. Each save is one block: the date, nick, action and motive once on the left, a heavy line between saves, so it reads on screen, on paper and in pdf (an Export to Excel button can come later). A field that had no value before shows *Added*, not a change. A field that holds an array shows one row per changed sub field (`Field › Sub`).
- **Skipped:** an entry where only ignored fields changed. A delete always shows.
- **Fields:** the name goes through `History::toLabel()`: snake case, `_` to blanks, lowercase, ucwords (`userId` and `user_id` are both `User Id`). `fields` colors: red, green, amber, blue, gray or `#rgb` / `#rrggbb`.
- **Ignored fields:** Historian's own (`last_changed`, `last_changed_by`, `ultimo_cambio`, `ultimo_cambio_por`, `last_change`, `last_change_by`), `History::IGNORE` (`updated_at`, `updated_by`, `modified_at`, `modified_by`, `created_at`, `created_by`, `alta_db`, `alta_por`) and the `ignore` parameter.
- Nothing to show (no `_hist` table yet, no entries): `''` / `[]`. The table name must come from code, never from a request. Who may look is the caller's decision.

Used by the permission feature: the 🕘 button of each row of `permission/index.php` (`PermissionEditor::history()`, api action `history`).

## Formatting and callbacks

The `fields` parameter holds everything about a field, by field name: `icon`, `color`, `label`, `callable`, `options` and `callback`.

```php
fields: [
  'total'  => ['callable' => History::money(...), 'label' => 'Total due', 'color' => 'red'],
  'status' => ['options' => ['A' => 'Active', 'I' => 'Inactive']],
  'items'  => ['callback' => function(array $before, array $after, array $changes, string $field): array {
      $rows = [];
      foreach($changes as $c) {              // the leaf changes of the field, 'items.0.price'
          $i = (int)explode('.', $c['field'])[1];
          $rows[] = ['Line ' . History::h($after['items'][$i]['sku']) . ' › Price', History::h((string)$c['before']), '<b>' . History::h((string)$c['after']) . '</b>'];
      }
      return $rows;
  }],
]
```

- `callable`: any PHP callable `(mixed $value): string`, always a callable, never a name: `'callable' => History::money(...)`, `[History::class, 'money']`, `'History::money'`, `'strrev'`, your own function or closure. Ready made: `History::money` (2 decimals), `percent`, `date`, `datetime`, `bool` (Yes / No). Display only: a blank value stays blank and *Added* still shows for it.
- `options`: `value => text` for enum style fields, `['A' => 'Active', 'I' => 'Inactive']` (the text goes through `t()`); a value that is not in it shows as is, and it wins over `callable`.
- `callback` (any PHP callable): replaces the rows of the field, an array field with all its sub fields at once. It gets the whole record before and after the save and the changes of the field, and returns rows of three cells (field, before, after) **as html: the callback escapes everything it puts in** (`History::h()`, `History::text()`, `History::formatValue()` are public). `[]` hides the field; an entry whose fields are all hidden is skipped.
- `entries()` now also returns `before` and `after`, the whole records of each entry.

## Translation

Every word the table shows is a key of `History::$words` (the english word => the translation): `History::$words = ['Saved' => 'Guardado', 'Field' => 'Campo', 'Before' => 'Antes', 'After' => 'Después', 'Added' => 'Agregado', 'Value' => 'Valor', 'Created' => 'Creado', 'Updated' => 'Actualizado', 'Deleted' => 'Eliminado', 'First recorded' => 'Primer registro'];`. What is not in it shows in english. The deleted records screen uses the same array: `deleted.php` gives it to `rjHistDeleted.init(element, table, words)`, and `history.js`, `deleted.php` and `api.php` take every word from it. A word with a variable keeps it as `{name}` (`'Deleted {date} by {user}: {label}'`), put it in the translation too. The words of the deleted screen: `Deleted records`, `Other deleted records`, `History`, `Deleted`, `Deleted by`, `Record`, `Id`, `No record was deleted`, `The values it had`, `Copy table`, `Copied`, `Close`, `Error`, `The values were not found.`, `Deleted {date} by {user}: {label}`, `Not allowed`, `Unknown table`, `Unknown action`, `POST application/json required`, `Error reading the history (ref {ref})`, `Error reading the history (HTTP {status}).`, `Error: can't reach the server.`, `Error: the table library (Tabulator) did not load.`, `What to tell us`, `History error: {message}`, `Page: {page}`, `When: {date}`, `Details:`.

## Deleted records

A hard delete leaves the values in `<table>_hist`. `deleted.php?table=permission_user` lists them: a paginated Tabulator (10, 25, 50 or 100 per page, the page is asked from the server) with the delete date and time, who deleted it, the label of the record and its id, most recent deletion first. The 👁 button shows the values the record had when it was deleted (a copyable table, the field names through `toLabel`). A record that was created again afterwards is not listed.

- **Which tables:** only those the project gives in the context key `history_tables` (`common/context.php`: `table => ['title' => ..., 'label' => ...]`), never a name from the request. Their history must be written by Historian.
- **The label:** the `label` of the table in `history_tables`, the field of the record that names it. Empty or missing: the first `varchar` column that is not part of the primary key, in the order of the table definition (`History::labelField()`). A record with no value there is named by its id.
- **Who sees it:** every user: `deleted.php` and `api.php` have `$allowed = true`. A website that wants to restrict it replaces the `true` with its own check (a permission, a role, the web server...). This feature depends on no other feature, only on Sqler and on the context (`sql`, `details`, `history_tables`).
- **Code:** `History::deleted($sql, $table, $labelField, $page, $size)` and `History::deletedRecord($sql, $table, $historyId)`; `api.php` actions `deleted` and `record`.

## Formatting (Sqler 1.60)

Numbers, dates, datetimes and times show formatted by Historian, no matter the field has an entry in `fields` or not. What decides, in order:

1. The keys of the field in `fields`: `format` (`'#,##0.00'`, a number format has `#` or is only `0 , .`, or a php `date()` format such as `'d-M-y H:i'`), `decimals`, `commas`, `separator`, `decimalPoint`, `type` (`number`, `date`, `datetime`, `time` or `text`: as it is). `callable` and `options` of the field win over all of this.
2. The column type of the field in the table, when the project initialized `DatabaseMetadata` (`common/context.php` does): `decimal(10,4)` shows 4 decimals, integers none, `date`, `datetime`, `timestamp` and `time` as dates, any other type (`varchar`, `char`, `text`...) as it is, so a zip code `01234` is never touched.
3. What the value looks like: `yyyy-mm-dd`, `yyyy-mm-dd hh:mm:ss`, `hh:mm:ss`, a number. Numbers get `Historian::$DefaultDecimals` (2) decimals and thousands separators, except identifiers (`id`, `*_id`, `numero`, `number`, `num`), values with a leading zero and values of more than 15 digits.

Dates are `d-M-y`, `d-M-y H:i` and `H:i` (`Historian::$DateFormats`); a zero or impossible date and a time of 24 hours or more show as stored, a negative time keeps its `-`. The months and days are english: `Historian::$Words = ['Jan' => 'Ene', 'Feb' => 'Feb', ...]` translates them (also the date of the stamp of each entry). `History::money()` and `History::percent()` use `SqlUtils::bcformat()`: exact, no floats.

## Built on Historian

The entries come from `Historian::getChangedRecords()` (only the saves that changed something, text normalized to NFC, big numbers kept as strings); a delete is always returned, even when no field changed. `only` is Historian's `$onlyFields` (wins over the ignored fields, accepts `collection.field` paths). `fieldChanges()` is `Historian::getFieldChanges()` with the date and nick of each save. Labels are `SqlUtils::toLabel()`. Needs a Sqler release that has `getChangedRecords` and `getFieldChanges` (`composer update ocallit/sqler`).
