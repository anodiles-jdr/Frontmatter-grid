// @ts-check
/* Webview : grille éditable + tri/filtres + autosave + autocomplétion
   + undo/redo + coloration conditionnelle + rechargement externe.
   Pas d'accès direct à l'API VS Code : tout passe par postMessage.
   window.prompt/alert sont bloqués dans les webviews. */
(function () {
  const vscode = acquireVsCodeApi();

  /** @type {string[]} */
  let columns = [];
  /** @type {Array<{path:string, relPath:string, cells:Record<string,string>}>} */
  let rows = [];
  /** dirty[path][col] = nouveau texte */
  const dirty = new Map();
  /** @type {Array<{column:string,operator:string,value?:any,background?:string,color?:string,target?:string}>} */
  let rules = [];

  // --- Tri / filtres ---
  let sortCol = null;
  let sortDir = null;
  const filters = new Map();
  let globalFilter = '';

  // --- Autosave ---
  let autosave = true;
  let autosaveTimer = null;
  const AUTOSAVE_DELAY = 800;

  // --- Undo / redo ---
  /** action = { path, col, from, to } */
  const undoStack = [];
  const redoStack = [];
  const HISTORY_LIMIT = 200;
  let applyingHistory = false; // évite de ré-enregistrer pendant undo/redo

  const thead = document.querySelector('#grid thead');
  const tbody = document.querySelector('#grid tbody');
  const statusEl = document.getElementById('status');
  const datalistHost = document.getElementById('datalists');
  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');

  document.getElementById('saveBtn').addEventListener('click', () => save());
  document.getElementById('reloadBtn').addEventListener('click', () => {
    if (!confirmDiscard()) return;
    vscode.postMessage({ type: 'reload' });
  });
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);

  const autosaveToggle = document.getElementById('autosaveToggle');
  autosave = autosaveToggle.checked;
  autosaveToggle.addEventListener('change', () => {
    autosave = autosaveToggle.checked;
    refreshSaveState();
    if (autosave && dirty.size > 0) scheduleAutosave();
  });

  const searchInput = document.getElementById('searchInput');
  searchInput.addEventListener('input', () => {
    globalFilter = searchInput.value.trim().toLowerCase();
    renderBody();
  });
  document.getElementById('clearFiltersBtn').addEventListener('click', () => {
    filters.clear();
    globalFilter = '';
    searchInput.value = '';
    render();
  });

  // Raccourcis clavier globaux undo/redo
  document.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    } else if (
      (ctrl && e.key.toLowerCase() === 'y') ||
      (ctrl && e.shiftKey && e.key.toLowerCase() === 'z')
    ) {
      e.preventDefault();
      redo();
    }
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg.type === 'init') {
      columns = msg.columns;
      rows = msg.rows;
      rules = Array.isArray(msg.rules) ? msg.rules : [];
      dirty.clear();
      undoStack.length = 0;
      redoStack.length = 0;
      updateHistoryButtons();
      render();
      setStatus(
        `${rows.length} fichier(s), ${columns.length} propriété(s)` +
          (rules.length ? ` · ${rules.length} règle(s) de couleur` : '')
      );
    } else if (msg.type === 'saved') {
      dirty.clear();
      markAllClean();
      setStatus(`✅ ${msg.count} fichier(s) enregistré(s)`);
    } else if (msg.type === 'externalChange') {
      if (dirty.size > 0) {
        setStatus('⚠️ Changement externe détecté — édition en cours préservée.');
      } else {
        setStatus('↻ Rechargement (changement externe)…');
      }
    }
  });

  function displayValue(row, col) {
    const d = dirty.get(row.path);
    if (d && col in d) return d[col];
    return row.cells[col] ?? '';
  }
  function isDirtyCell(row, col) {
    const d = dirty.get(row.path);
    return !!(d && col in d);
  }

  // --- Autocomplétion ---
  function distinctValues(col) {
    const set = new Set();
    for (const row of rows) {
      String(displayValue(row, col))
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .forEach((s) => set.add(s));
    }
    return Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );
  }
  function rebuildDatalists() {
    datalistHost.innerHTML = '';
    for (const col of columns) {
      const dl = document.createElement('datalist');
      dl.id = 'dl-' + cssId(col);
      for (const val of distinctValues(col)) {
        const opt = document.createElement('option');
        opt.value = val;
        dl.appendChild(opt);
      }
      datalistHost.appendChild(dl);
    }
  }
  function cssId(s) {
    return s.replace(/[^a-zA-Z0-9_-]/g, '_');
  }

  // --- Coloration conditionnelle ---
  function ruleMatches(rule, cellValue) {
    const v = (cellValue ?? '').trim();
    const ref = rule.value;
    switch (rule.operator) {
      case 'empty': return v === '';
      case 'notEmpty': return v !== '';
      case 'equals': return v.toLowerCase() === String(ref ?? '').toLowerCase();
      case 'notEquals': return v.toLowerCase() !== String(ref ?? '').toLowerCase();
      case 'contains': return v.toLowerCase().includes(String(ref ?? '').toLowerCase());
      case 'gt': { const a = Number(v), b = Number(ref); return !isNaN(a) && !isNaN(b) && a > b; }
      case 'lt': { const a = Number(v), b = Number(ref); return !isNaN(a) && !isNaN(b) && a < b; }
      case 'regex': { try { return new RegExp(String(ref ?? ''), 'i').test(v); } catch { return false; } }
      default: return false;
    }
  }

  /** Retourne { rowStyle, cellStyles:{col:{background,color}} } pour une ligne. */
  function computeRowFormatting(row) {
    const rowStyle = {};
    const cellStyles = {};
    for (const rule of rules) {
      const val = displayValue(row, rule.column);
      if (!ruleMatches(rule, val)) continue;
      const style = {};
      if (rule.background) style.background = rule.background;
      if (rule.color) style.color = rule.color;
      if (rule.target === 'row') {
        Object.assign(rowStyle, style);
      } else {
        cellStyles[rule.column] = Object.assign(
          cellStyles[rule.column] || {},
          style
        );
      }
    }
    return { rowStyle, cellStyles };
  }

  // --- Tri / filtres ---
  function computeView() {
    let view = rows.slice();
    for (const [col, term] of filters.entries()) {
      const t = term.trim().toLowerCase();
      if (!t) continue;
      view = view.filter((row) => {
        const val = col === '__file__' ? row.relPath : displayValue(row, col);
        return String(val).toLowerCase().includes(t);
      });
    }
    if (globalFilter) {
      view = view.filter((row) => {
        if (row.relPath.toLowerCase().includes(globalFilter)) return true;
        return columns.some((c) =>
          String(displayValue(row, c)).toLowerCase().includes(globalFilter)
        );
      });
    }
    if (sortCol && sortDir) {
      const dirMul = sortDir === 'asc' ? 1 : -1;
      view.sort((a, b) => {
        const va = sortCol === '__file__' ? a.relPath : displayValue(a, sortCol);
        const vb = sortCol === '__file__' ? b.relPath : displayValue(b, sortCol);
        return compareValues(va, vb) * dirMul;
      });
    }
    return view;
  }
  function compareValues(a, b) {
    const sa = String(a), sb = String(b);
    if (sa === '' && sb !== '') return 1;
    if (sb === '' && sa !== '') return -1;
    const na = Number(sa), nb = Number(sb);
    if (sa !== '' && sb !== '' && !isNaN(na) && !isNaN(nb)) return na - nb;
    return sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
  }

  // --- Rendu ---
  function render() {
    rebuildDatalists();
    renderHead();
    renderBody();
  }
  function renderHead() {
    thead.innerHTML = '';
    const trh = document.createElement('tr');
    trh.appendChild(headerCell('File', '__file__', 'col-file'));
    for (const c of columns) trh.appendChild(headerCell(c, c, 'col-meta'));
    thead.appendChild(trh);

    const trf = document.createElement('tr');
    trf.className = 'filter-row';
    trf.appendChild(filterCell('__file__', 'col-file'));
    for (const c of columns) trf.appendChild(filterCell(c, 'col-meta'));
    thead.appendChild(trf);
  }
  function headerCell(label, colKey, cls) {
    const th = document.createElement('th');
    th.className = cls;
    const wrap = document.createElement('div');
    wrap.className = 'th-inner';
    const span = document.createElement('span');
    span.textContent = label;
    const arrow = document.createElement('span');
    arrow.className = 'sort-arrow';
    if (sortCol === colKey && sortDir) arrow.textContent = sortDir === 'asc' ? ' ▲' : ' ▼';
    wrap.appendChild(span);
    wrap.appendChild(arrow);
    wrap.title = 'Cliquer pour trier';
    wrap.addEventListener('click', () => toggleSort(colKey));
    th.appendChild(wrap);
    return th;
  }
  function filterCell(colKey, cls) {
    const th = document.createElement('th');
    th.className = 'filter-cell ' + cls;
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = '🔍';
    input.value = filters.get(colKey) || '';
    input.addEventListener('input', () => {
      filters.set(colKey, input.value);
      renderBody();
    });
    th.appendChild(input);
    return th;
  }
  function toggleSort(colKey) {
    if (sortCol !== colKey) { sortCol = colKey; sortDir = 'asc'; }
    else if (sortDir === 'asc') sortDir = 'desc';
    else if (sortDir === 'desc') { sortCol = null; sortDir = null; }
    else sortDir = 'asc';
    render();
  }

  function renderBody() {
    const view = computeView();
    tbody.innerHTML = '';
    for (const row of view) {
      const { rowStyle, cellStyles } = computeRowFormatting(row);
      const tr = document.createElement('tr');
      tr.dataset.path = row.path;
      if (rowStyle.background) tr.style.background = rowStyle.background;
      if (rowStyle.color) tr.style.color = rowStyle.color;

      const tdFile = document.createElement('td');
      tdFile.className = 'cell-file';
      tdFile.textContent = row.relPath;
      tdFile.title = 'Ouvrir le fichier';
      tdFile.addEventListener('click', () =>
        vscode.postMessage({ type: 'open', path: row.path })
      );
      tr.appendChild(tdFile);

      for (const c of columns) {
        const td = document.createElement('td');
        td.className = 'cell-edit';
        const cs = cellStyles[c];
        if (cs) {
          if (cs.background) td.style.background = cs.background;
          if (cs.color) td.style.color = cs.color;
        }
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'cell-input';
        input.value = displayValue(row, c);
        input.dataset.col = c;
        input.dataset.path = row.path;
        input.setAttribute('list', 'dl-' + cssId(c));
        if (isDirtyCell(row, c)) input.classList.add('dirty');
        if (cs && cs.color) input.style.color = cs.color;
        input.addEventListener('focus', () => { input.dataset.prev = input.value; });
        input.addEventListener('input', () => onEdit(input, row));
        input.addEventListener('change', () => commitHistory(input, row));
        input.addEventListener('keydown', onKey);
        td.appendChild(input);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    updateStatusCounts(view.length);
  }

  function onEdit(input, row) {
    const col = input.dataset.col;
    const original = row.cells[col] ?? '';
    const now = input.value;
    if (now === original) {
      clearDirty(row.path, col);
      input.classList.remove('dirty');
    } else {
      setDirty(row.path, col, now);
      input.classList.add('dirty');
    }
    refreshSaveState();
    if (autosave && !applyingHistory) scheduleAutosave();
  }

  /** Sur 'change' (blur/Enter) : enregistre un pas d'historique si valeur modifiée. */
  function commitHistory(input, row) {
    if (applyingHistory) return;
    const from = input.dataset.prev ?? (row.cells[input.dataset.col] ?? '');
    const to = input.value;
    if (from === to) return;
    pushHistory({ path: row.path, col: input.dataset.col, from, to });
    input.dataset.prev = to;
  }

  function pushHistory(action) {
    undoStack.push(action);
    if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
    redoStack.length = 0;
    updateHistoryButtons();
  }

  function applyValue(path, col, value) {
    const row = rows.find((r) => r.path === path);
    if (!row) return;
    applyingHistory = true;
    if (value === (row.cells[col] ?? '')) clearDirty(path, col);
    else setDirty(path, col, value);
    renderBody();
    // refocus la cellule concernée
    const sel = `input.cell-input[data-path="${cssAttr(path)}"][data-col="${cssAttr(col)}"]`;
    const el = tbody.querySelector(sel);
    if (el) { el.focus(); el.dataset.prev = value; }
    applyingHistory = false;
    refreshSaveState();
    if (autosave && dirty.size > 0) scheduleAutosave();
  }
  function cssAttr(s) { return String(s).replace(/"/g, '\\"'); }

  function undo() {
    const action = undoStack.pop();
    if (!action) return;
    redoStack.push(action);
    applyValue(action.path, action.col, action.from);
    updateHistoryButtons();
  }
  function redo() {
    const action = redoStack.pop();
    if (!action) return;
    undoStack.push(action);
    applyValue(action.path, action.col, action.to);
    updateHistoryButtons();
  }
  function updateHistoryButtons() {
    undoBtn.disabled = undoStack.length === 0;
    redoBtn.disabled = redoStack.length === 0;
  }

  function onKey(e) {
    // laisse passer les raccourcis undo/redo (gérés au niveau document)
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && ['z', 'y'].includes(e.key.toLowerCase())) return;
    if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); moveVertical(e.target, 1); }
    else if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); moveVertical(e.target, 1); }
    else if (e.key === 'ArrowUp' && e.altKey) { e.preventDefault(); moveVertical(e.target, -1); }
    else if (e.key === 'Escape') {
      const input = e.target;
      const row = rows.find((r) => r.path === input.dataset.path);
      if (row) { input.value = row.cells[input.dataset.col] ?? ''; onEdit(input, row); }
    }
  }
  function moveVertical(input, delta) {
    const td = input.parentElement;
    const tr = td.parentElement;
    const idx = Array.prototype.indexOf.call(tr.children, td);
    const target = delta > 0 ? tr.nextElementSibling : tr.previousElementSibling;
    if (target && target.children[idx]) {
      const nextInput = target.children[idx].querySelector('input');
      if (nextInput) nextInput.focus();
    }
  }

  function setDirty(path, col, text) {
    if (!dirty.has(path)) dirty.set(path, {});
    dirty.get(path)[col] = text;
  }
  function clearDirty(path, col) {
    if (dirty.has(path)) {
      delete dirty.get(path)[col];
      if (Object.keys(dirty.get(path)).length === 0) dirty.delete(path);
    }
  }

  function scheduleAutosave() {
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      autosaveTimer = null;
      if (dirty.size > 0) save(true);
    }, AUTOSAVE_DELAY);
  }
  function save(isAuto) {
    if (dirty.size === 0) { if (!isAuto) setStatus('Rien à enregistrer.'); return; }
    const changes = [];
    for (const [path, edits] of dirty.entries()) changes.push({ path, edits });
    vscode.postMessage({ type: 'save', changes });
    setStatus(isAuto ? '💾 Autosave…' : 'Enregistrement…');
  }

  function markAllClean() {
    document.querySelectorAll('.cell-input.dirty').forEach((el) => el.classList.remove('dirty'));
    refreshSaveState();
    rebuildDatalists();
  }
  function refreshSaveState() {
    const btn = document.getElementById('saveBtn');
    btn.classList.toggle('has-changes', dirty.size > 0);
    btn.disabled = autosave;
    btn.title = autosave ? 'Autosave actif' : 'Écrire les changements dans les fichiers';
  }
  function confirmDiscard() {
    if (dirty.size === 0) return true;
    return window.confirm('Des changements non enregistrés seront perdus. Continuer ?');
  }

  function setStatus(text) { statusEl.textContent = text; }
  function updateStatusCounts(shown) {
    const total = rows.length;
    const filtered = shown !== total ? ` — ${shown}/${total} affiché(s)` : '';
    if (dirty.size > 0) setStatus(`✏️ ${dirty.size} fichier(s) modifié(s)${filtered}`);
    else setStatus(`${total} fichier(s), ${columns.length} propriété(s)${filtered}`);
  }

  vscode.postMessage({ type: 'reload' });
})();
