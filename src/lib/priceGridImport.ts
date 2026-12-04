// Import des grilles tarifaires depuis l'Excel « PRIX_REFERENCES_BOOKEES » (onglet Prix) :
// PR arrivage, TVA, type, PVP ERP, coefs cibles, PVP retenu saisi à la main et grilles ERP actuelles.
import type { Product } from '../data/types';
import { GRIDS, type PriceGridData, type PriceType } from './priceGrid';

export interface PriceGridImport {
  items: { productId: string; data: PriceGridData }[];
  /** Réf. du fichier absentes de l'appli */
  notFound: string[];
  rows: number;
  problems: string[];
}

const norm = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

export async function readPriceGridFile(file: File, products: Product[]): Promise<PriceGridImport> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  const name = wb.SheetNames.find((n) => norm(n) === 'prix') ?? wb.SheetNames[0];
  const ws = wb.Sheets[name];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
  const h = grid.findIndex((r) => r.some((c) => norm(c) === 'ref.' || norm(c) === 'ref') && r.some((c) => norm(c).startsWith('pr arrivage')));
  if (h < 0) return { items: [], notFound: [], rows: 0, problems: ['Onglet « Prix » introuvable : il faut les colonnes « Réf. » et « PR arrivage € »'] };
  const head = grid[h].map(norm);
  const col = (...names: string[]) => head.findIndex((c) => names.some((n) => c === n || c.startsWith(n)));
  const c = {
    ref: col('ref.', 'ref'),
    ean: col('ean'),
    pr: col('pr arrivage'),
    tva: col('tva'),
    type: col('type'),
    coef1: col('coef cible 1mgsa'),
    coef7: col('coef cible 7gros'),
    pvpErp: col('pvp erp ttc'),
    pvp: col('pvp retenu'),
    pvPro: col('pv pro erp'),
    pvMin: col('pv min erp'),
  };
  const erpCols = GRIDS.map((g) => [g, head.indexOf(norm(`${g} ERP`))] as const);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && !isNaN(Number(v.replace(',', '.'))) ? Number(v.replace(',', '.')) : undefined);
  // Cellule saisie (pas une formule) : PVP retenu / coefs écrasés à la main dans le fichier
  const typed = (r: number, ci: number) => {
    if (ci < 0) return undefined;
    const cell = ws[XLSX.utils.encode_cell({ r, c: ci })];
    return cell && !cell.f ? num(cell.v) : undefined;
  };
  const byRef = new Map(products.filter((p) => p.ref).map((p) => [p.ref.toUpperCase(), p]));
  const byEan = new Map(products.filter((p) => p.ean).map((p) => [p.ean, p]));
  const items: PriceGridImport['items'] = [];
  const notFound: string[] = [];
  let rows = 0;
  for (let i = h + 1; i < grid.length; i++) {
    const r = grid[i];
    const ref = String(r[c.ref] ?? '')
      .trim()
      .toUpperCase();
    if (!ref) continue;
    rows++;
    const ean = c.ean >= 0 ? String(r[c.ean] ?? '').replace(/\D/g, '') : '';
    const p = byRef.get(ref) ?? (ean ? byEan.get(ean) : undefined);
    if (!p) {
      notFound.push(ref);
      continue;
    }
    const erp: PriceGridData['erp'] = {};
    for (const [g, ci] of erpCols) if (ci >= 0 && num(r[ci])) erp[g] = num(r[ci]);
    if (c.pvPro >= 0 && num(r[c.pvPro])) erp.PVPRO = num(r[c.pvPro]);
    if (c.pvMin >= 0 && num(r[c.pvMin])) erp.PVMIN = num(r[c.pvMin]);
    const type = norm(r[c.type]);
    const data: PriceGridData = {
      ...(num(r[c.pr]) ? { pr: num(r[c.pr]) } : {}),
      ...(num(r[c.tva]) !== undefined ? { tva: num(r[c.tva])! > 1 ? num(r[c.tva])! / 100 : num(r[c.tva]) } : {}),
      ...(type === 'europe' || type === 'import' ? { type: type as PriceType } : {}),
      ...(num(r[c.pvpErp]) ? { pvpErp: num(r[c.pvpErp]) } : {}),
      ...(typed(i, c.pvp) ? { pvp: typed(i, c.pvp) } : {}),
      ...(typed(i, c.coef1) ? { coef1: typed(i, c.coef1) } : {}),
      ...(typed(i, c.coef7) ? { coef7: typed(i, c.coef7) } : {}),
      ...(Object.keys(erp).length ? { erp } : {}),
    };
    items.push({ productId: p.id, data });
  }
  return { items, notFound, rows, problems: [] };
}
