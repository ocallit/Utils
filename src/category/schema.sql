CREATE TABLE category (
    category_id VARCHAR(32) NOT NULL PRIMARY KEY,
    parent_id   VARCHAR(32) NULL DEFAULT NULL,
    category    VARCHAR(32) NOT NULL,
    active      ENUM('Yes', 'No') NOT NULL DEFAULT 'Yes',
    icon        VARCHAR(64) NOT NULL DEFAULT '',
    `class`     VARCHAR(128) NOT NULL DEFAULT '',
    sort_order  SMALLINT UNSIGNED NOT NULL DEFAULT 9000,
    since       DATE NOT NULL DEFAULT (CURRENT_DATE),

    CONSTRAINT category_parent
        FOREIGN KEY (parent_id) REFERENCES category (category_id)
        ON DELETE SET NULL ON UPDATE CASCADE,

    UNIQUE KEY unique_category_in_scope (category, (IFNULL(parent_id, ''))),
    KEY category_sibling_order (parent_id, sort_order, category)
) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
