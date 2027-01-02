# Naming: Lookup vs Category

- **Lookup** (`src/lookup`): A FLAT, single-level list of `id → label` used to fill selects and validate values (status, color, tag). No parents, no children, no levels: for a tree use Category. Extra columns are fine, levels are not.
- **Category** (`src/category`): A classification TREE: each category can have a parent and children, to any depth. For a flat `id → label` list use Lookup. "Category" never means the flat list.
