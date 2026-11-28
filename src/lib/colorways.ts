// Images du produit dans chaque coloris conseillé par le directeur marketing de la marque.
// Plateforme : fonction serveur /api/coloris (création d'images OpenAI / ChatGPT, seule la couleur change).
// Démo (sans serveur) : aperçu dessiné dans le navigateur (photo recolorée par mélange « couleur »).
import { remoteEnabled } from '../data/remote';
import { supabase } from '../data/supabaseSync';
import type { Product, ProductPhoto } from '../data/types';
import { getBlob, newFileId, putBlob, supplierScope } from './files';
import { canvasBlob, fromBase64, sourceJpeg } from './visuals';

export type ColorwayResult = { images: (ProductPhoto | null)[]; demo: boolean } | 'not_configured' | 'unavailable' | { error: string };

/** Aperçu démo : la photo prend la teinte du coloris (le blanc reste blanc), centrée sur fond blanc */
async function demoRecolor(blob: Blob, hex: string): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const S = 900;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, S, S);
  const k = Math.min((S * 0.8) / bmp.width, (S * 0.8) / bmp.height);
  const w = bmp.width * k;
  const h = bmp.height * k;
  ctx.drawImage(bmp, (S - w) / 2, (S - h) / 2, w, h);
  ctx.globalCompositeOperation = 'color';
  ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#888888';
  ctx.fillRect((S - w) / 2, (S - h) / 2, w, h);
  ctx.globalCompositeOperation = 'source-over';
  return canvasBlob(c);
}

/** Crée l'image de chaque coloris (dans l'ordre du conseil) et la range dans l'espace du fournisseur */
export async function createColorwayImages(p: Product): Promise<ColorwayResult> {
  const advice = p.marketing;
  if (!advice || !p.photo) return { error: 'pas de photo' };
  const blob = await getBlob(p.photo.fileId);
  if (!blob) return { error: 'photo introuvable' };
  let blobs: (Blob | null)[];
  let demo = false;
  if (remoteEnabled()) {
    const { data } = await supabase().auth.getSession();
    const token = data.session?.access_token;
    if (!token) return 'unavailable';
    const r = await fetch('/api/coloris', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ photo: await sourceJpeg(blob), name: p.name, colors: advice.colorways.map((c) => ({ name: c.name, hex: c.hex })) }),
    });
    if (r.status === 503 || r.status === 404) return 'not_configured';
    if (!r.ok) return { error: `service indisponible (${r.status})` };
    const j = (await r.json()) as { images: ({ data: string; type: string } | null)[] };
    blobs = advice.colorways.map((_, i) => (j.images[i] ? fromBase64(j.images[i]!.data, j.images[i]!.type) : null));
  } else {
    blobs = await Promise.all(advice.colorways.map((c) => demoRecolor(blob, c.hex).catch(() => null)));
    demo = true;
  }
  const scope = supplierScope(p.supplierId);
  const images: (ProductPhoto | null)[] = [];
  for (const [i, b] of blobs.entries()) {
    if (!b) {
      images.push(null);
      continue;
    }
    const fileId = newFileId(scope, `coloris-${advice.colorways[i].name.replace(/[^\w-]+/g, '-').toLowerCase()}`, i);
    await putBlob(fileId, b);
    images.push({ fileId, mime: b.type || 'image/jpeg' });
  }
  return { images, demo };
}
