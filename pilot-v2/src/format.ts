/** Mise en forme (dates à l'heure de Paris, montants, libellés de statuts) — partagée par tous les écrans */
const TZ = 'Europe/Paris';

export function fmtDate(d?: string | null, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }): string {
  if (!d) return '—';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`) : new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, ...opts }).format(date);
}
export const fmtDateTime = (d?: string | null) => fmtDate(d, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export function todayParis(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function daysFromToday(d?: string | null): number | null {
  if (!d) return null;
  const a = new Date(`${todayParis()}T12:00:00Z`).getTime();
  const b = new Date(`${d.slice(0, 10)}T12:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}
export function relDays(d?: string | null): string {
  const n = daysFromToday(d);
  if (n == null) return '';
  if (n === 0) return "aujourd'hui";
  if (n === 1) return 'demain';
  if (n === -1) return 'hier';
  return n > 0 ? `dans ${n} j` : `il y a ${-n} j`;
}
export function timeAgo(d?: string | null): string {
  if (!d) return '';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return fmtDate(d);
}
export function fmtMoney(v: number | string | null | undefined, currency = 'EUR', digits?: number): string {
  if (v == null || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency, maximumFractionDigits: digits ?? (Math.abs(n) >= 1000 ? 0 : 2), minimumFractionDigits: digits ?? (Math.abs(n) >= 1000 ? 0 : 2) }).format(n);
}
export const fmtNum = (v: number | string | null | undefined, digits = 0) => (v == null || v === '' ? '—' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(Number(v)));
export const fmtPct = (v: number | null | undefined, digits = 1) => (v == null ? '—' : `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(v * 100)} %`);
export const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase() ?? '')
    .join('');

export type Tone = 'blue' | 'green' | 'amber' | 'red' | 'sky' | 'violet' | '';

export const ORDER_STATUS: Record<string, { label: string; tone: Tone }> = {
  brouillon: { label: 'Brouillon', tone: '' },
  a_valider: { label: 'À valider', tone: 'amber' },
  valide: { label: 'Validée', tone: 'blue' },
  envoye: { label: 'Envoyée', tone: 'blue' },
  confirme: { label: 'Confirmée', tone: 'violet' },
  en_production: { label: 'En production', tone: 'violet' },
  pret: { label: 'Prête', tone: 'sky' },
  charge: { label: 'Chargée', tone: 'sky' },
  en_transit: { label: 'En transit', tone: 'sky' },
  arrive: { label: 'Arrivée', tone: 'green' },
  receptionne: { label: 'Réceptionnée', tone: 'green' },
  cloture: { label: 'Clôturée', tone: 'green' },
  annule: { label: 'Annulée', tone: 'red' },
};
export const CONTAINER_STATUS: Record<string, { label: string; tone: Tone }> = {
  a_planifier: { label: 'À planifier', tone: '' },
  a_booker: { label: 'À booker', tone: 'amber' },
  booke: { label: 'Booké', tone: 'blue' },
  charge: { label: 'Chargé', tone: 'violet' },
  en_transit: { label: 'En mer', tone: 'sky' },
  arrive: { label: 'Arrivé au port', tone: 'sky' },
  dedouane: { label: 'Dédouané', tone: 'green' },
  livre: { label: 'Livré', tone: 'green' },
  receptionne: { label: 'Réceptionné', tone: 'green' },
};
export const DESIGN_STATUS: Record<string, { label: string; tone: Tone }> = {
  a_creer: { label: 'À créer', tone: '' },
  en_cours: { label: 'En cours', tone: 'blue' },
  a_corriger: { label: 'À corriger', tone: 'red' },
  a_valider: { label: 'À valider', tone: 'amber' },
  valide: { label: 'Validé', tone: 'green' },
  transmis_fournisseur: { label: 'Transmis au fournisseur', tone: 'violet' },
  bat_usine_valide: { label: 'BAT usine validé', tone: 'green' },
};
export const DOC_STATUS: Record<string, { label: string; tone: Tone }> = {
  brouillon: { label: 'Brouillon', tone: '' },
  en_validation: { label: 'En validation', tone: 'amber' },
  valide: { label: 'Validé', tone: 'green' },
  refuse: { label: 'Refusé', tone: 'red' },
  archive: { label: 'Archivé', tone: '' },
  corbeille: { label: 'Corbeille', tone: 'red' },
};
export const PRODUCT_STATUS: Record<string, { label: string; tone: Tone }> = {
  idee: { label: 'Idée', tone: '' },
  sourcing: { label: 'Sourcing', tone: 'sky' },
  developpement: { label: 'Développement', tone: 'violet' },
  actif: { label: 'Actif', tone: 'green' },
  arrete: { label: 'Arrêté', tone: 'amber' },
  archive: { label: 'Archivé', tone: '' },
};
export const TASK_STATUS: Record<string, { label: string; tone: Tone }> = {
  a_faire: { label: 'À faire', tone: '' },
  en_cours: { label: 'En cours', tone: 'blue' },
  bloque: { label: 'Bloquée', tone: 'red' },
  fait: { label: 'Faite', tone: 'green' },
  annule: { label: 'Annulée', tone: '' },
};
export const PRIORITY: Record<string, { label: string; tone: Tone }> = {
  basse: { label: 'Basse', tone: '' },
  normale: { label: 'Normale', tone: 'blue' },
  haute: { label: 'Haute', tone: 'amber' },
  critique: { label: 'Critique', tone: 'red' },
};
export const STEP_STATUS: Record<string, { label: string; tone: Tone }> = {
  a_venir: { label: 'À venir', tone: '' },
  en_cours: { label: 'En cours', tone: 'blue' },
  fait: { label: 'Fait', tone: 'green' },
  en_retard: { label: 'En retard', tone: 'red' },
  bloque: { label: 'Bloqué', tone: 'red' },
  sans_objet: { label: 'Sans objet', tone: '' },
};
export const PAYMENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  prevu: { label: 'Prévu', tone: '' },
  demande: { label: 'Demandé', tone: 'amber' },
  valide: { label: 'Validé', tone: 'blue' },
  paye: { label: 'Payé', tone: 'green' },
  annule: { label: 'Annulé', tone: 'red' },
};
export const ENTITY_LINK = (type?: string | null, id?: string | null): string | null => {
  if (!type || !id) return null;
  return (
    ({ product: `/catalogue/${id}`, order: `/commandes/${id}`, container: `/logistique?c=${id}`, design_project: `/design/${id}`, document: `/documents?d=${id}`, supplier: `/fournisseurs/${id}`, task: '/taches' } as Record<string, string>)[type] ?? null
  );
};
