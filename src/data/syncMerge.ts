// Base partagée : fusion champ par champ des modifications concurrentes, et reconnaissance de nos propres échos.
// Sans cela, chaque envoi remplace le document entier : une copie un peu ancienne (autre onglet, écho en retard)
// effaçait une modification faite entre-temps (ex. un die cut déposé puis disparu).

/** Texte stable d'une valeur JSON (clés triées) : la base renvoie les objets avec un autre ordre de clés */
export function canonical(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(',')}}`;
}

export const same = (a: unknown, b: unknown) => a === b || canonical(a) === canonical(b);

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Identifiant d'un élément de liste (fichiers, lignes, photos…) */
const keyOf = (v: unknown): string | undefined => {
  if (!isObj(v)) return undefined;
  const k = v.id ?? v.fileId ?? v.productId;
  return typeof k === 'string' || typeof k === 'number' ? String(k) : undefined;
};

/**
 * Fusion à trois : `base` = dernière version commune, `local` = nos changements, `remote` = ceux de quelqu'un d'autre.
 * Ce que seul l'un des deux a changé est gardé ; si les deux ont changé le même champ, notre version l'emporte.
 * Listes d'éléments identifiés (fichiers, photos, lignes) : ajouts et retraits des deux côtés conservés.
 */
export function merge3(base: unknown, local: unknown, remote: unknown): unknown {
  if (same(local, base)) return remote;
  if (same(remote, base) || same(local, remote)) return local;
  if (isObj(local) && isObj(remote)) {
    const b = isObj(base) ? base : {};
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const v = merge3(b[k], local[k], remote[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(local) && Array.isArray(remote) && [...local, ...remote].every((x) => keyOf(x) !== undefined)) {
    const b = Array.isArray(base) ? base : [];
    const bMap = new Map(b.map((x) => [keyOf(x)!, x]));
    const lMap = new Map(local.map((x) => [keyOf(x)!, x]));
    const rKeys = new Set(remote.map((x) => keyOf(x)!));
    const out: unknown[] = [];
    // Ordre de l'autre version, éléments retirés de notre côté enlevés, éléments modifiés fusionnés
    for (const r of remote) {
      const k = keyOf(r)!;
      if (bMap.has(k) && !lMap.has(k)) continue;
      out.push(lMap.has(k) ? merge3(bMap.get(k), lMap.get(k), r) : r);
    }
    // Nos ajouts (absents de la base) qui ne sont pas déjà chez l'autre
    for (const l of local) {
      const k = keyOf(l)!;
      if (!bMap.has(k) && !rKeys.has(k)) out.push(l);
    }
    return out;
  }
  return local;
}

/**
 * Suivi par document de ce que ce navigateur a envoyé, pour reconnaître les échos en temps réel :
 * un écho d'un envoi plus ancien que le dernier ne doit pas écraser l'état local.
 */
export class SyncLedger {
  /** Dernière version connue côté serveur (envoyée par nous, ou reçue) */
  private known = new Map<string, unknown>();
  /** Versions envoyées dont on attend l'écho (texte stable), dans l'ordre */
  private pending = new Map<string, string[]>();
  /** Notre version locale au moment du dernier envoi */
  private lastLocal = new Map<string, unknown>();

  reset(docs: { key: string; data: unknown }[]) {
    this.known.clear();
    this.pending.clear();
    this.lastLocal.clear();
    for (const d of docs) this.known.set(d.key, d.data);
  }

  /** Envoi : `sent` = version fusionnée envoyée, `local` = notre version avant fusion */
  sent(key: string, sent: unknown, local: unknown) {
    this.known.set(key, sent);
    this.lastLocal.set(key, local);
    this.pending.set(key, [...(this.pending.get(key) ?? []), canonical(sent)].slice(-20));
  }

  /**
   * Changement reçu en temps réel. Renvoie `null` pour un écho périmé de nos envois (à ignorer),
   * sinon la version à appliquer à l'état local (fusionnée avec nos changements pas encore envoyés).
   */
  received(key: string, remote: unknown, local: unknown): { apply: unknown } | null {
    const list = this.pending.get(key) ?? [];
    const c = canonical(remote);
    const i = list.indexOf(c);
    if (i >= 0) {
      const latest = i === list.length - 1;
      this.pending.set(key, list.slice(i + 1));
      if (!latest) return null; // écho d'un envoi déjà dépassé
      const base = this.lastLocal.get(key);
      return { apply: local === undefined || remote === null || same(local, base) ? remote : merge3(base, local, remote) };
    }
    // Modification de quelqu'un d'autre : nos changements faits depuis la dernière version commune sont gardés
    const base = list.length ? this.lastLocal.get(key) : this.known.get(key);
    this.known.set(key, remote);
    if (local === undefined || remote === null || base === undefined || same(local, base)) return { apply: remote };
    return { apply: merge3(base, local, remote) };
  }
}

/**
 * Champs qui engagent JONAS : si deux personnes les modifient en même temps, la seconde n'écrase pas la première.
 * Sa modification de ces champs n'est pas enregistrée (la version en base est gardée) et elle est prévenue.
 */
export const GUARDED_FIELDS: Record<string, string[]> = {
  proformas: ['lines', 'etd', 'eta', 'status', 'versions', 'booking', 'depositPaid', 'balancePaid', 'depositAmount', 'balanceDue', 'changeRequests', 'cancelled', 'currency'],
  containers: ['allocations', 'status', 'etdPlanned', 'etdReal', 'etaPlanned', 'etaRevised', 'bookingNo', 'number', 'loading', 'type'],
};
/** Champs surveillés changés des deux côtés, différemment, depuis la dernière version commune */
export function conflictFields(collection: string, base: unknown, local: unknown, remote: unknown): string[] {
  const keys = GUARDED_FIELDS[collection];
  if (!keys || !isObj(local) || !isObj(remote)) return [];
  const b = isObj(base) ? base : {};
  return keys.filter((k) => !same(local[k], b[k]) && !same(remote[k], b[k]) && !same(local[k], remote[k]));
}
/** Fusion pour l'envoi : comme merge3, mais les champs en conflit gardent la version en base */
export function mergeForSend(collection: string, base: unknown, local: unknown, remote: unknown): { data: unknown; conflicts: string[] } {
  const conflicts = conflictFields(collection, base, local, remote);
  const data = merge3(base, local, remote);
  if (!conflicts.length || !isObj(data) || !isObj(remote)) return { data, conflicts };
  const out: Record<string, unknown> = { ...data };
  for (const k of conflicts) {
    if (remote[k] === undefined) delete out[k];
    else out[k] = remote[k];
  }
  return { data: out, conflicts };
}
