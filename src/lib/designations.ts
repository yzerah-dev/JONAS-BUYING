// Désignation produit traduite pour les packs (EN NL DE ES IT PL PT RO ET AR) par Claude : complète et courte.
// Plateforme : /api/traduire (mode « designation ») ; démo claude.ai : Claude de la page.
import { remoteEnabled } from '../data/remote';
import type { PackLang, ShortLang } from '../data/types';
import { sampleCap } from './proformaExtract';

/** Désignation courte : longueur maximale (étiquette, ticket de caisse), espaces compris */
export const SHORT_MAX = 30;

export const PACK_LANGS: { id: PackLang; label: string; name: string; rtl?: boolean }[] = [
  { id: 'en', label: 'EN', name: 'Anglais' },
  { id: 'nl', label: 'NL', name: 'Néerlandais' },
  { id: 'de', label: 'DE', name: 'Allemand' },
  { id: 'es', label: 'ES', name: 'Espagnol' },
  { id: 'it', label: 'IT', name: 'Italien' },
  { id: 'pl', label: 'PL', name: 'Polonais' },
  { id: 'pt', label: 'PT', name: 'Portugais' },
  { id: 'ro', label: 'RO', name: 'Roumain' },
  { id: 'et', label: 'ET', name: 'Estonien' },
  { id: 'ar', label: 'AR', name: 'Arabe', rtl: true },
];

/** Langues de la désignation courte : le français en plus */
export const SHORT_LANGS: { id: ShortLang; label: string; name: string; rtl?: boolean }[] = [{ id: 'fr', label: 'FR', name: 'Français' }, ...PACK_LANGS];

/** Consigne commune (démo et plateforme) */
export const DESIGNATION_PROMPT = `Tu traduis la désignation d'un produit de grande distribution (bazar, cuisine, maison, beauté, textile…) pour l'imprimer sur son pack.
Pour chaque langue, donne deux désignations, naturelles, comme sur un emballage vendu dans ce pays (pas de traduction mot à mot) :
- complète (full) : toute la désignation française traduite (produit, matière, dimensions, quantité, coloris…) ;
- courte (short) : ${SHORT_MAX} caractères maximum, espaces compris, pour l'étiquette et le ticket de caisse (l'essentiel, abréviations courantes du pays permises). Le français aussi a sa courte.
Garde tels quels les chiffres, dimensions, unités (cm, ml, pcs…), marques et références. Arabe en écriture arabe ; estonien = langue estonienne ; nl = néerlandais.
Renvoie UNIQUEMENT {"full": {"en": "…", "nl": "…", "de": "…", "es": "…", "it": "…", "pl": "…", "pt": "…", "ro": "…", "et": "…", "ar": "…"}, "short": {"fr": "…", "en": "…", "nl": "…", "de": "…", "es": "…", "it": "…", "pl": "…", "pt": "…", "ro": "…", "et": "…", "ar": "…"}}.`;

export type DesignationTexts = { texts: Partial<Record<PackLang, string>>; short?: Partial<Record<ShortLang, string>> };
export type DesignationResult = DesignationTexts | 'not_configured' | 'unavailable' | 'error';

const pick = <L extends string>(o: unknown, langs: { id: L }[]): Partial<Record<L, string>> => {
  const out: Partial<Record<L, string>> = {};
  if (!o || typeof o !== 'object') return out;
  const r = o as Record<string, unknown>;
  for (const { id } of langs) if (typeof r[id] === 'string' && (r[id] as string).trim()) out[id] = (r[id] as string).trim();
  return out;
};

/** Réponse lue : { full, short } (ou l'ancienne forme, langues à plat = complètes) ; au plus une langue complète manquante */
const clean = (v: unknown, extraShort?: unknown): DesignationTexts | null => {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const nested = typeof o.full === 'object' && o.full !== null;
  const texts = pick(nested ? o.full : o, PACK_LANGS);
  if (Object.keys(texts).length < PACK_LANGS.length - 1) return null;
  const short = pick(nested ? o.short : extraShort, SHORT_LANGS);
  return { texts, ...(Object.keys(short).length ? { short } : {}) };
};

/** Traductions de la désignation (français), avec le texte anglais du fournisseur comme aide */
export async function translateDesignation(name: string, en?: string): Promise<DesignationResult> {
  const sample = await sampleCap();
  if (sample) {
    try {
      const v = await sample.json(`${DESIGNATION_PROMPT}\nDésignation française : ${JSON.stringify(name)}${en ? `\nTexte anglais du fournisseur (aide) : ${JSON.stringify(en.slice(0, 400))}` : ''}`, {
        modelTier: 'default',
      });
      return clean(v) ?? 'error';
    } catch {
      return 'error';
    }
  }
  if (!remoteEnabled()) return 'unavailable';
  try {
    const { supabase } = await import('../data/supabaseSync');
    const token = (await supabase().auth.getSession()).data.session?.access_token;
    if (!token) return 'unavailable';
    const r = await fetch('/api/traduire', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ kind: 'designation', text: name, en: en?.slice(0, 400) }),
    });
    if (r.status === 503 || r.status === 404) return 'not_configured';
    if (!r.ok) return 'error';
    const body = (await r.json()) as { texts?: unknown; short?: unknown };
    return clean(body.texts, body.short) ?? 'error';
  } catch {
    return 'error';
  }
}
