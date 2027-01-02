<?php
/** @noinspection PhpUnused */
/** @noinspection PhpRedundantOptionalArgumentInspection */

declare(strict_types=1);

namespace Ocallit\Utils\Lookup;

use Ocallit\Sqler\SqlExecutor;
use Ocallit\Sqler\QueryBuilder;
use Ocallit\Sqler\SqlUtils;

/**
 * A FLAT, single-level list of `id → label` used to fill selects and validate values (status, color, tag). No parents, no children, no levels: for a tree use Category.
 *
 * Each entry can also carry extra columns (`active`, `icon`, `css`, `since`, `sort_order`, or your own), which the server describes to the widget in `meta.fields`.
 */
class Lookup {

    /**
     *
     * @param SqlExecutor $sqlExecutor
     * @param string $table
     * @param string $labelField defaults to "label"
     * @param string $idField empty string defatults to $table_id
     * @param array $references
     * @param LookupPermission $permission LookupPermission::tryFrom($user['permission_lookup_x'] ?? LookupPermission::No) ?? LookupPermission::No
     */
    public function __construct(
        protected readonly SqlExecutor $sqlExecutor,
        protected readonly string $table = 'lookup',
        protected readonly string $labelField = 'label',
        protected string $idField = '',
        protected array $references = [],
        protected LookupOnDelete $lookupOnDelete = LookupOnDelete::KeepReferences,
        protected readonly LookupPermission $permission = LookupPermission::ReadOnly,

    ) {
        if($this->idField === '')
            $this->idField = $this->table . '_id';
    }

    //region read, get lookup and entries

    /**
     * Full records indexed by ID, ordered by sort_order, labelField.
     *
     * @param array<int|string> $includeIds IDs to include even when inactive and $includeInactive is false.
     *                                      Unknown IDs, empty values, and duplicates are silently ignored.
     * @return array<int|string, array<string, string>>
     */
    public function getLookup(array $includeIds = [], bool $includeInactive = false): array {
        $table = SqlUtils::fieldIt($this->table);
        $labelField = SqlUtils::fieldIt($this->labelField);
        $method = __METHOD__;
        $where = [];
        if(!$includeInactive) {
            $where['active'] = 'Yes';
            if(!empty($includeIds))
                $where[$this->idField] = $includeIds;
            $w = new QueryBuilder()->where($where, 'OR');
            return $this->sqlExecutor->arrayKeyed(
                "SELECT /*$method*/ * 
                    FROM $table WHERE w[query] ORDER BY sort_order, $labelField",
                $this->idField,
                $w['parameters']
            );
        }
        return $this->sqlExecutor->arrayKeyed(
            "SELECT /*$method*/ * 
                    FROM $table ORDER BY sort_order, $labelField", $this->idField
            );
    }

    /**
     * Key-label pairs (idField => label), ordered by sort_order, labelField.
     *
     * @param array<int|string> $includeIds IDs to include even when inactive and $includeInactive is false.
     * @return array<int|string, string>
     */
    public function getKeyLabel(array $includeIds = [], bool $includeInactive = false): array {
        $table = SqlUtils::fieldIt($this->table);
        $idField = SqlUtils::fieldIt($this->idField);
        $labelField = SqlUtils::fieldIt($this->labelField);
        $method = __METHOD__;
        $where = [];
        if(!$includeInactive) {
            $where['active'] = 'Yes';
            if(!empty($includeIds))
                $where[$this->idField] = $includeIds;
            $w = new QueryBuilder()->where($where, 'OR');
            return $this->sqlExecutor->keyValue(
                "SELECT /*$method*/ $idField, $labelField
                    FROM $table WHERE w[query] ORDER BY sort_order, $labelField",
                $w['parameters']
            );
        }
        return $this->sqlExecutor->keyValue(
            "SELECT /*$method*/ $idField, $labelField 
                    FROM $table 
                    ORDER BY sort_order, $labelField"
        );
    }


    /** @return array<string, string> */
    public function getById(int|string $id): array {
        $table = SqlUtils::fieldIt($this->table);
        $idField = SqlUtils::fieldIt($this->idField);
        $method = __METHOD__;
        return $this->sqlExecutor->row("SELECT /*$method*/ * FROM $table WHERE $idField = ?", [$id]);
    }

