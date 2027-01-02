<?php

namespace Ocallit\Utils\Catalog;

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
