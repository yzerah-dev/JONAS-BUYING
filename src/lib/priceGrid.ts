// Grilles tarifaires JONAS : calcul des prix de vente par grille (1MGSA → 8DILY, BOM25, PV MIN) à partir du prix de revient
// et du PVP, selon les règles du fichier « PRIX_REFERENCES_BOOKEES » (onglet Paramètres).

export const GRIDS = ['1MGSA', '2CGSA', '3BAZR', '4BOOM', '5MDST', '6CDST', '7GROS', '8DILY', 'BOM25'] as const;
export type GridCode = (typeof GRIDS)[number];

export const GRID_LABELS: Record<GridCode, string> = {
  '1MGSA': 'Magasins GSA',
  '2CGSA': 'Centrales GSA',
  '3BAZR': 'Bazars',
  '4BOOM': 'Boom',
  '5MDST': 'Magasins discount',
  '6CDST': 'Centrales discount',
  '7GROS': 'Grossistes',
  '8DILY': 'DILY',
  BOM25: 'BOM25',
};

/** Paramètres de calcul (modifiables par produit pour les coefs) */
export const PRICE_PARAMS = {
  coef1: 2,
  seuilTm30: 1.8,
  seuilTm25: 1.7,
  coef7: 1.6,
  dilyImport: 1.4,
  dilyEurope: 1.2,
  bom25Div: 1.5,
  tolPvp: 0.05,
  coefPalette: 1.6,
  coefCamion: 1.5,
  coefConteneur: 1.45,
  palletCbm: 1.6,
  truckPallets: 33,
};

/** Prix psychologiques TTC */
export const PSY = [
  0.49, 0.59, 0.69, 0.79, 0.89, 0.99, 1.19, 1.29, 1.49, 1.69, 1.79, 1.99, 2.29, 2.49, 2.79, 2.99, 3.49, 3.99, 4.49, 4.99, 5.49, 5.99, 6.49, 6.99, 7.49, 7.99, 8.49, 8.99, 9.49, 9.99, 10.99, 11.99,
  12.99, 13.99, 14.99, 15.99, 16.99, 17.99, 19.99, 22.99, 24.99, 27.99, 29.99, 34.99, 39.99, 44.99, 49.99, 54.99, 59.99, 64.99, 69.99, 74.99, 79.99, 89.99, 99.99, 109.99, 119.99, 129.99, 149.99,
  169.99, 199.99, 229.99, 249.99, 299.99,
];

export type PriceType = 'import' | 'europe';

/** Données de grille enregistrées sur la fiche produit */
export interface PriceGridData {
  /** Prix de revient arrivage (€ / pièce) ; sinon prix de revient calculé de la fiche */
  pr?: number;
  /** TVA (0,2 = 20 %) */
  tva?: number;
  type?: PriceType;
  /** Coef cible PR → 1MGSA (sinon 2) */
  coef1?: number;
  /** Coef cible PR → 7GROS (sinon 1,6) */
  coef7?: number;
  /** PVP TTC actuel dans l'ERP */
  pvpErp?: number;
  /** PVP TTC retenu saisi à la main (remplace le calcul) */
  pvp?: number;
  /** Grilles actuelles de l'ERP (pour comparaison), PV pro et PV MIN compris */
  erp?: Partial<Record<GridCode | 'PVPRO' | 'PVMIN', number>>;
  /** Prix HT modifiés à la main (remplacent le calcul) : grilles, PV pro, PV MIN, palette, camion, conteneur */
  overrides?: Partial<Record<PriceKey, number>>;
  /** Cartons par palette (sinon calculé : volume utile de la palette ÷ CBM carton) */
  cartonsPallet?: number;
  /** Origine des chiffres (fichier importé) et date */
  source?: string;
  at?: string;
}

export interface PriceGridResult {
  pr: number;
  pvpTheo?: number;
  pvp?: number;
  pvpStatus: string;
  pvpHt?: number;
  pvPro?: number;
  grid: Partial<Record<GridCode, number>>;
  pvMin?: number;
  coef1Pr?: number;
  tm1?: number;
  coef7Pr?: number;
  check: string;
  /** Prix par pièce pour un achat par palette, camion complet, conteneur complet (plafonnés à 7GROS, dégressifs) */
  volume: { palette?: number; camion?: number; conteneur?: number };
  /** Prix calculés par les règles (avant modifications à la main) */
  auto?: Record<PriceKey, number>;
}

export type VolumeKey = 'palette' | 'camion' | 'conteneur';
/** Tous les prix de la grille, modifiables à la main */
export type PriceKey = GridCode | 'PVPRO' | 'PVMIN' | VolumeKey;

