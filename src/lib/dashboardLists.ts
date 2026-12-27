// Tableau de bord : listes détaillées (une fonction par liste) pour les conteneurs en mer / arrivées, les commandes en cours et les paiements.
// Rien n'est inventé : une information absente reste vide et est signalée.
import {
  balanceSchedule,
  bookingStage,
  containerCapacity,
  containerCbm,
  containerEta,
  depositDue,
  hasDeposit,
  PROFORMA_STATUS_LABEL,
  proformaTotals,
  type State,
} from '../data/store';
import type { Container, CustomsStatus, Forwarder, ISODate, Proforma, ProformaStatus } from '../data/types';
import { ctnEtd, ctnShipped, pfLate, pfStage, type PfStage } from '../portal/supplierActions';
import { addDays, cmpDate, diffDays, TODAY } from './format';
import type { CurSum } from './curr';
import { ctnGoods, goodsValue, type Goods } from './goods';

const supName = (s: State, id: string) => s.suppliers.find((x) => x.id === id)?.shortName ?? id;
const ordersOf = (s: State, c: Container) =>
  [...new Set(c.allocations.map((a) => a.proformaId))]
    .map((id) => s.proformas.find((p) => p.id === id))
    .filter((p): p is Proforma => !!p)
    .map((pf) => ({ id: pf.id, title: pf.title }));

// ---------------------------------------------------------------------------
// Conteneurs en mer et arrivées sous 7 jours

export type EtaKind = 'reelle' | 'revisee' | 'prevue';
export const ETA_KIND_LABEL: Record<EtaKind, string> = { reelle: 'réelle', revisee: 'révisée', prevue: 'prévue' };
/** Documents attendus d'un conteneur parti */
export const SEA_DOCS = [
  { file: 'BL.pdf', label: 'BL' },
  { file: 'Invoice.pdf', label: 'Invoice' },
  { file: 'Packing List.xlsx', label: 'Packing list' },
] as const;
export type SeaAlertKey = 'eta_passed' | 'docs' | 'delivery' | 'orders';
export interface SeaRow {
  id: string;
  c: Container;
  name?: string;
  number?: string;
  type: Container['type'];
  supplierId: string;
  supplier: string;
  orders: { id: string; title?: string }[];
  forwarder?: Forwarder;
  carrier?: string;
  vessel?: string;
  blNumber?: string;
  portFrom: string;
  portTo: string;
  /** Départ : réel (saisi ou lu sur le BL) ou prévu */
  etd: ISODate;
  etdReal: boolean;
  eta: ISODate;
  etaKind: EtaKind;
  /** Jours avant l'arrivée (négatif : arrivée dépassée) */
  inDays: number;
  customs?: CustomsStatus;
  deliveryDate?: ISODate;
  warehouse: string;
  docs: { label: string; ok: boolean }[];
  cbm: number;
  capacity: number;
  /** Marchandise du conteneur et sa valeur, par devise */
  goods: Goods;
  value: CurSum;
  alerts: { k: SeaAlertKey; text: string }[];
}

/** Conteneurs partis, pas encore arrivés (« en mer »), ou seulement ceux qui arrivent d'aujourd'hui à J+7 ; triés par arrivée */
export function seaRows(s: State, today: ISODate = TODAY, scope: 'mer' | 'arrivees' = 'mer'): SeaRow[] {
  const week = addDays(today, 7);
  return s.containers
    .filter((c) => c.status !== 'arrive' && ctnShipped(c, today))
    .filter((c) => scope === 'mer' || (containerEta(c) >= today && containerEta(c) <= week))
    .sort((a, b) => containerEta(a).localeCompare(containerEta(b)) || a.id.localeCompare(b.id, 'fr', { numeric: true }))
    .map((c) => {
      const eta = containerEta(c);
      const inDays = diffDays(eta, today) ?? 0;
      const has = (f: string) => c.documents.includes(f) || !!c.docFiles?.[f] || (f === 'BL.pdf' && !!c.bl);
      const docs = SEA_DOCS.map((d) => ({ label: d.label, ok: has(d.file) }));
      const missing = docs.filter((d) => !d.ok).map((d) => d.label);
      const orders = ordersOf(s, c);
      const alerts = (
        [
          ['eta_passed', inDays < 0 ? `Arrivée dépassée de ${-inDays} j : conteneur pas encore marqué arrivé` : ''],
          ['docs', missing.length ? `Documents manquants : ${missing.join(', ')}` : ''],
          ['delivery', inDays <= 7 && !c.deliveryDate ? "Pas de rendez-vous de livraison à l'entrepôt" : ''],
          ['orders', !orders.length ? 'Aucune commande liée (contenu à renseigner)' : ''],
        ] as [SeaAlertKey, string][]
      )
        .filter(([, t]) => t)
        .map(([k, text]) => ({ k, text }));
      return {
        id: c.id,
        c,
        name: c.label,
        number: c.number,
        type: c.type,
        supplierId: c.supplierId,
        supplier: supName(s, c.supplierId),
        orders,
        forwarder: c.forwarder,
        carrier: c.carrier,
        vessel: c.bl?.vessel ?? c.booking?.vessel,
        blNumber: c.bl?.number,
        portFrom: c.portFrom,
        portTo: c.portTo,
        etd: ctnEtd(c),
        etdReal: !!(c.etdReal ?? c.bl?.shippedOnBoard),
        eta,
        etaKind: c.etaReal ? 'reelle' : c.etaRevised ? 'revisee' : 'prevue',
        inDays,
        customs: c.customs,
        deliveryDate: c.deliveryDate,
        warehouse: c.warehouse,
        docs,
        cbm: containerCbm(s, c),
        capacity: containerCapacity(c),
        goods: ctnGoods(s, c),
        value: goodsValue(ctnGoods(s, c)),
        alerts,
      };
    });
}

