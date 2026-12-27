// Tableau de bord du fournisseur : 5 chiffres (commandes non validées, produits à compléter, conteneurs à booker,
// conteneurs sur l'eau, consolidation à valider), chacun VALORISÉ (valeur des marchandises, dans la devise de chaque
// commande, jamais convertie) et sa liste détaillée. Les autres demandes (packs, documents, devis…) restent comptées à part.
import type { Container, ISODate, LoadingDate, Product, Proforma } from '../data/types';
import { containerCapacity, containerCbm, containerEta, pendingVersion, proformaTotals, signedVersion, type State } from '../data/store';
import { addCur, type CurSum } from '../lib/curr';
import { ctnGoods, goodsValue, pfGoods, productGoods, type Goods } from '../lib/goods';
import { addDays, TODAY } from '../lib/format';
import { ctnEtd, ctnShipped, docsDue, groupActions, missingFields, supplierActions, type ActionKind, type SupplierAction } from './supplierActions';

export type SupTile = 'orders' | 'products' | 'toBook' | 'atSea' | 'plan';
export const SUP_TILES: SupTile[] = ['orders', 'products', 'toBook', 'atSea', 'plan'];

/** Où en est une commande pas encore validée : proforma à déposer, signature JONAS, avenant JONAS à accepter, modification du fournisseur en attente */
export type OrderWait = 'toUpload' | 'toSign' | 'amendment' | 'changeAsked';

export interface SupOrderRow {
  id: string;
  pf: Proforma;
  title?: string;
  piNumber?: string;
  date: ISODate;
  etd: ISODate;
  wait: OrderWait;
  /** Qui doit agir : le fournisseur ou JONAS */
  who: 'you' | 'jonas';
  currency: string;
  value: number;
  to: string;
}

export interface SupProductRow {
  id: string;
  p: Product;
  /** Commandes pas encore expédiées qui attendent cette fiche */
  pfIds: string[];
  /** Champs obligatoires encore vides */
  fields: number;
  /** À compléter avant le (14 jours avant le départ de la première commande) */
  due?: ISODate;
  late: boolean;
  /** Valeur des lignes de ces commandes pour ce produit */
  value: CurSum;
  to: string;
}

export interface SupCtnRow {
  id: string;
  c: Container;
  name: string;
  pfIds: string[];
  status: Container['status'];
  loading?: LoadingDate;
  etd: ISODate;
  eta: ISODate;
  /** Documents encore attendus du fournisseur (Invoice, Packing List, BL) */
  docsMissing: string[];
  cbm: number;
  capacity: number;
  value: CurSum;
  /** Ce que le fournisseur a à faire sur ce conteneur */
  todo?: 'confirmDate' | 'plan' | 'docs';
  to: string;
}

export interface SupOther {
  kind: ActionKind;
  n: number;
  late: boolean;
  value: CurSum;
  to: string;
}

export interface SupDashboard {
  orders: SupOrderRow[];
  products: SupProductRow[];
  toBook: SupCtnRow[];
  atSea: SupCtnRow[];
  plan: SupCtnRow[];
  /** Valeur de chaque chiffre, par devise */
  values: Record<SupTile, CurSum>;
  /** Précision sous chaque chiffre : à vous / en retard / date à confirmer / documents manquants / départ sous 7 jours */
  notes: Record<SupTile, number>;
  /** Autres demandes, hors des 5 chiffres */
  others: SupOther[];
}

/** Demandes déjà comptées dans les 5 chiffres */
const IN_TILES: ActionKind[] = ['pfUpload', 'amendment', 'fields', 'loadingDate', 'plan'];

const sumInto = (m: CurSum, v: CurSum) => {
  for (const [c, x] of Object.entries(v)) addCur(m, c, x);
  return m;
};

/** Valeur des marchandises d'un conteneur, par devise (une commande absente ne bloque pas l'écran) */
export const ctnGoodsValue = (s: State, c: Container): CurSum => goodsValue(ctnGoods(s, c));

/** Valeur d'un produit dans des commandes : quantité × prix de ses lignes */
export const productOrderValue = (pfs: Proforma[], productId: string): CurSum => goodsValue(productGoods(pfs, productId));

/** Commande pas encore validée : où elle en est et qui doit agir (rien si elle est validée) */
export function orderWait(pf: Proforma): { wait: OrderWait; who: 'you' | 'jonas' } | null {
  if (pf.status === 'a_signer') return pendingVersion(pf) || signedVersion(pf) ? { wait: 'toSign', who: 'jonas' } : { wait: 'toUpload', who: 'you' };
  const pending = (pf.changeRequests ?? []).filter((r) => r.status === 'pending');
  if (pending.some((r) => r.side === 'jonas')) return { wait: 'amendment', who: 'you' };
  if (pending.length) return { wait: 'changeAsked', who: 'jonas' };
  return null;
}

/** Valeur d'un groupe de demandes : marchandises des conteneurs, des produits ou des commandes concernés, sans doublon */
function actionsValue(s: State, items: SupplierAction[], pfs: Proforma[]): CurSum {
  const goods: Goods[] = [];
  for (const a of items) {
    const c = a.containerId ? s.containers.find((x) => x.id === a.containerId) : undefined;
    if (c) goods.push(ctnGoods(s, c));
    else if (a.productIds.length) {
      const scope = a.pfIds.length ? pfs.filter((p) => a.pfIds.includes(p.id)) : pfs;
      for (const id of a.productIds) goods.push(productGoods(scope, id));
    } else for (const pf of pfs.filter((p) => a.pfIds.includes(p.id))) goods.push(pfGoods(pf));
  }
  return goodsValue(...goods);
}

