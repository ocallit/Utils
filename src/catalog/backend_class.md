

# Reads & Validation (lazy, per-instance memo):

    getList(includeInactive = false)
    getKeyValue(includeInactive = false)
    getById(id)
    getByName(name)
    isValidId(id, includeInactive = false)
    invalidateCache()

# Widget API:

	handleAction(action, body)
	list(requestedMode)
	insert(name)
	update(id, changes)
	delete(id)
	reorder(order)

# Subclass Hooks (optional overrides, no-op by default):

	checkDelete(id)
	enrichList(rows)
