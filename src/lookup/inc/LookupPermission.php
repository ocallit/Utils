<?php

namespace Ocallit\Utils\Lookup;

/**
 *
 * @example $perm = LookupPermission::tryFrom($user['permission_lookup_x'] ?? LookupPermission::No) ?? LookupPermission::No;
 */
enum LookupPermission: string {
    /**
     * No access; the lookup is completely secret (as if it did not exist).
     * Cannot view, list search, or use the lookup, and cannot see which
     * lookup entry is assigned to an entity.
     */
    case No = 'No';

    /**
     * Read-only access.
     * Can view/use the lookup entries and see which entry each entity uses.
     * Cannot create, modify, rename, reorder, or delete lookup entries.
     */
    case ReadOnly = 'R/O';

    /**
     * Read-write access.
     * Can view/use the lookup entries and see which entry each entity uses.
     * Can create, modify, rename, reorder, or delete lookup entries.
     */
    case ReadWrite = 'R/W';
}
