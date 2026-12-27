// Tableau de bord JONAS : UNE fonction calcule tous les chiffres et toutes les listes qui les composent.
// Mêmes règles que le portail fournisseur (retards, documents, échéances par conteneur) : un chiffre cliqué ouvre exactement sa liste.
import type { Container, Forwarder, ISODate, Proforma } from '../data/types';
import {
  bookingStage,
  containerCapacity,
  containerCbm,
  containerEta,
  packLate,
  pendingQuotes,
  pendingVersion,
  proformaTotals,
  shortNoticePending,
  signChecks,
  type State,
} from '../data/store';
import { ctnEtd, ctnShipped, docsDue, pfLate, pfStage } from '../portal/supplierActions';
import { orderRows, paymentRows, seaRows, BOOKING_STAGE_LABEL, ORDER_STAGE_LABEL } from './dashboardLists';
import type { CurSum } from './curr';
import { ctnGoods, goodsValue, pfGoods, productGoods, type Goods } from './goods';
import { addDays, diffDays, fdate, isPricesMasked, TODAY } from './format';

/** Une ligne de liste : quoi, pour quelle commande / quel conteneur, pour quand, qui agit, où cliquer */
export interface DashItem {
  id: string;
  label: string;
  detail: string;
  /** Date limite ou date concernée */
  date?: ISODate;
  /** Jours de retard (positif) */
  late?: number;
  supplierId?: string;
  /** Qui doit agir (rôle) */
  who: string;
  /** Type de ligne (ex. « PI à signer », « Documents manquants ») : colonne et filtre de la liste */
  kind?: string;
  /** Nom court du fournisseur */
  supplier?: string;
  to: string;
  action: string;
  /** Marchandise concernée (lignes de commande) et sa valeur, par devise : colonne « Valeur » (finance) */
  goods?: Goods;
  value?: CurSum;
}

/** Un chiffre du tableau de bord et la liste exacte qui le compose */
export interface DashGroup {
  key: string;
  title: string;
  tone: 'red' | 'orange' | 'blue' | 'grey' | 'green';
  items: DashItem[];
  /** Montants par devise (finance) */
  amounts?: Record<string, number>;
  /** Précision sous le chiffre (ex. « dont 5 pas bookés ») */
  note?: string;
}

/** Booking d'un départ : booké (confirmé), demandé (pas encore confirmé), pas booké */
export type DepartBooking = 'booke' | 'demande' | 'a_booker';
/** Date de chargement : validée (fournisseur et JONAS), confirmée par le booking, proposée (en attente du fournisseur ou du transitaire), donnée par le fournisseur (à valider par JONAS) */
export type LoadingState = 'validee' | 'booking' | 'proposee' | 'a_valider';
export const LOADING_LABEL: Record<LoadingState, string> = { validee: 'validée', booking: 'confirmée au booking', proposee: 'proposée, à confirmer', a_valider: 'du fournisseur, à valider' };

/** Une ligne de la liste des départs : tout ce qu'il faut voir d'un conteneur qui part dans les 7 jours */
export interface DepartureRow {
  id: string;
  c: Container;
  name?: string;
  number?: string;
  type: Container['type'];
  supplierId: string;
  supplier: string;
  orders: { id: string; title?: string }[];
  booking: DepartBooking;
  bookingNo?: string;
  /** Booking confirmé le */
  bookedAt?: ISODate;
  /** Booking demandé le, et relances au transitaire */
  requestedAt?: ISODate;
  reminders: number;
  forwarder?: Forwarder;
  loading?: { date: ISODate; state: LoadingState };
  /** Marchandise prête le (indiquée par le fournisseur à la demande de booking) */
  readyDate?: ISODate;
  etd: ISODate;
  etdReal: boolean;
  /** Jours avant le départ (0 : aujourd'hui) */
  inDays: number;
  carrier?: string;
  vessel?: string;
  cutoff?: ISODate;
  portFrom: string;
  portTo: string;
  eta: ISODate;
  cbm: number;
  capacity: number;
  /** Marchandise du conteneur et sa valeur, par devise */
  goods: Goods;
  value: CurSum;
  /** Ce qui manque ou ne va pas, du plus urgent au moins urgent */
  alerts: DepartAlert[];
}
export type DepartAlertKey = 'booking' | 'forwarder' | 'loading' | 'loading_after_etd' | 'loading_after_cutoff' | 'orders';
export interface DepartAlert {
  k: DepartAlertKey;
  text: string;
}

