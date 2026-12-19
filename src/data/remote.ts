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

export type Collection = 'suppliers' | 'brands' | 'products' | 'proformas' | 'containers' | 'users' | 'journal' | 'settings' | 'private';

/**
 * Données réservées à l'équipe JONAS, rangées à part (collection « private », id « products:REF ») : la base ne les envoie
 * jamais à un fournisseur ni à un transitaire (règles d'accès : collection absente de leurs droits de lecture).
 * Produits : éléments du prix de revient (douane, fret), grille de prix de vente, recherche IA (douane, prix observés).
 * Conteneurs : client destinataire, sa référence, nom donné par JONAS (souvent le client), documents de vente FOB.
 */
export const PRIVATE_KEYS = {
  products: ['customs', 'priceGrid', 'aiResearch'],
  containers: ['client', 'clientRef', 'label', 'fob'],
} as const;
type PrivateCollection = keyof typeof PRIVATE_KEYS;
const isPrivateCol = (c: string): c is PrivateCollection => c === 'products' || c === 'containers';
const privId = (c: PrivateCollection, id: string) => `${c}:${id}`;
/** Sépare un objet en partie publique (document principal) et partie réservée (null si vide) */
export function splitPrivate(c: string, item: unknown): { pub: unknown; priv: Record<string, unknown> | null } {
  if (!isPrivateCol(c) || !item || typeof item !== 'object' || isQuote(item)) return { pub: item, priv: null };
  const o = item as Record<string, unknown>;
  const keys = PRIVATE_KEYS[c] as readonly string[];
  if (!keys.some((k) => o[k] !== undefined)) return { pub: item, priv: null };
  const pub: Record<string, unknown> = {};
  const priv: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o))
    if (keys.includes(k)) {
      if (v !== undefined) priv[k] = v;
    } else pub[k] = v;
  return { pub, priv: Object.keys(priv).length ? priv : null };
}
const samePriv = (a: Record<string, unknown> | null, b: Record<string, unknown> | null) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Réintègre la partie réservée reçue dans l'objet (sans elle, on garde celle déjà connue localement) */
function withPrivate(item: unknown, priv: unknown): unknown {
  if (!priv || typeof priv !== 'object' || !item || typeof item !== 'object') return item;
  return { ...(item as object), ...(priv as object) };
}
/** Partie réservée déjà connue d'un objet local (gardée quand le document principal change) */
function keepPrivate(c: string, local: unknown, incoming: unknown): unknown {
  if (!isPrivateCol(c) || !local || typeof local !== 'object' || !incoming || typeof incoming !== 'object' || isQuote(incoming)) return incoming;
  const o = local as Record<string, unknown>;
  const keep: Record<string, unknown> = {};
  for (const k of PRIVATE_KEYS[c] as readonly string[]) if (o[k] !== undefined && (incoming as Record<string, unknown>)[k] === undefined) keep[k] = o[k];
  return Object.keys(keep).length ? { ...(incoming as object), ...keep } : incoming;
}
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
  // Partie réservée d'un produit / conteneur ; document principal : sans elle (comme en base)
  if (collection === 'private') {
    const [pc, ...rest] = id.split(':');
    if (!isPrivateCol(pc)) return undefined;
    const item = (s[pc] as unknown[]).find((x) => docId(pc, x) === rest.join(':'));
    return item === undefined ? undefined : (splitPrivate(pc, item).priv ?? undefined);
  }
  if (isPrivateCol(collection)) {
    const q = collection === 'products' ? (s.quotations ?? []).find((x) => x.id === id) : undefined;
    if (q) return q;
    const item = (s[collection] as unknown[]).find((x) => docId(collection, x) === id);
    return item === undefined ? undefined : splitPrivate(collection, item).pub;
  }
  if (collection === 'users' && isCartId(id)) return (s.carts ?? []).find((x) => x.id === id);
  if (!(ARRAY_COLLECTIONS as readonly string[]).includes(collection)) return undefined;
  return (s[collection as ArrayCollection] as unknown[]).find((x) => docId(collection as ArrayCollection, x) === id);
}