    /** Accent/case-insensitive lookup. @return array<string, string> */
    public function getByLabel(string $label): array {
        $table = SqlUtils::fieldIt($this->table);
        $labelField = SqlUtils::fieldIt($this->labelField);
        $method = __METHOD__;
        return $this->sqlExecutor->row("SELECT /*$method*/ * FROM $table WHERE $labelField = ?", [$label]);
    }

    //endregion read, get lookup and entries

    //region validation & per-instance memoization
    public function hasId(int|string $id, bool $includeInactive = false): bool {
        $table = SqlUtils::fieldIt($this->table);
        $idField = SqlUtils::fieldIt($this->idField);
        $method = __METHOD__;
        if($includeInactive) {
            $has = $this->sqlExecutor->firstValue("SELECT /*$method*/ 'Yes' FROM $table WHERE $idField = ?", [$id], 'No');
            return $has === 'Yes';
        }
        $has = $this->sqlExecutor->firstValue("SELECT /*$method*/ active FROM $table WHERE $idField = ?", [$id], 'No');
        return $has === 'Yes';
    }

    public function hasLabel(string $label, bool $includeInactive = false): bool {
        $table = SqlUtils::fieldIt($this->table);
        $labelField = SqlUtils::fieldIt($this->labelField);
        $method = __METHOD__;
        if($includeInactive) {
            $has = $this->sqlExecutor->firstValue("SELECT /*$method*/ 'Yes' FROM $table WHERE $labelField = ?", [$label], 'No');
            return $has === 'Yes';
        }
        $has = $this->sqlExecutor->firstValue("SELECT /*$method*/ active FROM $table WHERE $labelField = ?", [$label], 'No');
        return $has === 'Yes';
    }

    //endregion

    //region Widget API responder methods (see api.md)

    /** @param array<string, mixed> $body @return array<string, mixed> */
    public function handleAction(string $action, array $body = []): array { return []; }

    /** @return array<string, mixed> { permission, meta, [listKey] } */
    public function list(string $requestedMode = 'R/O'): array {
        $lookup = $this->getLookup([], true);
        return [
            "permission" => $requestedMode,
            "meta" => [ "idField" => $this->idField, "nameField" => $this->labelField ],
            "lookup" => array_values($lookup),
        ];
    }

    /** @return array<string, string> */
    public function insert(array $values): array {
        $builder = new QueryBuilder();
        $insert = $builder->insert($this->table, $values);
        $this->sqlExecutor->query($insert);
        $id = $this->sqlExecutor->last_insert_id();
        return [
            "result" => true,
            "id" => $id,
            "row" => $this->getById($id)
        ];
    }

    /** @param array<string, mixed> $changes @return array<string, mixed> { result, row?, message? } */
    public function update(int|string $id, array $changes): array {
        $builder = new QueryBuilder();
        $update = $builder->update($this->table, $changes, [$this->idField => $id], __METHOD__);
        $this->sqlExecutor->query($update['query'], $update['parameters']);
        return [
            "result" => true,
            "id" => $id,
            "row" => $this->getById($id)
        ];
    }

    /**
     * Soft delete entry
     *  before calls $this->softDeleteAllowed to validate if a soft delete is allowed
     *  if allowed runs $this->softDeleteAction in the same delete transaction
     *
     * @return array<string, mixed> { result, message? }
     */
    public function delete(int|string $id): array { return []; }

    /** @param list<array<string, mixed>> $order @return array<string, mixed> { result, message? } */
    public function reorder(array $order): array { return []; }

    //endregion

    //region Subclass extension hooks. Override thisif needed

    /** Return refusal message if item cannot be deleted, or null if allowed. */
    public function deleteAllowed(int|string $id): ?string { return null; }

    protected function deleteAction(int|string $id): void {  }

    /**
     * Optional hook called to add metadata (e.g. attach `used` counts, ...).
     *
     * @param <int|string, array<string, string>> $lookup by id
     */
    public function fillLookup(array &$lookup): void { }

    //endregion

}
