/**
 * Calculs métier de Pilot V2 — une fonction par calcul, utilisée par le serveur
 * (tableaux de bord, exports, IA) et par l'écran. Aucune valeur inventée :
 * une donnée manquante rend `undefined` (affiché « Manquant »).
 * Règles reprises de la V1 validée (src/data/store.ts landedCost, types.ts CONTAINER_CAPACITY).
 */

export const CONTAINER_CAPACITY_M3: Record<'40HC' | '40' | '20', number> = { '40HC': 69, '40': 59, '20': 28 };

export interface LandedSettings {
  freight: Record<'40HC' | '40' | '20', number>;
  freightCurrency: string;
  /** Frais d'approche par conteneur en € (transitaire, port, dédouanement, livraison entrepôt) */
  fees: number;
  /** Taux de remplissage moyen (%) */
  fill: number;
  container: '40HC' | '40' | '20';
}
export const DEFAULT_LANDED: LandedSettings = { freight: { '40HC': 3500, '40': 3200, '20': 2200 }, freightCurrency: 'USD', fees: 900, fill: 90, container: '40HC' };

const EU =
  /^(france|fr|allemagne|germany|de|pologne|poland|pl|polska|italie|italy|it|espagne|spain|es|portugal|pt|belgique|belgium|be|pays[- ]bas|netherlands|nl|luxembourg|lu|irlande|ireland|ie|autriche|austria|at|tch[eé]quie|r[ée]publique tch[eè]que|czech( republic)?|czechia|cz|slovaquie|slovakia|sk|hongrie|hungary|hu|roumanie|romania|ro|bulgarie|bulgaria|bg|gr[eè]ce|greece|gr|croatie|croatia|hr|slov[eé]nie|slovenia|si|danemark|denmark|dk|su[eè]de|sweden|se|finlande|finland|fi|estonie|estonia|ee|lettonie|latvia|lv|lituanie|lithuania|lt|chypre|cyprus|cy|malte|malta|mt)$/i;
export const isEuCountry = (c?: string | null) => !!c && EU.test(c.trim());

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

/** Volume d'un carton (m³) d'après ses dimensions en cm */
export function cbmFromDims(l?: number | null, w?: number | null, h?: number | null): number | undefined {
  if (!l || !w || !h || l <= 0 || w <= 0 || h <= 0) return undefined;
  return round((l * w * h) / 1_000_000, 4);
}

/** Volume par pièce (m³) : CBM carton ÷ pièces par carton */
export function cbmPerPiece(cbmCarton?: number | null, pcb?: number | null): number | undefined {
  if (!cbmCarton || !pcb || cbmCarton <= 0 || pcb <= 0) return undefined;
  return cbmCarton / pcb;
}

/** Quantité estimée par conteneur (cartons entiers × PCB) au taux de remplissage donné */
export function qtyPerContainer(cbmCarton?: number | null, pcb?: number | null, container: '40HC' | '40' | '20' = '40HC', fillPct = 90): number | undefined {
  if (!cbmCarton || !pcb || cbmCarton <= 0 || pcb <= 0) return undefined;
  const cartons = Math.floor((CONTAINER_CAPACITY_M3[container] * fillPct) / 100 / cbmCarton);
  return cartons * pcb;
}

/** Taux de remplissage d'un conteneur (%) */
export function containerFill(cbmUsed: number, size: '40HC' | '40' | '20'): number {
  return round((cbmUsed / CONTAINER_CAPACITY_M3[size]) * 100, 1);
}

export interface LandedInput {
  /** Prix d'achat unitaire dans la devise du fournisseur */
  price?: number | null;
  currency: string;
  /** Taux : 1 unité de devise = x € */
  fx: Record<string, number>;
  incoterm?: string | null;
  supplierCountry?: string | null;
  cbmCarton?: number | null;
  pcb?: number | null;
  dutyPct?: number | null;
  antidumpingPct?: number | null;
  settings?: LandedSettings;
}

export interface LandedResult {
  pa: number;
  freight: number;
  fees: number;
  customsValue: number;
  duty: number;
  antidumping: number;
  total: number;
  cbmPiece: number;
  incoterm: string;
  eu: boolean;
  notes: string[];
  /** Données manquantes : le résultat est partiel */
  missing: string[];
}

