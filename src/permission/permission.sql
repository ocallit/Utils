-- Permission tables. MySQL 5.7+ / MariaDB compatible.
-- Run it by hand or do nothing: Permission::createTable() runs this file when a table is missing, with the ai_ci collation of the server
-- (utf8mb4_0900_ai_ci on MySQL 8.0.1+) in place of utf8mb4_unicode_ci. Only comments and statements ending in ; at the end of a line.
-- 1. Developers define permissions with INSERT (permission_name, section, subsection, label, description, allowed_values).
-- 2. The users that can grant insert and modify permission_user. The editor never deletes: a user is demoted to the no_permission key.
-- The permission that rules this feature, 'permissions' (Edit: assigns permissions, R/O: sees them, None: not even that), is inserted at the end, and
-- user_id 1 is its first administrator. Others: INSERT INTO permission_user (user_id, permission_name, permission, nick) VALUES ('<id>', 'permissions', 'Edit', '<nick>');
-- 3. When a user is deleted from the users table the developer deletes their permission_user rows and writes the history (Permission::forget_user()).
-- 4. Deleting a permission cascades to permission_user: Permission::delete_permission() writes the history of both tables first.
-- History: Ocallit\Sqler\Historian writes permission_hist and permission_user_hist (no foreign keys to them).
CREATE TABLE IF NOT EXISTS `permission` (
  `permission_name` VARCHAR(64) NOT NULL PRIMARY KEY COMMENT 'Internal name code uses, e.g. articles',
  `section` VARCHAR(32) NOT NULL DEFAULT '' COMMENT 'Group where to show, blank none',
  `subsection` VARCHAR(32) NOT NULL DEFAULT '' COMMENT 'SubGroup where to show, blank none',
  `label` VARCHAR(256) NOT NULL DEFAULT '' COMMENT 'Name for the user',
  `description` TEXT NULL COMMENT 'Help for the user',
  `allowed_values` TEXT NOT NULL COMMENT 'JSON array of the keys, strongest first, the LAST one is the no permission key: [{"key":"R/W","label":"Edit","icon":"","color":"green","short_description":"","long_description":""},{"key":"R/O"},{"key":"Nada","color":"red"}]. label missing: the key, the others: blank',
  `no_permission` VARCHAR(64) NULL COMMENT 'The key with no permission, the last key of allowed_values. NULL: not set yet, Permission::check() fills it. When set it wins: a key added at the end later does not become the no permission key',
  KEY `ix_section` (`section`, `subsection`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `permission_user` (
  `user_id` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT 'Opaque id of the project (int, UUID, Firebase uid, ...), case sensitive, always the same canonical form (trimmed)',
  `permission_name` VARCHAR(64) NOT NULL,
  `permission` VARCHAR(64) NOT NULL DEFAULT '' COMMENT 'The key granted. Blank or not in allowed_values: the no_permission key',
  `nick` VARCHAR(32) NOT NULL DEFAULT '' COMMENT 'Nick of the user when it was written, stays if the user is deleted',
  `last_changed` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_changed_by` VARCHAR(32) NOT NULL DEFAULT 'System' COMMENT 'Nick of who granted or demoted',
  PRIMARY KEY (`user_id`, `permission_name`),
  KEY `ix_permission` (`permission_name`, `permission`),
  CONSTRAINT `fk_permission_user_permission` FOREIGN KEY (`permission_name`) REFERENCES `permission` (`permission_name`) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- History tables of Ocallit\Sqler\Historian. Historian creates them on the first write; they are here so that no DDL (an implicit commit) runs inside
-- a transaction, and because permission_user_hist.pk holds user_id TAB permission_name (up to 255 + 1 + 64 characters, case sensitive), longer than
-- the VARCHAR(191) Historian would create.
CREATE TABLE IF NOT EXISTS `permission_hist` (
  `history_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `action` VARCHAR(32) NOT NULL,
  `motive` VARCHAR(191) NOT NULL DEFAULT '' COMMENT 'Optional short description of change',
  `pk` VARCHAR(64) NOT NULL COMMENT 'filed names tab separated, same order as in definition',
  `record` JSON,
  `user_nick` VARCHAR(32) COMMENT 'change by',
  `date` DATETIME(6) NOT NULL,
  KEY perRecord(pk, `date` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS `permission_user_hist` (
  `history_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `action` VARCHAR(32) NOT NULL,
  `motive` VARCHAR(191) NOT NULL DEFAULT '' COMMENT 'Optional short description of change',
  `pk` VARCHAR(320) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT 'filed names tab separated, same order as in definition',
  `record` JSON,
  `user_nick` VARCHAR(32) COMMENT 'change by',
  `date` DATETIME(6) NOT NULL,
  KEY perRecord(pk, `date` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- The permission that says who can assign permissions (Edit), who can see them (R/O) and who cannot even see them (None). Its keys are the access of
-- the permission pages. A user cannot lower their own key of it. INSERT IGNORE: what you changed stays.
INSERT IGNORE INTO `permission` (`permission_name`, `section`, `subsection`, `label`, `description`, `allowed_values`, `no_permission`) VALUES
('permissions', 'Admin', 'Permissions', 'Permissions of the users', 'Who can give and take permissions to the users, who can only see them, and who cannot see them.',
'[{"key":"Edit","label":"Assign","color":"green","short_description":"Gives and takes permissions","long_description":"Can see the permissions of every user and change them. Cannot lower their own."},{"key":"R/O","label":"View","color":"blue","short_description":"Sees the permissions","long_description":"Can see the permissions of every user, changes nothing."},{"key":"None","label":"No access","color":"gray","short_description":"Does not see the permissions"}]',
'None');
-- The first administrator: user_id 1.
INSERT IGNORE INTO `permission_user` (`user_id`, `permission_name`, `permission`, `nick`, `last_changed_by`) VALUES ('1', 'permissions', 'Edit', '', 'System');
