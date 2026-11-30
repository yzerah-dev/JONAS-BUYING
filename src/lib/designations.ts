// Désignation produit traduite pour les packs (DE ES IT PL PT RO ET AR) par Claude.
// Plateforme : /api/traduire (mode « designation ») ; démo claude.ai : Claude de la page.
import { remoteEnabled } from '../data/remote';
import type { PackLang } from '../data/types';
import { sampleCap } from './proformaExtract';

export const PACK_LANGS: { id: PackLang; label: string; name: string; rtl?: boolean }[] = [
  { id: 'de', label: 'DE', name: 'Allemand' },
  { id: 'es', label: 'ES', name: 'Espagnol' },
  { id: 'it', label: 'IT', name: 'Italien' },
  { id: 'pl', label: 'PL', name: 'Polonais' },
  { id: 'pt', label: 'PT', name: 'Portugais' },
  { id: 'ro', label: 'RO', name: 'Roumain' },
  { id: 'et', label: 'ET', name: 'Estonien' },
  { id: 'ar', label: 'AR', name: 'Arabe', rtl: true },
];

/** Consigne commune (démo et plateforme) */
export const DESIGNATION_PROMPT = `Tu traduis la désignation d'un produit de grande distribution (bazar, cuisine, maison, beauté, textile…) pour l'imprimer sur son pack.
Traduis la désignation française dans chaque langue demandée : courte, naturelle, comme sur un emballage vendu dans ce pays (pas de traduction mot à mot).
Garde tels quels les chiffres, dimensions, unités (cm, ml, pcs…), marques et références. Arabe en écriture arabe ; estonien = langue estonienne.
Renvoie UNIQUEMENT {"de": "…", "es": "…", "it": "…", "pl": "…", "pt": "…", "ro": "…", "et": "…", "ar": "…"}.`;

export type DesignationResult = Partial<Record<PackLang, string>> | 'not_configured' | 'unavailable' | 'error';

const clean = (v: unknown): Partial<Record<PackLang, string>> | null => {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const out: Partial<Record<PackLang, string>> = {};
  for (const { id } of PACK_LANGS) if (typeof o[id] === 'string' && (o[id] as string).trim()) out[id] = (o[id] as string).trim();
  return Object.keys(out).length >= PACK_LANGS.length - 1 ? out : null;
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
    return clean(((await r.json()) as { texts?: unknown }).texts) ?? 'error';
  } catch {
    return 'error';
  }
}