const minDate = (ds: (ISODate | undefined)[]) => ds.filter((d): d is ISODate => !!d).sort()[0];

/** Conteneur booké (confirmé) ou parti */
const ctnBooked = (c: Container) => ['booke', 'en_transit', 'arrive'].includes(c.status);

/** Date de chargement d'un conteneur : la sienne, sinon (conteneur booké) celle du booking de ses commandes, sinon celle proposée ; jamais inventée */
export function containerLoading(c: Container, pfs: Proforma[]): DepartureRow['loading'] {
  if (c.loading?.date) return { date: c.loading.date, state: c.loading.status === 'validated' ? 'validee' : c.loading.status === 'supplier' ? 'a_valider' : 'proposee' };
  const booked = ctnBooked(c) ? minDate(pfs.map((pf) => (pf.booking?.answeredAt ? pf.booking.loadingDate : undefined))) : undefined;
  if (booked) return { date: booked, state: 'booking' };
  const proposed = minDate(pfs.map((pf) => (pf.booking && !pf.booking.answeredAt ? pf.booking.proposal?.loadingDate : undefined)));
  return proposed ? { date: proposed, state: 'proposee' } : undefined;
}

/** Les départs sous 7 jours (conteneurs pas encore partis, ETD d'aujourd'hui à J+7), triés par date de départ */
export function departureRows(s: State, today: ISODate = TODAY): DepartureRow[] {
  const week = addDays(today, 7);
  return s.containers
    .filter((c) => !ctnShipped(c, today) && c.status !== 'arrive' && ctnEtd(c) >= today && ctnEtd(c) <= week)
    .sort((a, b) => ctnEtd(a).localeCompare(ctnEtd(b)) || a.id.localeCompare(b.id, 'fr', { numeric: true }))
    .map((c) => {
      const pfs = [...new Set(c.allocations.map((a) => a.proformaId))].map((id) => s.proformas.find((p) => p.id === id)).filter((p): p is Proforma => !!p);
      const booking: DepartBooking = ctnBooked(c) ? 'booke' : c.status === 'booking_demande' ? 'demande' : 'a_booker';
      // Booking confirmé d'une de ses commandes : complète le n°, la compagnie, le navire et le cut-off d'un conteneur booké seulement
      const bk = booking === 'booke' ? pfs.map((pf) => pf.booking).find((b) => b?.answeredAt) : undefined;
      const loading = containerLoading(c, pfs);
      const etd = ctnEtd(c);
      const inDays = diffDays(etd, today);
      const cutoff = c.booking?.cutoff ?? bk?.cutoff;
      const forwarder = c.forwarder ?? pfs.map((pf) => pf.booking?.forwarder).find(Boolean);
      const when = inDays === 0 ? "aujourd'hui" : inDays === 1 ? 'demain' : `dans ${inDays} j`;
      const alerts = (
        [
          ['booking', booking === 'a_booker' ? `Pas booké : départ ${when}` : ''],
          ['booking', booking === 'demande' ? `Booking demandé, pas encore confirmé${c.booking?.reminders?.length ? ` (${c.booking.reminders.length} relance(s))` : ''}` : ''],
          ['forwarder', !forwarder ? 'Transitaire à choisir' : ''],
          [
            'loading',
            !loading
              ? 'Date de chargement non renseignée'
              : loading.state === 'a_valider'
                ? 'Date de chargement du fournisseur à valider'
                : loading.state === 'proposee'
                  ? 'Date de chargement à confirmer'
                  : '',
          ],
          ['loading_after_etd', loading && loading.date > etd ? 'Chargement prévu après le départ' : ''],
          ['loading_after_cutoff', loading && cutoff && loading.date > cutoff ? 'Chargement prévu après le cut-off' : ''],
          ['orders', !pfs.length ? 'Aucune commande liée (contenu à renseigner)' : ''],
        ] as [DepartAlertKey, string][]
      )
        .filter(([, text]) => text)
        .map(([k, text]) => ({ k, text }));
      return {
        id: c.id,
        c,
        name: c.label,
        number: c.number,
        type: c.type,
        supplierId: c.supplierId,
        supplier: s.suppliers.find((x) => x.id === c.supplierId)?.shortName ?? c.supplierId,
        orders: pfs.map((pf) => ({ id: pf.id, title: pf.title })),
        booking,
        bookingNo: c.bookingNo ?? bk?.bookingNo,
        bookedAt: (c.booking?.confirmedAt ?? c.fwdConfirmedAt ?? bk?.answeredAt)?.slice(0, 10),
        requestedAt: (c.booking?.requestedAt ?? pfs.map((pf) => pf.booking?.requestedAt).find(Boolean))?.slice(0, 10),
        reminders: c.booking?.reminders?.length ?? 0,
        forwarder,
        loading,
        readyDate: minDate(pfs.map((pf) => pf.booking?.readyDate)),
        etd,
        etdReal: !!c.etdReal,
        inDays,
        carrier: c.carrier ?? bk?.carrier,
        vessel: c.booking?.vessel ?? c.bl?.vessel ?? bk?.vessel,
        cutoff,
        portFrom: c.portFrom,
        portTo: c.portTo,
        eta: containerEta(c),
        cbm: containerCbm(s, c),
        capacity: containerCapacity(c),
        goods: ctnGoods(s, c),
        value: goodsValue(ctnGoods(s, c)),
        alerts,
      };
    });
}

