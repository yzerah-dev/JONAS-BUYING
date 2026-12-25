// Tableau de bord JONAS : UNE fonction calcule tous les chiffres et toutes les listes qui les composent.
// Mêmes règles que le portail fournisseur (retards, documents, échéances par conteneur) : un chiffre cliqué ouvre exactement sa liste.
import type { Container, Forwarder, ISODate, Proforma } from '../data/types';
import {
  balanceSchedule,
  bookingStage,
  containerCapacity,
  containerCbm,
  containerEta,
  depositDue,
  hasDeposit,
  packLate,
  pendingQuotes,
  pendingVersion,
  proformaTotals,
  shortNoticePending,
  signChecks,
  type State,
} from '../data/store';
import { ctnEtd, ctnShipped, docsDue, pfLate, pfStage } from '../portal/supplierActions';
import { addDays, diffDays, isPricesMasked, TODAY, cmpDate } from './format';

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
  to: string;
  action: string;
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
        alerts,
      };
    });
}

const daysLate = (d: ISODate, today: ISODate) => Math.max(0, diffDays(today, d));
const sumBy = (rows: { cur: string; v: number }[]) => rows.reduce<Record<string, number>>((o, r) => ((o[r.cur] = (o[r.cur] ?? 0) + r.v), o), {});

