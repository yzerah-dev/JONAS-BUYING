// Proforma sans fichier (reprise du tableau de suivi / TCI) : on joint le fichier source du fournisseur, tel quel,
// à la main ou retrouvé dans Gmail / Google Drive par ses numéros (PI, commande, TCI). Le statut ne change pas.
import { useRef, useState } from 'react';
import { Download, Eye, FolderSearch, Loader2, Mail, Paperclip } from 'lucide-react';
import { pfNumbers, useAuth, useStore } from '../data/store';
import type { Proforma } from '../data/types';
import { fetchFoundDoc, searchContainerDocs, type FoundDoc } from '../lib/containerDocSearch';
import { fsize, getBlob, newFileId, putBlob, saveBlob, supplierScope } from '../lib/files';
import { fdate } from '../lib/format';
import PdfViewer from './PdfViewer';
import { Dialog } from './QuoteDialogs';
import { toast } from './ui-shared';

export default function ProformaSource({ pf }: { pf: Proforma }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState(false);
  const [view, setView] = useState<{ blob: Blob; name: string; title: string } | null>(null);
  const files = pf.sourceFiles ?? [];
  const can = auth.allowed({ type: 'attachProformaSource', id: pf.id, file: { fileId: 'x', name: 'x', size: 1, type: '' } });
  if (!files.length && !can) return null;

  const attach = async (blob: Blob, name: string, type: string) => {
    const fileId = newFileId(supplierScope(pf.supplierId), `${pf.id}-source`, files.length);
    await putBlob(fileId, blob);
    const mime = type || blob.type || 'application/octet-stream';
    // Pas encore de PI : le fichier devient la proforma à signer (puis à envoyer) ; sinon il est gardé comme fichier source
    const asPi = { type: 'uploadProforma' as const, id: pf.id, fileId, name, size: blob.size, mime };
    if (!pf.versions?.length && auth.allowed(asPi)) dispatch(asPi);
    else dispatch({ type: 'attachProformaSource', id: pf.id, file: { fileId, name, size: blob.size, type: mime } });
  };
  const open = async (f: (typeof files)[number], dl = false) => {
    const b = await getBlob(f.fileId);
    if (!b) return toast(`${f.name} : fichier introuvable`);
    if (dl) await saveBlob(b, f.name);
    else setView({ blob: b, name: f.name, title: `Proforma fournisseur · ${f.name}` });
  };

  return (
    <section className="card pad mt pfs" aria-label="Proforma du fournisseur (fichier source)">
      <div className="card-title">
        <Paperclip size={18} className="green" /> Proforma du fournisseur (fichier source)
      </div>
      {!files.length && <p className="small muted">Aucun fichier source pour cette proforma (reprise du tableau de suivi ou de TCI). Joignez-le, ou retrouvez-le dans vos mails et le Drive.</p>}
      {files.map((f) => (
        <div key={f.fileId} className="alert-line">
          <Paperclip size={15} className="green" />
          <span className="bold">{f.name}</span>
          <span className="xs muted">
            {fsize(f.size)} · {f.by} · {fdate(f.at.slice(0, 10))}
          </span>
          <span className="grow" />
          <button type="button" className="btn sm primary" aria-label={`Voir ${f.name}`} onClick={() => open(f)}>
            <Eye size={14} />
          </button>
          <button type="button" className="btn sm" aria-label={`Télécharger ${f.name}`} onClick={() => open(f, true)}>
            <Download size={14} />
          </button>
        </div>
      ))}
      {can && (
        <div className="row wrap mt" style={{ gap: 8 }}>
          <input
            ref={input}
            type="file"
            hidden
            aria-label="Joindre la proforma du fournisseur"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setBusy(true);
              try {
                await attach(f, f.name, f.type);
                toast(`Proforma du fournisseur jointe : ${f.name}`);
              } catch {
                toast('Envoi du fichier impossible, réessayez.');
              } finally {
                setBusy(false);
              }
            }}
          />
          <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 size={15} className="spin" /> : <Paperclip size={15} />} Joindre la proforma fournisseur
          </button>
          <button type="button" className="btn" onClick={() => setSearch(true)}>
            <FolderSearch size={15} /> Rechercher dans mails & Drive
          </button>
        </div>
      )}
      {search && <SourceSearch pf={pf} onClose={() => setSearch(false)} attach={attach} />}
      {view && <PdfViewer {...view} pdfAsImages onClose={() => setView(null)} />}
    </section>
  );
}