const daysLate = (d: ISODate, today: ISODate) => Math.max(0, diffDays(today, d));
/** Valeur de chaque ligne et du chiffre : la marchandise concernée, sans doublon (montant déjà calculé : gardé) */
function valued(g: DashGroup): DashGroup {
  for (const i of g.items) if (i.goods) i.value = goodsValue(i.goods);
  if (!g.amounts && g.items.some((i) => i.goods)) g.amounts = goodsValue(...g.items.map((i) => i.goods));
  return g;
}
const sumBy = (rows: { cur: string; v: number }[]) => rows.reduce<Record<string, number>>((o, r) => ((o[r.cur] = (o[r.cur] ?? 0) + r.v), o), {});

export function dashboard(s: State, today: ISODate = TODAY) {
  const week = addDays(today, 7);
  const sup = (id: string) => s.suppliers.find((x) => x.id === id)?.shortName ?? id;
  const live = s.proformas.filter((p) => !p.cancelled && !p.order?.draft);
  const open = live.filter((p) => p.status !== 'arrive');
  const ctns = s.containers;

  // ---- Chiffres clés
  const orderList = orderRows(s, today);
  const ordersLate = orderList.filter((r) => r.late).length;
  const inProgress: DashGroup = {
    key: 'encours',
    title: 'Commandes en cours',
    tone: 'blue',
    note: ordersLate ? `dont ${ordersLate} en retard de départ` : undefined,
    items: orderList.map((r) => ({
      id: r.id,
      label: r.id,
      detail: [r.title, r.piNumber, r.statusLabel, ORDER_STAGE_LABEL[r.stage], r.booking ? BOOKING_STAGE_LABEL[r.booking] : ''].filter(Boolean).join(' · '),
      date: r.etd,
      supplierId: r.supplierId,
      supplier: r.supplier,
      who: 'Achats',
      to: `/proformas/${r.id}`,
      action: 'Ouvrir la commande',
    })),
    amounts: sumBy(
      open.map((pf) => {
        const t = proformaTotals(s, pf);
        return { cur: t.currency, v: t.amountCur };
      }),
    ),
  };
  const seaList = seaRows(s, today, 'mer');
  const seaItem = (prefix: string, action: string) => (r: (typeof seaList)[number]) => ({
    id: `${prefix}${r.id}`,
    label: r.number ?? r.id,
    // Texte de recherche : tout ce qui est affiché dans la liste détaillée
    detail: [r.id, r.name, r.number, r.forwarder, r.carrier, r.vessel, r.blNumber, r.portFrom, r.portTo, r.warehouse, ...r.orders.flatMap((o) => [o.id, o.title])].filter(Boolean).join(' · '),
    date: r.eta,
    supplierId: r.supplierId,
    supplier: r.supplier,
    who: 'Logistique',
    to: `/conteneurs?c=${r.id}`,
    action,
    goods: r.goods,
  });
  const etaPassed = seaList.filter((r) => r.inDays < 0).length;
  const atSea: DashGroup = {
    key: 'mer',
    title: 'Conteneurs en mer',
    tone: 'blue',
    note: etaPassed ? `dont ${etaPassed} arrivée dépassée` : undefined,
    items: seaList.map(seaItem('', 'Voir le conteneur')),
  };

  // ---- À décider (Direction / Achats)
  const toSign = live.filter((pf) => pendingVersion(pf));
  const decide: DashGroup = {
    key: 'decider',
    title: 'À décider',
    tone: 'orange',
    items: [
      ...toSign.map((pf) => {
        const block = signChecks(s, pf).filter((c) => c.block);
        return {
          id: `sign-${pf.id}`,
          label: pf.id,
          detail: [pf.title, block.length ? `Écarts : ${block.map((c) => c.text).join(', ')}` : 'Contrôles OK'].filter(Boolean).join(' · '),
          date: pendingVersion(pf)!.uploadedAt.slice(0, 10),
          supplierId: pf.supplierId,
          supplier: sup(pf.supplierId),
          kind: 'PI à signer',
          who: 'Direction',
          to: `/proformas/${pf.id}`,
          action: block.length ? 'Voir les écarts' : 'Signer la PI',
          goods: pfGoods(pf),
        };
      }),
      ...live.flatMap((pf) =>
        (pf.changeRequests ?? [])
          .filter((r) => r.status === 'pending' && r.side !== 'jonas')
          .map((r) => ({
            id: `chg-${pf.id}-${r.id}`,
            label: pf.id,
            detail: `${s.products.find((p) => p.id === r.productId)?.ref ?? r.productId} · « ${r.reason} »`,
            date: r.at.slice(0, 10),
            supplierId: pf.supplierId,
            supplier: sup(pf.supplierId),
            kind: 'Modification demandée par le fournisseur',
            who: 'Achats',
            to: `/proformas/${pf.id}`,
            action: 'Accepter ou refuser',
            goods: pfGoods(pf, r.productId),
          })),
      ),
      ...live.filter(shortNoticePending).map((pf) => ({
        id: `bk21-${pf.id}`,
        label: pf.id,
        detail: `Marchandise prête le ${fdate(pf.booking!.shortNotice!.date)}, à moins de 21 jours : date à valider`,
        date: pf.booking!.shortNotice!.date,
        supplierId: pf.supplierId,
        supplier: sup(pf.supplierId),
        kind: 'Marchandise prête < 21 j',
        who: 'Direction',
        to: '/booking',
        action: 'Valider la date',
        goods: pfGoods(pf),
      })),
      ...ctns
        .filter((c) => c.loading?.status === 'supplier')
        .map((c) => ({
          id: `ld-${c.id}`,
          label: c.number ?? c.id,
          detail: `${c.id} · chargement le ${fdate(c.loading!.date)} proposé par le fournisseur, à moins de 21 jours`,
          date: c.loading!.date,
          supplierId: c.supplierId,
          supplier: sup(c.supplierId),
          kind: 'Date de chargement à valider',
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Valider la date',
          goods: ctnGoods(s, c),
        })),
      ...pendingQuotes(s).map((q) => ({
        id: `q-${q.id}`,
        label: q.id,
        detail: 'Offre de prix du fournisseur : accepter, négocier ou refuser',
        supplierId: q.supplierId,
        supplier: sup(q.supplierId),
        kind: 'Offre de prix',
        who: 'Achats',
        to: '/offres',
        action: 'Décider',
      })),
    ],
  };

  // ---- Retards
  const lateOrders = open.filter((pf) => pfLate(s, pf, today));
  const late: DashGroup = {
    key: 'retards',
    title: 'Retards',
    tone: 'red',
    items: [
      ...lateOrders.map((pf) => ({
        id: `dep-${pf.id}`,
        label: pf.id,
        detail: [pf.title, `départ prévu le ${fdate(pf.etd)}, aucun conteneur parti`].filter(Boolean).join(' · '),
        date: pf.etd,
        late: daysLate(pf.etd, today),
        supplierId: pf.supplierId,
        supplier: sup(pf.supplierId),
        kind: 'Départ dépassé',
        who: 'Logistique',
        to: `/proformas/${pf.id}`,
        action: 'Donner une date',
        goods: pfGoods(pf),
      })),
      ...live
        .filter((pf) => bookingStage(pf) === 'fournisseur' && daysLate(pf.booking!.requestedAt.slice(0, 10), today) >= 5)
        .map((pf) => ({
          id: `bk-${pf.id}`,
          label: pf.id,
          detail: [pf.title, `demandé le ${fdate(pf.booking!.requestedAt.slice(0, 10))} · ${pf.booking!.reminders.length} relance(s)`].filter(Boolean).join(' · '),
          date: pf.booking!.requestedAt.slice(0, 10),
          late: daysLate(pf.booking!.requestedAt.slice(0, 10), today),
          supplierId: pf.supplierId,
          supplier: sup(pf.supplierId),
          kind: 'Booking sans réponse',
          who: 'Logistique',
          to: '/booking',
          action: 'Relancer',
          goods: pfGoods(pf),
        })),
      ...ctns
        .map((c) => ({ c, d: docsDue(c, today) }))
        .filter((x) => x.d && x.d.due < today)
        .map(({ c, d }) => ({
          id: `doc-${c.id}`,
          label: c.number ?? c.id,
          detail: `${c.id}${c.number ? ` · ${c.number}` : ''} · ${d!.docs.map((x) => x.split('.')[0]).join(', ')}`,
          date: d!.due,
          late: daysLate(d!.due, today),
          supplierId: c.supplierId,
          supplier: sup(c.supplierId),
          kind: 'Documents manquants',
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Voir le conteneur',
          goods: ctnGoods(s, c),
        })),
      ...ctns
        .filter((c) => c.status !== 'arrive' && ctnShipped(c, today) && containerEta(c) < today)
        .map((c) => ({
          id: `eta-${c.id}`,
          label: c.number ?? c.id,
          detail: `${c.id}${c.number ? ` · ${c.number}` : ''} · arrivée prévue le ${fdate(containerEta(c))}, pas encore marqué arrivé`,
          date: containerEta(c),
          late: daysLate(containerEta(c), today),
          supplierId: c.supplierId,
          supplier: sup(c.supplierId),
          kind: 'Arrivée dépassée',
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Mettre à jour',
          goods: ctnGoods(s, c),
        })),
      ...s.products
        .filter((p) => packLate(p))
        .map((p) => ({
          id: `pack-${p.id}`,
          label: p.ref,
          detail: p.name,
          date: p.pack.artworkDeadline,
          late: daysLate(p.pack.artworkDeadline, today),
          supplierId: p.supplierId,
          supplier: sup(p.supplierId),
          kind: 'Pack en retard',
          who: 'Studio',
          to: `/produits/${p.id}`,
          action: 'Voir le pack',
          goods: productGoods(open, p.id),
        })),
    ].sort((a, b) => (b.late ?? 0) - (a.late ?? 0)),
  };

  // ---- Paiements (acomptes : PI signées ; soldes : par conteneur, date du BL + délai, comme le portail)
  const pay = paymentRows(s, today);
  const payItem = (x: (typeof pay)[number]): DashItem => ({
    id: x.id,
    label: x.pf.id,
    detail: [x.kind, x.ctn, x.title, `${Math.round(x.v * 100) / 100} ${x.cur}`].filter(Boolean).join(' · '),
    date: x.due,
    late: x.overdue ? daysLate(x.due, today) : undefined,
    supplierId: x.supplierId,
    supplier: x.supplier,
    kind: x.kind,
    who: 'Finance',
    to: '/finance',
    action: 'Voir les paiements',
  });
  const overdue = pay.filter((x) => x.overdue);
  const dueWeek = pay.filter((x) => !x.overdue && x.due <= week);
  const payLate: DashGroup = { key: 'impayes', title: 'Paiements en retard', tone: 'red', items: overdue.map(payItem), amounts: sumBy(overdue.map((x) => ({ cur: x.cur, v: x.v }))) };
  const payWeek: DashGroup = { key: 'payer7', title: 'À payer sous 7 jours', tone: 'orange', items: dueWeek.map(payItem), amounts: sumBy(dueWeek.map((x) => ({ cur: x.cur, v: x.v }))) };

  // ---- Cette semaine : départs et arrivées
  const departureList = departureRows(s, today);
  const notBooked = departureList.filter((r) => r.booking !== 'booke').length;
  const departures: DashGroup = {
    key: 'departs',
    title: 'Départs sous 7 jours',
    tone: notBooked ? 'red' : 'blue',
    note: notBooked ? `dont ${notBooked} pas booké(s)` : departureList.length ? 'tous bookés' : undefined,
    items: departureList.map((r) => ({
      id: `d-${r.id}`,
      label: r.number ?? r.id,
      // Texte de recherche : tout ce qui est affiché dans la liste détaillée
      detail: [
        r.id,
        r.name,
        r.number,
        r.supplier,
        r.booking === 'booke' ? 'booké' : r.booking === 'demande' ? 'booking demandé' : 'pas booké',
        r.bookingNo,
        r.forwarder,
        r.carrier,
        r.vessel,
        r.portFrom,
        r.portTo,
        ...r.orders.flatMap((o) => [o.id, o.title]),
      ]
        .filter(Boolean)
        .join(' · '),
      date: r.etd,
      supplierId: r.supplierId,
      who: 'Logistique',
      to: `/conteneurs?c=${r.id}`,
      action: 'Voir le conteneur',
      goods: r.goods,
    })),
  };
  const arrivalList = seaRows(s, today, 'arrivees');
  const noDelivery = arrivalList.filter((r) => !r.deliveryDate).length;
  const arrivals: DashGroup = {
    key: 'arrivees',
    title: 'Arrivées sous 7 jours',
    tone: 'green',
    note: noDelivery ? `dont ${noDelivery} sans rendez-vous de livraison` : undefined,
    items: arrivalList.map(seaItem('a-', 'Préparer la réception')),
  };

  // ---- Données à corriger (jamais corrigées automatiquement)
  const fill = (c: Container) => containerCbm(s, c) / containerCapacity(c);
  const data: DashGroup = {
    key: 'donnees',
    title: 'Données à corriger',
    tone: 'grey',
    items: [
      ...open
        // Prix masqués (pas d'accès Finance) : le contrôle des prix n'est pas le sien
        .filter((pf) => !isPricesMasked() && pf.lines.some((l) => !(l.price > 0)))
        .map((pf) => ({
          id: `p0-${pf.id}`,
          label: pf.id,
          detail: [pf.title, `${pf.lines.filter((l) => !(l.price > 0)).length} ligne(s) sans prix`].filter(Boolean).join(' · '),
          supplierId: pf.supplierId,
          supplier: sup(pf.supplierId),
          kind: 'Prix manquants',
          who: 'Achats',
          to: `/proformas/${pf.id}`,
          action: 'Compléter les prix',
          goods: pfGoods(pf),
        })),
      ...ctns
        .filter((c) => c.status !== 'arrive' && !c.allocations.length)
        .map((c) => ({
          id: `vide-${c.id}`,
          label: c.number ?? c.id,
          detail: [c.id, c.label, c.bookingNo ? `booking ${c.bookingNo}` : ''].filter(Boolean).join(' · '),
          supplierId: c.supplierId,
          supplier: sup(c.supplierId),
          kind: 'Conteneur sans commande',
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Rattacher une commande',
        })),
      ...ctns
        .filter((c) => c.status !== 'arrive' && c.allocations.length && fill(c) > 1)
        .map((c) => ({
          id: `plein-${c.id}`,
          label: c.number ?? c.id,
          detail: `${c.id} · rempli à ${Math.round(fill(c) * 100)} % (${c.type})`,
          supplierId: c.supplierId,
          supplier: sup(c.supplierId),
          kind: 'Conteneur trop plein',
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Vérifier le plan',
          goods: ctnGoods(s, c),
        })),
      ...ctns
        .filter((c) => c.status === 'en_transit' && !c.etdReal && !c.bl?.shippedOnBoard)
        .map((c) => ({
          id: `etd-${c.id}`,
          label: c.number ?? c.id,
          detail: `${c.id} · en transit, départ prévu le ${fdate(c.etdPlanned)}, pas de date réelle ni de BL`,
          supplierId: c.supplierId,
          supplier: sup(c.supplierId),
          kind: 'Départ réel manquant',
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Saisir le départ',
          goods: ctnGoods(s, c),
        })),
      ...open
        .filter((pf) => pfStage(s, pf, today).stage === 'atSea' && pf.etd > today)
        .map((pf) => ({
          id: `mer-${pf.id}`,
          label: pf.id,
          detail: [pf.title, `conteneurs partis, départ de la commande encore au ${fdate(pf.etd)}`].filter(Boolean).join(' · '),
          supplierId: pf.supplierId,
          supplier: sup(pf.supplierId),
          kind: 'Date de départ à corriger',
          who: 'Logistique',
          to: `/proformas/${pf.id}`,
          action: 'Corriger la date',
          goods: pfGoods(pf),
        })),
    ],
  };

  return {
    inProgress,
    orderRows: orderList,
    atSea: valued(atSea),
    seaRows: seaList,
    decide: valued(decide),
    late: valued(late),
    payLate,
    payLateRows: overdue,
    payWeek,
    payWeekRows: dueWeek,
    departures: valued(departures),
    departureRows: departureList,
    arrivals: valued(arrivals),
    arrivalRows: arrivalList,
    data: valued(data),
    lateOrders: lateOrders.length,
  };
}
