<?php

namespace Ocallit\Utils\Lookup;

/**
 * Defines what happens to existing references in related tables when a lookup
 * entry is soft-deleted (active = 'No').
 *
 * Unlike SQL ON DELETE clauses, these rules are enforced in PHP because a soft
 * delete performs an UPDATE rather than removing the row.
 */
enum LookupOnDelete: string {
    /**
     * Block the soft delete if any related table references this entry.
     * Mirrors SQL ON DELETE RESTRICT (use for required lookups).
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
     * Use for business/historical lookups where past records keep their value.
     */
    case KeepReferences = 'keep_references';
}
