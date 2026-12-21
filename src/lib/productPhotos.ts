// Photos produit : contrôle des fichiers, enregistrement, et rapprochement d'un lot de photos avec les produits
// d'après le nom du fichier (référence JONAS, EAN ou référence fournisseur : « LTM007.jpg », « LTM007-2.jpg »…).
import type { Product, ProductPhoto } from '../data/types';
import { newFileId, putBlob, supplierScope } from './files';

export const PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif';
/** Au-delà, le navigateur ne peut plus ouvrir la photo pour l'alléger : elle est refusée */
export const PHOTO_MAX = 60 * 1024 * 1024;
/** Une photo plus lourde ou plus grande est réduite avant l'enregistrement (fiche, galerie, Drive) */
export const PHOTO_LIGHT_OVER = 1.5 * 1024 * 1024;
export const PHOTO_MAX_SIDE = 2000;
const IMAGE = /^image\/(png|jpe?g|webp|gif)$/;
const EXT = /\.(png|jpe?g|webp|gif)$/i;

export type PhotoProblem = 'type' | 'size';
/** Fichier refusé (format, taille), sinon null */
export function photoProblem(f: File): PhotoProblem | null {
  if (!IMAGE.test(f.type) && !(f.type === '' && EXT.test(f.name))) return 'type';
  if (f.size > PHOTO_MAX) return 'size';
  return null;
}

const mimeOf = (f: File) => f.type || (/\.png$/i.test(f.name) ? 'image/png' : /\.webp$/i.test(f.name) ? 'image/webp' : /\.gif$/i.test(f.name) ? 'image/gif' : 'image/jpeg');

/**
 * Version légère d'une photo trop lourde (ex. 21 Mo sortie d'appareil) : 2000 px au plus sur le grand côté,
 * JPEG qualité 85 (WebP pour un PNG, qui garde la transparence). Une photo déjà légère, un GIF animé
 * ou une image illisible par le navigateur sont gardés tels quels.
 */
export async function lightenPhoto<T extends Blob>(f: T, mime = f.type): Promise<T | Blob> {
  if (/gif/.test(mime) || typeof createImageBitmap !== 'function') return f;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(f);
  } catch {
    return f;
  }
  const big = Math.max(bmp.width, bmp.height);
  if (f.size <= PHOTO_LIGHT_OVER && big <= PHOTO_MAX_SIDE) {
    bmp.close();
    return f;
  }
  const k = Math.min(1, PHOTO_MAX_SIDE / big);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!;
  const type = /png|webp/.test(mime) ? 'image/webp' : 'image/jpeg';
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.85));
  return out && out.size < f.size ? out : f;
}

/** Enregistre des photos d'un produit (dossier du fournisseur dans le stockage), allégées si besoin */
export async function storePhotos(p: Pick<Product, 'id' | 'supplierId'>, files: File[]): Promise<ProductPhoto[]> {
  const out: ProductPhoto[] = [];
  for (const [i, f] of files.entries()) {
    const fileId = newFileId(supplierScope(p.supplierId), `photo-${p.id}`, i);
    const light = await lightenPhoto(f, mimeOf(f));
    await putBlob(fileId, light);
    out.push({ fileId, mime: light === f ? mimeOf(f) : light.type });
  }
  return out;
}

const key = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Photo principale d'après le nom du fichier, convention des photos JONAS (« 34039.jpg », « 34039$1.jpg »… « 34039$all.jpg ») :
 * 2 = tous les coloris (« RÉF$all »), 1 = nom exact du produit (réf. JONAS, EAN ou réf. fournisseur), 0 = autre photo.
 */
export function mainPhotoRank(name: string, p: Pick<Product, 'ref' | 'ean' | 'supplierRef'>): number {
  const stem = name.replace(/\.[^.]+$/, '').trim();
  const ids = new Set([p.ref, p.ean, p.supplierRef].filter((x): x is string => !!x && !!key(x)).map(key));
  const all = /^(.*?)[\s_$-]+all$/i.exec(stem);
  if (all && ids.has(key(all[1]))) return 2;
  return ids.has(key(stem)) ? 1 : 0;
}

/** Parmi des photos importées, celle qui devient la principale (meilleur rang, la première à égalité) ; aucune si aucun nom ne s'y prête */
export function pickMainPhoto<T>(items: T[], nameOf: (x: T) => string, p: Pick<Product, 'ref' | 'ean' | 'supplierRef'>): T | undefined {
  let best: T | undefined;
  let rank = 0;
  for (const x of items) {
    const r = mainPhotoRank(nameOf(x), p);
    if (r > rank) [best, rank] = [x, r];
  }
  return best;
}

export interface PhotoMatch {
  file: File;
  product?: Product;
  /** Comment le produit a été reconnu */
  by?: 'ref' | 'ean' | 'refFournisseur';
  problem?: PhotoProblem;
}

/**
 * Rapproche chaque photo d'un produit d'après son nom : « LTM007.jpg », « LTM007-2.jpg », « LTM007_dos.png », « 34039$all.jpg »,
 * « 3701571431633.jpg » (EAN) ou « 71726 (1).jpg » (réf. fournisseur). Les photos d'un même produit
 * sont rangées par nom, celle sans suffixe en premier.
 */
export function matchPhotoFiles(files: File[], products: Product[]): PhotoMatch[] {
  const byRef = new Map(products.map((p) => [key(p.ref), p]));
  const byEan = new Map(products.filter((p) => p.ean).map((p) => [p.ean, p]));
  const bySup = new Map<string, Product | null>();
  for (const p of products) {
    if (!p.supplierRef) continue;
    const k = key(p.supplierRef);
    bySup.set(k, bySup.has(k) ? null : p); // même réf. chez deux fournisseurs : ambigu
  }
  const find = (stem: string): Pick<PhotoMatch, 'product' | 'by'> => {
    const k = key(stem);
    if (!k) return {};
    if (byRef.has(k)) return { product: byRef.get(k), by: 'ref' };
    const digits = stem.replace(/\D/g, '');
    if (digits.length >= 8 && byEan.has(digits) && /^\D*\d+\D*$/.test(stem)) return { product: byEan.get(digits), by: 'ean' };
    const sup = bySup.get(k);
    if (sup) return { product: sup, by: 'refFournisseur' };
    return {};
  };
  // Tri par nom sans extension : « LTM007 » avant « LTM007-2 » (la photo sans suffixe devient la principale)
  const stemOf = (f: File) => f.name.replace(/\.[^.]+$/, '');
  const sorted = [...files].sort((a, b) => stemOf(a).localeCompare(stemOf(b), 'fr', { numeric: true }));
  return sorted.map((file) => {
    const problem = photoProblem(file) ?? undefined;
    const stem = file.name.replace(/\.[^.]+$/, '').trim();
    // Nom complet, puis sans suffixe : « -2 », « _1 », « (3) », « dos », « _detail »…
    let m = find(stem);
    if (!m.product) {
      const parts = stem.split(/[\s_$]+|-(?=[^-]*$)|\(/);
      for (let n = parts.length - 1; n >= 1 && !m.product; n--) m = find(parts.slice(0, n).join(' '));
    }
    return { file, ...m, problem };
  });
}
