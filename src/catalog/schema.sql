/**
 *   MySQL 5.7:        CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
 *   MySQL 8.0+:       CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci
 *   MariaDB < 10.10:  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
 *   MariaDB >= 10.10: CHARACTER SET utf8mb4 COLLATE utf8mb4_uca1400_ai_ci
 *   MySQL before 8.0.13 does not support DEFAULT (CURRENT_DATE)
 *   utf8mb4 or whatever utf8 charset and utf8mb4_0900_ai_ci, utf8mb4_unicode_ci or the correct one!
 * Text comparisons must be accent- and case-insensitive. External identifiers
 * (for example, a Firebase auth ID) may require an explicit column collation
 * matching the referenced identifier and its foreign key.
 * These are collation choices; SQL syntax support varies by server version.
 * The two definitions below are alternatives retained during refactoring.
 * Select one before executing this file.
 */

/*
 * Catalog for MySQL 8.0.16+.
 * The API calculates used from the application's references and maintains
 * sort_order on writes.
 */
CREATE TABLE catalog (
    catalog_id  MEDIUMINT UNSIGNED NOT NULL AUTO_INCREMENT,
    label       VARCHAR(32) NOT NULL,
    active      ENUM('Yes', 'No') NOT NULL DEFAULT 'Yes',
    CONSTRAINT valid_active CHECK (active + 0 > 0),
    css         VARCHAR(128) NOT NULL DEFAULT '',
    icon        VARCHAR(128) NOT NULL DEFAULT '', -- value of the chosen icon option, '' = no icon; not unique
    since       DATE NOT NULL DEFAULT (CURRENT_DATE),
    sort_order  MEDIUMINT UNSIGNED NOT NULL DEFAULT 9000,

    PRIMARY KEY (catalog_id),
    UNIQUE KEY unique_catalog_label (label),
    KEY catalog_order (sort_order, label)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
