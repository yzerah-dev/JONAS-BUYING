// Ce que JONAS attend d'un fournisseur : UNE seule source pour l'accueil, les badges du menu, Mes commandes et Mes produits.
// « Rien à faire » seulement si la liste est vide. Chaque action dit pour quelle commande / quel conteneur / quel produit,
// avant quand (échéance) et où aller.
import type { Container, ISODate, Product, Proforma } from '../data/types';
import { bookingStage, brandOf, pendingVersion, signedVersion, dieCutRequested, trackDone, trackOf, type State } from '../data/store';
import { complianceTodo } from '../lib/compliance';
import { unreadCount } from '../lib/chat';
import { matrixView } from '../lib/matrix';
import { addDays, TODAY } from '../lib/format';

export type ActionKind =
  | 'late' // départ prévu dépassé, rien n'est parti : nouvelle date + motif
  | 'pfUpload' // proforma à déposer
  | 'split' // expédition partielle demandée par JONAS
  | 'amendment' // avenant proposé par JONAS sur une commande signée, à accepter ou refuser
  | 'booking' // demande de booking à prendre en compte
  | 'bookingProposal' // proposition du transitaire à accepter
  | 'loadingDate' // date de chargement proposée par JONAS à confirmer
  | 'plan' // plan de chargement demandé
  | 'docs' // documents conteneur (Invoice, Packing List avant départ ; BL après le départ)
  | 'pack' // pack à valider
  | 'dieCut' // die cut à envoyer
  | 'fields' // champs produit obligatoires à compléter
  | 'compliance' // documents de conformité
  | 'message' // message JONAS non lu sur un produit
  | 'rfq' // demande de prix
  | 'offer'; // offre en négociation

export type Urgency = 'late' | 'week' | 'soon';

export interface SupplierAction {
  id: string;
  kind: ActionKind;
  urgency: Urgency;
  /** Échéance (si connue) */
  due?: ISODate;
  /** Commande(s) concernée(s) : pour « Mes commandes » */
  pfIds: string[];
  containerId?: string;
  /** Produit(s) concerné(s) : pour « Mes produits » */
  productIds: string[];
  /** Nombre d'éléments (produits à compléter, documents manquants…) */
  n: number;
  /** Fiches à compléter : nombre total de champs obligatoires vides */
  fields?: number;
  /** Documents manquants (action « docs ») */
  docs?: string[];
  to: string;
}

const SHIPPED: Container['status'][] = ['en_transit', 'arrive'];
const DONE_PF: Proforma['status'][] = ['en_transit', 'arrive'];
/** Départ d'un conteneur : réel, sinon prévu */
export const ctnEtd = (c: Container) => c.etdReal ?? c.bl?.shippedOnBoard ?? c.etdPlanned;
/** Un conteneur n'est « parti » que s'il est en transit (ou arrivé) ET que sa date de départ est passée : jamais « en mer » avant l'ETD */
export const ctnShipped = (c: Container, today: ISODate = TODAY) => SHIPPED.includes(c.status) && (!!c.etdReal || ctnEtd(c) <= today);

const urgencyOf = (due: ISODate | undefined, today: ISODate): Urgency => (!due ? 'soon' : due < today ? 'late' : due <= addDays(today, 7) ? 'week' : 'soon');
const ORDER: Record<Urgency, number> = { late: 0, week: 1, soon: 2 };

/** Documents d'un conteneur demandés au fournisseur : Invoice et Packing List avant le départ, le BL seulement une fois parti (après l'ETD) */
export function docsDue(c: Container, today: ISODate = TODAY): { docs: string[]; due: ISODate } | null {
  if (!['booke', 'en_transit', 'arrive'].includes(c.status)) return null;
  const etd = ctnEtd(c);
  const has = (d: string) => c.documents.includes(d) || !!c.docFiles?.[d];
  const before = ['Invoice.pdf', 'Packing List.xlsx'].filter((d) => !has(d));
  const bl = etd <= today && !has('BL.pdf') ? ['BL.pdf'] : [];
  const docs = [...before, ...bl];
  if (!docs.length) return null;
  // Invoice / Packing List : pour le départ ; BL : une semaine après
  return { docs, due: before.length ? etd : addDays(etd, 7) };
}

