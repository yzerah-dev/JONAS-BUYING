import { useEffect, useMemo, useState } from 'react';
import { Download, FileQuestion, X } from 'lucide-react';
import { ext, saveBlob } from '../lib/files';
import { viewKind } from '../lib/viewKind';
import { useT } from '../i18n';

/** Visionneuse : affiche le document (PDF, photo, texte) à l'écran ; téléchargement au choix */
export default function PdfViewer({
  blob,
  name,
  title,
  onClose,
  pdfAsImages,
}: {
  blob: Blob;
  name: string;
  title: string;
  onClose: () => void;
  /** PDF rendu en images (jamais de téléchargement par le navigateur) */ pdfAsImages?: boolean;
}) {
  const { t } = useT();
  const sheet = /\.(xlsx|xlsm|xls|ods)$/i.test(name) || /spreadsheet|ms-excel/.test(blob.type);
  const kind = sheet ? null : (viewKind(name, blob.type) ?? (blob.type ? null : 'pdf'));
  // PDF en images (pages rendues ici)
  const [pages, setPages] = useState<string[] | null>(null);
  useEffect(() => {
    if (!pdfAsImages || kind !== 'pdf') return;
    let live = true;
    void (async () => {
      try {
        const { pdfPageImages } = await import('../lib/proformaExtract');
        const imgs = await pdfPageImages(await blob.arrayBuffer(), 8, 1800);
        if (live) setPages(imgs.map((x) => `data:${x.type};base64,${x.data}`));
      } catch {
        if (live) setPages([]);
      }
    })();
    return () => {
      live = false;
    };
  }, [blob, kind, pdfAsImages]);
  // Tableur (packing list…) : affiché en tableau, feuille par feuille
  const [sheets, setSheets] = useState<{ name: string; html: string }[] | null>(null);
  const [si, setSi] = useState(0);
  useEffect(() => {
    if (!sheet) return;
    let live = true;
    void (async () => {
      try {
        const XLSX = await import('xlsx');
        const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' });
        const out = wb.SheetNames.slice(0, 12).map((n) => ({ name: n, html: XLSX.utils.sheet_to_html(wb.Sheets[n], { header: '', footer: '' }) }));
        if (live) setSheets(out);
      } catch {
        if (live) setSheets([]);
      }
    })();
    return () => {
      live = false;
    };
  }, [blob, sheet]);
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
        {sheet ? (
          sheets === null ? (
            <div className="pdfv-none">Lecture du tableau…</div>
          ) : sheets.length ? (
            <div className="pdfv-sheet">
              {sheets.length > 1 && (
                <div className="pdfv-tabs" role="tablist" aria-label="Feuilles">
                  {sheets.map((x, i) => (
                    <button key={x.name} type="button" role="tab" aria-selected={i === si} className={i === si ? 'on' : ''} onClick={() => setSi(i)}>
                      {x.name}
                    </button>
                  ))}
                </div>
              )}
              {/* sheet_to_html échappe le contenu des cellules */}
              <div className="pdfv-table" dangerouslySetInnerHTML={{ __html: sheets[si]?.html ?? '' }} />
            </div>
          ) : (
            <div className="pdfv-none">
              <FileQuestion size={40} />
              <b>Tableau illisible</b>
            </div>
          )
        ) : pdfAsImages && kind === 'pdf' ? (
          pages === null ? (
            <div className="pdfv-none">Affichage du document…</div>
          ) : pages.length ? (
            <div className="pdfv-pages">
              {pages.map((src, i) => (
                <img key={i} src={src} alt={`${name} – page ${i + 1}`} />
              ))}
            </div>
          ) : (
            <div className="pdfv-none">
              <FileQuestion size={40} />
              <b>PDF illisible</b>
            </div>
          )
        ) : kind === 'image' && url ? (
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
