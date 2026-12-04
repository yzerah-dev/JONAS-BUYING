// Synchronisation avec la base partagée (Supabase).
// L'état de l'application est rangé en documents par collection (table « docs »). Après chaque action,
// on envoie seulement les objets modifiés ; les modifications des autres utilisateurs arrivent en temps réel.
// Sans configuration (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY), l'application reste en mode démo (navigateur).
import type { State } from './store';
import type { Quotation, SupplierCart } from './types';

/** Les offres de prix sont rangées dans la collection « products » (mêmes règles d'accès), marquées kind = 'quotation' */
const isQuote = (data: unknown) => (data as { kind?: string } | null)?.kind === 'quotation';
const isQuoteId = (id: string) => id.startsWith('Q-');
/** Les paniers fournisseur sont rangés dans la collection « users » (lue par l'équipe JONAS seulement), kind = 'cart' */
const isCart = (data: unknown) => (data as { kind?: string } | null)?.kind === 'cart';
const isCartId = (id: string) => id.startsWith('CART-');

export type Collection = 'suppliers' | 'brands' | 'products' | 'proformas' | 'containers' | 'users' | 'journal' | 'settings';
export const ARRAY_COLLECTIONS = ['suppliers', 'brands', 'products', 'proformas', 'containers', 'users', 'journal'] as const;
type ArrayCollection = (typeof ARRAY_COLLECTIONS)[number];

export interface Doc {
  collection: Collection;
  id: string;
  data: unknown;
}