export function supplierDashboard(s: State, supplierId: string, actions?: SupplierAction[], today: ISODate = TODAY): SupDashboard {
  const acts = actions ?? supplierActions(s, supplierId, today);
  const pfs = s.proformas.filter((p) => p.supplierId === supplierId && !p.order?.draft && !p.cancelled);
  const open = pfs.filter((p) => p.status !== 'arrive');
  const containers = s.containers.filter((c) => c.supplierId === supplierId);
  const pfOf = (c: Container) => [...new Set(c.allocations.map((a) => a.proformaId))];

  // 1. Commandes non validées
  const orders: SupOrderRow[] = [];
  for (const pf of open) {
    const w = orderWait(pf);
    if (!w) continue;
    const t = proformaTotals(s, pf);
    orders.push({
      id: pf.id,
      pf,
      title: pf.title,
      piNumber: pf.piNumber,
      date: pf.date,
      etd: pf.etd,
      ...w,
      currency: t.currency,
      value: t.amountCur,
      to: `/portail/proformas?pf=${pf.id}`,
    });
  }
  orders.sort((a, b) => (a.who === b.who ? 0 : a.who === 'you' ? -1 : 1) || a.etd.localeCompare(b.etd));

  // 2. Produits à compléter : ceux des demandes « fiches à compléter » (commandes pas encore expédiées)
  const byProduct = new Map<string, SupProductRow>();
  for (const a of acts.filter((x) => x.kind === 'fields')) {
    for (const id of a.productIds) {
      const p = s.products.find((x) => x.id === id);
      if (!p) continue;
      const row = byProduct.get(id) ?? { id, p, pfIds: [], fields: missingFields(s, p), value: {}, late: false, to: `/portail/produits/${id}` };
      for (const pfId of a.pfIds)
        if (!row.pfIds.includes(pfId)) {
          row.pfIds.push(pfId);
          sumInto(
            row.value,
            productOrderValue(
              open.filter((x) => x.id === pfId),
              id,
            ),
          );
        }
      if (a.due && (!row.due || a.due < row.due)) row.due = a.due;
      byProduct.set(id, row);
    }
  }
  const products = [...byProduct.values()].map((r) => ({ ...r, late: !!r.due && r.due < today }));
  products.sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.p.ref.localeCompare(b.p.ref));

  // Conteneurs
  const ctnRow = (c: Container, todo?: SupCtnRow['todo'], page = 'chargement'): SupCtnRow => ({
    id: c.id,
    c,
    name: c.number || c.id,
    pfIds: pfOf(c),
    status: c.status,
    loading: c.loading,
    etd: ctnEtd(c),
    eta: containerEta(c),
    docsMissing: docsDue(c, today)?.docs ?? [],
    cbm: containerCbm(s, c),
    capacity: containerCapacity(c),
    value: ctnGoodsValue(s, c),
    todo,
    to: `/portail/${page}?c=${c.id}`,
  });
  const planAsked = (c: Container) => !!c.planRequested && !c.planValidated && ['a_booker', 'booking_demande', 'booke'].includes(c.status);

  // 3. Conteneurs à booker : pas encore bookés (à booker, booking demandé)
  const toBook = containers
    .filter((c) => c.status === 'a_booker' || c.status === 'booking_demande')
    .map((c) => ctnRow(c, c.status === 'a_booker' && c.loading?.status === 'proposed' ? 'confirmDate' : planAsked(c) ? 'plan' : undefined))
    .sort((a, b) => a.etd.localeCompare(b.etd));

  // 4. Conteneurs sur l'eau : partis (date de départ passée), pas encore arrivés
  const atSea = containers
    .filter((c) => c.status === 'en_transit' && ctnShipped(c, today))
    .map((c) => {
      const r = ctnRow(c, undefined, 'conteneurs');
      return { ...r, todo: r.docsMissing.length ? ('docs' as const) : undefined };
    })
    .sort((a, b) => a.eta.localeCompare(b.eta));

  // 5. Consolidation à valider : plan de chargement demandé par JONAS, pas encore validé
  const plan = containers
    .filter(planAsked)
    .map((c) => ctnRow(c, 'plan'))
    .sort((a, b) => a.etd.localeCompare(b.etd));

  const ctnSum = (rows: SupCtnRow[]) => rows.reduce((m, r) => sumInto(m, r.value), {} as CurSum);
  const values: Record<SupTile, CurSum> = {
    orders: orders.reduce((m, r) => addCur(m, r.currency, r.value), {} as CurSum),
    products: products.reduce((m, r) => sumInto(m, r.value), {} as CurSum),
    toBook: ctnSum(toBook),
    atSea: ctnSum(atSea),
    plan: ctnSum(plan),
  };
  const in7 = addDays(today, 7);
  const notes: Record<SupTile, number> = {
    orders: orders.filter((r) => r.who === 'you').length,
    products: products.filter((r) => r.late).length,
    toBook: toBook.filter((r) => r.todo === 'confirmDate').length,
    atSea: atSea.filter((r) => r.docsMissing.length).length,
    plan: plan.filter((r) => r.etd <= in7).length,
  };

  const others = groupActions(acts.filter((a) => !IN_TILES.includes(a.kind))).map((g) => ({
    kind: g.kind,
    n: g.n,
    late: g.urgency === 'late',
    value: actionsValue(s, g.items, open),
    to: g.to,
  }));

  return { orders, products, toBook, atSea, plan, values, notes, others };
}
