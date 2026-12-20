// Prix réservés : une seule règle pour l'écran, le réducteur et (en miroir SQL, migration 0013) le serveur.
// Équipe JONAS sans le droit « Voir la finance » (designer, validateur, logistique…) :
//   · ne reçoit ni prix d'achat, ni prix de revient, ni grille de prix, ni douane, ni valeur FOB / client des conteneurs,
//   · ni prix des lignes de commande (et de leurs versions), ni acomptes, règlements, preuves de virement,
//   · ni offres de prix, ni paramètres de coût, ni lignes d'historique / de journal qui parlent d'argent ;
//   · ne peut pas les modifier : à l'enregistrement, ils sont remis à leur valeur précédente.
// Fournisseurs et transitaires : inchangé (ils voient leurs propres commandes, prix compris).
import type { State } from '../data/store';
import type { Container, HistoryEntry, Product, Proforma, Settings, User } from '../data/types';
import { can } from '../data/permissions';

/** Texte qui parle d'argent (montant, devise, prix, acompte…) : masqué. Miroir SQL : public.money_text */
export const MONEY_RX = /\d\s?(€|\$|\b(eur|usd|cny|rmb)\b)|(€|\bus\$|\b(eur|usd|cny|rmb)\b)\s?\d|\b(prix|price|acompte|paiement|payment|montant|tarif|fob)\b/i;
export const moneyText = (t: unknown) => typeof t === 'string' && MONEY_RX.test(t);

export const PRICE_KEYS = {
  products: ['pa', 'paSupplier', 'priceGrid', 'customs', 'aiResearch'],
  proformas: ['depositAmount', 'payments', 'priceReview', 'depositProof', 'balanceProof'],
  containers: ['fob', 'client', 'clientRef', 'label'],
  settings: ['landed', 'priceParams'],
} as const;
/** Champs « prix » de la matrice de référencement (prix d'achat, de revient, de vente, PVC) */
export const MATRIX_PRICE_CODES = ['CO01', 'CO08', 'CO09', 'CO10'];

/** Équipe JONAS sans « Voir la finance » : prix masqués */
export const pricesHidden = (u: User | undefined) => !!u && u.role !== 'fournisseur' && u.role !== 'transitaire' && !can(u, 'finance.view');

type Obj = Record<string, unknown>;
const omit = <T extends object>(o: T, keys: readonly string[]): T => {
  if (!keys.some((k) => k in o)) return o;
  const r = { ...o } as Obj;
  for (const k of keys) delete r[k];
  return r as T;
};
const noPrice = <T extends object>(l: T): T => omit(l, ['price', 'priceBefore']);
const cleanHistory = (h: HistoryEntry[] | undefined) => (h && h.some((e) => moneyText(e.text)) ? h.filter((e) => !moneyText(e.text)) : h);

export function stripProduct<T extends Partial<Product>>(p: T): T {
  let r = omit(p, PRICE_KEYS.products);
  const m = r.matrix;
  if (m?.values && MATRIX_PRICE_CODES.some((c) => c in m.values)) r = { ...r, matrix: { ...m, values: omit(m.values, MATRIX_PRICE_CODES) } };
  // Historique d'anciennes fiches (champ hors type) : lignes d'argent retirées aussi
  const old = (r as Obj).history as HistoryEntry[] | undefined;
  const h = cleanHistory(old);
  return h === old ? r : { ...r, history: h };
}

export function stripProforma<T extends Partial<Proforma>>(pf: T): T {
  const r = omit(pf, PRICE_KEYS.proformas) as Obj & Partial<Proforma>;
  return {
    ...r,
    ...(r.lines ? { lines: r.lines.map(noPrice) } : {}),
    ...(r.versions ? { versions: r.versions.map((v) => (v.lines ? { ...v, lines: v.lines.map(noPrice) } : v)) } : {}),
    ...(r.cancelledLines ? { cancelledLines: r.cancelledLines.map(noPrice) } : {}),
    ...(r.changeRequests ? { changeRequests: r.changeRequests.map(noPrice) } : {}),
    ...(r.history ? { history: cleanHistory(r.history) } : {}),
  } as T;
}

export const stripContainer = <T extends Partial<Container>>(c: T): T => omit(c, PRICE_KEYS.containers);
export const stripSettings = <T extends Partial<Settings>>(s: T): T => omit(s, PRICE_KEYS.settings);

/** Vue de l'état pour un utilisateur sans « Voir la finance » */
export function redactState(s: State): State {
  return {
    ...s,
    products: s.products.map(stripProduct),
    proformas: s.proformas.map(stripProforma),
    containers: s.containers.map(stripContainer),
    quotations: [],
    settings: stripSettings(s.settings),
    journal: (s.journal ?? []).filter((e) => !moneyText(e.text)),
  };
}

// ---------------------------------------------------------------------------
// Remise des prix : ce qu'un utilisateur sans « Voir la finance » enregistre ne change aucun prix

