// Données du cockpit (page Performance) : logistique, achats, fournisseurs, développement.
import {
  byId,
  capacityOf,
  containerCapacity,
  containerCbm,
  containerEta,
  containerEtd,
  depositToPay,
  isCommitted,
  toSign,
  packDone,
  packLate,
  packTrack,
  proformaTotals,
  supplierTerms,
  UNASSIGNED,
  type State,
} from '../data/store';
import type { Container, ISODate, Product } from '../data/types';
import { unreadCount } from './chat';
import { addDays, diffDays, weekLabel, weekStart } from './format';
import { seaRoute, voyageProgress } from './geo';
import type { GlobePort, GlobeShip } from '../components/cockpit/Globe';

const open = (s: State) => s.containers.filter((c) => c.status !== 'arrive');
const late = (c: Container) => !!c.etaRevised && c.etaRevised > c.etaPlanned;
const portOf = (s: State, c: Container) => c.portFrom || s.suppliers.find((x) => x.id === c.supplierId)?.port || '';

export function logistics(s: State, today: ISODate) {
  const all = open(s);
  const atSea = all.filter((c) => c.status === 'en_transit');
  const ships: GlobeShip[] = atSea.map((c) => {
    const sup = byId(s.suppliers, c.supplierId);
    return {
      id: c.id,
      label: `${c.number ?? c.id} · ${sup.shortName} · ${portOf(s, c)} → ${c.portTo || 'Le Havre'} · ETA ${weekLabel(containerEta(c))}`,
      route: seaRoute(portOf(s, c), c.portTo),
      t: voyageProgress(c, today),
      late: late(c),
    };
  });
  const portCount = new Map<string, number>();
  for (const c of all) portCount.set(portOf(s, c), (portCount.get(portOf(s, c)) ?? 0) + 1);
  const ports: GlobePort[] = [...portCount.entries()].filter(([n]) => n).map(([name, n]) => ({ name, n }));
  const delayed = all.filter(late);
  const departures = all.filter((c) => c.status !== 'en_transit').sort((a, b) => containerEtd(a).localeCompare(containerEtd(b)));
  const soon = departures.filter((c) => diffDays(containerEtd(c), today) <= 21);
  const next = departures.find((c) => containerEtd(c) >= today) ?? departures[0];
  const fill = (l: Container[]) => {
    const cap = l.reduce((t, c) => t + containerCapacity(c), 0);
    return cap ? l.reduce((t, c) => t + containerCbm(s, c), 0) / cap : 0;
  };
  const seaCbm = atSea.reduce((t, c) => t + containerCbm(s, c), 0);
  return {
    all,
    atSea,
    ships,
    ports,
    delayed,
    departures,
    soon,
    next,
    seaCbm,
    onTime: all.length ? (all.length - delayed.length) / all.length : 1,
    fillAll: fill(all),
    fillBy: [
      { label: 'À booker', v: fill(all.filter((c) => c.status === 'a_booker' || c.status === 'booking_demande')) },
      { label: 'Bookés', v: fill(all.filter((c) => c.status === 'booke')) },
      { label: 'En mer', v: fill(atSea) },
    ],
  };
}

/** Achats : montants en équivalent euros (taux des paramètres) pour comparer des devises différentes */
export function purchases(s: State, today: ISODate) {
  const pfs = s.proformas;
  // Semaines de départ : 6 passées, la semaine en cours, 9 à venir
  const keys = Array.from({ length: 16 }, (_, i) => weekStart(addDays(today, (i - 6) * 7)));
  const byWeek = new Map(keys.map((k) => [k, 0]));
  const bySupplier = new Map<string, { eur: number; cur: number }>();
  for (const pf of pfs) {
    const t = proformaTotals(s, pf);
    const k = weekStart(pf.etd);
    if (byWeek.has(k)) byWeek.set(k, byWeek.get(k)! + t.amount);
    if (pf.status !== 'arrive' && isCommitted(pf)) {
      const x = bySupplier.get(pf.supplierId) ?? { eur: 0, cur: 0 };
      bySupplier.set(pf.supplierId, { eur: x.eur + t.amount, cur: x.cur + t.amountCur });
    }
  }
  const nowKey = weekStart(today);
  return {
    weeks: keys.map((k) => ({ key: k, label: weekLabel(k), v: byWeek.get(k)!, future: k > nowKey, current: k === nowKey })),
    suppliers: [...bySupplier.entries()]
      .map(([id, x]) => ({ id, name: byId(s.suppliers, id).shortName, eur: x.eur, cur: x.cur, currency: supplierTerms(s, id).currency }))
      .sort((a, b) => b.eur - a.eur),
    engagedEur: [...bySupplier.values()].reduce((t, x) => t + x.eur, 0),
    toSign: pfs.filter(toSign),
    deposits: pfs.filter(depositToPay),
  };
}

/** Semaines à venir (lundis) */
export const nextWeeks = (today: ISODate, n: number) => Array.from({ length: n }, (_, i) => weekStart(addDays(today, i * 7)));

