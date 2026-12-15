// Fenêtre « Visualiser » : l'aperçu allégé d'un fichier pack, à l'écran, sans téléchargement. Clic = zoom à l'endroit cliqué.
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import type { PackFile, PackTarget, Product } from '../data/types';
import { useAuth, useStore } from '../data/store';
import { previewOf } from '../lib/packPreview';
import { fsize, newFileId, putBlob, supplierScope } from '../lib/files';

export default function PackPreview({ p, files, start = 0, title, target, onClose }: { p: Product; files: PackFile[]; start?: number; title: string; target?: PackTarget; onClose: () => void }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const [i, setI] = useState(start);
  const [shown, setShown] = useState<{ id: string; url?: string; size?: number }>();
  const [zoom, setZoom] = useState(false);
  const [origin, setOrigin] = useState('50% 50%');
  const f = files[i];

  useEffect(() => {
    if (!f) return;
    let live = true;
    setZoom(false);
    previewOf(f).then(async (r) => {
      if (!live) return;
      setShown({ id: f.id, url: r.url, size: r.size });
      // Fichier déposé avant les aperçus : on garde l'aperçu créé pour les prochaines fois
      if (r.fresh && !f.preview) {
        const action = { type: 'setPackFilePreview' as const, productId: p.id, fileId: f.id, preview: '', previewSize: r.fresh.size, target };
        if (!auth.allowed({ ...action, preview: 'x' })) return;
        const id = newFileId(supplierScope(p.supplierId), `${p.id}-preview`, 0);
        try {
          await putBlob(id, r.fresh);
          dispatch({ ...action, preview: id });
        } catch {
          /* l'aperçu reste affiché, il sera recréé la prochaine fois */
        }
      }
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f?.id]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setI((x) => Math.min(files.length - 1, x + 1));
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [files.length, onClose]);

  if (!f) return null;
  const ready = shown?.id === f.id;
  return (
    <div className="pkv" role="dialog" aria-modal="true" aria-label={`Aperçu : ${title}`} onClick={onClose}>
      <header onClick={(e) => e.stopPropagation()}>
        <div>
          <b>
            {title}
            {f.version ? ` · V${f.version}` : ''}
          </b>
          <small>
            {f.name}
            {ready && shown?.size ? ` · aperçu allégé ${fsize(shown.size)} (fichier d'origine ${fsize(f.size)})` : ''}
          </small>
        </div>
        <span className="grow" />
        {files.length > 1 && (
          <span className="pkv-n">
            {i + 1} / {files.length}
          </span>
        )}
        <button type="button" className="pkv-btn" onClick={onClose} aria-label="Fermer l'aperçu">
          <X size={22} />
        </button>
      </header>
      <div className="pkv-stage" onClick={(e) => e.stopPropagation()}>
        {!ready ? (
          <span className="pkv-msg">
            <Loader2 size={18} className="spin" /> Préparation de l'aperçu…
          </span>
        ) : shown?.url ? (
          <img
            src={shown.url}
            alt={`Aperçu ${f.name}`}
            className={zoom ? 'on' : ''}
            style={{ transformOrigin: origin }}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setOrigin(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`);
              setZoom((z) => !z);
            }}
          />
        ) : (
          <span className="pkv-msg">Aperçu impossible pour ce format ({f.name.split('.').pop()?.toUpperCase()}).</span>
        )}
      </div>
      {files.length > 1 && (
        <>
          <button type="button" className="pkv-nav prev" disabled={i === 0} onClick={(e) => (e.stopPropagation(), setI(i - 1))} aria-label="Fichier précédent">
            <ChevronLeft size={30} />
          </button>
          <button type="button" className="pkv-nav next" disabled={i === files.length - 1} onClick={(e) => (e.stopPropagation(), setI(i + 1))} aria-label="Fichier suivant">
            <ChevronRight size={30} />
          </button>
        </>
      )}
    </div>
  );
}