const keep = (old: Obj | undefined, nu: Obj, keys: readonly string[]) => {
  const r = { ...nu };
  for (const k of keys) {
    if (old && old[k] !== undefined) r[k] = old[k];
    else delete r[k];
  }
  return r;
};
/** Historique : celui d'avant (complet) + les nouvelles entrées */
function mergeHistory(old: HistoryEntry[] | undefined, nu: HistoryEntry[] | undefined) {
  if (!old) return nu;
  const seen = new Set(old.map((e) => JSON.stringify(e)));
  return [...old, ...(nu ?? []).filter((e) => !seen.has(JSON.stringify(e)) && !moneyText(e.text))];
}
/** Lignes : le prix de la même ligne d'avant (même produit, même rang parmi les lignes de ce produit) */
function linePrices<L extends { productId: string; price?: number }>(old: L[] | undefined, nu: L[]): L[] {
  const seen = new Map<string, number>();
  return nu.map((l) => {
    const n = seen.get(l.productId) ?? 0;
    seen.set(l.productId, n + 1);
    const o = (old ?? []).filter((x) => x.productId === l.productId)[n];
    const r = { ...l } as L;
    if (o && o.price !== undefined) r.price = o.price;
    else delete r.price;
    return r;
  });
}

export function restoreProduct(old: Product | undefined, nu: Product): Product {
  if (!old) return nu;
  const r = keep(old as unknown as Obj, nu as unknown as Obj, PRICE_KEYS.products) as unknown as Product;
  if (r.matrix?.values || old.matrix?.values) {
    const values = { ...omit(r.matrix?.values ?? {}, MATRIX_PRICE_CODES) };
    for (const c of MATRIX_PRICE_CODES) if (old.matrix?.values?.[c] !== undefined) values[c] = old.matrix.values[c];
    r.matrix = { ...(r.matrix ?? old.matrix!), values };
  }
  const oh = (old as unknown as Obj).history as HistoryEntry[] | undefined;
  if (oh) (r as unknown as Obj).history = mergeHistory(oh, (r as unknown as Obj).history as HistoryEntry[] | undefined);
  return r;
}

export function restoreProforma(old: Proforma | undefined, nu: Proforma): Proforma {
  if (!old) return nu;
  const r = keep(old as unknown as Obj, nu as unknown as Obj, PRICE_KEYS.proformas) as unknown as Proforma;
  r.lines = linePrices(old.lines, r.lines ?? []);
  // Versions : les lignes de la même version d'avant (même numéro, même rang parmi les versions de ce numéro)
  if (r.versions) {
    const seen = new Map<number, number>();
    r.versions = r.versions.map((v) => {
      const n = seen.get(v.version) ?? 0;
      seen.set(v.version, n + 1);
      return { ...v, lines: (old.versions ?? []).filter((o) => o.version === v.version)[n]?.lines ?? v.lines?.map(noPrice) };
    });
  }
  if (r.cancelledLines)
    r.cancelledLines = r.cancelledLines.map((l) => ({
      ...noPrice(l),
      ...pick(
        old.cancelledLines?.find((o) => o.productId === l.productId && o.at === l.at),
        ['price'],
      ),
    }));
  if (r.changeRequests)
    r.changeRequests = r.changeRequests.map((c) => ({
      ...noPrice(c),
      ...pick(
        old.changeRequests?.find((o) => o.id === c.id),
        ['price', 'priceBefore'],
      ),
    }));
  r.history = mergeHistory(old.history ?? [], r.history) ?? [];
  return r;
}
function pick(o: object | undefined, keys: string[]): Obj {
  const r: Obj = {};
  for (const k of keys) if (o && (o as Obj)[k] !== undefined) r[k] = (o as Obj)[k];
  return r;
}

export const restoreContainer = (old: Container | undefined, nu: Container): Container =>
  old ? (keep(old as unknown as Obj, nu as unknown as Obj, PRICE_KEYS.containers) as unknown as Container) : nu;

/** État après une action d'un utilisateur sans « Voir la finance » : tous les prix reprennent leur valeur d'avant */
export function restoreState(prev: State, next: State): State {
  if (prev === next) return next;
  const byId = <T extends { id: string }>(a: T[]) => new Map(a.map((x) => [x.id, x]));
  const pp = byId(prev.products);
  const pf = byId(prev.proformas);
  const pc = byId(prev.containers);
  const products = next.products === prev.products ? next.products : next.products.map((p) => (pp.get(p.id) === p ? p : restoreProduct(pp.get(p.id), p)));
  const proformas = next.proformas === prev.proformas ? next.proformas : next.proformas.map((p) => (pf.get(p.id) === p ? p : restoreProforma(pf.get(p.id), p)));
  const containers = next.containers === prev.containers ? next.containers : next.containers.map((c) => (pc.get(c.id) === c ? c : restoreContainer(pc.get(c.id), c)));
  const settings = next.settings === prev.settings ? next.settings : (keep(prev.settings as unknown as Obj, next.settings as unknown as Obj, PRICE_KEYS.settings) as unknown as Settings);
  return { ...next, products, proformas, containers, settings, quotations: prev.quotations };
}
