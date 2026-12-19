/*
 * Category name collation (accent-insensitive and case-insensitive)
 *
 * Choose ONE table collation supported by the target server:
 *
 *   MySQL 5.7:          CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
 *   MySQL 8.0+:         CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci
 *   MariaDB < 10.10:    CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
 *   MariaDB >= 10.10:   CHARACTER SET utf8mb4 COLLATE utf8mb4_uca1400_ai_ci
 *   MySQL before 8.0.13 does not support DEFAULT (CURRENT_DATE)
 *
 * The existing utf8mb4_unicode_ci is also a common choice across these
 * versions. Its _ci collation is case-insensitive and accent-insensitive;
 * in newer names _ai means accent-insensitive and _ci case-insensitive.
 * This affects string comparisons, sorting and unique indexes: for example,
 * 'Cafe' and 'café' compare equal within the same parent. Stored text is
 * not changed. The table default also applies to other string columns
 * unless explicitly overridden, including category_id and parent_id.
 *
 * Collations can differ in Unicode rules, trailing-space handling and which
 * strings compare equal. Check for duplicate values before changing an
 * existing table's collation, and keep FK column collations compatible.
 * The table default applies when columns are created; changing an existing
 * table default alone does not convert existing columns.
 *
 * These are collation choices only: other parts of this CREATE TABLE may
 * require separate syntax changes on MySQL 5.7 or MariaDB.
 */
CREATE TABLE category (
    category_id VARCHAR(32) NOT NULL PRIMARY KEY,
    parent_id   VARCHAR(32) NULL DEFAULT NULL,
    category    VARCHAR(32) NOT NULL,
    active      ENUM('Yes', 'No') NOT NULL DEFAULT 'Yes',
    CONSTRAINT valid_active CHECK (active + 0 > 0),
    icon        VARCHAR(64) NOT NULL DEFAULT '',
    class     VARCHAR(128) NOT NULL DEFAULT '',
    sort_order  SMALLINT UNSIGNED NOT NULL DEFAULT 9000,
    since       DATE NOT NULL DEFAULT (CURRENT_DATE),

    CONSTRAINT category_parent FOREIGN KEY (parent_id) REFERENCES category (category_id) ON DELETE RESTRICT ON UPDATE CASCADE,

    UNIQUE KEY unique_category(category, (IFNULL(parent_id, ''))),
    KEY category_sibling_order(parent_id, sort_order, category)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
