
# Frontmatter Grid

**FULLY CODED BY CLAUDE**

Edit the YAML front matter of multiple Markdown files in an Excel-like grid — one row per file, one column per property.
Clean round-trip editing: the Markdown body is never modified.

## File	Creator	Tag	Published	Priority	Tags

- aaa.md	Florent	game	true	2	adventure, co-op
- bbb.md	Corinne	work	false	1	urgent
- ccc.md	Florent	personal	true	10	

## ✨ Features

### 📊 Grid & Editing

- Multi-file tabular view: 1 row = 1 .md file, 1 column = 1 front matter property (recursive folder scan, excluding node_modules).
- Excel-style editing: click any cell and type directly.
- Automatic type handling when saving (see table below): lists, booleans, numbers, and key removal.
- Round-trip writing via gray-matter — Markdown content is preserved.
- Quick open: click the file name in the File column to open the note beside the grid.
- 
### ⌨️ Keyboard Navigation

- Enter or Alt+↓: move down one row.
- Alt+↑: move up one row.
- Tab / Shift+Tab: next / previous cell.
- Esc: cancel editing of the current cell.
- Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z): undo / redo.

### ↕️ Sorting & Filtering (fully in-memory, no disk access)

- Column sorting: click a header (ascending ▲ → descending ▼ → off on the third click).
- Smart numeric sorting (2 before 10), otherwise alphabetical.
- Works on the File column as well.
- Column filters: a 🔍 filter field under each header, combinable with AND logic.
- Global search: filters across all columns and file names.
- ✕ Clear Filters: resets both sorting and filters. Displays visible/total row count.

### 💾 Saving

- Autosave (enabled by default): debounced automatic saving (~800 ms) after editing.
- Manual save (💾) when autosave is disabled.
↶ Undo / Redo
- Cell edit history (up to 200 steps).
- Undo ↶ / Redo ↷ buttons and keyboard shortcuts.
- Fully compatible with autosave (undoing a change automatically saves the restored value).

### 🔤 Autocomplete

- Each cell suggests values already used in the same column.
- List values (a, b) are automatically split so individual tags are suggested.
- Dynamic suggestions: newly entered values become available immediately.

### 🎨 Conditional Formatting (Configuration File)

- Color cells or rows according to rules defined in a .frontmatter-grid.json file located at the root of the opened folder.
- Ideal for status tracking (e.g. published=false → red row).
- See the Configuration File section below.
