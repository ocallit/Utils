-- Role tables. MySQL 5.7+ / MariaDB compatible.
-- Run it by hand or do nothing: Role::createTable() runs this file when a table is missing, with the ai_ci collation of the server
-- (utf8mb4_0900_ai_ci on MySQL 8.0.1+) in place of utf8mb4_unicode_ci. Only comments and statements ending in ; at the end of a line.
-- A program uses roles OR permissions by user (permission_user), never both: here a user gets permissions through the roles it is in.
-- 1. Developers define permissions in the permission table (permission.sql, the same table the permission feature uses).
-- 2. The users that can edit roles (Edit of the permission 'roles', through their roles) create roles, put users in them (role_user) and give
--    each role a key of each permission (permission_role). A user has, of each permission, the strongest key its roles give.
-- 3. Role 1 (Administrators) cannot be deleted, keeps 'roles' = Edit, and a user cannot take themself out of it: somebody can always edit roles.
-- 4. Deleting a role cascades to role_user and permission_role: Role::delete_role() writes the history of the three tables first (hard delete,
--    the deleted records screen of the history feature shows them). Deleting a user: Role::forget_user().
-- History: Ocallit\Sqler\Historian writes role_hist, role_user_hist and permission_role_hist (no foreign keys to them).
CREATE TABLE IF NOT EXISTS `role` (
  `role_id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `role` VARCHAR(64) NOT NULL COMMENT 'Name for the user, unique',
  `description` TEXT NULL COMMENT 'What the role is about, for the user',
  `last_changed` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_changed_by` VARCHAR(32) NOT NULL DEFAULT 'System' COMMENT 'Nick of who created or changed it',
  UNIQUE KEY `ux_role` (`role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `role_user` (
  `role_id` INT UNSIGNED NOT NULL,
  `user_id` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT 'Opaque id of the project (int, UUID, Firebase uid, ...), case sensitive, always the same canonical form (trimmed)',
  `nick` VARCHAR(32) NOT NULL DEFAULT '' COMMENT 'Nick of the user when it was written, stays if the user is deleted',
  `last_changed` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_changed_by` VARCHAR(32) NOT NULL DEFAULT 'System' COMMENT 'Nick of who put the user in the role',
  PRIMARY KEY (`role_id`, `user_id`),
  KEY `ix_user` (`user_id`),
  CONSTRAINT `fk_role_user_role` FOREIGN KEY (`role_id`) REFERENCES `role` (`role_id`) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `permission_role` (
  `role_id` INT UNSIGNED NOT NULL,
  `permission_name` VARCHAR(64) NOT NULL,
  `permission` VARCHAR(64) NOT NULL DEFAULT '' COMMENT 'The key the role gives. Blank or not in allowed_values: the no_permission key',
  `last_changed` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_changed_by` VARCHAR(32) NOT NULL DEFAULT 'System' COMMENT 'Nick of who gave the key',
  PRIMARY KEY (`role_id`, `permission_name`),
  KEY `ix_permission` (`permission_name`, `permission`),
  CONSTRAINT `fk_permission_role_role` FOREIGN KEY (`role_id`) REFERENCES `role` (`role_id`) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT `fk_permission_role_permission` FOREIGN KEY (`permission_name`) REFERENCES `permission` (`permission_name`) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- History tables of Ocallit\Sqler\Historian. Here so that no DDL (an implicit commit) runs inside a transaction, and because role_user_hist.pk
-- holds role_id TAB user_id (up to 10 + 1 + 255 characters, case sensitive), longer than the VARCHAR(191) Historian would create.
CREATE TABLE IF NOT EXISTS `role_hist` (
  `history_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `action` VARCHAR(32) NOT NULL,
  `motive` VARCHAR(191) NOT NULL DEFAULT '' COMMENT 'Optional short description of change',
  `pk` VARCHAR(191) NOT NULL COMMENT 'filed names tab separated, same order as in definition',
  `record` JSON,
  `user_nick` VARCHAR(32) COMMENT 'change by',
  `date` DATETIME(6) NOT NULL,
  KEY perRecord(pk, `date` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS `role_user_hist` (
  `history_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `action` VARCHAR(32) NOT NULL,
  `motive` VARCHAR(191) NOT NULL DEFAULT '' COMMENT 'Optional short description of change',
  `pk` VARCHAR(320) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT 'filed names tab separated, same order as in definition',
  `record` JSON,
  `user_nick` VARCHAR(32) COMMENT 'change by',
  `date` DATETIME(6) NOT NULL,
  KEY perRecord(pk, `date` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS `permission_role_hist` (
  `history_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `action` VARCHAR(32) NOT NULL,
  `motive` VARCHAR(191) NOT NULL DEFAULT '' COMMENT 'Optional short description of change',
  `pk` VARCHAR(191) NOT NULL COMMENT 'filed names tab separated, same order as in definition',
  `record` JSON,
  `user_nick` VARCHAR(32) COMMENT 'change by',
  `date` DATETIME(6) NOT NULL,
  KEY perRecord(pk, `date` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- The permission that says who can edit roles (Edit: creates roles, puts users in them, gives them permissions), who can see them (R/O) and who
-- cannot (None). Through roles: role 1 always gives Edit of it. INSERT IGNORE: what you changed stays.
INSERT IGNORE INTO `permission` (`permission_name`, `section`, `subsection`, `label`, `description`, `allowed_values`, `no_permission`) VALUES
('roles', 'Admin', 'Roles', 'Roles of the users', 'Who can create roles, put users in them and give them permissions; who can only see them; who cannot see them.',
'[{"key":"Edit","label":"Edit","color":"green","short_description":"Creates roles, assigns users and permissions","long_description":"Can see every role, its users and its permissions, and change them. Cannot take themself out of Administrators."},{"key":"R/O","label":"View","color":"blue","short_description":"Sees the roles","long_description":"Can see every role, its users and its permissions, changes nothing."},{"key":"None","label":"No access","color":"gray","short_description":"Does not see the roles"}]',
'None');
-- Role 1, Administrators: cannot be deleted, always has Edit of 'roles', and the first administrator (user_id 1) is in it.
INSERT IGNORE INTO `role` (`role_id`, `role`, `description`, `last_changed_by`) VALUES (1, 'Administrators', 'Create roles, put users in them and give them permissions.', 'System');
INSERT IGNORE INTO `permission_role` (`role_id`, `permission_name`, `permission`, `last_changed_by`) VALUES (1, 'roles', 'Edit', 'System');
INSERT IGNORE INTO `role_user` (`role_id`, `user_id`, `nick`, `last_changed_by`) VALUES (1, '1', '', 'System');