export function dashboard(s: State, today: ISODate = TODAY) {
  const week = addDays(today, 7);
  const sup = (id: string) => s.suppliers.find((x) => x.id === id)?.shortName ?? id;
  const live = s.proformas.filter((p) => !p.cancelled && !p.order?.draft);
  const open = live.filter((p) => p.status !== 'arrive');
  const ctns = s.containers;

  // ---- Chiffres clés
  const inProgress: DashGroup = {
    key: 'encours',
    title: 'Commandes en cours',
    tone: 'blue',
    items: open.map((pf) => ({
      id: pf.id,
      label: pf.id,
      detail: `${sup(pf.supplierId)} · ${pf.title ?? ''}`,
      date: pf.etd,
      supplierId: pf.supplierId,
      who: 'Achats',
      to: `/proformas/${pf.id}`,
      action: 'Ouvrir la commande',
    })),
    amounts: sumBy(
      open.map((pf) => {
        const t = proformaTotals(s, pf);
        return { cur: t.currency, v: t.amountCur };
      }),
    ),
  };
  const atSeaCtns = ctns.filter((c) => c.status !== 'arrive' && ctnShipped(c, today));
  const atSea: DashGroup = {
    key: 'mer',
    title: 'Conteneurs en mer',
    tone: 'blue',
    items: atSeaCtns
      .sort((a, b) => containerEta(a).localeCompare(containerEta(b)))
      .map((c) => ({
        id: c.id,
        label: c.number ?? c.id,
        detail: `${sup(c.supplierId)} · arrivée ${c.etaReal ? 'réelle' : c.etaRevised ? 'révisée' : 'prévue'}`,
        date: containerEta(c),
        supplierId: c.supplierId,
        who: 'Logistique',
        to: `/conteneurs?c=${c.id}`,
        action: 'Voir le conteneur',
      })),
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
          detail: `PI à signer · ${sup(pf.supplierId)}${block.length ? ` · ${block.map((c) => c.text).join(', ')}` : ' · contrôles OK'}`,
          date: pendingVersion(pf)!.uploadedAt.slice(0, 10),
          supplierId: pf.supplierId,
          who: 'Direction',
          to: `/proformas/${pf.id}`,
          action: block.length ? 'Voir les écarts' : 'Signer la PI',
        };
      }),
      ...live.flatMap((pf) =>
        (pf.changeRequests ?? [])
          .filter((r) => r.status === 'pending' && r.side !== 'jonas')
          .map((r) => ({
            id: `chg-${pf.id}-${r.id}`,
            label: pf.id,
            detail: `Demande de modification du fournisseur (${r.productId}) · « ${r.reason} »`,
            date: r.at.slice(0, 10),
            supplierId: pf.supplierId,
            who: 'Achats',
            to: `/proformas/${pf.id}`,
            action: 'Accepter ou refuser',
          })),
      ),
      ...live.filter(shortNoticePending).map((pf) => ({
        id: `bk21-${pf.id}`,
        label: pf.id,
        detail: `Marchandise prête à moins de 21 jours (${pf.booking!.shortNotice!.date}) : date à valider`,
        date: pf.booking!.shortNotice!.date,
        supplierId: pf.supplierId,
        who: 'Direction',
        to: '/booking',
        action: 'Valider la date',
      })),
      ...ctns
        .filter((c) => c.loading?.status === 'supplier')
        .map((c) => ({
          id: `ld-${c.id}`,
          label: c.number ?? c.id,
          detail: `Date de chargement à moins de 21 jours proposée par le fournisseur (${c.loading!.date})`,
          date: c.loading!.date,
          supplierId: c.supplierId,
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Valider la date',
        })),
      ...pendingQuotes(s).map((q) => ({
        id: `q-${q.id}`,
        label: q.id,
        detail: `Offre de prix à décider · ${sup(q.supplierId)}`,
        supplierId: q.supplierId,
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
        detail: `Départ dépassé, rien n'est parti · ${sup(pf.supplierId)}`,
        date: pf.etd,
        late: daysLate(pf.etd, today),
        supplierId: pf.supplierId,
        who: 'Logistique',
        to: `/proformas/${pf.id}`,
        action: 'Donner une date',
      })),
      ...live
        .filter((pf) => bookingStage(pf) === 'fournisseur' && daysLate(pf.booking!.requestedAt.slice(0, 10), today) >= 5)
        .map((pf) => ({
          id: `bk-${pf.id}`,
          label: pf.id,
          detail: `Booking sans réponse du fournisseur · ${pf.booking!.reminders.length} relance(s) · ${sup(pf.supplierId)}`,
          date: pf.booking!.requestedAt.slice(0, 10),
          late: daysLate(pf.booking!.requestedAt.slice(0, 10), today),
          supplierId: pf.supplierId,
          who: 'Logistique',
          to: '/booking',
          action: 'Relancer',
        })),
      ...ctns
        .map((c) => ({ c, d: docsDue(c, today) }))
        .filter((x) => x.d && x.d.due < today)
        .map(({ c, d }) => ({
          id: `doc-${c.id}`,
          label: c.number ?? c.id,
          detail: `Documents manquants : ${d!.docs.map((x) => x.split('.')[0]).join(', ')} · ${sup(c.supplierId)}`,
          date: d!.due,
          late: daysLate(d!.due, today),
          supplierId: c.supplierId,
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Voir le conteneur',
        })),
      ...ctns
        .filter((c) => c.status !== 'arrive' && ctnShipped(c, today) && containerEta(c) < today)
        .map((c) => ({
          id: `eta-${c.id}`,
          label: c.number ?? c.id,
          detail: `Arrivée dépassée, conteneur pas encore marqué arrivé · ${sup(c.supplierId)}`,
          date: containerEta(c),
          late: daysLate(containerEta(c), today),
          supplierId: c.supplierId,
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Mettre à jour',
        })),
      ...s.products
        .filter((p) => packLate(p))
        .map((p) => ({
          id: `pack-${p.id}`,
          label: p.ref,
          detail: `Pack en retard · ${p.name}`,
          date: p.pack.artworkDeadline,
          late: daysLate(p.pack.artworkDeadline, today),
          supplierId: p.supplierId,
          who: 'Studio',
          to: `/produits/${p.id}`,
          action: 'Voir le pack',
        })),
    ].sort((a, b) => (b.late ?? 0) - (a.late ?? 0)),
  };

  // ---- Paiements (acomptes : PI signées ; soldes : par conteneur, date du BL + délai, comme le portail)
  const pay: { pf: Proforma; kind: 'Acompte' | 'Solde'; ctn?: string; cur: string; v: number; due: ISODate; overdue: boolean }[] = [];
  for (const pf of live) {
    if (pf.status === 'a_signer') continue;
    const t = proformaTotals(s, pf);
    if (hasDeposit(pf) && !pf.depositPaid) pay.push({ pf, kind: 'Acompte', cur: t.currency, v: t.depositCur, due: depositDue(pf), overdue: depositDue(pf) < today });
    for (const b of balanceSchedule(s, pf, today))
      if (!b.paid && b.due) pay.push({ pf, kind: 'Solde', ctn: b.number ?? b.containerId, cur: b.currency, v: b.amountCur, due: b.due, overdue: b.overdue });
  }
  const payItem = (x: (typeof pay)[number]): DashItem => ({
    id: `pay-${x.pf.id}-${x.kind}-${x.ctn ?? ''}-${x.due}`,
    label: x.pf.id,
    detail: `${x.kind}${x.ctn ? ` · ${x.ctn}` : ''} · ${sup(x.pf.supplierId)} · ${Math.round(x.v * 100) / 100} ${x.cur}`,
    date: x.due,
    late: x.overdue ? daysLate(x.due, today) : undefined,
    supplierId: x.pf.supplierId,
    who: 'Finance',
    to: '/finance',
    action: 'Voir les paiements',
  });
  const overdue = pay.filter((x) => x.overdue).sort((a, b) => cmpDate(a.due, b.due));
  const dueWeek = pay.filter((x) => !x.overdue && x.due <= week).sort((a, b) => cmpDate(a.due, b.due));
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
    })),
  };
  const arrivals: DashGroup = {
    key: 'arrivees',
    title: 'Arrivées sous 7 jours',
    tone: 'green',
    items: atSeaCtns
      .filter((c) => containerEta(c) >= today && containerEta(c) <= week)
      .map((c) => ({
        id: `a-${c.id}`,
        label: c.number ?? c.id,
        detail: `${sup(c.supplierId)} · ${c.portTo}`,
        date: containerEta(c),
        supplierId: c.supplierId,
        who: 'Logistique',
        to: `/conteneurs?c=${c.id}`,
        action: 'Préparer la réception',
      })),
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
          detail: `${pf.lines.filter((l) => !(l.price > 0)).length} ligne(s) sans prix · ${sup(pf.supplierId)}`,
          supplierId: pf.supplierId,
          who: 'Achats',
          to: `/proformas/${pf.id}`,
          action: 'Compléter les prix',
        })),
      ...ctns
        .filter((c) => c.status !== 'arrive' && !c.allocations.length)
        .map((c) => ({
          id: `vide-${c.id}`,
          label: c.number ?? c.id,
          detail: `Conteneur sans commande · ${sup(c.supplierId)}`,
          supplierId: c.supplierId,
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Rattacher une commande',
        })),
      ...ctns
        .filter((c) => c.status !== 'arrive' && c.allocations.length && fill(c) > 1)
        .map((c) => ({
          id: `plein-${c.id}`,
          label: c.number ?? c.id,
          detail: `Rempli à ${Math.round(fill(c) * 100)} % · ${sup(c.supplierId)}`,
          supplierId: c.supplierId,
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Vérifier le plan',
        })),
      ...ctns
        .filter((c) => c.status === 'en_transit' && !c.etdReal && !c.bl?.shippedOnBoard)
        .map((c) => ({
          id: `etd-${c.id}`,
          label: c.number ?? c.id,
          detail: `En transit sans date de départ réelle · ${sup(c.supplierId)}`,
          supplierId: c.supplierId,
          who: 'Logistique',
          to: `/conteneurs?c=${c.id}`,
          action: 'Saisir le départ',
        })),
      ...open
        .filter((pf) => pfStage(s, pf, today).stage === 'atSea' && pf.etd > today)
        .map((pf) => ({
          id: `mer-${pf.id}`,
          label: pf.id,
          detail: `Conteneurs partis mais départ de la commande encore au ${pf.etd} · ${sup(pf.supplierId)}`,
          supplierId: pf.supplierId,
          who: 'Logistique',
          to: `/proformas/${pf.id}`,
          action: 'Corriger la date',
        })),
    ],
  };

  return { inProgress, atSea, decide, late, payLate, payWeek, departures, departureRows: departureList, arrivals, data, lateOrders: lateOrders.length };
}