/** Commande « en retard » : départ prévu passé et aucun conteneur parti */
export function pfLate(s: State, pf: Proforma, today: ISODate = TODAY) {
  if (pf.cancelled || pf.order?.draft || DONE_PF.includes(pf.status) || pf.status === 'a_signer') return false;
  const cs = s.containers.filter((c) => c.allocations.some((a) => a.proformaId === pf.id));
  return pf.etd < today && !cs.some((c) => ctnShipped(c, today));
}

export type PfStage = 'toUpload' | 'toSign' | 'development' | 'production' | 'late' | 'booked' | 'partial' | 'atSea' | 'arrived';
/**
 * Statut d'une commande vu du fournisseur, calculé sur ses conteneurs : « 3/5 conteneurs partis », jamais « en mer » avant l'ETD.
 */
export function pfStage(s: State, pf: Proforma, today: ISODate = TODAY): { stage: PfStage; shipped: number; total: number } {
  const cs = s.containers.filter((c) => c.allocations.some((a) => a.proformaId === pf.id));
  const shipped = cs.filter((c) => ctnShipped(c, today));
  const total = cs.length;
  const allocated = pf.lines.every((l) => cs.reduce((n, c) => n + c.allocations.filter((a) => a.proformaId === pf.id && a.productId === l.productId).reduce((m, a) => m + a.qty, 0), 0) >= l.qty);
  const base = { shipped: shipped.length, total };
  if (total && allocated && cs.every((c) => c.status === 'arrive')) return { stage: 'arrived', ...base };
  if (total && allocated && shipped.length === total) return { stage: 'atSea', ...base };
  if (shipped.length) return { stage: 'partial', ...base };
  if (pfLate(s, pf, today)) return { stage: 'late', ...base };
  if (cs.some((c) => ['booke', 'en_transit'].includes(c.status))) return { stage: 'booked', ...base };
  if (pf.status === 'a_signer') return { stage: pendingVersion(pf) || signedVersion(pf) ? 'toSign' : 'toUpload', ...base };
  // Commande notée partie sans conteneur visible : en mer seulement après la date de départ
  if (!total && (pf.status === 'en_transit' || pf.status === 'arrive')) return { stage: pf.status === 'arrive' ? 'arrived' : pf.etd <= today ? 'atSea' : 'booked', ...base };
  if (!total && pf.status === 'booke') return { stage: 'booked', ...base };
  return { stage: pf.status === 'en_dev' ? 'development' : 'production', ...base };
}

/** Champs produit obligatoires (part du fournisseur) encore vides */
export function missingFields(s: State, p: Product): number {
  const sup = s.suppliers.find((x) => x.id === p.supplierId);
  return matrixView(p, sup, brandOf(s.brands, p.brandId).name).missingBy.f;
}

const awaits = (p: Product, t: 'pack' | 'display') => {
  if (t === 'display' && !p.display) return false;
  const tr = trackOf(p, t);
  return tr.sentToSupplier && tr.validations.fournisseur.state === 'pending' && !trackDone(p, t);
};

