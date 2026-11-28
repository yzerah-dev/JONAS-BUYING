// Visuels produit automatiques, à partir de la photo principale : fond blanc, ambiance, et mockup du produit
// habillé dans la charte graphique de sa marque (ChatGPT, d'après la charte et les packs de l'espace marque).
// Plateforme : fonction serveur /api/visuels (OpenAI — création d’images de ChatGPT — ou Photoroom, clé côté Vercel).
// Démo (sans serveur) : aperçu dessiné dans le navigateur, pour voir le fonctionnement.
import { remoteEnabled } from '../data/remote';
import { supabase } from '../data/supabaseSync';
import type { Brand, Product, ProductPhoto, Settings } from '../data/types';
import { promptsFor } from './visualPrompts';
import { getBlob, newFileId, putBlob, supplierScope } from './files';

export type VisualsResult = { photos: ProductPhoto[]; demo: boolean } | 'not_configured' | 'unavailable' | { error: string };

/** Photo d'origine réduite (1600 px, JPEG) pour l'envoi au serveur */
export async function sourceJpeg(blob: Blob, maxSide = 1280): Promise<{ data: string; type: string }> {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  // Qualité 0,85 : photo + références restent sous la limite Vercel de 4,5 Mo par requête
  const url = c.toDataURL('image/jpeg', 0.85);
  return { data: url.slice(url.indexOf(',') + 1), type: 'image/jpeg' };
}

export const fromBase64 = (data: string, type: string) => {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
};

export const canvasBlob = (c: HTMLCanvasElement) => new Promise<Blob>((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('canvas'))), 'image/jpeg', 0.9));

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

/** Aperçu démo du mockup : boîte en perspective aux couleurs de la marque (sinon du produit), photo en façade, nom de la marque */
async function demoMockup(blob: Blob, brand: string, packType: string, brandImage?: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const tone = brandImage ? await createImageBitmap(brandImage).catch(() => bmp) : bmp;
  const S = 1200;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const bg = ctx.createLinearGradient(0, 0, 0, S);
  bg.addColorStop(0, '#f7f8f8');
  bg.addColorStop(1, '#e6eae9');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);
  const [r, g, b] = averageColor(tone);
  const col = (k: number) => `rgb(${Math.round(r * k)}, ${Math.round(g * k)}, ${Math.round(b * k)})`;
  // Boîte : face avant (photo), côté droit et dessus en perspective
  const W = 520;
  const H = 640;
  const D = 200;
  const x0 = (S - W - D * 0.7) / 2;
  const y0 = (S - H + D * 0.5) / 2 + 40;
  const dx = D * 0.7;
  const dy = -D * 0.5;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.filter = 'blur(24px)';
  ctx.beginPath();
  ctx.ellipse(x0 + (W + dx) / 2, y0 + H + 10, (W + dx) * 0.55, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Côté
  ctx.beginPath();
  ctx.moveTo(x0 + W, y0);
  ctx.lineTo(x0 + W + dx, y0 + dy);
  ctx.lineTo(x0 + W + dx, y0 + H + dy);
  ctx.lineTo(x0 + W, y0 + H);
  ctx.closePath();
  ctx.fillStyle = col(0.62);
  ctx.fill();
  // Dessus
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0 + dx, y0 + dy);
  ctx.lineTo(x0 + W + dx, y0 + dy);
  ctx.lineTo(x0 + W, y0);
  ctx.closePath();
  ctx.fillStyle = col(0.92);
  ctx.fill();
  // Face avant : fond, photo, bandeau marque
  ctx.fillStyle = '#fff';
  ctx.fillRect(x0, y0, W, H);
  const k = Math.min((W - 60) / bmp.width, (H - 200) / bmp.height);
  ctx.drawImage(bmp, x0 + (W - bmp.width * k) / 2, y0 + 120, bmp.width * k, bmp.height * k);
  ctx.fillStyle = col(0.75);
  ctx.fillRect(x0, y0, W, 96);
  ctx.fillStyle = '#fff';
  ctx.font = '800 46px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(brand.toUpperCase().slice(0, 18), x0 + W / 2, y0 + 64);
  ctx.fillStyle = col(0.75);
  ctx.fillRect(x0, y0 + H - 44, W, 44);
  ctx.fillStyle = '#fff';
  ctx.font = '600 22px Inter, system-ui, sans-serif';
  ctx.fillText(packType.slice(0, 40), x0 + W / 2, y0 + H - 15);
  // Reflet
  const gl = ctx.createLinearGradient(x0, y0, x0 + W, y0 + H);
  gl.addColorStop(0, 'rgba(255,255,255,0.25)');
  gl.addColorStop(0.5, 'rgba(255,255,255,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(x0, y0, W, H);
  return canvasBlob(c);
}

