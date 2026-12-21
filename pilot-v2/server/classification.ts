/**
 * Reprise de la classification validée de la V1, à l'identique :
 * Rayon › Famille › Sous-famille › Sous-sous-famille, codes TCI, listes de valeurs.
 * Aucun libellé n'est renommé, aucun nœud n'est inventé.
 */
import type { Db } from './db';

export interface ClassificationV1 {
  classTree: Record<string, Record<string, string[]>>;
  classCodes?: Record<string, string>;
  classLeaves?: Record<string, string[]>;
  lists?: Record<string, string[]>;
}

export const SEP = ' › ';

/** Tous les chemins V1, dans l'ordre d'origine */
export function v1Paths(c: ClassificationV1): { path: string; labels: string[] }[] {
  const out: { path: string; labels: string[] }[] = [];
  for (const [r, fams] of Object.entries(c.classTree)) {
    out.push({ path: r, labels: [r] });
    for (const [f, sfs] of Object.entries(fams)) {
      out.push({ path: [r, f].join(SEP), labels: [r, f] });
      for (const sf of sfs) {
        const p3 = [r, f, sf].join(SEP);
        out.push({ path: p3, labels: [r, f, sf] });
        for (const l of c.classLeaves?.[p3] ?? []) out.push({ path: [r, f, sf, l].join(SEP), labels: [r, f, sf, l] });
      }
    }
  }
  return out;
}

export async function importClassificationV1(db: Db, c: ClassificationV1): Promise<{ nodes: number; lists: number }> {
  return db.tx(async (t) => {
    const ids = new Map<string, string>();
    for (const r of (await t.query<{ id: string; path: string }>('select id, path from classification_nodes')).rows) ids.set(r.path, r.id);
    let nodes = 0;
    const paths = v1Paths(c);
    for (const [i, x] of paths.entries()) {
      if (ids.has(x.path)) continue;
      const parent = x.labels.length > 1 ? ids.get(x.labels.slice(0, -1).join(SEP)) : null;
      const row = (
        await t.query<{ id: string }>("insert into classification_nodes (parent_id, level, label, path, code_tci, sort_order, source) values ($1,$2,$3,$4,$5,$6,'v1') returning id", [
          parent ?? null,
          x.labels.length,
          x.labels[x.labels.length - 1],
          x.path,
          c.classCodes?.[x.path] ?? null,
          i,
        ])
      ).rows[0];
      ids.set(x.path, row.id);
      nodes++;
    }
    let lists = 0;
    for (const [key, values] of Object.entries(c.lists ?? {})) {
      for (const [i, v] of values.entries()) {
        const r = await t.query("insert into classification_lists (list_key, value, sort_order, source) values ($1,$2,$3,'v1') on conflict do nothing", [key, v, i]);
        lists += r.rowCount ?? 0;
      }
    }
    return { nodes, lists };
  });
}

export interface ClassificationCheck {
  ok: boolean;
  expected: number;
  found: number;
  missing: string[];
  codeMismatch: { path: string; attendu: string | null; trouve: string | null }[];
  parentMismatch: string[];
  extraV1: string[];
}

/** Contrôle : chaque chemin V1 existe avec le même libellé, le même parent et le même code TCI */
export async function verifyClassification(db: Db, c: ClassificationV1): Promise<ClassificationCheck> {
  const rows = (
    await db.query<{ path: string; code_tci: string | null; level: number; label: string; parent_path: string | null; source: string }>(
      'select n.path, n.code_tci, n.level, n.label, p.path as parent_path, n.source from classification_nodes n left join classification_nodes p on p.id = n.parent_id',
    )
  ).rows;
  const byPath = new Map(rows.map((r) => [r.path, r]));
  const paths = v1Paths(c);
  const want = new Set(paths.map((p) => p.path));
  const missing: string[] = [];
  const codeMismatch: ClassificationCheck['codeMismatch'] = [];
  const parentMismatch: string[] = [];
  for (const x of paths) {
    const r = byPath.get(x.path);
    if (!r) {
      missing.push(x.path);
      continue;
    }
    const code = c.classCodes?.[x.path] ?? null;
    if ((r.code_tci ?? null) !== code) codeMismatch.push({ path: x.path, attendu: code, trouve: r.code_tci });
    const parent = x.labels.length > 1 ? x.labels.slice(0, -1).join(SEP) : null;
    if (r.parent_path !== parent || r.label !== x.labels[x.labels.length - 1] || r.level !== x.labels.length) parentMismatch.push(x.path);
  }
  const extraV1 = rows.filter((r) => r.source === 'v1' && !want.has(r.path)).map((r) => r.path);
  return {
    ok: !missing.length && !codeMismatch.length && !parentMismatch.length && !extraV1.length,
    expected: paths.length,
    found: rows.filter((r) => want.has(r.path)).length,
    missing,
    codeMismatch,
    parentMismatch,
    extraV1,
  };
}

/** Trouve le nœud le plus précis correspondant aux valeurs V1 d'un article (sans rien inventer) */
export function resolveV1Path(
  c: ClassificationV1,
  v: { rayon?: string; famille?: string; sousFamille?: string; sousSousFamille?: string },
): { path: string | null; depth: number; status: 'complet' | 'partiel' | 'hors_arborescence' | 'vide' } {
  const parts = [v.rayon, v.famille, v.sousFamille, v.sousSousFamille].map((x) => (x ?? '').trim());
  if (!parts[0]) return { path: null, depth: 0, status: 'vide' };
  const known = new Set(v1Paths(c).map((p) => p.path));
  let best: string | null = null;
  let depth = 0;
  for (let i = 1; i <= 4; i++) {
    if (!parts[i - 1]) break;
    const p = parts.slice(0, i).join(SEP);
    if (known.has(p)) {
      best = p;
      depth = i;
    } else break;
  }
  const given = parts.filter(Boolean).length;
  if (!best) return { path: null, depth: 0, status: 'hors_arborescence' };
  return { path: best, depth, status: depth === given ? 'complet' : 'partiel' };
}