/** Toutes les actions attendues de ce fournisseur, les plus urgentes d'abord */
export function supplierActions(s: State, supplierId: string, today: ISODate = TODAY): SupplierAction[] {
  const out: SupplierAction[] = [];
  const products = s.products.filter((p) => p.supplierId === supplierId);
  const pfs = s.proformas.filter((p) => p.supplierId === supplierId && !p.order?.draft && !p.cancelled);
  const open = pfs.filter((p) => p.status !== 'arrive');
  // Commandes déjà expédiées : leurs fiches ne sont pas réclamées par défaut (« À compléter plus tard »)
  const notShipped = open.filter((p) => !['en_transit', 'arrive'].includes(p.status) && !['atSea', 'partial', 'arrived'].includes(pfStage(s, p, today).stage));
  const containers = s.containers.filter((c) => c.supplierId === supplierId);
  const pfOfCtn = (c: Container) => [...new Set(c.allocations.map((a) => a.proformaId))];
  const add = (a: Omit<SupplierAction, 'urgency'> & { urgency?: Urgency }) => out.push({ urgency: a.urgency ?? urgencyOf(a.due, today), ...a });

  for (const pf of open) {
    if (pfLate(s, pf, today)) add({ id: `late-${pf.id}`, kind: 'late', urgency: 'late', due: pf.etd, pfIds: [pf.id], productIds: [], n: 1, to: `/portail/proformas?pf=${pf.id}` });
    if (pf.status === 'a_signer' && !pendingVersion(pf) && !signedVersion(pf))
      add({ id: `pi-${pf.id}`, kind: 'pfUpload', due: addDays(pf.date, 7), pfIds: [pf.id], productIds: [], n: 1, to: `/portail/proformas?pf=${pf.id}` });
    if (pf.splitRequest?.side === 'jonas') add({ id: `split-${pf.id}`, kind: 'split', pfIds: [pf.id], productIds: [], n: 1, to: `/portail/proformas?pf=${pf.id}` });
    const amend = (pf.changeRequests ?? []).filter((r) => r.status === 'pending' && r.side === 'jonas');
    if (amend.length) add({ id: `amd-${pf.id}`, kind: 'amendment', due: today, pfIds: [pf.id], productIds: [], n: amend.length, to: `/portail/proformas?pf=${pf.id}` });
    const st = bookingStage(pf);
    if (st === 'fournisseur') add({ id: `bk-${pf.id}`, kind: 'booking', due: pf.booking?.dateWanted, pfIds: [pf.id], productIds: [], n: 1, to: '/portail/booking' });
    if (st === 'validation' && !pf.booking?.proposal?.supplierOk)
      add({ id: `bkp-${pf.id}`, kind: 'bookingProposal', due: pf.booking?.proposal?.loadingDate, pfIds: [pf.id], productIds: [], n: 1, to: '/portail/booking' });
  }
  // Fiches à compléter : une tâche par commande pas encore expédiée (« 20 produits, 416 champs »), jamais une par champ
  for (const pf of notShipped) {
    const toFill = pf.lines
      .map((l) => products.find((p) => p.id === l.productId))
      .filter((p): p is Product => !!p)
      .map((p) => ({ p, m: missingFields(s, p) }))
      .filter((x) => x.m > 0);
    if (toFill.length)
      add({
        id: `fields-${pf.id}`,
        kind: 'fields',
        due: addDays(pf.etd, -14),
        pfIds: [pf.id],
        productIds: toFill.map((x) => x.p.id),
        n: toFill.length,
        fields: toFill.reduce((t, x) => t + x.m, 0),
        to: `/portail/produits?pf=${pf.id}`,
      });
  }

  for (const c of containers) {
    if (c.status === 'a_booker' && c.loading?.status === 'proposed')
      add({ id: `ld-${c.id}`, kind: 'loadingDate', due: c.loading.date, pfIds: pfOfCtn(c), containerId: c.id, productIds: [], n: 1, to: `/portail/chargement?c=${c.id}` });
    if (c.planRequested && !c.planValidated && ['a_booker', 'booking_demande', 'booke'].includes(c.status))
      add({ id: `plan-${c.id}`, kind: 'plan', due: c.etdPlanned, pfIds: pfOfCtn(c), containerId: c.id, productIds: [], n: 1, to: `/portail/chargement?c=${c.id}` });
    const d = docsDue(c, today);
    if (d) add({ id: `docs-${c.id}`, kind: 'docs', due: d.due, pfIds: pfOfCtn(c), containerId: c.id, productIds: [], n: d.docs.length, docs: d.docs, to: `/portail/conteneurs?c=${c.id}` });
  }

  // Tâches produit (pack, die cut, conformité, message) : regroupées par commande ; hors commande : un seul groupe
  const productTask = (kind: ActionKind, test: (p: Product) => boolean, due: (p: Product) => ISODate | undefined, to: (ids: string[]) => string) => {
    const hit = products.filter(test);
    if (!hit.length) return;
    const left = new Set(hit.map((p) => p.id));
    // Chaque produit n'est compté qu'une fois : dans la première commande pas encore expédiée qui le contient
    for (const pf of notShipped) {
      const ids = hit.filter((p) => left.has(p.id) && pf.lines.some((l) => l.productId === p.id)).map((p) => p.id);
      if (!ids.length) continue;
      ids.forEach((id) => left.delete(id));
      const dues = ids.map((id) => due(products.find((p) => p.id === id)!)).filter(Boolean) as ISODate[];
      add({ id: `${kind}-${pf.id}`, kind, due: dues.sort()[0], pfIds: [pf.id], productIds: ids, n: ids.length, to: to(ids) });
    }
    if (left.size) {
      const ids = [...left];
      const dues = ids.map((id) => due(products.find((p) => p.id === id)!)).filter(Boolean) as ISODate[];
      add({ id: `${kind}-other`, kind, due: dues.sort()[0], pfIds: [], productIds: ids, n: ids.length, to: to(ids) });
    }
  };
  const one = (base: string) => (ids: string[]) => (ids.length === 1 ? `/portail/produits/${ids[0]}` : base);
  productTask(
    'pack',
    (p) => awaits(p, 'pack') || awaits(p, 'display'),
    (p) => p.pack.artworkDeadline,
    one('/portail/packs'),
  );
  productTask('dieCut', dieCutRequested, (p) => p.pack.artworkDeadline, one('/portail/packs?vue=diecut'));
  productTask(
    'compliance',
    (p) => complianceTodo(p).length > 0,
    () => undefined,
    one('/portail/conformite'),
  );
  productTask(
    'message',
    (p) => unreadCount(p, 'fournisseur') > 0,
    () => undefined,
    one('/portail/produits'),
  );

  for (const q of s.quotations.filter((x) => x.supplierId === supplierId)) {
    if (q.origin === 'rfq' && (q.status === 'demande' || q.status === 'negociation')) add({ id: `rfq-${q.id}`, kind: 'rfq', pfIds: [], productIds: [], n: 1, to: '/portail/quotations' });
    else if (q.origin !== 'rfq' && q.status === 'negociation') add({ id: `of-${q.id}`, kind: 'offer', pfIds: [], productIds: [], n: 1, to: '/portail/offres' });
  }

  return out.sort((a, b) => ORDER[a.urgency] - ORDER[b.urgency] || (a.due ?? '9999').localeCompare(b.due ?? '9999'));
}

