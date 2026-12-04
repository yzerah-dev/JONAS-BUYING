// Import de l'arborescence Rayon › Famille › Sous-famille depuis un fichier Excel.
// Formats lus : tableau à colonnes (Code rayon, Rayon, Code famille, Famille, Code sous-famille, Sous-famille)
// ou liste indentée par codes (2501 / 2501.01 / 2501.01.01 + libellé).
import type { ClassTree } from '../data/types';
import { classKey } from '../data/store';

export { classKey };

export interface ImportedTree {
  tree: ClassTree;
  /** Codes TCI : « RAYON », « RAYON › FAMILLE », « RAYON › FAMILLE › SOUS-FAMILLE » → code */
  codes: Record<string, string>;
  rayons: string[];
  nFamilles: number;
  nSous: number;
  /** 4e niveau : « RAYON › FAMILLE › SOUS-FAMILLE » → sous-sous-familles */
  leaves: Record<string, string[]>;
  nLeaves: number;
}

type Row = { rc: string; r: string; fc: string; f: string; sc: string; sf: string; lc?: string; l?: string };

const norm = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
const text = (v: unknown) => String(v ?? '').trim();

function build(rows: Row[]): ImportedTree | null {
  const tree: ClassTree = {};
  const codes: Record<string, string> = {};
  const leaves: Record<string, string[]> = {};
  const rayons: string[] = [];
  for (const x of rows) {
    if (!x.r) continue;
    if (!tree[x.r]) {
      tree[x.r] = {};
      rayons.push(x.r);
    }
    if (x.rc) codes[classKey(x.r)] = x.rc;
    if (!x.f) continue;
    const fam = (tree[x.r][x.f] ??= []);
    if (x.fc) codes[classKey(x.r, x.f)] = x.fc;
    if (!x.sf) continue;
    if (!fam.includes(x.sf)) fam.push(x.sf);
    if (x.sc) codes[classKey(x.r, x.f, x.sf)] = x.sc;
    if (!x.l) continue;
    const k = classKey(x.r, x.f, x.sf);
    const list = (leaves[k] ??= []);
    if (!list.includes(x.l)) list.push(x.l);
    if (x.lc) codes[classKey(x.r, x.f, x.sf, x.l)] = x.lc;
  }
  const fams = Object.values(tree).flatMap((r) => Object.values(r));
  if (!rayons.length || !fams.length) return null;
  return { tree, codes, rayons, nFamilles: fams.length, nSous: fams.reduce((t, l) => t + l.length, 0), leaves, nLeaves: Object.values(leaves).reduce((t, l) => t + l.length, 0) };
}

/** Tableau à colonnes : on cherche la ligne d'en-tête qui contient Rayon et Famille */
function fromTable(rows: unknown[][]): ImportedTree | null {
  for (let h = 0; h < Math.min(rows.length, 15); h++) {
    const head = rows[h].map(norm);
    const col = (name: string) => head.findIndex((c) => c === name);
    const r = col('rayon');
    const f = col('famille');
    if (r < 0 || f < 0) continue;
    const sf = col('sousfamille');
    const l = col('soussousfamille');
    const [rc, fc, sc, lc] = [col('coderayon'), col('codefamille'), col('codesousfamille'), col('codesoussousfamille')];
    const get = (row: unknown[], i: number) => (i < 0 ? '' : text(row[i]));
    return build(rows.slice(h + 1).map((row) => ({ rc: get(row, rc), r: get(row, r), fc: get(row, fc), f: get(row, f), sc: get(row, sc), sf: get(row, sf), lc: get(row, lc), l: get(row, l) })));
  }
  return null;
}

/** Liste indentée : « 2501 MAISON », « 2501.01 DÉCORATION », « 2501.01.01 Luminaire », « 2501.01.01.01 Miroirs » */
function fromCodes(rows: unknown[][]): ImportedTree | null {
  const out: Row[] = [];
  let r = { c: '', n: '' };
  let f = { c: '', n: '' };
  let sf = { c: '', n: '' };
  for (const row of rows) {
    const code = text(row[0]);
    const label = text(row[1]);
    if (!/^\d+(\.\d+){0,3}$/.test(code) || !label) continue;
    const depth = code.split('.').length;
    if (depth === 1) {
      r = { c: code, n: label };
      f = { c: '', n: '' };
      sf = { c: '', n: '' };
      out.push({ rc: code, r: label, fc: '', f: '', sc: '', sf: '' });
    } else if (depth === 2 && r.n) {
      f = { c: code, n: label };
      sf = { c: '', n: '' };
      out.push({ rc: r.c, r: r.n, fc: code, f: label, sc: '', sf: '' });
    } else if (depth === 3 && f.n) {
      sf = { c: code, n: label };
      out.push({ rc: r.c, r: r.n, fc: f.c, f: f.n, sc: code, sf: label });
    } else if (depth === 4 && sf.n) out.push({ rc: r.c, r: r.n, fc: f.c, f: f.n, sc: sf.c, sf: sf.n, lc: code, l: label });
  }
  return build(out);
}

export async function readClassTree(file: File): Promise<ImportedTree | null> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  const sheets = wb.SheetNames.map((n) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: false, defval: '' }));
  let best: ImportedTree | null = null;
  for (const rows of sheets) {
    for (const t of [fromTable(rows), fromCodes(rows)]) if (t && (!best || t.nLeaves + t.nSous + t.nFamilles > best.nLeaves + best.nSous + best.nFamilles)) best = t;
  }
  return best;
}