/**
 * Prix de revient unitaire rendu entrepôt, hors TVA (règle V1) : PA converti + fret et frais d'approche répartis au m³
 * (conteneur de référence × taux de remplissage) + droits et antidumping sur la valeur CIF. L'incoterm décide de ce qui
 * reste à payer ; un fournisseur de l'UE ne paie ni droits ni antidumping ni fret maritime.
 */
export function landedCost(i: LandedInput): LandedResult | undefined {
  if (i.price == null || !(i.price >= 0)) return undefined;
  const fx = i.currency === 'EUR' ? 1 : i.fx[i.currency];
  if (!fx) return undefined;
  const L = i.settings ?? DEFAULT_LANDED;
  const missing: string[] = [];
  const paEur = i.price * fx;
  const incoterm = (i.incoterm || 'FOB').toUpperCase();
  const eu = isEuCountry(i.supplierCountry);
  const notes: string[] = [];
  const cbmPiece = cbmPerPiece(i.cbmCarton, i.pcb) ?? 0;
  if (!cbmPiece) missing.push('colisage (PCB et CBM carton)');
  const usable = CONTAINER_CAPACITY_M3[L.container] * (L.fill / 100);
  const delivered = ['DAP', 'DDU', 'DPU', 'DDP'].includes(incoterm);
  const freightPaid = delivered || ['CFR', 'CIF', 'CPT', 'CIP'].includes(incoterm);
  const freightFx = L.freightCurrency === 'EUR' ? 1 : (i.fx[L.freightCurrency] ?? 0);
  if (!freightFx && !freightPaid && !eu) missing.push(`taux ${L.freightCurrency}`);
  let freight = usable > 0 && !freightPaid && !eu ? ((L.freight[L.container] * freightFx) / usable) * cbmPiece : 0;
  let fees = usable > 0 && !delivered ? (L.fees / usable) * cbmPiece : 0;
  if (freightPaid) notes.push(`${incoterm} : fret payé par le fournisseur`);
  if (delivered) notes.push(`${incoterm} : livré à l'entrepôt, pas de frais d'approche`);
  if (eu) notes.push(`Origine UE (${i.supplierCountry}) : pas de droits de douane ni d'antidumping`);
  if (!Number.isFinite(freight)) freight = 0;
  if (!Number.isFinite(fees)) fees = 0;
  const customsValue = paEur + freight;
  const dutyPct = eu || incoterm === 'DDP' ? 0 : (i.dutyPct ?? 0);
  const adPct = eu || incoterm === 'DDP' ? 0 : (i.antidumpingPct ?? 0);
  if (i.dutyPct == null && !eu && incoterm !== 'DDP') missing.push('droits de douane');
  const duty = (customsValue * dutyPct) / 100;
  const antidumping = (customsValue * adPct) / 100;
  return {
    pa: round(paEur),
    freight: round(freight),
    fees: round(fees),
    customsValue: round(customsValue),
    duty: round(duty),
    antidumping: round(antidumping),
    total: round(paEur + freight + fees + duty + antidumping),
    cbmPiece,
    incoterm,
    eu,
    notes,
    missing,
  };
}

/** Taux de marque (sur prix de vente HT) : (PV − PR) / PV */
export function markupRate(saleHt?: number | null, cost?: number | null): number | undefined {
  if (!saleHt || !cost || saleHt <= 0 || cost <= 0) return undefined;
  return round((saleHt - cost) / saleHt, 4);
}

/** Taux de marge sur coût : (PV − PR) / PR */
export function marginOnCost(saleHt?: number | null, cost?: number | null): number | undefined {
  if (!saleHt || !cost || saleHt <= 0 || cost <= 0) return undefined;
  return round((saleHt - cost) / cost, 4);
}

/** Conversion d'un montant en euros (undefined si le taux manque) */
export function toEur(amount: number, currency: string, fx: Record<string, number>): number | undefined {
  if (currency === 'EUR') return amount;
  const r = fx[currency];
  return r ? round(amount * r, 2) : undefined;
}

