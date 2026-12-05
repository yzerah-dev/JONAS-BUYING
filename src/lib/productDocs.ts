import type { Product, Proforma } from '../data/types';
import { getBlob } from './files';
import { versionFileName, versionPdf } from './proformaPdf';

/** Une pièce jointe du produit, d'où qu'elle vienne */
export interface DocItem {
  key: string;
  group: string;
  name: string;
  sub: string;
  type: string;
  size?: number;
  at?: string;
  load: () => Promise<Blob | undefined>;
}

const KIND: Record<string, string> = { brief: 'Brief marketing', diecut: 'Die cut', oldpack: 'Ancien pack', pack: 'Pack', crea: 'Dossier pack', quality: 'Fiches qualité' };
const ORDER = ['Proformas', 'Pack', 'Die cut', 'Ancien pack', 'Dossier pack', 'Brief marketing', 'Fiches qualité', 'PPWR', 'Conformité', 'Discussion fournisseur'];

/** Toutes les pièces jointes d'un produit : proformas, pack, die cut, fiches qualité, PPWR, discussion fournisseur */
export function productDocs(p: Product, proformas: Proforma[], ctx: Parameters<typeof versionPdf>[2]): DocItem[] {
  const fromStore = (fileId: string) => () => getBlob(fileId).catch(() => undefined);
  const out: DocItem[] = [];
  for (const pf of proformas.filter((x) => x.lines.some((l) => l.productId === p.id))) {
    const v = [...(pf.versions ?? [])].sort((a, b) => b.version - a.version)[0];
    if (v)
      out.push({
        key: `pf-${pf.id}`,
        group: 'Proformas',
        name: versionFileName(pf, v),
        sub: `${pf.id} · v${v.version}`,
        type: 'application/pdf',
        size: v.size,
        at: v.uploadedAt,
        load: () => versionPdf(pf, v, ctx),
      });
  }
  for (const f of p.pack.files ?? []) {
    const g = KIND[f.kind] ?? 'Pack';
    out.push({
      key: f.id,
      group: g,
      name: f.name,
      sub: [f.kind === 'pack' && f.version ? `V${f.version}` : '', f.docType ?? '', f.kind === 'crea' && f.path !== f.name ? f.path : '', f.uploadedBy].filter(Boolean).join(' · '),
      type: f.type,
      size: f.size,
      at: f.uploadedAt,
      load: fromStore(f.id),
    });
  }
  for (const d of p.ppwr?.docs ?? [])
    out.push({ key: d.id, group: 'PPWR', name: d.name, sub: [d.docType, d.uploadedBy].join(' · '), type: d.type, size: d.size, at: d.uploadedAt, load: fromStore(d.id) });
  for (const d of p.compliance?.docs ?? [])
    out.push({ key: d.id, group: 'Conformité', name: d.name, sub: [d.docType, d.uploadedBy].join(' · '), type: d.type, size: d.size, at: d.uploadedAt, load: fromStore(d.id) });
  for (const m of p.chat ?? [])
    for (const f of [...(m.file ? [m.file] : []), ...(m.files ?? [])])
      out.push({ key: `${m.id}-${f.fileId}`, group: 'Discussion fournisseur', name: f.name, sub: m.by, type: f.type, size: f.size, at: m.at, load: fromStore(f.fileId) });
  return out.sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || (b.at ?? '').localeCompare(a.at ?? ''));
}
