<?php
/** @noinspection PhpUnused */
/** @noinspection PhpRedundantOptionalArgumentInspection */

declare(strict_types=1);

use Ocallit\Sqler\SqlExecutor;

/**
 *
 * @example $perm = CatalogPermission::tryFrom($user['permission_catalog_x'] ?? CatalogPermission::No) ?? CatalogPermission::No;
 */
enum CatalogPermission: string {
    /**
     * No access; the catalog is completely secret (as if it did not exist).
     * Cannot view, list search, or use the catalog, and cannot see which
     * catalog entry is assigned to an entity.
     */
    case No = 'No';

    /**
     * Read-only access.
     * Can view/use the catalog entries and see how entities are catalogued.
     * Cannot create, modify, rename, reorder, or delete catalog entries.
     */
    case ReadOnly = 'R/O';

    /**
     * Read-write access.
     * Can view/use the catalog entries and see how entities are catalogued.
     * Can create, modify, rename, reorder, or delete catalog entries.
     */
    case ReadWrite = 'R/W';
}

/**
 * Defines what happens to existing references in related tables when a catalog
 * entry is soft-deleted (active = 'No').
 *
 * Unlike SQL ON DELETE clauses, these rules are enforced in PHP because a soft
 * delete performs an UPDATE rather than removing the row.
 */
enum CatalogOnSoftDelete: string {
    /**
     * Block the soft delete if any related table references this entry.
     * Mirrors SQL ON DELETE RESTRICT (use for required catalogs).
     */
    case Restrict = 'restrict';

    /**
     * Delete matching rows in related tables, then soft-delete the entry.
     * Mirrors SQL ON DELETE CASCADE — only list pivot/link tables (e.g. tags),
     * never parent entity tables.
     */
    case Cascade = 'cascade';

    /**
     * Set the reference column to NULL on matching related rows, then soft-delete.
     * Mirrors SQL ON DELETE SET NULL.
     */
    case SetNull = 'set_null';

    /**
     * Soft-delete the entry and leave existing entity references untouched.
     * Use for business/historical catalogs where past records keep their value.
     */
    case KeepReferences = 'keep_references';
}

class Catalog {

    /**
     *
     * @param SqlExecutor $sqlExecutor
     * @param string $table
     * @param string $labelField defaults to "label"
     * @param string $idField empty string defatults to $table_id
     * @param array $references
     * @param CatalogPermission $permission CatalogPermission::tryFrom($user['permission_catalog_x'] ?? CatalogPermission::No) ?? CatalogPermission::No
     */
    public function __construct(
        protected readonly SqlExecutor $sqlExecutor,
        protected readonly string $table = 'catalog',
        protected readonly string $labelField = 'label',
        protected  string $idField = '',
        protected array $references = [],
        protected CatalogOnSoftDelete $catalogOnSoftDelete = CatalogOnSoftDelete::KeepReferences,
        protected readonly CatalogPermission $permission = CatalogPermission::ReadOnly,

    ) {
        if($this->idField === '')
            $this->idField = $this->table . '_id';
    }

    //region read, get catalog and entries

    /**
     * Full records indexed by ID, ordered by sort_order, labelField.
     *
     * @param array<int|string> $includeIds IDs to include even when inactive and $includeInactive is false.
     *                                      Unknown IDs, empty values, and duplicates are silently ignored.
     * @return array<int|string, array<string, string>>
     */
    public function getCatalog(array $includeIds = [], bool $includeInactive = false): array { return []; }

    /**
     * Key-label pairs (idField => label), ordered by sort_order, labelField.
     *
     * @param array<int|string> $includeIds IDs to include even when inactive and $includeInactive is false.
     * @return array<int|string, string>
     */
    public function getKeyLabel(array $includeIds = [], bool $includeInactive = false): array { return []; }


    /** @return array<string, string>|null */
    public function getById(int|string $id): ?array { return []; }

    /** Accent/case-insensitive lookup. @return array<string, mixed>|null */
    public function getByLabel(string $label): ?array { return []; }

    //endregion a

    //region validation & per-instance memoization
    public function isValidId(int|string $id, bool $includeInactive = false): bool { return true; }

    public function isValidLabel(string $label, bool $includeInactive = false): bool { return true; }

    public function invalidateCache(): void {}

    //endregion

    //region Widget API responder methods (see api.md)

    /** @param array<string, mixed> $body @return array<string, mixed> */
    public function handleAction(string $action, array $body = []): array { return []; }

    /** @return array<string, mixed> { permission, meta, [listKey] } */
    public function list(string $requestedMode = 'R/O'): array {
        return [];
    }

    /** @return array<string, mixed> { result, id?, position?, row?, message? } */
    public function insert(array $values): array { return []; }

    /** @param array<string, mixed> $changes @return array<string, mixed> { result, row?, message? } */
    public function update(int|string $id, array $changes): array { return []; }

    /**
     * Soft delete entry
     *  before calls $this->softDeleteAllowed to validate if a soft delete is allowed
     *  if allowed runs $this->softDeleteAction in the same delete transaction
     *
     * @return array<string, mixed> { result, message? }
     */
    public function delete(int|string $id): array { return []; }

    /** @param list<array<string, mixed>> $order @return array<string, mixed> { result, message? } */
    public function reorder(array $order): array { return []; }

    //endregion

    //region Subclass extension hooks. Override thisif needed

    /** Return refusal message if item cannot be deleted, or null if allowed. */
    public function softDeleteAllowed(int|string $id): ?string { return null; }

    protected function softDeleteAction(int|string $id, SqlExecutor $sqlExecutor): void {  }

    /**
     * Optional hook called to add metadata (e.g. attach `used` counts, ...).
     *
     * @param <int|string, array<string, string>> $catalog by id
     */
    protected function fillCatalog(array &$catalog): void { }

    //endregion

}
