// « Recherche IA » d'un produit (douane et normes) par Claude, d'après sa photo et sa fiche.
// Plateforme : fonction serveur /api/recherche-ia. Démo (claude.ai) : Claude de la page, d'après la fiche (sans photo).
import { brandOf, byId, familleOptions, listValues, sousFamilleOptions, sousSousFamilleOptions, type State } from '../data/store';
import type { AiResearch, Product } from '../data/types';
import { remoteEnabled } from '../data/remote';
import { smallPhoto } from './aiPhoto';
import { sampleCap } from './proformaExtract';

export type ResearchFailure = 'not_configured' | 'unavailable' | 'error';
type Body = Omit<AiResearch, 'at' | 'by' | 'withPhoto'>;

function sheet(s: State, p: Product) {
  const sup = byId(s.suppliers, p.supplierId);
  return {
    name: p.name,
    descriptionEn: p.description?.en ?? '',
    descriptionFr: p.description?.fr ?? '',
    brand: brandOf(s.brands, p.brandId).name,
    rayon: p.rayon,
    material: p.material,
    supplierCountry: sup?.country ?? 'Chine',
    supplierRef: p.supplierRef ?? '',
  };
}

/** Plafond de chemins envoyés à Claude (l'arborescence JONAS en 4 niveaux en compte environ 850) */
export const MAX_CLASSES = 1500;
/** Classements possibles « Rayon > Famille > Sous-famille > Sous-sous-famille » (arborescence des Paramètres d'abord, puis valeurs déjà utilisées) */
export function classPaths(s: State): string[] {
  const out: string[] = [];
  for (const r of [...new Set([...Object.keys(s.settings.classTree ?? {}), ...listValues(s, 'rayon')])].filter(Boolean))
    for (const f of familleOptions(s, r).filter(Boolean)) {
      const sf = sousFamilleOptions(s, r, f).filter(Boolean);
      if (!sf.length) out.push(`${r} > ${f}`);
      for (const x of sf) {
        const leaves = sousSousFamilleOptions(s, r, f, x).filter(Boolean);
        if (!leaves.length) out.push(`${r} > ${f} > ${x}`);
        for (const l of leaves) out.push(`${r} > ${f} > ${x} > ${l}`);
      }
    }
  return out.slice(0, MAX_CLASSES);
}
/** Classement proposé gardé seulement s'il existe dans l'arborescence */
export function validClass(s: State, c: unknown): AiResearch['classification'] {
  const o = c as { rayon?: unknown; famille?: unknown; sousFamille?: unknown; sousSousFamille?: unknown } | null;
  const r = String(o?.rayon ?? '').trim();
  const f = String(o?.famille ?? '').trim();
  const sf = String(o?.sousFamille ?? '').trim();
  const l = String(o?.sousSousFamille ?? '').trim();
  if (!r || !f || !familleOptions(s, r).includes(f)) return undefined;
  const okSf = sf && sousFamilleOptions(s, r, f).includes(sf) ? sf : '';
  return { rayon: r, famille: f, sousFamille: okSf, sousSousFamille: okSf && l && sousSousFamilleOptions(s, r, f, okSf).includes(l) ? l : '' };
}

/** Réponse de Claude remise en forme (nombres, listes) ; null si inexploitable */
export function cleanResearch(v: unknown): Body | null {
  const o = v as Partial<Body> | null;
  if (!o || typeof o.designationFr !== 'string') return null;
  const n = (x: unknown) => {
    const v =
      typeof x === 'number'
        ? x
        : Number(
            String(x ?? '')
              .replace(',', '.')
              .replace(/[^\d.]/g, ''),
          );
    return Number.isFinite(v) ? v : 0;
  };
  const strs = (x: unknown) => (Array.isArray(x) ? x.map((e) => String(e)).filter(Boolean) : []);
  return {
    designationFr: o.designationFr,
    designationEn: String(o.designationEn ?? ''),
    material: String(o.material ?? ''),
    hs: String(o.hs ?? '')
      .replace(/\D/g, '')
      .slice(0, 10),
    hsLabel: String(o.hsLabel ?? ''),
    dutyFr: n(o.dutyFr),
    antidumping: n(o.antidumping),
    dutyNote: String(o.dutyNote ?? ''),
    norms: Array.isArray(o.norms) ? o.norms.map((x) => ({ name: String(x?.name ?? ''), why: String(x?.why ?? '') })).filter((x) => x.name) : [],
    markings: strs(o.markings),
    documents: strs(o.documents),
    warnings: strs(o.warnings),
  };
}

export async function aiResearch(s: State, p: Product): Promise<{ body: Body; withPhoto: boolean } | ResearchFailure> {
  const product = sheet(s, p);
  const sample = await sampleCap();
  if (sample) {
    try {
      const v = await sample.json(
        `Tu es expert en douane (nomenclature combinée UE) et en conformité des produits non alimentaires importés de Chine en France (importateur : JONAS INTERNATIONAL). Fais la recherche pour ce produit d'après sa fiche (pas de photo ici : le signaler dans "dutyNote").
Renvoie UNIQUEMENT un JSON : {"designationFr": "…", "designationEn": "…", "material": "…", "hs": "8 chiffres", "hsLabel": "…", "dutyFr": 0, "antidumping": 0, "dutyNote": "…", "norms": [{"name": "…", "why": "…"}], "markings": ["…"], "documents": ["…"], "warnings": ["…"], "classification": {"rayon": "…", "famille": "…", "sousFamille": "…", "sousSousFamille": "…"}}. En français.
"classification" : choisie UNIQUEMENT dans cette liste (libellés exacts, vide si rien ne convient) :
${classPaths(s).join('\n') || '(aucun)'}
Fiche : ${JSON.stringify(product)}`,
        { modelTier: 'default' },
      );
      const body = cleanResearch(v);
      return body ? { body: { ...body, classification: validClass(s, (v as { classification?: unknown }).classification) }, withPhoto: false } : 'error';
    } catch {
      return 'error';
    }
  }
  if (!remoteEnabled()) return 'unavailable';
  try {
    const { supabase } = await import('../data/supabaseSync');
    const token = (await supabase().auth.getSession()).data.session?.access_token;
    if (!token) return 'unavailable';
    const photo = p.photo ? await smallPhoto(p.photo.fileId) : null;
    const r = await fetch('/api/recherche-ia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ product, photo, classes: classPaths(s) }),
    });
    if (r.status === 503 || r.status === 404) return 'not_configured';
    if (!r.ok) return 'error';
    const j = (await r.json()) as { research?: { classification?: unknown }; withPhoto?: boolean };
    const body = cleanResearch(j.research);
    return body ? { body: { ...body, classification: validClass(s, j.research?.classification) }, withPhoto: !!j.withPhoto } : 'error';
  } catch {
    return 'error';
  }
}
