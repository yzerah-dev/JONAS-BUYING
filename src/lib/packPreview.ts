// Aperçu allégé d'un fichier pack (JPG, PNG, PDF, .ai) : une image JPEG légère (≈ 1 600 px) pour vérifier et valider à l'écran,
// sans télécharger le fichier d'origine. Créé au dépôt du fichier ; pour les fichiers plus anciens, créé à la première visualisation.
import type { PackFile } from '../data/types';
import { getBlob, isDriveId } from './files';
import { blobUrl, driveThumb } from './blobUrl';

export const PREVIEW_SIDE = 1600;
const IMG = /\.(jpe?g|png|webp|gif|bmp)$/i;
export const isPreviewable = (f: Pick<PackFile, 'name' | 'type' | 'id'> & { preview?: string }) =>
  !!f.preview || isDriveId(f.id) || f.type.startsWith('image/') || IMG.test(f.name) || f.type === 'application/pdf' || /\.(pdf|ai)$/i.test(f.name);
const isPdfLike = (name: string, type: string) => type === 'application/pdf' || /\.(pdf|ai)$/i.test(name);

function canvasJpeg(canvas: HTMLCanvasElement): Promise<Blob | undefined> {
  return new Promise((ok) => canvas.toBlob((b) => ok(b ?? undefined), 'image/jpeg', 0.82));
}

/** Image légère (JPEG, côté le plus long ≤ 1 600 px) d'une photo ou de la 1re page d'un PDF / .ai ; undefined si impossible */
export async function makePreview(blob: Blob, name: string, type = blob.type): Promise<Blob | undefined> {
  try {
    if (isPdfLike(name, type)) {
      const { pdfPageImages } = await import('./proformaExtract');
      const [img] = await pdfPageImages(await blob.arrayBuffer(), 1, PREVIEW_SIDE);
      if (!img) return undefined;
      const bin = atob(img.data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: 'image/jpeg' });
    }
    if (type.startsWith('image/') || IMG.test(name)) {
      const bmp = await createImageBitmap(blob);
      const k = Math.min(1, PREVIEW_SIDE / Math.max(bmp.width, bmp.height));
      // Déjà léger : on garde l'original
      if (k === 1 && blob.size < 600_000) return blob;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * k);
      canvas.height = Math.round(bmp.height * k);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      return canvasJpeg(canvas);
    }
  } catch {
    /* format illisible ici */
  }
  return undefined;
}

const made = new Map<string, Promise<{ url?: string; blob?: Blob }>>();

/**
 * Adresse de l'aperçu allégé : celui enregistré au dépôt, sinon créé ici à partir du fichier (une fois par session).
 * `fresh` = aperçu créé à l'instant (à enregistrer pour les prochaines fois).
 */
export async function previewOf(f: PackFile): Promise<{ url?: string; fresh?: Blob; size?: number }> {
  if (f.preview) {
    const url = await blobUrl(f.preview);
    if (url) return { url, size: f.previewSize };
  }
  if (isDriveId(f.id)) return { url: driveThumb(f.id, PREVIEW_SIDE) };
  let p = made.get(f.id);
  if (!p) {
    p = getBlob(f.id)
      .then(async (b) => {
        const blob = b ? await makePreview(b, f.name, f.type || b.type) : undefined;
        return { blob, url: blob ? URL.createObjectURL(blob) : undefined };
      })
      .catch(() => ({}));
    made.set(f.id, p);
  }
  const r = await p;
  return { url: r.url, fresh: r.blob, size: r.blob?.size };
}
