// Conseil du « directeur marketing » de la marque (Claude) : coloris, répartition, assortiment par carton.
// Plateforme : fonction serveur /api/conseil-marketing (photo + fiche + charte de la marque).
// Démo (claude.ai) : Claude de la page, d'après la fiche (sans images).
import { brandOf, type State } from '../data/store';
import type { MarketingAdvice, Product } from '../data/types';
import { remoteEnabled } from '../data/remote';
import { smallPhoto } from './aiPhoto';
import { getBlob } from './files';
import { sampleCap } from './proformaExtract';

export type MarketingFailure = 'not_configured' | 'unavailable' | 'error';
type Body = Omit<MarketingAdvice, 'at' | 'by' | 'brand' | 'withPhoto'>;

function sheet(s: State, p: Product) {
  const brand = brandOf(s.brands, p.brandId);
  const sameRange = s.products.filter((x) => x.id !== p.id && x.brandId === p.brandId && x.rayon === p.rayon).slice(0, 15);
  return {
    name: p.name,
    description: p.description?.fr || p.description?.en || '',
    brand: brand.name,
    brandTagline: brand.tagline,
    brandGuidance: brand.mockupPrompt ?? '',
    rayon: p.rayon,
    collection: p.collection,
    gender: p.gender,
    material: p.material,
    sizes: p.sizes ?? '',
    caseSize: String(p.pcb),
    packType: p.pack.type,
    plannedQty: String(p.targetQty || ''),
    sameBrandSameRayon: sameRange.map((x) => x.name).join(' ; '),
  };
}

const ok = (v: unknown): v is Body => {
  const o = v as Partial<Body> | null;
  return !!o && typeof o.summary === 'string' && Array.isArray(o.colorways) && o.colorways.length > 0;
};

/** Pièces par carton : total exactement égal au colisage (répartition au plus fort reste d'après les parts) */
export function fitCarton(colorways: Body['colorways'], pcb: number): Body['colorways'] {
  const n = Math.max(1, Math.round(pcb || 1));
  // Parts valides (> 0) ; aucune part valide : parts égales. Un coloris à 0 % n'a aucune pièce.
  const valid = colorways.map((c) => (Number.isFinite(c.share) && c.share > 0 ? c.share : 0));
  const weights = valid.some((v) => v > 0) ? valid : colorways.map(() => 1);
  const total = weights.reduce((t, v) => t + v, 0);
  const raw = weights.map((w) => (w / total) * n);
  const out = raw.map(Math.floor);
  let left = n - out.reduce((t, x) => t + x, 0);
  raw
    .map((x, i) => ({ i, r: x - Math.floor(x) }))
    .filter(({ i }) => weights[i] > 0)
    .sort((a, b) => b.r - a.r)
    .forEach(({ i }) => {
      if (left > 0) {
        out[i]++;
        left--;
      }
    });
  return colorways.map((c, i) => ({
    ...c,
    hex: /^#?[0-9a-f]{6}$/i.test(c.hex) ? (c.hex.startsWith('#') ? c.hex : `#${c.hex}`) : '#cccccc',
    share: Math.round((weights[i] / total) * 100),
    perCarton: out[i],
  }));
}

/** Charte de la marque en images (images, et pages des PDF / AI) — 3 au plus */
async function charteImages(s: State, p: Product) {
  const assets = (s.brands.find((b) => b.id === p.brandId)?.assets ?? []).filter((a) => a.kind === 'charte');
  const out: { data: string; type: string }[] = [];
  for (const a of assets) {
    if (out.length >= 3) break;
    if (/^image\//.test(a.type)) {
      const img = await smallPhoto(a.fileId, 1024);
      if (img) out.push(img);
    } else if (a.type === 'application/pdf' || /\.(pdf|ai)$/i.test(a.name)) {
      const blob = await getBlob(a.fileId).catch(() => undefined);
      if (!blob) continue;
      const { pdfPageImages } = await import('./proformaExtract');
      out.push(...(await pdfPageImages(await blob.arrayBuffer(), 2, 1024).catch(() => [])).slice(0, 3 - out.length));
    }
  }
  return out;
}

export async function marketingAdvice(s: State, p: Product): Promise<{ body: Body; withPhoto: boolean } | MarketingFailure> {
  const product = sheet(s, p);
  const sample = await sampleCap();
  if (sample) {
    try {
      const v = await sample.json(
        `Tu es le directeur marketing de la marque ${product.brand} chez JONAS (importateur français, grande distribution). Conseille l'acheteur sur les coloris et l'assortiment à commander pour ce produit, cohérents avec l'univers de la marque.
Renvoie UNIQUEMENT un JSON : {"summary": "…", "target": "…", "colorways": [{"name": "…", "hex": "#RRGGBB", "share": 40, "perCarton": 0, "why": "…"}], "assortment": "…", "trends": ["…"], "avoid": ["…"]}. 3 à 6 coloris, parts totalisant 100 %, colisage ${product.caseSize} pièces par carton. En français, concret, sans chiffres de ventes inventés.
Fiche : ${JSON.stringify(product)}`,
        { modelTier: 'default' },
      );
      return ok(v) ? { body: { ...v, colorways: fitCarton(v.colorways, p.pcb) }, withPhoto: false } : 'error';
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
    const charte = await charteImages(s, p).catch(() => []);
    const r = await fetch('/api/conseil-marketing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ product, photo, charte }),
    });
    if (r.status === 503 || r.status === 404) return 'not_configured';
    if (!r.ok) return 'error';
    const j = (await r.json()) as { advice?: unknown; withPhoto?: boolean };
    return ok(j.advice) ? { body: { ...j.advice, colorways: fitCarton(j.advice.colorways, p.pcb) }, withPhoto: !!j.withPhoto } : 'error';
  } catch {
    return 'error';
  }
}
