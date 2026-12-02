-- Groups of items for clasificador.js. A group belongs to one item_type (usuarios, origenes, productos...)
-- and holds the ids of its members. item_id is VARCHAR(255) utf8mb4_bin (case sensitive) so numeric, hex/uuid and Firebase ids all fit.
-- ClasificaGrupo creates the tables when they are missing. A database that has them with the old item_id VARCHAR(64): run once
--   ALTER TABLE clasifica_grupo_item MODIFY item_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL;

CREATE TABLE IF NOT EXISTS clasifica_grupo (
    clasifica_grupo_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    item_type          VARCHAR(64)  NOT NULL,
    grupo              VARCHAR(128) NOT NULL,
    alta_db            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    alta_por           VARCHAR(64)  NOT NULL DEFAULT '',
    ultimo_cambio      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    ultimo_cambio_por  VARCHAR(64)  NOT NULL DEFAULT '',
    PRIMARY KEY (clasifica_grupo_id),
    UNIQUE KEY uk_clasifica_grupo (item_type, grupo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS clasifica_grupo_item (
    clasifica_grupo_id INT UNSIGNED NOT NULL,
    item_id            VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    PRIMARY KEY (clasifica_grupo_id, item_id),
    CONSTRAINT fk_clasifica_grupo_item FOREIGN KEY (clasifica_grupo_id)
        REFERENCES clasifica_grupo (clasifica_grupo_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
