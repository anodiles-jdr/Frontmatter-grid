/**
 * extension.ts
 * ------------
 * Couche PLATEFORME (VS Code) : relie le cœur portable (frontmatterCore)
 * à l'hôte VS Code : commande, scan, webview grille, config de coloration,
 * watcher de fichiers, protocole postMessage, lecture/écriture disque.
 */

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import {
  FileRecord,
  ArrayStyle,
  GridConfig,
  parseContent,
  collectColumns,
  toCell,
  applyEdits,
  serialize,
  normalizeConfig,
} from './frontmatterCore';

const CONFIG_FILENAME = '.frontmatter-grid.json';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'frontmatterGrid.open',
      async (uri?: vscode.Uri) => {
        const folder = await resolveFolder(uri);
        if (!folder) {
          return;
        }
        GridPanel.createOrShow(context, folder);
      }
    )
  );
}

export function deactivate(): void {
  /* rien à nettoyer */
}

async function resolveFolder(uri?: vscode.Uri): Promise<vscode.Uri | undefined> {
  if (uri && (await isDirectory(uri))) {
    return uri;
  }
  const roots = vscode.workspace.workspaceFolders;
  if (!roots || roots.length === 0) {
    vscode.window.showWarningMessage(
      'Frontmatter Grid : ouvrez un dossier de travail d’abord.'
    );
    return undefined;
  }
  if (roots.length === 1) {
    return roots[0].uri;
  }
  const pick = await vscode.window.showQuickPick(
    roots.map((r: vscode.WorkspaceFolder) => ({ label: r.name, uri: r.uri })),
    { placeHolder: 'Choisir le dossier à scanner' }
  );
  return pick?.uri;
}

async function isDirectory(uri: vscode.Uri): Promise<boolean> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    return stat.type === vscode.FileType.Directory;
  } catch {
    return false;
  }
}

class GridPanel {
  private static current: GridPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly context: vscode.ExtensionContext;
  private folder: vscode.Uri;
  private records: FileRecord[] = [];
  private disposables: vscode.Disposable[] = [];
  private watcher: vscode.FileSystemWatcher | undefined;
  /** Fichiers écrits par la grille elle-même : on ignore leur écho watcher. */
  private selfWrites = new Set<string>();
  private reloadTimer: NodeJS.Timeout | undefined;

