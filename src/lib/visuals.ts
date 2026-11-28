// Visuels produit automatiques : fond blanc + ambiance, à partir de la photo principale.
// Plateforme : fonction serveur /api/visuels (OpenAI — création d’images de ChatGPT — ou Photoroom, clé côté Vercel).
// Démo (sans serveur) : aperçu dessiné dans le navigateur, pour voir le fonctionnement.
import { remoteEnabled } from '../data/remote';
import { supabase } from '../data/supabaseSync';
import type { Product, ProductPhoto } from '../data/types';
import { getBlob, newFileId, putBlob, supplierScope } from './files';

export type VisualsResult = { photos: ProductPhoto[]; demo: boolean } | 'not_configured' | 'unavailable' | { error: string };

/** Photo d'origine réduite (1600 px, JPEG) pour l'envoi au serveur */
async function sourceJpeg(blob: Blob, maxSide = 1600): Promise<{ data: string; type: string }> {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.9);
  return { data: url.slice(url.indexOf(',') + 1), type: 'image/jpeg' };
}

const fromBase64 = (data: string, type: string) => {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
};

const canvasBlob = (c: HTMLCanvasElement) => new Promise<Blob>((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('canvas'))), 'image/jpeg', 0.9));

/** Couleur moyenne de la photo (teinte du décor de l'aperçu démo) */
function averageColor(bmp: ImageBitmap): [number, number, number] {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, 16, 16);
  const d = ctx.getImageData(0, 0, 16, 16).data;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
  }
  const n = d.length / 4;
  return [r / n, g / n, b / n];
}

/** Aperçu démo : produit centré sur fond blanc, et posé sur une table dans un décor clair teinté par ses couleurs */
async function demoVisuals(blob: Blob): Promise<{ white: Blob; mood: Blob }> {
  const bmp = await createImageBitmap(blob);
  const S = 1200;
  const fit = (maxW: number, maxH: number) => {
    const k = Math.min(maxW / bmp.width, maxH / bmp.height);
    return [bmp.width * k, bmp.height * k];
  };
  // Fond blanc
  const w = document.createElement('canvas');
  w.width = S;
  w.height = S;
  let ctx = w.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, S, S);
  let [dw, dh] = fit(S * 0.76, S * 0.72);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.10)';
  ctx.filter = 'blur(18px)';
  ctx.beginPath();
  ctx.ellipse(S / 2, (S + dh) / 2 + 8, dw * 0.42, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.drawImage(bmp, (S - dw) / 2, (S - dh) / 2 - 10, dw, dh);
  // Ambiance
  const m = document.createElement('canvas');
  m.width = S;
  m.height = S;
  ctx = m.getContext('2d')!;
  const [r, g, b] = averageColor(bmp);
  const tint = (k: number, a = 1) => `rgba(${Math.round(255 - (255 - r) * k)}, ${Math.round(255 - (255 - g) * k)}, ${Math.round(255 - (255 - b) * k)}, ${a})`;
  const wall = ctx.createLinearGradient(0, 0, S, S * 0.7);
  wall.addColorStop(0, tint(0.12));
  wall.addColorStop(1, tint(0.3));
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, S, S);
  // Lumière de fenêtre
  const light = ctx.createRadialGradient(S * 0.25, S * 0.2, 20, S * 0.25, S * 0.2, S * 0.7);
  light.addColorStop(0, 'rgba(255,255,255,0.75)');
  light.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, S, S);
  // Table en bois clair
  const top = S * 0.66;
  const wood = ctx.createLinearGradient(0, top, 0, S);
  wood.addColorStop(0, '#e9d6bd');
  wood.addColorStop(1, '#cfb291');
  ctx.fillStyle = wood;
  ctx.fillRect(0, top, S, S - top);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(0, top, S, 4);
  [dw, dh] = fit(S * 0.5, S * 0.5);
  const x = (S - dw) / 2;
  const y = top + S * 0.06 - dh;
  ctx.save();
  ctx.fillStyle = 'rgba(60,40,20,0.28)';
  ctx.filter = 'blur(16px)';
  ctx.beginPath();
  ctx.ellipse(S / 2, top + S * 0.065, dw * 0.45, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Produit : fond clair de la photo fondu dans le décor (aperçu, sans détourage)
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(bmp, x, y, dw, dh);
  ctx.restore();
  // Vignettage
  const v = ctx.createRadialGradient(S / 2, S / 2, S * 0.35, S / 2, S / 2, S * 0.8);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, S, S);
  return { white: await canvasBlob(w), mood: await canvasBlob(m) };
}

/** Crée les deux visuels d'un produit et les range dans l'espace de son fournisseur */
export async function createVisuals(p: Product): Promise<VisualsResult> {
  const src = p.photo;
  if (!src) return { error: 'pas de photo' };
  const blob = await getBlob(src.fileId);
  if (!blob) return { error: 'photo introuvable' };
  let white: Blob;
  let mood: Blob;
  let demo = false;
  if (remoteEnabled()) {
    const { data } = await supabase().auth.getSession();
    const token = data.session?.access_token;
    if (!token) return 'unavailable';
    const r = await fetch('/api/visuels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ photo: await sourceJpeg(blob), name: p.name, rayon: p.rayon }),
    });
    if (r.status === 503 || r.status === 404) return 'not_configured';
    if (!r.ok) return { error: `service indisponible (${r.status})` };
    const j = (await r.json()) as { white: { data: string; type: string }; mood: { data: string; type: string } };
    white = fromBase64(j.white.data, j.white.type);
    mood = fromBase64(j.mood.data, j.mood.type);
  } else {
    ({ white, mood } = await demoVisuals(blob));
    demo = true;
  }
  const scope = supplierScope(p.supplierId);
  const wId = newFileId(scope, 'visuel-fond-blanc', 0);
  const mId = newFileId(scope, 'visuel-ambiance', 1);
  await putBlob(wId, white);
  await putBlob(mId, mood);
  return {
    demo,
    photos: [
      { fileId: wId, mime: white.type || 'image/jpeg', kind: 'blanc' },
      { fileId: mId, mime: mood.type || 'image/jpeg', kind: 'ambiance' },
    ],
  };
}