/** État complet → documents */
export function toDocs(s: State): Doc[] {
  const out: Doc[] = [];
  for (const c of ARRAY_COLLECTIONS)
    for (const item of s[c] as unknown[]) {
      const id = docId(c, item);
      const { pub, priv } = splitPrivate(c, item);
      out.push({ collection: c, id, data: pub });
      if (priv && isPrivateCol(c)) out.push({ collection: 'private', id: privId(c, id), data: priv });
    }
  for (const q of s.quotations ?? []) out.push({ collection: 'products', id: q.id, data: q });
  for (const c of s.carts ?? []) out.push({ collection: 'users', id: c.id, data: c });
  out.push({ collection: 'settings', id: 'main', data: s.settings });
  return out;
}

/** Documents → état (l'utilisateur courant et ce qui n'est pas en base viennent de `base`) */
export function fromDocs(docs: Doc[], base: State): State {
  const next = { ...base } as State;
  const priv = new Map(docs.filter((d) => d.collection === 'private').map((d) => [d.id, d.data]));
  for (const c of ARRAY_COLLECTIONS) {
    const items = docs.filter((d) => d.collection === c && !isQuote(d.data) && !isCart(d.data)).map((d) => (isPrivateCol(c) ? withPrivate(d.data, priv.get(privId(c, d.id))) : d.data));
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
      const was = old.get(id);
      if (was === item) continue;
      const { pub, priv } = splitPrivate(c, item);
      const before = was === undefined ? { pub: undefined, priv: null } : splitPrivate(c, was);
      if (was === undefined || JSON.stringify(before.pub) !== JSON.stringify(pub)) upserts.push({ collection: c, id, data: pub });
      // Partie réservée : envoyée seulement si elle change (un fournisseur ne l'a jamais : rien n'est envoyé)
      if (isPrivateCol(c) && !samePriv(before.priv, priv)) {
        if (priv) upserts.push({ collection: 'private', id: privId(c, id), data: priv });
        else deletes.push({ collection: 'private', id: privId(c, id) });
      }
    }
    // Journal en ajout seul dans la base : les entrées anciennes retirées de l'affichage restent en base
    if (c !== 'journal')
      for (const [id, was] of old) {
        if (seen.has(id)) continue;
        deletes.push({ collection: c, id });
        if (isPrivateCol(c) && splitPrivate(c, was).priv) deletes.push({ collection: 'private', id: privId(c, id) });
      }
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
  // Partie réservée d'un produit / conteneur (équipe JONAS seulement) : fusionnée dans l'objet
  if (change.collection === 'private') {
    const [pc, ...rest] = change.id.split(':');
    const pid = rest.join(':');
    if (!isPrivateCol(pc)) return s;
    const items = s[pc] as unknown[];
    const i = items.findIndex((x) => docId(pc, x) === pid);
    if (i < 0) return s;
    const base = { ...(items[i] as Record<string, unknown>) };
    for (const k of PRIVATE_KEYS[pc] as readonly string[]) delete base[k];
    const merged = change.data ? { ...base, ...(change.data as object) } : base;
    return { ...s, [pc]: items.map((x, j) => (j === i ? merged : x)) } as State;
  }
  const c = change.collection as ArrayCollection;
  const items = s[c] as unknown[];
  const rest = items.filter((x) => docId(c, x) !== change.id);
  if (change.data === null) return rest.length === items.length ? s : ({ ...s, [c]: rest } as State);
  const i = items.findIndex((x) => docId(c, x) === change.id);
  // Document principal reçu (sans la partie réservée) : on garde celle connue localement
  const data = i < 0 ? change.data : keepPrivate(c, items[i], change.data);
  const list = i < 0 ? (c === 'journal' ? [data, ...items] : [...items, data]) : items.map((x, j) => (j === i ? data : x));
  return { ...s, [c]: list } as State;
}