/** Quantités d'un achat par palette, camion complet (palettes × nb) et conteneur 40HC */
export function volumeQuantities(p: { pcb: number; cbmCarton: number }, params: PriceParams, cartonsPallet?: number, capacity40hc = 69) {
  const cbm = p.cbmCarton > 0 ? p.cbmCarton : 0;
  const pcb = Math.max(1, Math.round(p.pcb || 1));
  const cpp = cartonsPallet && cartonsPallet > 0 ? Math.round(cartonsPallet) : cbm ? Math.max(1, Math.floor(params.palletCbm / cbm)) : 0;
  const cartons: Record<VolumeKey, number> = { palette: cpp, camion: cpp * Math.round(params.truckPallets), conteneur: cbm ? Math.floor(capacity40hc / cbm) : 0 };
  return { cartons, pieces: { palette: cartons.palette * pcb, camion: cartons.camion * pcb, conteneur: cartons.conteneur * pcb } as Record<VolumeKey, number> };
}

const round = (x: number, d: number) => {
  const f = 10 ** d;
  return (Math.sign(x) * Math.round(Math.abs(x) * f + 1e-9)) / f;
};
const ceil10 = (x: number) => Math.ceil(round(x * 10, 6)) / 10;
/** Arrondis : 0,01 € sous 1 €, 0,05 € au-dessus */
export const r5 = (x: number) => (x < 1 ? round(x, 2) : round(x * 20, 0) / 20);

/** PVP théorique : prix psychologique visant le coef cible sur 1MGSA (palier inférieur si le coef reste ≥ seuil TM 30 %) */
export function pvpTheorique(pr: number, tva: number, coef1 = PRICE_PARAMS.coef1, seuilTm30 = PRICE_PARAMS.seuilTm30): number {
  const x = ((coef1 * pr) / 0.7) * (1 + tva);
  let i = -1;
  for (let k = 0; k < PSY.length; k++) if (PSY[k] <= x + 1e-12) i = k;
  if (i < 0) return PSY[0];
  const lk = PSY[i];
  return ((lk / (1 + tva)) * 0.7) / pr >= seuilTm30 ? lk : PSY[Math.min(PSY.length - 1, i + 1)];
}

export type PriceParams = typeof PRICE_PARAMS;

/** Libellés des paramètres (onglet Paramètres du fichier des prix) */
export const PRICE_PARAM_LABELS: Record<keyof PriceParams, string> = {
  coef1: 'Coef JONAS cible 1MGSA (PR → 1MGSA)',
  seuilTm30: 'Seuil coef 1MGSA – TM magasin 30 %',
  seuilTm25: 'Seuil coef 1MGSA – TM magasin 25 %',
  coef7: 'Coef JONAS cible 7GROS (PR → 7GROS)',
  dilyImport: 'Coef 8DILY – import',
  dilyEurope: 'Coef 8DILY – Europe / Turquie',
  bom25Div: 'Diviseur BOM25 (PVP TTC ÷)',
  tolPvp: 'Majoration PVP théorique max vs PVP ERP',
  coefPalette: 'Coef prix palette (PR →)',
  coefCamion: 'Coef prix camion (PR →)',
  coefConteneur: 'Coef prix conteneur (PR →)',
  palletCbm: 'Volume utile d’une palette (m³)',
  truckPallets: 'Palettes par camion',
};

/** Paramètres effectifs : valeurs des Paramètres de l'appli, sinon valeurs par défaut */
export const priceParams = (saved?: Partial<PriceParams>): PriceParams => ({ ...PRICE_PARAMS, ...Object.fromEntries(Object.entries(saved ?? {}).filter(([, v]) => typeof v === 'number' && v > 0)) });

