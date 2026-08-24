/**
 * frontmatterCore.ts
 * -------------------
 * Cœur métier PORTABLE : aucune dépendance à l'API VS Code.
 * On ne dépend que de `gray-matter` (parse / stringify du front matter).
 */

import matter from 'gray-matter';

/** Un fichier Markdown décomposé : métadonnées + corps. */
export interface FileRecord {
  path: string;
  relPath: string;
  data: Record<string, unknown>;
  body: string;
}

/** Parse le contenu brut d'un fichier en FileRecord. */
export function parseContent(relPath: string, absPath: string, raw: string): FileRecord {
  const parsed = matter(raw);
  return {
    path: absPath,
    relPath,
    data: (parsed.data ?? {}) as Record<string, unknown>,
    body: parsed.content ?? '',
  };
}

/** Union triée de toutes les clés de front matter présentes dans les fichiers. */
export function collectColumns(records: FileRecord[]): string[] {
  const set = new Set<string>();
  for (const r of records) {
    for (const k of Object.keys(r.data)) {
      set.add(k);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/** Convertit une valeur de front matter en texte affichable dans une cellule. */
export function toCell(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (Array.isArray(value)) {
    return value.map((v) => String(v)).join(', ');
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

/**
 * Re-typage d'une cellule éditée vers une valeur YAML, en s'aidant
 * de la valeur précédente comme indice de type (array / bool / number).
 * Retourne `undefined` pour signifier "supprimer la clé".
 */
export function fromCell(text: string, previous: unknown): unknown {
  const t = text.trim();
  if (t === '') {
    return undefined;
  }
  if (Array.isArray(previous)) {
    return t
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }
  if (typeof previous === 'boolean' || t === 'true' || t === 'false') {
    if (t === 'true') return true;
    if (t === 'false') return false;
  }
  if (typeof previous === 'number' || /^-?\d+(\.\d+)?$/.test(t)) {
    const n = Number(t);
    if (!Number.isNaN(n)) return n;
  }
  return text;
}

/**
 * Applique une map d'édits { colonne: texte } à un record.
 * Retourne le nouvel objet `data` et un booléen `changed`.
 */
export function applyEdits(
  record: FileRecord,
  edits: Record<string, string>
): { data: Record<string, unknown>; changed: boolean } {
  const data: Record<string, unknown> = { ...record.data };
  let changed = false;

  for (const [key, text] of Object.entries(edits)) {
    const prevDisplay = toCell(record.data[key]);
    if (text === prevDisplay) {
      continue;
    }
    const next = fromCell(text, record.data[key]);
    if (next === undefined) {
      delete data[key];
    } else {
      data[key] = next;
    }
    changed = true;
  }

  return { data, changed };
}

/** Style d'écriture des listes YAML. */
export type ArrayStyle = 'block' | 'flow';

// ---------------------------------------------------------------------------
// Coloration conditionnelle (règles lues depuis un fichier de config)
// ---------------------------------------------------------------------------

export type RuleOperator =
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'notEmpty'
  | 'empty'
  | 'gt'
  | 'lt'
  | 'regex';

/** Où appliquer la couleur : la cellule concernée, ou la ligne entière. */
export type RuleTarget = 'cell' | 'row';

export interface FormatRule {
  /** Colonne (propriété) testée. */
  column: string;
  /** Opérateur de comparaison. */
  operator: RuleOperator;
  /** Valeur de référence (selon l'opérateur). */
  value?: string | number;
  /** Couleur de fond (CSS : hex, rgb, rgba, nom). */
  background?: string;
  /** Couleur du texte (CSS). */
  color?: string;
  /** cell (défaut) ou row. */
  target?: RuleTarget;
}

export interface GridConfig {
  arrayStyle?: ArrayStyle;
  rules?: FormatRule[];
}

/** Teste une règle contre la valeur affichée d'une cellule. */
export function ruleMatches(rule: FormatRule, cellValue: string): boolean {
  const v = (cellValue ?? '').trim();
  const ref = rule.value;
  switch (rule.operator) {
    case 'empty':
      return v === '';
    case 'notEmpty':
      return v !== '';
    case 'equals':
      return v.toLowerCase() === String(ref ?? '').toLowerCase();
    case 'notEquals':
      return v.toLowerCase() !== String(ref ?? '').toLowerCase();
    case 'contains':
      return v.toLowerCase().includes(String(ref ?? '').toLowerCase());
    case 'gt': {
      const a = Number(v);
      const b = Number(ref);
      return !Number.isNaN(a) && !Number.isNaN(b) && a > b;
    }
    case 'lt': {
      const a = Number(v);
      const b = Number(ref);
      return !Number.isNaN(a) && !Number.isNaN(b) && a < b;
    }
    case 'regex': {
      try {
        return new RegExp(String(ref ?? ''), 'i').test(v);
      } catch {
        return false;
      }
    }
    default:
      return false;
  }
}

/** Valide/normalise une config brute (issue d'un JSON) en GridConfig sûre. */
export function normalizeConfig(raw: unknown): GridConfig {
  const cfg: GridConfig = {};
  if (!raw || typeof raw !== 'object') {
    return cfg;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.arrayStyle === 'block' || obj.arrayStyle === 'flow') {
    cfg.arrayStyle = obj.arrayStyle;
  }
  if (Array.isArray(obj.rules)) {
    cfg.rules = obj.rules
      .filter((r) => r && typeof r === 'object')
      .map((r) => r as Record<string, unknown>)
      .filter((r) => typeof r.column === 'string' && typeof r.operator === 'string')
      .map((r) => ({
        column: String(r.column),
        operator: r.operator as RuleOperator,
        value: r.value as string | number | undefined,
        background: typeof r.background === 'string' ? r.background : undefined,
        color: typeof r.color === 'string' ? r.color : undefined,
        target: r.target === 'row' ? 'row' : 'cell',
      }));
  }
  return cfg;
}

/**
 * Re-sérialise front matter + corps en un fichier Markdown complet.
 *
 * - `block` (défaut) : listes multi-lignes (`- item`) → diffs Git propres,
 *   style natif Obsidian.
 * - `flow` : listes inline (`[a, b, c]`) → compact, proche d'un input manuel.
 *
 * Astuce technique : `flowLevel: 1` bascule en style flow les collections à
 * partir du 1er niveau d'imbrication (donc les listes sous une clé de tête),
 * tout en gardant le mapping racine en block (clés sur des lignes séparées).
 * `lineWidth: -1` empêche js-yaml de replier une longue liste inline.
 */
export function serialize(
  data: Record<string, unknown>,
  body: string,
  arrayStyle: ArrayStyle = 'block'
): string {
  const options: Record<string, unknown> = { lineWidth: -1 };
  if (arrayStyle === 'flow') {
    options.flowLevel = 1;
  }
  return matter.stringify(body, data, options);
}
