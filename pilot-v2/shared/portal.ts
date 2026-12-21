/**
 * Portail fournisseur : actions à faire et liens (règles partagées écran / serveur, comme la V1 du 21/12/2026).
 */

export interface PortalAction {
  kind: string;
  label: string;
  id: string;
  /** Commandes concernées quand l'action en regroupe plusieurs (ex. dates à mettre à jour) */
  ids?: string[];
  order?: string;
  due?: string | null;
  level: 'urgent' | 'normal';
}

/** Statuts où la date de chargement doit encore être tenue par le fournisseur */
export const DATE_STATUSES = ['confirme', 'en_production', 'pret'];

/** Commandes dont la date de chargement est dépassée sans chargement : dates à mettre à jour */
export function lateOrders<T extends { status: string; etd: string | null }>(orders: T[], today: string): T[] {
  return orders.filter((o) => DATE_STATUSES.includes(o.status) && !!o.etd && o.etd.slice(0, 10) < today).sort((a, b) => (a.etd ?? '').localeCompare(b.etd ?? ''));
}

/**
 * Où mène une action : une commande seule → sa page ; plusieurs commandes → la liste « Mes commandes »
 * limitée aux commandes concernées (V1 : « Mettre à jour les dates » n'ouvre que les proformas concernées).
 */
export function portalActionLink(a: Pick<PortalAction, 'kind' | 'id' | 'ids'>): string | null {
  if (a.kind === 'rfq') return null;
  if (a.kind === 'bat') return `/portail/bat/${a.id}`;
  const ids = [...new Set(a.ids ?? [])];
  if (ids.length > 1) return `/portail/commandes?ids=${encodeURIComponent(ids.join(','))}&k=${a.kind}`;
  return `/portail/commandes/${ids[0] ?? a.id}`;
}

export type DepositState = 'paye' | 'a_venir';

/**
 * Acompte d'une commande vu par le fournisseur (V1 : « Acompte 30 % : À venir » / « Payé ») :
 * aucun si la commande ne prévoit pas d'acompte ; « payé » seulement quand la Finance a confirmé le paiement.
 */
export function depositState(o: { deposit_pct?: number | string | null; deposit_amount?: number | string | null; deposit_paid?: boolean | null }): DepositState | null {
  const pct = Number(o.deposit_pct ?? 0);
  const amount = Number(o.deposit_amount ?? 0);
  if (!(pct > 0) && !(amount > 0)) return null;
  return o.deposit_paid ? 'paye' : 'a_venir';
}
