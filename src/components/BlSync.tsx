// BL déposé sur un conteneur : lu (Claude, sinon texte du PDF), comparé à la fiche, appliqué après vérification
import { useEffect, useState } from 'react';
import { Loader2, ScanText } from 'lucide-react';
import { blChanges, useAuth, useStore, type BlPatch } from '../data/store';
import type { Container } from '../data/types';
import { containerDocBlob } from '../lib/containerDocs';
import { readBl } from '../lib/blExtract';
import { toast, backdrop } from './ui-shared';

const BL = 'BL.pdf';

export default function BlSync({ c, file, onDone }: { c: Container; file?: File | null; onDone?: () => void }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ patch: BlPatch; rows: { label: string; from: string; to: string }[] } | null>(null);
  const allowed = auth.allowed({ type: 'applyBl', containerId: c.id, patch: {} });

  const read = async (blob: Blob, name: string, silent = false) => {
    setBusy(true);
    try {
      const info = await readBl(blob, blob.type || (name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : ''));
      if (!info) return silent ? undefined : toast('BL illisible : aucune information reconnue.');
      setFound(blChanges(c, info));
    } catch {
      if (!silent) toast('Lecture du BL impossible pour le moment.');
    } finally {
      setBusy(false);
    }
  };

  // BL qui vient d'être déposé : lu tout de suite
  useEffect(() => {
    if (file && allowed) void read(file, file.name, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  if (!allowed || !c.docFiles?.[BL]) return null;
  const close = () => (setFound(null), onDone?.());
  return (
    <>
      <button
        type="button"
        className="btn ctp-pl"
        disabled={busy}
        onClick={async () => {
          const x = await containerDocBlob(c, BL);
          if (x) await read(x.blob, x.name);
        }}
      >
        {busy ? <Loader2 size={14} className="spin" /> : <ScanText size={14} />} {busy ? 'Lecture du BL…' : 'Lire les infos du BL'}
      </button>
      {found && (
        <div className="palette-back" {...backdrop(close)}>
          <div className="card rc-dialog bk-dialog" role="dialog" aria-label="Infos du BL" onMouseDown={(e) => e.stopPropagation()}>
            <header className="rc-head">
              <div>
                <h2>Infos du BL · {c.number ?? c.id}</h2>
                <span className="muted small">Ce que le BL ajoute ou corrige sur la fiche du conteneur. Vérifiez puis appliquez.</span>
              </div>
            </header>
            {found.rows.length ? (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Information</th>
                    <th>Fiche actuelle</th>
                    <th>Lu sur le BL</th>
                  </tr>
                </thead>
                <tbody>
                  {found.rows.map((r) => (
                    <tr key={r.label}>
                      <td className="bold">{r.label}</td>
                      <td className="muted">{r.from}</td>
                      <td className="bold">{r.to}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="pad">Rien de nouveau : la fiche du conteneur correspond déjà au BL.</p>
            )}
            <div className="row pad" style={{ justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={close}>
                Fermer
              </button>
              {found.rows.length > 0 && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    dispatch({ type: 'applyBl', containerId: c.id, patch: found.patch });
                    toast(`Infos du BL appliquées (${found.rows.length})`);
                    close();
                  }}
                >
                  Appliquer ({found.rows.length})
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
