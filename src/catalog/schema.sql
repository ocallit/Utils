/**
 *   MySQL 5.7:        CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
 *   MySQL 8.0+:       CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci
 *   MariaDB < 10.10:  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
 *   MariaDB >= 10.10: CHARACTER SET utf8mb4 COLLATE utf8mb4_uca1400_ai_ci
 */
CREATE TABLE tag (
    tag VARCHAR(32) NOT NULL PRIMARY KEY,
    active      ENUM('Yes', 'No') NOT NULL DEFAULT 'Yes',
    CONSTRAINT valid_active CHECK (active + 0 > 0),
    icon        VARCHAR(64) NOT NULL DEFAULT '',
    class     VARCHAR(128) NOT NULL DEFAULT '',
    sort_order  SMALLINT UNSIGNED NOT NULL DEFAULT 9000,
    since DATE NOT NULL DEFAULT(CURRENT_DATE)
) ENGINE innodb CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
