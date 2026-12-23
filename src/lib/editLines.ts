import type { DocFacts, ImportLine, Product } from '../data/types';
import { matchProduct, refParts, type ExtractedLine } from './proformaExtract';
import { newFileId, putBlob, supplierScope } from './files';

/** Ligne en cours de saisie : produit existant, ou nouveau produit (lu sur la proforma ou saisi) */
export interface EditLine {
  productId: string; // '' | id | 'new'
  qty: string;
  price: string;
  ref?: string;
  /** Référence JONAS portée par la proforma (sinon attribuée à la création) */
  jonasRef?: string;
  name?: string;
  ean?: string;
  pcb?: string;
  cbm?: string;
  /** Ancienne référence (TCI) du nouveau produit */
  oldRef?: string;
  /** Marque du nouveau produit (sinon la marque par défaut de la commande) */
  brandId?: string;
  by?: 'ref' | 'ean' | 'nom' | 'new';
  /** Photo lue sur la proforma (pas encore enregistrée) */
  photo?: Blob;
  /** Infos lues sur la proforma (carton, poids, marque, réf. fournisseur) : complètent la fiche */
  facts?: DocFacts;
}

/** Infos d'une ligne lue utiles à la fiche produit */
export function factsOf(l: ExtractedLine): DocFacts | undefined {
  const f: DocFacts = {
    supplierRef: l.ref || undefined,
    pcb: l.pcb,
    cbmCarton: l.cbmCarton,
    cartonL: l.cartonL,
    cartonW: l.cartonW,
    cartonH: l.cartonH,
    grossKg: l.grossKg,
    netKg: l.netKg,
    brand: l.brand,
  };
  const out = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '')) as DocFacts;
  return Object.keys(out).length ? out : undefined;
}

export const emptyLine = (): EditLine => ({ productId: '', qty: '', price: '' });
export const toNum = (v?: string) =>
  Number(
    String(v ?? '')
      .replace(',', '.')
      .replace(/\s/g, ''),
  );

/** Lignes lues sur une proforma → lignes à vérifier, rapprochées du catalogue JONAS et des produits du fournisseur */
export function fromExtraction(lines: ExtractedLine[], products: Product[], catalog: Product[] = products): EditLine[] {
  return lines.map((l) => {
    const m = matchProduct(l, products, catalog);
    return m.product
      ? { productId: m.product.id, qty: String(l.qty), price: String(l.price), by: m.by, photo: m.product.photo ? undefined : l.photo, facts: matchedFacts(l, m.product) }
      : {
          productId: 'new',
          qty: String(l.qty),
          price: String(l.price),
          ref: l.ref,
          jonasRef: l.jonasRef || undefined,
          name: l.name,
          ean: l.ean,
          pcb: l.pcb ? String(l.pcb) : '',
          // CBM carton : lu, sinon calculé depuis les dimensions du carton
          cbm: l.cbmCarton ? String(l.cbmCarton) : l.cartonL && l.cartonW && l.cartonH ? String(Math.round(((l.cartonL * l.cartonW * l.cartonH) / 1e6) * 10000) / 10000) : '',
          by: 'new',
          photo: l.photo,
          facts: factsOf(l),
        };
  });
}

const refKey = (r: string) => r.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Produit reconnu : la référence lue n'est sa réf. fournisseur que si ce n'est pas sa réf. JONAS */
function matchedFacts(l: ExtractedLine, p: Product) {
  const f = factsOf(l);
  if (f?.supplierRef && (refKey(f.supplierRef) === refKey(p.ref) || refParts(f.supplierRef).includes(refKey(p.ref)))) delete f.supplierRef;
  return f && Object.keys(f).length ? f : undefined;
}
/** Ligne « nouveau produit » dont la référence est en fait une référence JONAS existante */
export function jonasRefClash(l: EditLine, catalog: Product[]) {
  if (l.productId !== 'new') return undefined;
  const jr = l.jonasRef?.trim() ? refKey(l.jonasRef) : '';
  const ean = (l.ean ?? '').replace(/\D/g, '');
  const parts = l.ref?.trim() ? [refKey(l.ref), ...refParts(l.ref)] : [];
  // Réf. JONAS, gencode, ou réf. du document (même composée « YK-179/DSL012 ») déjà portés par un produit : c'est lui
  return catalog.find((p) => (jr && (refKey(p.ref) === jr || refKey(p.id) === jr)) || (ean.length === 13 && p.ean === ean) || (parts.length > 0 && parts.includes(refKey(p.ref))));
}

/** Lignes prêtes à enregistrer, ou null si incomplètes */
export function toImport(lines: EditLine[], catalog: Product[] = []): ImportLine[] | null {
  if (lines.some((l) => jonasRefClash(l, catalog))) return null;
  const used = lines.filter((l) => l.productId);
  if (!used.length) return null;
  const out: ImportLine[] = [];
  for (const l of used) {
    const qty = Math.round(toNum(l.qty));
    const price = toNum(l.price);
    if (!(qty > 0) || !(price >= 0)) return null;
    if (l.productId !== 'new') out.push({ productId: l.productId, qty, price, ...(l.facts ? { facts: l.facts } : {}) });
    else {
      const pcb = Math.round(toNum(l.pcb));
      // m³/carton : facultatif (souvent inconnu à la commande) ; 0 = à obtenir du fournisseur, signalé sur la commande
      const cbm = l.cbm?.trim() ? toNum(l.cbm) : 0;
      if (!l.name?.trim() || !(pcb > 0) || !(cbm >= 0)) return null;
      // La référence lue sur la proforma est celle du fournisseur ; la référence et l'EAN JONAS sont attribués à la création
      out.push({
        newProduct: {
          supplierRef: l.ref?.trim().toUpperCase() || undefined,
          ref: l.jonasRef?.trim().toUpperCase() || undefined,
          ean: l.ean?.replace(/\D/g, '') || undefined,
          ...(l.oldRef?.trim() ? { oldRef: l.oldRef.trim().toUpperCase() } : {}),
          name: l.name.trim(),
          pcb,
          cbmCarton: cbm,
          ...(l.brandId ? { brandId: l.brandId } : {}),
        },
        qty,
        price,
        ...(l.facts ? { facts: l.facts } : {}),
      });
    }
  }
  return out;
}

/**
 * Enregistre les photos lues sur la proforma (stockage des fichiers du fournisseur) et les joint aux lignes à enregistrer.
 * `imported` : résultat de toImport(lines), dans le même ordre que les lignes renseignées.
 */
export async function withLinePhotos(lines: EditLine[], imported: ImportLine[], supplierId: string, tag: string): Promise<ImportLine[]> {
  const used = lines.filter((l) => l.productId);
  return Promise.all(
    imported.map(async (l, i) => {
      const photo = used[i]?.photo;
      if (!photo) return l;
      const fileId = newFileId(supplierScope(supplierId), `photo-${tag}`, i);
      await putBlob(fileId, photo);
      return { ...l, photo: { fileId, mime: photo.type || 'image/png' } };
    }),
  );
}