export function suppliersView(s: State, today: ISODate) {
  const active = s.suppliers.filter(
    (x) => x.active !== false && (s.proformas.some((p) => p.supplierId === x.id && p.status !== 'arrive') || s.containers.some((c) => c.supplierId === x.id && c.status !== 'arrive')),
  );
  const weeks = nextWeeks(today, 12);
  const grid = active.map((sup) => ({
    sup,
    cells: weeks.map((w) => {
      const l = s.containers.filter((c) => c.supplierId === sup.id && c.status !== 'arrive' && c.status !== 'en_transit' && weekStart(containerEtd(c)) === w);
      return { w, cbm: l.reduce((t, c) => t + containerCbm(s, c), 0), n: l.length };
    }),
  }));
  const cards = active.map((sup) => {
    const prods = s.products.filter((p) => p.supplierId === sup.id);
    const pfs = s.proformas.filter((p) => p.supplierId === sup.id && p.status !== 'arrive');
    const engaged = pfs.reduce((t, p) => t + proformaTotals(s, p).amountCur, 0);
    const ok = prods.filter(packDone).length;
    return { sup, pfs: pfs.length, engaged, currency: supplierTerms(s, sup.id).currency, packs: prods.length, packsOk: ok, unread: prods.reduce((t, p) => t + unreadCount(p, 'jonas'), 0) };
  });
  const messages = s.products
    .flatMap((p) => (p.chat ?? []).filter((m) => m.side === 'fournisseur').map((m) => ({ p, m })))
    .sort((a, b) => b.m.at.localeCompare(a.m.at))
    .slice(0, 5);
  return { active, weeks, grid, cards: cards.sort((a, b) => b.pfs - a.pfs || b.packs - a.packs), messages, unread: cards.reduce((t, c) => t + c.unread, 0) };
}

export function development(s: State, today: ISODate) {
  const weeks = nextWeeks(addDays(today, -7), 10);
  const todo = s.products.filter((p) => !packDone(p));
  const designers = [...new Set(todo.map((p) => p.pack.designer))].sort((a, b) => (a === UNASSIGNED ? 1 : b === UNASSIGNED ? -1 : a.localeCompare(b, 'fr')));
  const grid = designers.map((d) => ({
    d,
    cap: capacityOf(s, d),
    cells: weeks.map((w) => {
      const l = todo.filter((p: Product) => p.pack.designer === d && weekStart(p.pack.artworkDeadline) === w);
      return { w, n: l.length };
    }),
  }));
  const tracks = s.products.map(packTrack);
  return {
    weeks,
    grid,
    done: s.products.filter(packDone).length,
    total: s.products.length,
    late: s.products.filter(packLate),
    funnel: [
      { k: 'diecut', label: 'Die cut manquant', n: tracks.filter((t) => t.dieCutMissing).length },
      { k: 'a_faire', label: 'Pack à faire', n: tracks.filter((t) => t.status === 'a_faire').length },
      { k: 'attente', label: 'En attente de validation', n: tracks.filter((t) => t.status === 'attente').length },
      { k: 'a_refaire', label: 'Pack à refaire', n: tracks.filter((t) => t.status === 'a_refaire').length },
      { k: 'valide', label: 'Pack validé', n: tracks.filter((t) => t.status === 'valide').length },
    ],
  };
}

/** Mois (AAAA-MM) d'une date ISO ; date vide : clé vide (jamais d'exception) */
const monthKey = (d: ISODate | null | undefined) => (typeof d === 'string' ? d.slice(0, 7) : '');
const addMonths = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
export const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const monthLabel = (key: string) => `${MONTHS_FR[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

export interface MonthLoading {
  key: string;
  label: string;
  /** Montant total attendu (devise choisie) */
  total: number;
  /** Déjà parti (en transit, arrivé) */
  shipped: number;
  /** Commandes confirmées, pas encore chargées */
  confirmed: number;
  /** Proformas pas encore signées */
  toSign: number;
  cbm: number;
  proformas: { id: string; title?: string; supplier: string; amount: number; status: string; etd: ISODate }[];
  current: boolean;
  past: boolean;
}

/**
 * Montant de chargement attendu par mois (mois de l'ETD de la proforma), dans la devise choisie :
 * 3 mois passés, le mois en cours et 8 mois à venir (plus loin si des chargements y sont prévus).
 * Équivalent calculé au taux des paramètres (1 unité de devise = x €).
 */
export function loadingsByMonth(s: State, today: ISODate, currency: 'USD' | 'EUR' | 'CNY'): { months: MonthLoading[]; currency: string } {
  const fxTo = s.settings.fx[currency] ?? 1;
  const now = monthKey(today);
  const last = s.proformas.reduce((m, p) => (monthKey(p.etd) > m ? monthKey(p.etd) : m), addMonths(now, 8));
  const keys: string[] = [];
  for (let k = addMonths(now, -3); k <= last && keys.length < 24; k = addMonths(k, 1)) keys.push(k);
  const months = new Map<string, MonthLoading>(
    keys.map((k) => [k, { key: k, label: monthLabel(k), total: 0, shipped: 0, confirmed: 0, toSign: 0, cbm: 0, proformas: [], current: k === now, past: k < now }]),
  );
  for (const pf of s.proformas) {
    const m = months.get(monthKey(pf.etd));
    if (!m) continue;
    const t = proformaTotals(s, pf);
    const amount = t.amount / fxTo;
    m.total += amount;
    m.cbm += t.cbm;
    if (pf.status === 'en_transit' || pf.status === 'arrive') m.shipped += amount;
    else if (pf.status === 'a_signer') m.toSign += amount;
    else m.confirmed += amount;
    m.proformas.push({ id: pf.id, title: pf.title, supplier: byId(s.suppliers, pf.supplierId).shortName, amount, status: pf.status, etd: pf.etd });
  }
  for (const m of months.values()) m.proformas.sort((a, b) => b.amount - a.amount);
  return { months: [...months.values()], currency };
}
