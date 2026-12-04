// Vente FOB : le client prend la marchandise au port de chargement. On garde sa proforma signée et la preuve de son acompte,
// visibles par l'équipe JONAS habilitée seulement (fichiers internes : ni fournisseur, ni transitaire).
import { useState } from 'react';
import { Download, Upload, X } from 'lucide-react';
import { canSeeFob, currentUser, useAuth, useStore } from '../data/store';
import { FOB_SALE, type Container } from '../data/types';
import { getBlob, newFileId, putBlob, saveBlob } from '../lib/files';
import { toast } from './ui-shared';

const KINDS = [
  { kind: 'clientPi' as const, label: 'Proforma signée du client' },
  { kind: 'deposit' as const, label: 'Preuve de l’acompte du client' },
];

export default function FobSale({ c }: { c: Container }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [busy, setBusy] = useState('');
  if (c.forwarder !== FOB_SALE || !canSeeFob(currentUser(state))) return null;
  const pick = async (kind: 'clientPi' | 'deposit', label: string, f: File | undefined) => {
    if (!f) return;
    setBusy(kind);
    try {
      const fileId = newFileId('internal', `fob-${c.id}-${kind}`, 0);
      await putBlob(fileId, f);
      dispatch({ type: 'setFobDoc', containerId: c.id, kind, file: { fileId, name: f.name, size: f.size, type: f.type || 'application/octet-stream' } });
      toast(`${label} déposée : ${f.name}`);
    } catch {
      toast('Envoi impossible : réessayez.');
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="fob" role="region" aria-label={`Vente FOB ${c.id}`}>
      <div className="bold">Vente FOB</div>
      <div className="xs muted">Le client gère le transport depuis le port de chargement. Documents visibles par l’équipe JONAS habilitée uniquement.</div>
      <div className="fob-grid">
        {KINDS.map(({ kind, label }) => {
          const f = c.fob?.[kind];
          const can = auth.allowed({ type: 'setFobDoc', containerId: c.id, kind, file: { fileId: 'x', name: 'x', size: 0, type: '' } });
          return (
            <div key={kind} className={`fob-slot ${f ? 'ok' : ''}`}>
              <small>{label}</small>
              {f ? (
                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="btn sm"
                    onClick={async () => {
                      const b = await getBlob(f.fileId);
                      if (b) await saveBlob(b, f.name);
                      else toast('Fichier introuvable');
                    }}
                  >
                    <Download size={13} /> {f.name}
                  </button>
                  {can && (
                    <button type="button" className="btn sm ghost" aria-label={`Retirer : ${label}`} onClick={() => dispatch({ type: 'setFobDoc', containerId: c.id, kind, file: null })}>
                      <X size={13} />
                    </button>
                  )}
                </div>
              ) : (
                <span className="xs orange">À déposer</span>
              )}
              {can && (
                <label className={`btn sm ${f ? 'ghost' : 'primary'}`} style={{ cursor: 'pointer' }} aria-disabled={busy === kind}>
                  <Upload size={13} /> {f ? 'Remplacer' : 'Déposer'}
                  <input
                    type="file"
                    hidden
                    accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/*"
                    aria-label={`${label} ${c.id}`}
                    onChange={(e) => (pick(kind, label, e.target.files?.[0]), (e.target.value = ''))}
                  />
                </label>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
