<?php
/** @noinspection PhpUnused */
/** @noinspection PhpRedundantOptionalArgumentInspection */


declare(strict_types=1);

enum CatalogPermission: string
{
    case No = 'No';
    case ReadOnly = 'R/O';
    case ReadWrite = 'R/W';
}

// Instantiate safely from DB array (never null, defaults invalid/missing values to No):
// $perm = CatalogPermission::tryFrom($user['permission_catalog_x'] ?? 'No') ?? CatalogPermission::No;

class Catalog
{
    /**
     * Zero DB work on construction.
     *
     * @param DatabaseInterface $db Database interface object
     * @param string $table Hard-coded SQL table name
     * @param string $idField Primary key column name (e.g. 'tag_id')
     * @param string $nameField Label/name column name (e.g. 'tag')
     * @param CatalogPermission $permission Injected by permission module ('R/W', 'R/O', or 'No')
     * @param array<string, mixed> $meta Widget meta (title, itemLabel, itemLabelPlural, maxLength,
     *                                         listKey, fields, reservedNames); mutable so subclasses can populate it
     */
    public function __construct(
        protected readonly DatabaseInterface $db,
        protected readonly string            $table,
        protected readonly string            $idField,
        protected readonly string            $nameField,
        protected readonly CatalogPermission $permission,
        protected array                      $meta = [],
    ) {}

    //region App reads, validation & per-instance memoization

    /** @return list<array<string, mixed>> Ordered by sort_order, nameField */
    public function getList(bool $includeInactive = false): array { return []; }

    /** @return array<int|string, array<string, mixed>> HashMap indexed by idField */
    public function getKeyValue(bool $includeInactive = false): array { return []; }

    /** @return array<string, mixed>|null */
    public function getById(int|string $id): ?array { return []; }

    /** Accent/case-insensitive lookup. @return array<string, mixed>|null */
    public function getByName(string $name): ?array { return []; }

    public function isValidId(int|string $id, bool $includeInactive = false): bool { return true; }

    public function invalidateCache(): void {}

    //endregion

    //region Widget API responder methods (see api.md)

    /** @param array<string, mixed> $body @return array<string, mixed> */
    public function handleAction(string $action, array $body = []): array { return []; }

    /** @return array<string, mixed> { permission, meta, [listKey] } */
    public function list(string $requestedMode = 'R/O'): array { return []; }

    /** @return array<string, mixed> { result, id?, position?, row?, message? } */
    public function insert(string $name): array { return []; }

    /** @param array<string, mixed> $changes @return array<string, mixed> { result, row?, message? } */
    public function update(int|string $id, array $changes): array { return []; }

    /** @return array<string, mixed> { result, message? } */
    public function delete(int|string $id): array { return []; }

    /** @param list<array<string, mixed>> $order @return array<string, mixed> { result, message? } */
    public function reorder(array $order): array { return []; }

    //endregion

    //region Subclass extension hooks

    /** Return refusal message if item cannot be deleted, or null if allowed. */
    protected function checkDelete(int|string $id): ?string { return null; }

    /**
     * Optional hook called only by list() (e.g. attach `used` counts).
     * @param list<array<string, mixed>> $rows
     * @return list<array<string, mixed>>
     */
    protected function enrichList(array $rows): array { return []; }

    //endregion

}
