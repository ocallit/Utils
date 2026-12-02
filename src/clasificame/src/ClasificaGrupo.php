<?php
declare(strict_types=1);

use Ocallit\Sqler\QueryBuilder;
use Ocallit\Sqler\SqlExecutor;

/**
 * CRUD for groups of items used by clasificador.js (Clasificador.groupsApi).
 * A group is a named set of item ids of one item_type.
 * Tables: clasifica_grupo, clasifica_grupo_item (see ../sql/clasifica_grupo.sql)
 */
final class ClasificaGrupo {
    private const MAX_ITEMS = 5000;

    /** @param bool $canEdit may the user create, change and delete groups (listing is always allowed) */
    public function __construct(
        private readonly SqlExecutor $db,
        private readonly string $nick,
        private readonly bool $canEdit,
    ) {}

    public function actionList(array $input): array {
        $itemType = $this->itemType($input);
        if ($itemType === null) {
            return $this->error('Tipo de elemento inválido.');
        }

        [$grupos, $items] = $this->ensureTable(fn() => [
            $this->db->array("SELECT clasifica_grupo_id, grupo FROM clasifica_grupo WHERE item_type = ? ORDER BY grupo", [$itemType]),
            $this->db->array(
                "SELECT gi.clasifica_grupo_id, gi.item_id
                   FROM clasifica_grupo_item gi
                   JOIN clasifica_grupo g ON g.clasifica_grupo_id = gi.clasifica_grupo_id
                  WHERE g.item_type = ?",
                [$itemType]
            ),
        ]);
        $itemIdsByGrupo = [];
        foreach ($items as $item) {
            $itemIdsByGrupo[$item['clasifica_grupo_id']][] = $item['item_id'];
        }
        foreach ($grupos as &$grupo) {
            $grupo['item_ids'] = $itemIdsByGrupo[$grupo['clasifica_grupo_id']] ?? [];
        }
        unset($grupo);

        return $this->ok($grupos);
    }

    public function actionCreate(array $input): array {
        if (!$this->canEdit) {
            return $this->error('No tiene permiso para editar grupos.');
        }
        ['errors' => $errors, 'clean' => $clean] = $this->validate($input);
        if ($errors) {
            return $this->error(reset($errors));
        }

        $qb = new QueryBuilder();
        $ins = $qb->insert('clasifica_grupo', [
            'item_type'         => $clean['item_type'],
            'grupo'             => $clean['grupo'],
            'alta_por'          => $this->nick(),
            'ultimo_cambio_por' => $this->nick(),
        ]);

        $this->db->begin('clasificaGrupo create');
        try {
            $this->db->query($ins['query'], $ins['parameters']);
            $id = $this->db->last_insert_id();
            $this->syncItems($qb, $id, $clean['item_ids']);
            $this->db->commit('clasificaGrupo create');
        } catch (Throwable $e) {
            $isDuplicate = $e instanceof mysqli_sql_exception && $this->db->is_last_error_duplicate_key();
            $this->db->rollback('clasificaGrupo create');
            if ($isDuplicate) {
                return $this->error('Ya existe un grupo con ese nombre.');
            }
            throw $e;
        }

        return $this->ok($this->grupo($id));
    }

    public function actionUpdate(array $input): array {
        if (!$this->canEdit) {
            return $this->error('No tiene permiso para editar grupos.');
        }
        ['errors' => $errors, 'clean' => $clean] = $this->validate($input);
        if ($errors) {
            return $this->error(reset($errors));
        }
        $id = $this->existingId($input, $clean['item_type']);
        if ($id === null) {
            return $this->error('El grupo no existe.');
        }

        $qb = new QueryBuilder();
        $upd = $qb->update(
            'clasifica_grupo',
            ['grupo' => $clean['grupo'], 'ultimo_cambio_por' => $this->nick()],
            ['clasifica_grupo_id' => $id]
        );

        $this->db->begin('clasificaGrupo update');
        try {
            $this->db->query($upd['query'], $upd['parameters']);
            $this->syncItems($qb, $id, $clean['item_ids']);
            $this->db->commit('clasificaGrupo update');
        } catch (Throwable $e) {
            $isDuplicate = $e instanceof mysqli_sql_exception && $this->db->is_last_error_duplicate_key();
            $this->db->rollback('clasificaGrupo update');
            if ($isDuplicate) {
                return $this->error('Ya existe un grupo con ese nombre.');
            }
            throw $e;
        }

        return $this->ok($this->grupo($id));
    }

