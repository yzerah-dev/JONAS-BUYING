import { useEffect, useMemo } from 'react';
import { Download, X } from 'lucide-react';
import { saveBlob } from '../lib/files';
import { useT } from '../i18n';

/** Visionneuse PDF : affiche le document à l'écran ; téléchargement au choix */
export default function PdfViewer({ blob, name, title, onClose }: { blob: Blob; name: string; title: string; onClose: () => void }) {
  const { t } = useT();
  const url = useMemo(() => URL.createObjectURL(blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' })), [blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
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
        {url && <iframe className="pdfv-frame" src={url} title={title} />}
      </div>
    </div>
  );
}