function SourceSearch({ pf, onClose, attach }: { pf: Proforma; onClose: () => void; attach: (b: Blob, name: string, type: string) => Promise<void> }) {
  const { state } = useStore();
  const clientId = state.settings.driveClientId;
  const n = pfNumbers(pf);
  const terms = [...new Set([n.pi, n.four, n.tci].filter((x) => x && x.length >= 4))];
  const [phase, setPhase] = useState<'idle' | 'search' | 'done' | 'import'>('idle');
  const [docs, setDocs] = useState<FoundDoc[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const run = async () => {
    setPhase('search');
    try {
      const r = await searchContainerDocs(clientId!, terms);
      setDocs(r.docs);
      setErrors(r.errors);
      setPick({});
      setPhase('done');
    } catch {
      setErrors(['Connexion Google impossible (fenêtre bloquée ou annulée) : réessayez.']);
      setPhase('idle');
    }
  };
  const chosen = docs.filter((d) => pick[d.key]);
  const importAll = async () => {
    setPhase('import');
    let k = 0;
    for (const d of chosen) {
      try {
        await attach(await fetchFoundDoc(clientId!, d), d.name, d.mimeType);
        k++;
      } catch {
        toast(`Import impossible : ${d.name}`);
      }
    }
    toast(`${k} fichier(s) joint(s) à ${pf.id}`);
    onClose();
  };
  return (
    <Dialog
      title="Retrouver la proforma du fournisseur"
      sub={`Dans tes mails (pièces jointes) et Google Drive · ${terms.join(' · ') || 'aucun numéro'}`}
      onClose={onClose}
      className="cds-dialog"
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Fermer
          </button>
          {phase === 'done' && (
            <button type="button" className="btn primary" disabled={!chosen.length} onClick={importAll}>
              Joindre {chosen.length} fichier(s)
            </button>
          )}
        </>
      }
    >
      {!clientId ? (
        <p className="small muted">La connexion Google (Gmail et Drive) n’est pas configurée : Paramètres › Google Drive.</p>
      ) : !terms.length ? (
        <p className="small muted">Renseignez d’abord un n° (proforma, commande fournisseur ou TCI) dans Détails : c’est ce qui est cherché.</p>
      ) : phase === 'idle' ? (
        <>
          <p className="small">On cherche les fichiers qui portent ces numéros dans tes mails et le Drive. Rien n’est modifié dans Gmail ni dans Drive.</p>
          <button type="button" className="btn primary" onClick={run}>
            <FolderSearch size={16} /> Lancer la recherche
          </button>
        </>
      ) : phase === 'search' || phase === 'import' ? (
        <p className="small">
          <Loader2 size={15} className="spin" /> {phase === 'search' ? 'Recherche dans les mails et le Drive…' : 'Ajout des fichiers…'}
        </p>
      ) : !docs.length ? (
        <p className="small muted">Aucun fichier trouvé avec ces numéros.</p>
      ) : (
        <ul className="cds-list">
          {docs.map((d) => (
            <li key={d.key}>
              <span className={`cds-src ${d.source}`}>{d.source === 'gmail' ? <Mail size={14} /> : <FolderSearch size={14} />}</span>
              <span className="cds-name">
                <b>{d.name}</b>
                <small>
                  {d.source === 'gmail' ? `${d.from} · ${d.subject}` : 'Google Drive'} · {d.date ? fdate(d.date.slice(0, 10)) : ''} · {fsize(d.size)} · trouvé par {d.match}
                </small>
              </span>
              <label className="row" style={{ gap: 6 }}>
                <input type="checkbox" checked={!!pick[d.key]} onChange={(e) => setPick({ ...pick, [d.key]: e.target.checked })} /> Joindre
              </label>
            </li>
          ))}
        </ul>
      )}
      {errors.length > 0 && <p className="small orange">{errors.join(' · ')}</p>}
    </Dialog>
  );
}