    public function actionDelete(array $input): array {
        if (!$this->canEdit) {
            return $this->error('No tiene permiso para editar grupos.');
        }
        $itemType = $this->itemType($input);
        if ($itemType === null) {
            return $this->error('Tipo de elemento inválido.');
        }
        $id = $this->existingId($input, $itemType);
        if ($id === null) {
            return $this->error('El grupo no existe.');
        }

        // clasifica_grupo_item rows go with it: ON DELETE CASCADE
        $this->db->query("DELETE FROM clasifica_grupo WHERE clasifica_grupo_id = ?", [$id]);

        return $this->ok(['clasifica_grupo_id' => $id]);
    }

    /** @return array{errors: array<string,string>, clean: array{item_type: ?string, grupo: string, item_ids: string[]}} */
    private function validate(array $input): array {
        $errors = [];

        $itemType = $this->itemType($input);
        if ($itemType === null) {
            $errors['item_type'] = 'Tipo de elemento inválido.';
        }

        $grupo = is_string($input['grupo'] ?? null) ? trim($input['grupo']) : '';
        if ($grupo === '') {
            $errors['grupo'] = 'Escriba el nombre del grupo.';
        } elseif (mb_strlen($grupo) > 128) {
            $errors['grupo'] = 'El nombre del grupo es demasiado largo (máximo 128).';
        }

        $itemIds = [];
        $received = $input['item_ids'] ?? [];
        if (!is_array($received)) {
            $errors['item_ids'] = 'Lista de elementos inválida.';
        } elseif (count($received) > self::MAX_ITEMS) {
            $errors['item_ids'] = 'Demasiados elementos en el grupo.';
        } else {
            foreach ($received as $itemId) {
                if (!is_string($itemId) || $itemId === '' || strlen($itemId) > 255) {
                    $errors['item_ids'] = 'Lista de elementos inválida.';
                    break;
                }
                $itemIds[$itemId] = $itemId;   // keyed: no duplicates
            }
        }

        return [
            'errors' => $errors,
            'clean'  => ['item_type' => $itemType, 'grupo' => $grupo, 'item_ids' => array_values($itemIds)],
        ];
    }

    private function itemType(array $input): ?string {
        $itemType = $input['item_type'] ?? null;
        return is_string($itemType) && preg_match('/^[A-Za-z0-9_]{1,64}$/', $itemType) === 1 ? $itemType : null;
    }

    /** The group id, only if it exists and belongs to that item_type */
    private function existingId(array $input, string $itemType): ?string {
        $id = $input['clasifica_grupo_id'] ?? null;
        if (!is_string($id) || !ctype_digit($id)) {
            return null;
        }
        $found = $this->db->firstValue(
            "SELECT clasifica_grupo_id FROM clasifica_grupo WHERE clasifica_grupo_id = ? AND item_type = ?",
            [$id, $itemType],
            null
        );
        return $found === null ? null : (string)$found;
    }

    private function syncItems(QueryBuilder $qb, int|string $id, array $itemIds): void {
        $rows = array_map(fn(string $itemId): array => ['item_id' => $itemId], $itemIds);
        foreach ($qb->junctionTable('clasifica_grupo_item', 'clasifica_grupo_id', $id, 'item_id', $rows) as $stmt) {
            $this->db->query($stmt['query'], $stmt['parameters']);
        }
    }

    private function grupo(int|string $id): array {
        $grupo = $this->db->row(
            "SELECT clasifica_grupo_id, grupo FROM clasifica_grupo WHERE clasifica_grupo_id = ?",
            [$id]
        );
        $grupo['item_ids'] = $this->db->vector(
            "SELECT item_id FROM clasifica_grupo_item WHERE clasifica_grupo_id = ?",
            [$id]
        );
        return $grupo;
    }

    private function nick(): string {
        return mb_substr($this->nick, 0, 64);
    }

    /** the answer clasificador.js (Clasificador.groupsApi) reads: ok + data, or ok false + error_message */
    private function ok(array $data): array {
        return ['ok' => true, 'data' => $data];
    }

    private function error(string $message): array {
        return ['ok' => false, 'error_message' => $message];
    }

    /** Runs $query; when a table is missing creates the tables of clasifica_grupo.sql and runs it once more */
    private function ensureTable(callable $query): mixed {
        try {
            return $query();
        } catch (mysqli_sql_exception $e) {
            if (!$this->db->is_last_error_table_not_found()) {
                throw $e;
            }
        }
        $script = preg_replace('/^--.*$/m', '', (string)file_get_contents(__DIR__ . '/clasifica_grupo.sql'));
        foreach (array_filter(array_map('trim', explode(';', $script))) as $statement) {
            $this->db->query($statement);
        }
        return $query();
    }
}