// ---------------------------------------------------------------------------
// Commandes en cours

export const ORDER_STAGE_LABEL: Record<PfStage, string> = {
  toUpload: 'PI à déposer',
  toSign: 'PI à signer',
  development: 'En développement',
  production: 'En production',
  late: 'Départ dépassé',
  booked: 'Booké',
  partial: 'Partiellement parti',
  atSea: 'En mer',
  arrived: 'Arrivé',
};
export const BOOKING_STAGE_LABEL = {
  fournisseur: 'Demandé · attente fournisseur',
  transitaire: 'Demandé · attente transitaire',
  validation: 'Proposition à valider',
  booke: 'Booké',
} as const;
export type DepositState = 'aucun' | 'paye' | 'a_payer' | 'en_retard';
export interface OrderRow {
  id: string;
  pf: Proforma;
  title?: string;
  /** N° de proforma du fournisseur */
  piNumber?: string;
  supplierId: string;
  supplier: string;
  status: ProformaStatus;
  statusLabel: string;
  stage: PfStage;
  date: ISODate;
  etd: ISODate;
  /** Jours avant le départ prévu (négatif : dépassé) */
  etdInDays: number;
  late: boolean;
  eta: ISODate;
  booking?: keyof typeof BOOKING_STAGE_LABEL;
  containers: { total: number; shipped: number };
  amountCur: number;
  currency: string;
  deposit: DepositState;
  depositDue?: ISODate;
  balancePaid: boolean;
}

/** Commandes en cours (signées ou non, pas annulées, pas brouillon, pas arrivées), triées par départ prévu */
export function orderRows(s: State, today: ISODate = TODAY): OrderRow[] {
  return s.proformas
    .filter((pf) => !pf.cancelled && !pf.order?.draft && pf.status !== 'arrive')
    .sort((a, b) => cmpDate(a.etd, b.etd) || a.id.localeCompare(b.id, 'fr', { numeric: true }))
    .map((pf) => {
      const st = pfStage(s, pf, today);
      const t = proformaTotals(s, pf);
      const due = hasDeposit(pf) && pf.status !== 'a_signer' ? depositDue(pf) : undefined;
      const deposit: DepositState = !hasDeposit(pf) ? 'aucun' : pf.depositPaid ? 'paye' : due && due < today ? 'en_retard' : 'a_payer';
      return {
        id: pf.id,
        pf,
        title: pf.title,
        piNumber: pf.piNumber,
        supplierId: pf.supplierId,
        supplier: supName(s, pf.supplierId),
        status: pf.status,
        statusLabel: PROFORMA_STATUS_LABEL[pf.status],
        stage: st.stage,
        date: pf.date,
        etd: pf.etd,
        etdInDays: diffDays(pf.etd, today) ?? 0,
        late: pfLate(s, pf, today),
        eta: pf.eta,
        booking: bookingStage(pf),
        containers: { total: st.total, shipped: st.shipped },
        amountCur: t.amountCur,
        currency: t.currency,
        deposit,
        depositDue: deposit === 'a_payer' || deposit === 'en_retard' ? due : undefined,
        balancePaid: pf.balancePaid,
      };
    });
}

// ---------------------------------------------------------------------------
// Paiements à faire (acomptes des PI signées, soldes par conteneur : date du BL + délai, comme le portail)

export interface PayRow {
  id: string;
  pf: Proforma;
  title?: string;
  supplierId: string;
  supplier: string;
  kind: 'Acompte' | 'Solde';
  containerId?: string;
  /** N° du conteneur (ou sa référence) pour un solde */
  ctn?: string;
  cur: string;
  v: number;
  due: ISODate;
  overdue: boolean;
  /** Jours avant l'échéance (négatif : en retard) */
  inDays: number;
  /** Solde : échéance calculée sur la date réelle du BL (sinon sur le départ prévu) */
  realBl?: boolean;
}

/** Tous les paiements pas encore faits qui ont une échéance, triés par échéance */
export function paymentRows(s: State, today: ISODate = TODAY): PayRow[] {
  const rows: PayRow[] = [];
  for (const pf of s.proformas) {
    if (pf.cancelled || pf.order?.draft || pf.status === 'a_signer') continue;
    const t = proformaTotals(s, pf);
    const base = { pf, title: pf.title, supplierId: pf.supplierId, supplier: supName(s, pf.supplierId) };
    if (hasDeposit(pf) && !pf.depositPaid) {
      const due = depositDue(pf);
      rows.push({ ...base, id: `pay-${pf.id}-Acompte--${due}`, kind: 'Acompte', cur: t.currency, v: t.depositCur, due, overdue: due < today, inDays: diffDays(due, today) ?? 0 });
    }
    for (const b of balanceSchedule(s, pf, today))
      if (!b.paid && b.due)
        rows.push({
          ...base,
          id: `pay-${pf.id}-Solde-${b.number ?? b.containerId ?? ''}-${b.due}`,
          kind: 'Solde',
          containerId: b.containerId,
          ctn: b.number ?? b.containerId,
          cur: b.currency,
          v: b.amountCur,
          due: b.due,
          overdue: b.overdue,
          inDays: diffDays(b.due, today) ?? 0,
          realBl: b.real,
        });
  }
  return rows.sort((a, b) => cmpDate(a.due, b.due) || a.id.localeCompare(b.id));
}
