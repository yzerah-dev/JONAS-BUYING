// Notifications calculées à partir de l'état : chacun ne voit que ce qui le concerne.
import type { State } from './store';
import { bookingOpen, canRequestBooking, pendingRevision, pendingVersion, containerEta, containerEtd, currentUser, packDone, packLate, payments } from './store';
import { can, canSee, isForwarder, isSupplier } from './permissions';
import { VALIDATION_LABELS, VALIDATION_STEPS } from './types';
import { TODAY, addDays, diffDays, fshort } from '../lib/format';
import { curSumLabel, sumCur } from '../lib/curr';
import { unreadCount } from '../lib/chat';

/** Actions d'un fournisseur qui modifient des données (prix, informations, conditions, photos, lots, conformité) */
export const SUPPLIER_EDIT_TYPES = [
  'setProformaLine',
  'setMatrix',
  'setSupplierProfile',
  'setProductPhotos',
  'addLot',
  'removeLot',
  'answerCompliance',
  'setSupplierLogo',
  'submitOffer',
  'answerQuote',
];

export interface Notice {
  /** Identifiant stable (sert à marquer comme lu) */
  id: string;
  level: 'red' | 'orange' | 'info';
  title: string;
  detail?: string;
  to: string;
}

export function notificationsFor(s: State): Notice[] {
  const u = currentUser(s);
  const out: Notice[] = [];
  const add = (n: Notice) => out.push(n);

  // Proformas à signer
  if (can(u, 'proforma.sign')) {
    const n = s.proformas.filter((p) => p.status === 'a_signer' && !p.order?.draft);
    if (n.length)
      add({ id: `sign-${n.map((p) => p.id).join(',')}`, level: 'orange', title: `${n.length} proforma(s) à signer`, detail: n.map((p) => p.id).join(', '), to: '/proformas?statut=a_signer' });
  }

  // Packs en attente de MA validation
  if (u.validationStep || u.role === 'pilote') {
    const mine = s.products.filter((p) => {
      const st = VALIDATION_STEPS.find((v) => p.pack.validations[v].state !== 'done');
      return st && st !== 'fournisseur' && p.pack.validations[st].state === 'pending' && (u.role === 'pilote' ? false : st === u.validationStep);
    });
    if (mine.length)
      add({ id: `val-${u.id}-${mine.length}`, level: 'orange', title: `${mine.length} pack(s) attendent votre validation`, detail: `Étape ${VALIDATION_LABELS[u.validationStep!]}`, to: '/design' });
  }

  // Designer : ses packs
  if (u.designerName) {
    const mine = s.products.filter((p) => p.pack.designer === u.designerName && !packDone(p));
    const late = mine.filter(packLate);
    const soon = mine.filter((p) => !p.pack.startedAt && p.pack.validations.direction.state === 'todo' && p.pack.artworkDeadline >= TODAY && p.pack.artworkDeadline <= addDays(TODAY, 2));
    const urgent = mine.filter((p) => p.urgent);
    if (urgent.length)
      add({
        id: `urg-${u.id}-${urgent.map((p) => p.id).join(',')}`,
        level: 'red',
        title: `${urgent.length} pack(s) poussé(s) en urgent`,
        detail: urgent
          .slice(0, 4)
          .map((p) => p.ref)
          .join(', '),
        to: '/design',
      });
    if (soon.length) add({ id: `soon-${u.id}-${soon.length}`, level: 'orange', title: `${soon.length} pack(s) pas commencé(s) à J-2`, detail: 'Échéance dans moins de 2 jours', to: '/design' });
    if (late.length) add({ id: `late-${u.id}-${late.length}`, level: 'red', title: `${late.length} pack(s) en retard`, to: '/design' });
  }

  // Pilote / acheteur : retards de packs et produits poussés
  if (can(u, 'dev.advance')) {
    const late = s.products.filter(packLate);
    if (late.length) add({ id: `late-all-${late.length}`, level: 'red', title: `${late.length} pack(s) en retard (équipe)`, to: '/design' });
  }

  // Signature des proformas déposées par les fournisseurs (Direction / Pilote)
  if (can(u, 'proforma.sign')) {
    const pend = s.proformas.filter((p) => pendingVersion(p));
    const revs = pend.filter((p) => pendingRevision(p));
    const first = pend.filter((p) => !pendingRevision(p));
    if (revs.length)
      add({
        id: `pfrev-${revs.map((p) => p.id + pendingVersion(p)!.version).join(',')}`,
        level: 'orange',
        title: `${revs.length} demande(s) de modification de proforma à signer`,
        detail: revs.map((p) => `${p.id} v${pendingVersion(p)!.version}`).join(', '),
        to: `/proformas/${revs[0].id}`,
      });
    if (first.length)
      add({
        id: `pfsign-${first.map((p) => p.id + pendingVersion(p)!.version).join(',')}`,
        level: 'orange',
        title: `${first.length} proforma(s) déposée(s) à signer`,
        detail: first.map((p) => p.id).join(', '),
        to: '/proformas?statut=a_signer',
      });
  }

  // Expéditions partielles demandées par les fournisseurs (problème usine) : à accepter par JONAS
  if (can(u, 'logistics.booking') || can(u, 'logistics.plan') || can(u, 'proforma.sign')) {
    const req = s.proformas.filter((p) => p.splitRequest?.side === 'fournisseur');
    if (req.length)
      add({
        id: `split-${req.map((p) => p.id + p.splitRequest!.at).join(',')}`,
        level: 'orange',
        title: `${req.length} demande(s) d’expédition partielle du fournisseur`,
        detail: req.map((p) => `${p.id} : ${p.splitRequest!.reason}`).join(' · '),
        to: `/proformas/${req[0].id}`,
      });
  }

  // Logistique
  if (can(u, 'logistics.booking') || can(u, 'logistics.plan')) {
    const toAsk = s.proformas.filter((p) => canRequestBooking(p) && diffDays(p.etd, TODAY) < 21);
    if (toAsk.length)
      add({
        id: `ask-${toAsk.map((p) => p.id).join(',')}`,
        level: 'orange',
        title: `${toAsk.length} proforma(s) à booker (départ < 3 sem.)`,
        detail: toAsk.map((p) => p.id).join(', '),
        to: '/booking',
      });
    const late = s.proformas.filter((p) => bookingOpen(p) && diffDays(TODAY, (p.booking!.ackAt ?? p.booking!.requestedAt).slice(0, 10)) > 3);
    const lateSup = late.filter((p) => !p.booking!.ackAt);
    const lateFwd = late.filter((p) => p.booking!.ackAt && !p.booking!.proposal);
    const toAccept = s.proformas.filter((p) => bookingOpen(p) && p.booking!.proposal && !p.booking!.proposal.jonasOk);
    if (toAccept.length)
      add({
        id: `bkv-${toAccept.map((p) => p.id + p.booking!.proposal!.at).join(',')}`,
        level: 'orange',
        title: `${toAccept.length} proposition(s) de booking à accepter`,
        detail: toAccept.map((p) => `${p.id} (${p.booking!.forwarder})`).join(', '),
        to: '/booking',
      });
    if (lateSup.length)
      add({
        id: `bkl-${lateSup.map((p) => p.id).join(',')}`,
        level: 'red',
        title: `${lateSup.length} demande(s) de booking pas prise(s) en compte par le fournisseur depuis +3 j`,
        detail: lateSup.map((p) => p.id).join(', '),
        to: '/booking',
      });
    if (lateFwd.length)
      add({
        id: `bkf-${lateFwd.map((p) => p.id).join(',')}`,
        level: 'red',
        title: `${lateFwd.length} proposition(s) de booking en attente du transitaire depuis +3 j`,
        detail: lateFwd.map((p) => `${p.id} (${p.booking!.forwarder})`).join(', '),
        to: '/booking',
      });
    const acked = s.proformas.filter((p) => bookingOpen(p) && p.booking!.ackAt && diffDays(TODAY, p.booking!.ackAt.slice(0, 10)) <= 2);
    for (const p of acked)
      add({
        id: `bkk-${p.id}-${p.booking!.ackAt}`,
        level: 'info',
        title: `${p.id} pris en compte par le fournisseur`,
        detail: `Marchandise prête le ${fshort(p.booking!.readyDate)} · transmis à ${p.booking!.forwarder}`,
        to: '/booking',
      });
    const answered = s.proformas.filter((p) => p.booking?.answeredAt && diffDays(TODAY, p.booking.answeredAt.slice(0, 10)) <= 2);
    for (const p of answered)
      add({
        id: `bka-${p.id}-${p.booking!.answeredAt}`,
        level: 'info',
        title: `${p.id} booké (${p.booking!.forwarder})`,
        detail: `${p.booking!.carrier ?? ''} ${p.booking!.bookingNo ?? ''} · chargement ${fshort(p.booking!.loadingDate)} · départ ${fshort(p.booking!.etd)}`,
        to: '/booking',
      });
    const revised = s.containers.filter((c) => c.etaRevised && c.status !== 'arrive');
    for (const c of revised)
      add({ id: `eta-${c.id}-${c.etaRevised}`, level: 'red', title: `ETA révisée : ${c.number ?? c.id}`, detail: `${fshort(c.etaPlanned)} → ${fshort(c.etaRevised)}`, to: `/conteneurs?c=${c.id}` });
    const arriving = s.containers.filter((c) => c.status === 'en_transit' && diffDays(containerEta(c), TODAY) <= 7);
    for (const c of arriving)
      add({
        id: `arr-${c.id}`,
        level: 'info',
        title: `Arrivée sous 7 jours : ${c.number ?? c.id}`,
        detail: `ETA ${fshort(containerEta(c))} · réception à préparer à ${c.warehouse}`,
        to: `/conteneurs?c=${c.id}`,
      });
    const noDocs = s.containers.filter((c) => c.status === 'en_transit' && !c.documents.includes('BL.pdf') && containerEtd(c) <= TODAY);
    if (noDocs.length) add({ id: `docs-${noDocs.length}`, level: 'orange', title: `${noDocs.length} conteneur(s) en transit sans BL`, to: '/conteneurs' });
  }

  // Finance
  if (can(u, 'finance.pay')) {
    const pays = payments(s).filter((p) => !p.paid);
    const late = pays.filter((p) => p.due < TODAY);
    const soon = pays.filter((p) => p.due >= TODAY && p.due <= addDays(TODAY, 7));
    if (late.length)
      add({
        id: `pay-late-${late.length}`,
        level: 'red',
        title: `${late.length} échéance(s) en retard`,
        detail: curSumLabel(sumCur(late.map((p) => ({ currency: p.currency, v: p.amountCur })))),
        to: '/finance',
      });
    if (soon.length)
      add({
        id: `pay-soon-${soon.length}`,
        level: 'orange',
        title: `${soon.length} échéance(s) sous 7 jours`,
        detail: curSumLabel(sumCur(soon.map((p) => ({ currency: p.currency, v: p.amountCur })))),
        to: '/finance',
      });
  }

  // Discussions produit : messages des fournisseurs non lus (équipe JONAS)
  if (u.role !== 'fournisseur' && u.role !== 'transitaire') {
    const unread = s.products.filter((p) => unreadCount(p, 'jonas') > 0);
    if (unread.length) {
      const n = unread.reduce((t, p) => t + unreadCount(p, 'jonas'), 0);
      add({
        id: `chat-${unread.map((p) => `${p.id}:${p.chat?.length}`).join(',')}`,
        level: 'info',
        title: `${n} message(s) fournisseur non lu(s)`,
        detail: unread
          .slice(0, 4)
          .map((p) => p.ref)
          .join(', '),
        to: `/produits/${unread[0].id}`,
      });
    }
  }

  // Booking : date de chargement à moins de 21 jours donnée par le fournisseur (à valider) ; 2 relances sans réponse (escalade acheteur)
  if (can(u, 'logistics.booking') || can(u, 'logistics.plan') || u.role === 'acheteur' || u.role === 'pilote') {
    const dates = s.containers.filter((c) => c.loading?.status === 'supplier');
    if (dates.length)
      add({
        id: `ld21-${dates.map((c) => `${c.id}:${c.loading!.date}`).join(',')}`,
        level: 'orange',
        title: `${dates.length} date(s) de chargement à moins de 21 jours à valider`,
        detail: dates.map((c) => `${c.number ?? c.id} → ${fshort(c.loading!.date)}`).join(' · '),
        to: `/conteneurs?c=${dates[0].id}`,
      });
    const short = s.proformas.filter((p) => p.booking?.shortNotice && !p.booking.shortNotice.approvedAt && !p.booking.answeredAt);
    if (short.length)
      add({
        id: `bk21-${short.map((p) => `${p.id}:${p.booking!.shortNotice!.date}`).join(',')}`,
        level: 'orange',
        title: `${short.length} booking(s) : marchandise prête à moins de 21 jours, date à valider`,
        detail: short.map((p) => `${p.id} → ${fshort(p.booking!.shortNotice!.date)}`).join(' · '),
        to: '/booking',
      });
    const pfEsc = s.proformas.filter((p) => p.booking && !p.booking.ackAt && (p.booking.reminders?.length ?? 0) >= 2);
    const ctnEsc = s.containers.filter((c) => c.status === 'booking_demande' && !c.booking?.confirmedAt && (c.booking?.reminders?.length ?? 0) >= 2);
    if (pfEsc.length || ctnEsc.length)
      add({
        id: `esc-${[...pfEsc.map((p) => p.id), ...ctnEsc.map((c) => c.id)].join(',')}`,
        level: 'red',
        title: `Booking sans réponse après 2 relances : ${pfEsc.length + ctnEsc.length} à reprendre par l’acheteur`,
        detail: [...pfEsc.map((p) => `${p.id} (fournisseur)`), ...ctnEsc.map((c) => `${c.number ?? c.id} (${c.forwarder ?? 'transitaire'})`)].join(' · '),
        to: pfEsc.length ? `/proformas/${pfEsc[0].id}` : `/conteneurs?c=${ctnEsc[0].id}`,
      });
  }

  // Copies de virement demandées par les fournisseurs
  if (can(u, 'finance.pay') || can(u, 'proforma.sign')) {
    const asks = s.proformas.filter((p) => p.proofRequests?.some((r) => !(r.kind === 'deposit' ? p.depositProof : p.balanceProof)));
    if (asks.length)
      add({
        id: `proof-${asks.map((p) => p.id).join(',')}`,
        level: 'orange',
        title: `${asks.length} copie(s) de virement demandée(s) par des fournisseurs`,
        detail: asks.map((p) => p.id).join(', '),
        to: `/proformas/${asks[0].id}`,
      });
  }

  // Demandes de modification d'une commande signée : à accepter ou refuser
  if (can(u, 'proforma.edit') || can(u, 'proforma.sign')) {
    // Avenants proposés par JONAS : à traiter par le fournisseur, pas ici
    const open = (p: (typeof s.proformas)[number]) => (p.changeRequests ?? []).filter((r) => r.status === 'pending' && r.side !== 'jonas');
    const asks = s.proformas.filter((p) => open(p).length);
    if (asks.length)
      add({
        id: `chg-${asks.map((p) => `${p.id}:${open(p).length}`).join(',')}`,
        level: 'orange',
        title: `${asks.reduce((n, p) => n + open(p).length, 0)} demande(s) de modification fournisseur à traiter`,
        detail: asks.map((p) => p.id).join(', '),
        to: `/proformas/${asks[0].id}`,
      });
  }

  // Modifications faites par un fournisseur (prix, informations, conditions…) : JONAS doit le savoir
  if (!isSupplier(u) && !isForwarder(u) && ['pilote', 'direction', 'acheteur'].includes(u.role)) {
    const since = addDays(TODAY, -14);
    const edits = (s.journal ?? []).filter((e) => e.role === 'fournisseur' && SUPPLIER_EDIT_TYPES.includes(e.type) && e.at.slice(0, 10).replace(/\//g, '-') >= since);
    if (edits.length) {
      const last = edits[0];
      const prod = s.products.find((p) => p.ref === last.target);
      add({
        id: `supedit-${last.id}`,
        level: 'orange',
        title: `${edits.length} modification(s) faite(s) par des fournisseurs`,
        detail: edits
          .slice(0, 3)
          .map((e) => `${e.target ?? ''} ${e.text}`.trim().slice(0, 90))
          .join(' · '),
        to: canSee(u, 'journal') ? '/journal?famille=fournisseurs' : prod ? `/produits/${prod.id}` : `/fournisseurs/${last.target ?? ''}`,
      });
    }
  }

  // Seulement ce que le rôle peut ouvrir
  const moduleOf = (to: string) => (to.split('?')[0].split('/')[1] || 'home') as Parameters<typeof canSee>[1];
  return out.filter((n) => canSee(u, moduleOf(n.to)));
}