  static createOrShow(
    context: vscode.ExtensionContext,
    folder: vscode.Uri
  ): void {
    const column = vscode.window.activeTextEditor?.viewColumn;
    if (GridPanel.current) {
      GridPanel.current.panel.reveal(column);
      GridPanel.current.folder = folder;
      GridPanel.current.setupWatcher();
      void GridPanel.current.load();
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'frontmatterGrid',
      'Frontmatter Grid',
      column ?? vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(context.extensionUri, 'media'),
        ],
      }
    );
    GridPanel.current = new GridPanel(panel, context, folder);
  }

  private constructor(
    panel: vscode.WebviewPanel,
    context: vscode.ExtensionContext,
    folder: vscode.Uri
  ) {
    this.panel = panel;
    this.context = context;
    this.folder = folder;

    this.panel.webview.html = this.html();
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage(
      (msg: any) => this.onMessage(msg),
      null,
      this.disposables
    );

    this.setupWatcher();
    void this.load();
  }

  /** (Re)configure un watcher sur les .md et le fichier de config du dossier. */
  private setupWatcher(): void {
    this.watcher?.dispose();
    const pattern = new vscode.RelativePattern(this.folder, '**/*.md');
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);

    const onChange = (uri: vscode.Uri) => {
      // Ignore l'écho de nos propres écritures.
      if (this.selfWrites.has(uri.fsPath)) {
        this.selfWrites.delete(uri.fsPath);
        return;
      }
      this.scheduleReload();
    };
    watcher.onDidChange(onChange, null, this.disposables);
    watcher.onDidCreate(onChange, null, this.disposables);
    watcher.onDidDelete(onChange, null, this.disposables);
    this.watcher = watcher;
    this.disposables.push(watcher);

    // Watcher dédié au fichier de config (coloration).
    const cfgPattern = new vscode.RelativePattern(this.folder, CONFIG_FILENAME);
    const cfgWatcher = vscode.workspace.createFileSystemWatcher(cfgPattern);
    const reloadCfg = () => this.scheduleReload();
    cfgWatcher.onDidChange(reloadCfg, null, this.disposables);
    cfgWatcher.onDidCreate(reloadCfg, null, this.disposables);
    cfgWatcher.onDidDelete(reloadCfg, null, this.disposables);
    this.disposables.push(cfgWatcher);
  }

  /** Débounce des rechargements pour éviter les rafales d'événements. */
  private scheduleReload(): void {
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
    }
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = undefined;
      // Prévient la webview qu'un rechargement externe arrive (garde édition).
      this.post({ type: 'externalChange' });
      void this.load();
    }, 400);
  }

  /** Lit et normalise le fichier de config du dossier (s'il existe). */
  private async loadConfig(): Promise<GridConfig> {
    const cfgPath = path.join(this.folder.fsPath, CONFIG_FILENAME);
    try {
      const raw = await fs.promises.readFile(cfgPath, 'utf8');
      return normalizeConfig(JSON.parse(raw));
    } catch {
      return {}; // pas de config = pas de règles
    }
  }

  private async load(): Promise<void> {
    const config = await this.loadConfig();

    const pattern = new vscode.RelativePattern(this.folder, '**/*.md');
    const files = await vscode.workspace.findFiles(
      pattern,
      '**/node_modules/**'
    );

    const records: FileRecord[] = [];
    for (const file of files) {
      try {
        const raw = await fs.promises.readFile(file.fsPath, 'utf8');
        const rel = path.relative(this.folder.fsPath, file.fsPath);
        records.push(parseContent(rel, file.fsPath, raw));
      } catch (err) {
        console.error('Frontmatter Grid: lecture échouée', file.fsPath, err);
      }
    }
    records.sort((a, b) => a.relPath.localeCompare(b.relPath));
    this.records = records;

    const columns = collectColumns(records);
    const rows = records.map((r) => ({
      path: r.path,
      relPath: r.relPath,
      cells: Object.fromEntries(columns.map((c) => [c, toCell(r.data[c])])),
    }));

    this.post({
      type: 'init',
      columns,
      rows,
      rules: config.rules ?? [],
    });
  }

  private async onMessage(msg: any): Promise<void> {
    switch (msg?.type) {
      case 'save':
        await this.save(msg.changes ?? []);
        break;
      case 'reload':
        await this.load();
        break;
      case 'open':
        await this.openFile(msg.path);
        break;
      default:
        break;
    }
  }

  private async save(
    changes: Array<{ path: string; edits: Record<string, string> }>
  ): Promise<void> {
    const arrayStyle = vscode.workspace
      .getConfiguration('frontmatterGrid')
      .get('arrayStyle', 'block') as ArrayStyle;

    let written = 0;
    for (const change of changes) {
      const record = this.records.find((r) => r.path === change.path);
      if (!record) {
        continue;
      }
      const { data, changed } = applyEdits(record, change.edits);
      if (!changed) {
        continue;
      }
      const output = serialize(data, record.body, arrayStyle);
      try {
        this.selfWrites.add(record.path); // marque pour ignorer l'écho watcher
        await fs.promises.writeFile(record.path, output, 'utf8');
        record.data = data;
        written += 1;
      } catch (err) {
        this.selfWrites.delete(record.path);
        vscode.window.showErrorMessage(
          `Frontmatter Grid : écriture échouée sur ${record.relPath}`
        );
        console.error(err);
      }
    }
    this.post({ type: 'saved', count: written });
    if (written > 0) {
      vscode.window.setStatusBarMessage(
        `Frontmatter Grid : ${written} fichier(s) mis à jour`,
        3000
      );
    }
  }

  private async openFile(fsPath: string): Promise<void> {
    try {
      const doc = await vscode.workspace.openTextDocument(
        vscode.Uri.file(fsPath)
      );
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
    } catch (err) {
      console.error(err);
    }
  }

  private post(message: unknown): void {
    void this.panel.webview.postMessage(message);
  }

  private html(): string {
    const webview = this.panel.webview;
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, 'media', 'main.js')
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, 'media', 'style.css')
    );
    const nonce = getNonce();
    return /* html */ `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none';
                 style-src ${webview.cspSource} 'unsafe-inline';
                 script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="${styleUri}" rel="stylesheet" />
  <title>Frontmatter Grid</title>
</head>
<body>
  <div id="toolbar">
    <button id="saveBtn" title="Écrire les changements dans les fichiers">💾 Enregistrer</button>
    <button id="undoBtn" title="Annuler (Ctrl+Z)" disabled>↶ Annuler</button>
    <button id="redoBtn" title="Rétablir (Ctrl+Y)" disabled>↷ Rétablir</button>
    <button id="reloadBtn" title="Recharger depuis le disque">↻ Recharger</button>
    <label id="autosaveLabel" title="Enregistrement automatique après édition">
      <input id="autosaveToggle" type="checkbox" checked /> Autosave
    </label>
    <input id="searchInput" type="search" placeholder="🔍 Recherche globale…" />
    <button id="clearFiltersBtn" title="Effacer tri et filtres">✕ Filtres</button>
    <span id="status"></span>
  </div>
  <div id="gridWrap">
    <table id="grid"><thead></thead><tbody></tbody></table>
  </div>
  <div id="datalists" hidden></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  private dispose(): void {
    GridPanel.current = undefined;
    this.watcher?.dispose();
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
    }
    this.panel.dispose();
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
  }
}

function getNonce(): string {
  let text = '';
  const possible =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