/** Clé de contrôle EAN-13 / GTIN */
export function isValidEan13(ean?: string | null): boolean {
  if (!ean || !/^\d{13}$/.test(ean)) return false;
  const d = [...ean].map(Number);
  const sum = d.slice(0, 12).reduce((t, v, i) => t + v * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === d[12];
}

/** Calcule la clé d'un EAN-13 à partir de 12 chiffres */
export function ean13CheckDigit(first12: string): number {
  const d = [...first12].map(Number);
  const sum = d.reduce((t, v, i) => t + v * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10;
}

/** Montant d'une commande (somme qté × prix) dans sa devise */
export function orderAmount(lines: { qty_ordered: number; unit_price?: number | null }[]): number | undefined {
  if (lines.some((l) => l.unit_price == null)) return undefined;
  return round(lines.reduce((s, l) => s + l.qty_ordered * (l.unit_price ?? 0), 0), 2);
}

/** Acompte dû : montant négocié s'il existe, sinon % du total */
export function depositDue(total?: number, pct?: number | null, amount?: number | null): number | undefined {
  if (amount != null && amount > 0) return round(amount, 2);
  if (total == null || pct == null) return undefined;
  return round((total * pct) / 100, 2);
}

export interface CompletenessRule {
  key: string;
  label: string;
  ok: boolean;
  weight: number;
}
/** Score de complétude d'une fiche (0–100) et liste des manques */
export function completeness(rules: CompletenessRule[]): { score: number; missing: string[] } {
  const total = rules.reduce((s, r) => s + r.weight, 0);
  const ok = rules.filter((r) => r.ok).reduce((s, r) => s + r.weight, 0);
  return { score: total ? Math.round((ok / total) * 100) : 0, missing: rules.filter((r) => !r.ok).map((r) => r.label) };
}

/** Rétroplanning : date limite de chaque étape en remontant depuis la date de chargement */
export interface PlanStep {
  code: string;
  label: string;
  /** Jours avant le chargement */
  daysBefore: number;
  depends?: string[];
  role?: string;
}
export const DEFAULT_PLAN: PlanStep[] = [
  { code: 'validation', label: 'Validation commande', daysBefore: 75, role: 'acheteur' },
  { code: 'acompte', label: 'Acompte', daysBefore: 70, depends: ['validation'], role: 'finance' },
  { code: 'echantillon', label: 'Échantillon validé', daysBefore: 65, depends: ['validation'], role: 'acheteur' },
  { code: 'packaging', label: 'Packaging créé', daysBefore: 60, depends: ['validation'], role: 'designer' },
  { code: 'bat', label: 'BAT validé', daysBefore: 50, depends: ['packaging'], role: 'marketing' },
  { code: 'conformite', label: 'Conformité validée', daysBefore: 48, depends: ['bat'], role: 'reglementaire' },
  { code: 'lancement', label: 'Lancement production', daysBefore: 45, depends: ['acompte', 'echantillon', 'bat'], role: 'acheteur' },
  { code: 'fin_production', label: 'Fin de production', daysBefore: 10, depends: ['lancement'], role: 'acheteur' },
  { code: 'inspection', label: 'Inspection finale', daysBefore: 7, depends: ['fin_production'], role: 'qualite' },
  { code: 'booking', label: 'Booking confirmé', daysBefore: 14, depends: ['validation'], role: 'logistique' },
  { code: 'chargement', label: 'Chargement', daysBefore: 0, depends: ['inspection', 'booking'], role: 'logistique' },
];

export function retroplan(loadingDate: string, steps: PlanStep[] = DEFAULT_PLAN): { code: string; label: string; due: string; role?: string; depends: string[] }[] {
  const base = new Date(`${loadingDate}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return [];
  return steps.map((s) => {
    const d = new Date(base);
    d.setUTCDate(d.getUTCDate() - s.daysBefore);
    return { code: s.code, label: s.label, due: d.toISOString().slice(0, 10), role: s.role, depends: s.depends ?? [] };
  });
}

/** Date du jour à Paris (AAAA-MM-JJ) */
export function todayParis(now = new Date()): string {
  return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Nombre de jours entre deux dates AAAA-MM-JJ (b − a) */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}
