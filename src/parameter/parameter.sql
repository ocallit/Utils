-- Parameter table. MySQL 5.7+ / MariaDB compatible.
-- utf8mb4_unicode_ci: parameter names, sections and subsections are case and accent insensitive.
-- Run it by hand or do nothing: Parameter::createTable() runs this file when the table is missing, with the ai_ci collation of the server
-- (utf8mb4_0900_ai_ci on MySQL 8.0.1+) in place of utf8mb4_unicode_ci. Only comments and CREATE TABLE statements ending in ; at the end of a line.
-- Developers define parameters with INSERT (or the project's seed file); the UI only changes value (or thresholds) and units.
-- To add a unit: ALTER TABLE parameter MODIFY units ENUM('','second','minute','hour','day','month','year','USD', ...) NOT NULL DEFAULT '';
-- the UI reads the units from this column. One value for each unit (second, not also sec or seconds).
-- valid_units: JSON list of the units the editor chooses from for that parameter, e.g. '["second","minute","hour"]'; NULL: the unit is fixed (the units column).
CREATE TABLE IF NOT EXISTS `parameter` (
  `parameter` VARCHAR(128) NOT NULL PRIMARY KEY COMMENT 'Internal name code uses',
  `label` VARCHAR(256) NOT NULL DEFAULT '' COMMENT 'Name for the user',
  `description` TEXT NULL COMMENT 'Help for the user',
  `section` VARCHAR(32) NOT NULL DEFAULT '' COMMENT 'Group, fieldset where to show, blank none in the general section',
  `subsection` VARCHAR(32) NOT NULL DEFAULT '' COMMENT 'SubGroup, subfieldset where to show, blank none',
  `value` LONGTEXT NULL COMMENT 'Canonical text: numbers with . and no thousands separator, ISO dates, Yes/No, set as JSON array',
  `units` ENUM('','second','minute','hour','day','month','year','USD','EUR','GBP','MXN','USD/barrel','USD/MMBtu','USD/ounce','USD/ton') NOT NULL DEFAULT '',
  `valid_units` TEXT NULL COMMENT 'JSON list of the units the editor chooses from, e.g. ["second","minute","hour"], "" is the blank unit. NULL or blank: the unit is fixed, the editor cannot change it',
  `type` ENUM('Number','timeUnit','Date','Datetime','Time','YesNo','NoYes','enum','set','string') NOT NULL DEFAULT 'Number' COMMENT 'YesNo No is colored red, NoYes Yes is colored red. timeUnit: a Number whose units are chosen from the time units when valid_units is NULL',
  `capture` ENUM('Value','Warn','Critical','Warn & Critical') NOT NULL DEFAULT 'Value' COMMENT 'What the user captures: Value (single value) or alert thresholds warn_*, crit_*, or both, instead of a value. Any type except enum and set',
  `decimals` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `max` VARCHAR(191) NULL COMMENT 'On null no limit. Number/date: value limit, string: length limit',
  `min` VARCHAR(191) NULL COMMENT 'On null no limit. Also the hard limit of every threshold',
  `warn_min` VARCHAR(191) NULL COMMENT 'capture Warn, Warn & Critical: warning when the measured value is at or below this',
  `warn_max` VARCHAR(191) NULL COMMENT 'capture Warn, Warn & Critical: warning when the measured value is at or above this',
  `crit_min` VARCHAR(191) NULL COMMENT 'capture Critical, Warn & Critical: critical when the measured value is at or below this',
  `crit_max` VARCHAR(191) NULL COMMENT 'capture Critical, Warn & Critical: critical when the measured value is at or above this',
  `required` ENUM('Required','Optional') NOT NULL DEFAULT 'Required',
  `options` LONGTEXT NULL COMMENT 'JSON for enum, set: ["a","b"] or {"a":"Label A","b":"Label B"}',
  `secret` ENUM('No','Yes') NOT NULL DEFAULT 'No' COMMENT 'Yes: hidden from R/O users',
  `last_modified` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by` VARCHAR(32) NOT NULL DEFAULT 'System',
  KEY `ix_section` (`section`, `subsection`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
