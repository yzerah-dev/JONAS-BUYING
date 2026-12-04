// Fournisseur reconnu à son nom (lu sur une proforma, un e-mail…)
import type { Supplier } from '../data/types';

const STOP = new Set([
  'co',
  'ltd',
  'limited',
  'company',
  'imp',
  'exp',
  'import',
  'export',
  'trading',
  'trade',
  'industrial',
  'industry',
  'group',
  'inc',
  'sarl',
  'sas',
  'the',
  'and',
  'of',
  'international',
  'intl',
]);
const tokens = (v: string) =>
  v
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w));

/** Fournisseur dont le nom ressemble à celui lu sur la proforma (mots en commun, hors « Co., Ltd », « Imp. & Exp. »…) */
export function matchSupplier(suppliers: Supplier[], name: string): Supplier | undefined {
  const want = new Set(tokens(name));
  if (!want.size) return undefined;
  let best: { s: Supplier; score: number } | undefined;
  for (const s of suppliers) {
    const have = new Set([...tokens(s.name), ...tokens(s.shortName), ...tokens(s.id)]);
    const common = [...want].filter((w) => have.has(w) || [...have].some((h) => h.length > 4 && (h.includes(w) || w.includes(h)))).length;
    // La plupart des mots du nom lu doivent se retrouver (« Ningbo » seul ne suffit pas)
    const score = common / want.size;
    if (common && score >= 0.6 && (!best || score > best.score)) best = { s, score };
  }
  return best?.s;
}