export const remoteConfig = {
  url: (import.meta.env?.VITE_SUPABASE_URL as string | undefined) ?? '',
  key: (import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '',
};
export const remoteEnabled = () => !!(remoteConfig.url && remoteConfig.key);

/** Identifiant d'un objet dans sa collection (le journal n'a qu'un compteur local : on le rend unique) */
export function docId(collection: ArrayCollection, item: unknown): string {
  const o = item as { id: string | number; at?: string; user?: string };
  return collection === 'journal' ? `${o.at}~${o.user}~${o.id}` : String(o.id);
}

/** Données d'un document dans l'état (undefined s'il n'y est pas) */
export function docData(s: State, collection: Collection, id: string): unknown {
  if (collection === 'settings') return s.settings;
  if (collection === 'products') {
    const q = (s.quotations ?? []).find((x) => x.id === id);
    if (q) return q;
  }
  if (collection === 'users' && isCartId(id)) return (s.carts ?? []).find((x) => x.id === id);
  if (!(ARRAY_COLLECTIONS as readonly string[]).includes(collection)) return undefined;
  return (s[collection as ArrayCollection] as unknown[]).find((x) => docId(collection as ArrayCollection, x) === id);
}

/** État complet → documents */
export function toDocs(s: State): Doc[] {
  const out: Doc[] = [];
  for (const c of ARRAY_COLLECTIONS) for (const item of s[c] as unknown[]) out.push({ collection: c, id: docId(c, item), data: item });
  for (const q of s.quotations ?? []) out.push({ collection: 'products', id: q.id, data: q });
  for (const c of s.carts ?? []) out.push({ collection: 'users', id: c.id, data: c });
  out.push({ collection: 'settings', id: 'main', data: s.settings });
  return out;
}

/** Documents → état (l'utilisateur courant et ce qui n'est pas en base viennent de `base`) */
export function fromDocs(docs: Doc[], base: State): State {
  const next = { ...base } as State;
  for (const c of ARRAY_COLLECTIONS) {
    const items = docs.filter((d) => d.collection === c && !isQuote(d.data) && !isCart(d.data)).map((d) => d.data);
    (next as unknown as Record<string, unknown[]>)[c] = items;
  }
  next.quotations = docs.filter((d) => d.collection === 'products' && isQuote(d.data)).map((d) => d.data as Quotation);
  next.carts = docs.filter((d) => d.collection === 'users' && isCart(d.data)).map((d) => d.data as SupplierCart);
  next.journal = [...next.journal].sort((a, b) => b.at.localeCompare(a.at));
  const settings = docs.find((d) => d.collection === 'settings' && d.id === 'main');
  if (settings) next.settings = { ...base.settings, ...(settings.data as State['settings']) };
  return next;
}

/**
 * Différences entre deux états : le réducteur recrée les objets modifiés (mapPF, mapC…),
 * donc un objet inchangé garde la même référence. On compare les références, objet par objet.
 */
export function diffState(prev: State, next: State): { upserts: Doc[]; deletes: { collection: Collection; id: string }[] } {
  const upserts: Doc[] = [];
  const deletes: { collection: Collection; id: string }[] = [];
  for (const c of ARRAY_COLLECTIONS) {
    const before = prev[c] as unknown[];
    const after = next[c] as unknown[];
    if (before === after) continue;
    const old = new Map(before.map((x) => [docId(c, x), x]));
    const seen = new Set<string>();
    for (const item of after) {
      const id = docId(c, item);
      seen.add(id);
      if (old.get(id) !== item) upserts.push({ collection: c, id, data: item });
    }
    // Journal en ajout seul dans la base : les entrées anciennes retirées de l'affichage restent en base
    if (c !== 'journal') for (const id of old.keys()) if (!seen.has(id)) deletes.push({ collection: c, id });
  }
  const qBefore = prev.quotations ?? [];
  const qAfter = next.quotations ?? [];
  if (qBefore !== qAfter) {
    const old = new Map(qBefore.map((q) => [q.id, q]));
    const seen = new Set<string>();
    for (const q of qAfter) {
      seen.add(q.id);
      if (old.get(q.id) !== q) upserts.push({ collection: 'products', id: q.id, data: q });
    }
    for (const id of old.keys()) if (!seen.has(id)) deletes.push({ collection: 'products', id });
  }
  const cBefore = prev.carts ?? [];
  const cAfter = next.carts ?? [];
  if (cBefore !== cAfter) {
    const old = new Map(cBefore.map((c) => [c.id, c]));
    const seen = new Set<string>();
    for (const c of cAfter) {
      seen.add(c.id);
      if (old.get(c.id) !== c) upserts.push({ collection: 'users', id: c.id, data: c });
    }
    for (const id of old.keys()) if (!seen.has(id)) deletes.push({ collection: 'users', id });
  }
  // Comparaison du contenu : une modification reçue recrée l'objet paramètres ; sans ça, deux onglets se le renvoient sans fin
  if (prev.settings !== next.settings && JSON.stringify(prev.settings) !== JSON.stringify(next.settings)) upserts.push({ collection: 'settings', id: 'main', data: next.settings });
  return { upserts, deletes };
}

/** Modification reçue en temps réel (autre utilisateur) → état */
export function applyRemoteChange(s: State, change: { collection: Collection; id: string; data: unknown | null }): State {
  if (change.collection === 'settings') return change.data ? { ...s, settings: { ...s.settings, ...(change.data as State['settings']) } } : s;
  if (change.collection === 'products' && (isQuote(change.data) || (change.data === null && isQuoteId(change.id)))) {
    const items = s.quotations ?? [];
    const rest = items.filter((q) => q.id !== change.id);
    if (change.data === null) return rest.length === items.length ? s : { ...s, quotations: rest };
    const i = items.findIndex((q) => q.id === change.id);
    const data = change.data as Quotation;
    return { ...s, quotations: i < 0 ? [data, ...items] : items.map((q, j) => (j === i ? data : q)) };
  }
  if (change.collection === 'users' && (isCart(change.data) || (change.data === null && isCartId(change.id)))) {
    const items = s.carts ?? [];
    const rest = items.filter((x) => x.id !== change.id);
    if (change.data === null) return rest.length === items.length ? s : { ...s, carts: rest };
    const data = change.data as SupplierCart;
    return { ...s, carts: items.some((x) => x.id === change.id) ? items.map((x) => (x.id === change.id ? data : x)) : [...items, data] };
  }
  const c = change.collection as ArrayCollection;
  const items = s[c] as unknown[];
  const rest = items.filter((x) => docId(c, x) !== change.id);
  if (change.data === null) return rest.length === items.length ? s : ({ ...s, [c]: rest } as State);
  const i = items.findIndex((x) => docId(c, x) === change.id);
  const list = i < 0 ? (c === 'journal' ? [change.data, ...items] : [...items, change.data]) : items.map((x, j) => (j === i ? change.data : x));
  return { ...s, [c]: list } as State;
}
