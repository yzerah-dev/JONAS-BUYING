import { useEffect, useMemo } from 'react';
import { Download, FileQuestion, X } from 'lucide-react';
import { ext, saveBlob } from '../lib/files';
import { viewKind } from '../lib/viewKind';
import { useT } from '../i18n';

/** Visionneuse : affiche le document (PDF, photo, texte) à l'écran ; téléchargement au choix */
export default function PdfViewer({ blob, name, title, onClose }: { blob: Blob; name: string; title: string; onClose: () => void }) {
  const { t } = useT();
  const kind = viewKind(name, blob.type) ?? (blob.type ? null : 'pdf');
  const url = useMemo(() => {
    if (!kind) return '';
    const type = kind === 'pdf' ? 'application/pdf' : kind === 'text' ? 'text/plain;charset=utf-8' : blob.type || (ext(name) === 'svg' ? 'image/svg+xml' : `image/${ext(name).replace('jpg', 'jpeg')}`);
    return URL.createObjectURL(blob.type === type ? blob : new Blob([blob], { type }));
  }, [blob, kind, name]);
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);
  return (
    <div className="palette-back" onMouseDown={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="card pdfv" role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <header className="pdfv-head">
          <b>{title}</b>
          <span className="muted small pdfv-name">{name}</span>
          <span className="grow" />
          <button type="button" className="btn sm" onClick={() => void saveBlob(blob, name)}>
            <Download size={15} /> {t('pv.download')}
          </button>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={20} />
          </button>
        </header>
        {kind === 'image' && url ? (
          <div className="pdfv-img">
            <img src={url} alt={name} />
          </div>
        ) : url ? (
          <iframe className="pdfv-frame" src={url} title={title} />
        ) : (
          <div className="pdfv-none">
            <FileQuestion size={40} />
            <b>Aperçu impossible pour ce format (.{ext(name) || '?'})</b>
            <span className="muted">Le navigateur n’affiche que les PDF, les photos et les textes. Téléchargez le fichier pour l’ouvrir avec son logiciel.</span>
            <button type="button" className="btn primary" onClick={() => void saveBlob(blob, name)}>
              <Download size={15} /> {t('pv.download')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