const IMG = /^image\/(png|jpe?g|webp)$/;

const PDF = (t: string, name: string) => t === 'application/pdf' || /\.(pdf|ai)$/i.test(name);

/**
 * Références du mockup, dans l'ordre : la charte graphique de la marque (images, et pages des PDF / AI convertis en
 * images), puis les packs de référence de la marque — 6 images au plus, réduites.
 */
async function brandReferences(brand?: Brand): Promise<{ data: string; type: string }[]> {
  const assets = brand?.assets ?? [];
  const out: { data: string; type: string }[] = [];
  // Budget total des références (base64) : la requête reste sous la limite Vercel de 4,5 Mo avec la photo
  const room = () => 2_600_000 - out.reduce((t, x) => t + x.data.length, 0);
  const add = async (a: (typeof assets)[number]) => {
    if (out.length >= 6 || room() < 200_000) return;
    const blob = await getBlob(a.fileId).catch(() => undefined);
    if (!blob) return;
    if (IMG.test(a.type)) {
      const img = await sourceJpeg(blob, 1024);
      if (img.data.length <= room()) out.push(img);
    } else if (PDF(a.type, a.name)) {
      const { pdfPageImages } = await import('./proformaExtract');
      const pages = await pdfPageImages(await blob.arrayBuffer(), 3, 1024).catch(() => []);
      for (const pg of pages) if (out.length < 6 && pg.data.length <= room()) out.push(pg);
    }
  };
  for (const a of assets.filter((x) => x.kind === 'charte')) await add(a).catch(() => undefined);
  for (const a of assets.filter((x) => x.kind === 'pack')) await add(a).catch(() => undefined);
  return out;
}

/** Crée les visuels d'un produit (fond blanc, ambiance, mockup dans la charte de sa marque) et les range dans l'espace de son fournisseur */
export async function createVisuals(p: Product, brand?: Brand, sourceId?: string, settings?: Settings): Promise<VisualsResult> {
  const src = sourceId ? { fileId: sourceId } : p.photo;
  if (!src) return { error: 'pas de photo' };
  const blob = await getBlob(src.fileId);
  if (!blob) return { error: 'photo introuvable' };
  let white: Blob;
  let mood: Blob;
  let mockup: Blob | undefined;
  let demo = false;
  const brandName = brand?.name ?? '';
  if (remoteEnabled()) {
    const { data } = await supabase().auth.getSession();
    const token = data.session?.access_token;
    if (!token) return 'unavailable';
    const r = await fetch('/api/visuels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        photo: await sourceJpeg(blob),
        name: p.name,
        rayon: p.rayon,
        brand: brandName,
        // Consignes rédigées à l'avance (Paramètres + marque), champs automatiques remplacés
        ...(settings ? { prompts: promptsFor(p, settings, brand) } : {}),
        packType: p.pack.type,
        refs: brand ? await brandReferences(brand) : [],
      }),
    });
    if (r.status === 503 || r.status === 404) return 'not_configured';
    if (!r.ok) return { error: `service indisponible (${r.status})` };
    const j = (await r.json()) as { white: { data: string; type: string }; mood: { data: string; type: string }; mockup?: { data: string; type: string } };
    white = fromBase64(j.white.data, j.white.type);
    mood = fromBase64(j.mood.data, j.mood.type);
    if (j.mockup) mockup = fromBase64(j.mockup.data, j.mockup.type);
  } else {
    ({ white, mood } = await demoVisuals(blob));
    if (brand) {
      const img = (brand.assets ?? []).find((a) => a.kind === 'charte' && IMG.test(a.type)) ?? (brand.assets ?? []).find((a) => IMG.test(a.type));
      mockup = await demoMockup(blob, brandName, p.pack.type, img ? await getBlob(img.fileId).catch(() => undefined) : undefined);
    }
    demo = true;
  }
  const scope = supplierScope(p.supplierId);
  const wId = newFileId(scope, 'visuel-fond-blanc', 0);
  const mId = newFileId(scope, 'visuel-ambiance', 1);
  await putBlob(wId, white);
  await putBlob(mId, mood);
  const photos: ProductPhoto[] = [
    { fileId: wId, mime: white.type || 'image/jpeg', kind: 'blanc' },
    { fileId: mId, mime: mood.type || 'image/jpeg', kind: 'ambiance' },
  ];
  if (mockup) {
    const tId = newFileId(scope, 'visuel-mockup-marque', 2);
    await putBlob(tId, mockup);
    photos.push({ fileId: tId, mime: mockup.type || 'image/jpeg', kind: 'mockup' });
  }
  return { demo, photos };
}