/**
 * Lien d'un groupe de tâches du même type : une seule tâche → la sienne ; des commandes (retard, PI à déposer, avenants…)
 * → « Mes commandes » limitée à ces commandes, cette tâche en premier sur chaque ligne ; sinon la page de la liste.
 */
export function groupTo(items: SupplierAction[]): string {
  if (items.length === 1) return items[0].to;
  const base = items[0].to.split('?')[0];
  const pfs = [...new Set(items.flatMap((i) => i.pfIds))];
  return base === '/portail/proformas' && pfs.length ? `/portail/commandes?pfs=${encodeURIComponent(pfs.join(','))}&k=${items[0].kind}` : base;
}

/** Les actions regroupées par type (cartes de l'accueil) */
export function groupActions(list: SupplierAction[]) {
  const by = new Map<ActionKind, SupplierAction[]>();
  for (const a of list) by.set(a.kind, [...(by.get(a.kind) ?? []), a]);
  return [...by.entries()].map(([kind, items]) => ({
    kind,
    items,
    // Tâches produit : nombre de produits distincts ; autres : nombre de tâches
    n: items.some((i) => i.productIds.length) ? new Set(items.flatMap((i) => i.productIds)).size : items.length,
    urgency: items.reduce<Urgency>((u, i) => (ORDER[i.urgency] < ORDER[u] ? i.urgency : u), 'soon'),
    to: groupTo(items),
  }));
}

/** « À compléter plus tard » : fiches incomplètes des commandes déjà expédiées (pas réclamées par défaut) */
export function laterFields(s: State, supplierId: string, today: ISODate = TODAY): { productId: string; fields: number }[] {
  const pending = new Set(supplierActions(s, supplierId, today).flatMap((a) => (a.kind === 'fields' ? a.productIds : [])));
  return s.products
    .filter((p) => p.supplierId === supplierId && !pending.has(p.id))
    .map((p) => ({ productId: p.id, fields: missingFields(s, p) }))
    .filter((x) => x.fields > 0);
}
