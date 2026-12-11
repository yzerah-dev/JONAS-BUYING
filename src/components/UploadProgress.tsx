import { useEffect, useState } from 'react';
import { dismissUpload, subscribeUploads, type UploadState } from '../lib/files';

const mo = (n: number) => (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0);

/** Envois de fichiers en cours : barre de progression par fichier, erreur lisible en cas d'échec */
export function UploadProgress() {
  const [list, setList] = useState<UploadState[]>([]);
  useEffect(() => subscribeUploads(setList), []);
  if (!list.length) return null;
  return (
    <div className="upl" role="status" aria-label="Envois de fichiers">
      {list.map((u) => {
        const pct = u.total ? Math.min(100, Math.round((u.loaded / u.total) * 100)) : 0;
        return (
          <div key={u.id} className={`upl-row ${u.status}`}>
            <div className="upl-head">
              <span className="upl-name" title={u.name}>
                {u.name}
              </span>
              <span className="upl-pct">{u.status === 'done' ? 'Envoyé ✓' : u.status === 'error' ? 'Échec' : `${pct} %`}</span>
              {u.status !== 'sending' && (
                <button className="upl-x" aria-label={`Fermer ${u.name}`} onClick={() => dismissUpload(u.id)}>
                  ×
                </button>
              )}
            </div>
            <div className="upl-bar" role="progressbar" aria-label={`Envoi de ${u.name}`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${u.status === 'error' ? 100 : pct}%` }} />
            </div>
            <div className="upl-sub">{u.status === 'error' ? u.error : `${mo(u.loaded)} Mo / ${mo(u.total)} Mo`}</div>
          </div>
        );
      })}
    </div>
  );
}