export function computePriceGrid(d: PriceGridData, prFallback?: number, params: PriceParams = PRICE_PARAMS): PriceGridResult {
  const P = params;
  const pr = d.pr && d.pr > 0 ? d.pr : prFallback && prFallback > 0 ? prFallback : 0;
  const tva = d.tva ?? 0.2;
  const coef1 = d.coef1 ?? P.coef1;
  const coef7 = d.coef7 ?? P.coef7;
  const T = pr;
  const pvpTheo = T > 0 ? pvpTheorique(T, tva, coef1, P.seuilTm30) : undefined;
  const Z = d.pvpErp && d.pvpErp > 0 ? d.pvpErp : undefined;
  const pvp = d.pvp && d.pvp > 0 ? d.pvp : pvpTheo === undefined ? Z : Z === undefined ? pvpTheo : pvpTheo > Z * (1 + P.tolPvp) ? pvpTheo : Z;
  const pvpStatus =
    d.pvp && d.pvp > 0
      ? 'Saisi à la main'
      : pvpTheo === undefined
        ? Z === undefined
          ? 'PR manquant'
          : 'ERP conservé'
        : Z === undefined
          ? 'NOUVEAU (théorique)'
          : pvpTheo > Z * (1 + P.tolPvp)
            ? 'Théorique > ERP + 5 % (à valider)'
            : 'ERP conservé';
  if (!(T > 0) || pvp === undefined) return { pr, pvpTheo, pvp, pvpStatus, grid: {}, check: 'PR manquant', volume: {} };
  const AD = pvp / (1 + tva);
  const BH = r5(AD * 0.6);
  const BI = r5((AD * 0.7) / T >= P.seuilTm30 ? AD * 0.7 : (AD * 0.75) / T >= P.seuilTm25 ? AD * 0.75 : AD * 0.8);
  const BJ = r5(BI * 0.95);
  const BK = (AD * 0.6) / T >= P.seuilTm30 ? 0.4 : Math.max(0.35, 1 - (P.seuilTm30 * T) / AD);
  const BL = Math.min(BJ, Math.max(BH, r5(AD * (1 - BK))));
  const BM = ceil10(T * coef7) * 1.05 > BH ? r5(T * (coef7 - 0.1)) : r5(T * coef7);
  const BN = Math.max(BM, ceil10(BM));
  const BO = Math.max(BN, Math.min(r5(BN * 1.05), BH));
  const g4 = Math.max(BH, BO);
  const g3 = Math.max(BL, g4);
  const g2 = Math.max(BJ, g3);
  const g1 = Math.max(BI, g2);
  const dily = Math.min(r5(T * (d.type === 'europe' ? P.dilyEurope : P.dilyImport)), BM);
  const auto: Record<PriceKey, number> = {
    '1MGSA': g1,
    '2CGSA': g2,
    '3BAZR': g3,
    '4BOOM': g4,
    '5MDST': BO,
    '6CDST': BN,
    '7GROS': BM,
    '8DILY': dily,
    BOM25: round(pvp / P.bom25Div, 2),
    PVPRO: r5(AD * 0.8),
    PVMIN: BM,
    palette: 0,
    camion: 0,
    conteneur: 0,
  };
  auto.palette = Math.min(BM, r5(T * P.coefPalette));
  auto.camion = Math.min(auto.palette, r5(T * P.coefCamion));
  auto.conteneur = Math.min(auto.camion, r5(T * P.coefConteneur));
  // Prix modifiés à la main (sinon calculés)
  const v = { ...auto };
  for (const [k, x] of Object.entries(d.overrides ?? {})) if (typeof x === 'number' && x > 0 && k in v) v[k as PriceKey] = x;
  const grid = Object.fromEntries(GRIDS.map((k) => [k, v[k]])) as Record<GridCode, number>;
  const coef1Pr = v['1MGSA'] / T;
  const tm1 = 1 - v['1MGSA'] / AD;
  const coef7Pr = v['7GROS'] / T;
  const order = [v['8DILY'], v['7GROS'], v['6CDST'], v['5MDST'], v['4BOOM'], v['3BAZR'], v['2CGSA'], v['1MGSA'], v.PVPRO, AD];
  const ordered = order.every((x, i) => i === 0 || order[i - 1] <= x) && v['8DILY'] > T;
  const check = !ordered ? 'À vérifier' : tm1 >= 0.275 ? (coef1Pr >= coef1 - 0.005 ? 'OK' : 'OK – coef < cible (TM 30 %)') : tm1 >= 0.225 ? 'TM magasin 25 %' : 'TM magasin 20 % : revoir PVP';
  return { pr, pvpTheo, pvp, pvpStatus, pvpHt: AD, pvPro: v.PVPRO, grid, pvMin: v.PVMIN, coef1Pr, tm1, coef7Pr, check, volume: { palette: v.palette, camion: v.camion, conteneur: v.conteneur }, auto };
}

/** Marge sur le PR ↔ prix : marge = 1 − PR ÷ prix ; prix = PR ÷ (1 − marge) */
export const marginOf = (price: number, pr: number) => (price > 0 && pr > 0 ? 1 - pr / price : undefined);
export const priceForMargin = (margin: number, pr: number) => (pr > 0 && margin < 1 ? round(pr / (1 - margin), 2) : undefined);
