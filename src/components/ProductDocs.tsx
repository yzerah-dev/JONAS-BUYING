import { useState } from 'react';
import { Download, Eye, File as FileIcon, FileImage, FileText, FolderOpen, Trash2 } from 'lucide-react';
import { byId, useStore } from '../data/store';
import type { Product } from '../data/types';
import { productDocs, type DocItem } from '../lib/productDocs';
import { fsize, openIfDrive, saveBlob } from '../lib/files';
import { fstamp } from '../lib/format';
import PdfViewer from './PdfViewer';
import { viewKind } from '../lib/viewKind';
import { toast } from './ui-shared';

/** Liste des pièces jointes avec « Voir » (à l'écran, sans télécharger) et « Télécharger » */
export function DocList({ items, empty, onRemove }: { items: DocItem[]; empty: string; onRemove?: (d: DocItem) => void }) {
  const [viewed, setViewed] = useState<{ blob: Blob; name: string; title: string } | null>(null);
  const open = async (d: DocItem, dl = false) => {
    if (openIfDrive(d.key)) return;
    const blob = await d.load();
    if (!blob) return toast('Fichier introuvable : il n’a pas encore été synchronisé sur cet appareil.');
    if (dl) return void saveBlob(blob, d.name);
    setViewed({ blob, name: d.name, title: `${d.group} · ${d.sub.split(' · ')[0] || d.name}` });
  };
  if (!items.length)
    return (
      <div className="docs-empty">
        <FolderOpen size={28} />
        <span>{empty}</span>
      </div>
    );
  return (
    <div className="docs-list">
      {items.map((d, i) => {
        const head = i === 0 || items[i - 1].group !== d.group ? <div className="docs-group">{d.group}</div> : null;
        const k = viewKind(d.name, d.type);
        const Ico = k === 'image' ? FileImage : k ? FileText : FileIcon;
        return (
          <div key={d.key}>
            {head}
            <div className="docs-row">
              <Ico size={17} className="green" />
              <button type="button" className="docs-name" onClick={() => void open(d)} title={`Voir ${d.name}`}>
                <b>{d.name}</b>
                <small className="muted">{[d.sub, d.size ? fsize(d.size) : '', d.at ? fstamp(d.at) : ''].filter(Boolean).join(' · ')}</small>
              </button>
              <button type="button" className="btn sm" aria-label={`Voir ${d.name}`} onClick={() => void open(d)}>
                <Eye size={15} /> Voir
              </button>
              <button type="button" className="icon-btn" aria-label={`Télécharger ${d.name}`} title="Télécharger" onClick={() => void open(d, true)}>
                <Download size={16} />
              </button>
              {onRemove && (
                <button type="button" className="icon-btn danger-ico" aria-label={`Retirer ${d.name}`} title="Retirer" onClick={() => onRemove(d)}>
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          </div>
        );
      })}
      {viewed && <PdfViewer {...viewed} onClose={() => setViewed(null)} />}
    </div>
  );
}

export default function ProductDocs({ p }: { p: Product }) {
  const { state } = useStore();
  const items = productDocs(p, state.proformas, { supplier: byId(state.suppliers, p.supplierId), products: state.products, company: state.settings.company });
  return <DocList items={items} empty="Aucune pièce jointe pour ce produit. Déposez-les dans « Design & Pack » (pack, die cut, fiches qualité) ou dans l’onglet PPWR." />;
}
