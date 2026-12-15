// Conteneur › « Rechercher docs (mails & Drive) » : BL, Packing List, Facture, Telex release retrouvés dans Gmail et Google Drive,
// type proposé d'après le nom, import en un clic sur le conteneur. Lecture seule côté Google.
import { useState } from 'react';
import { ExternalLink, FolderSearch, Loader2, Mail } from 'lucide-react';
import type { Container } from '../data/types';
import { useStore } from '../data/store';
import { containerTerms, CTN_DOCS, fetchFoundDoc, searchContainerDocs, type CtnDoc, type FoundDoc } from '../lib/containerDocSearch';
import { forwarderScope, fsize, newFileId, putBlob, supplierScope } from '../lib/files';
import { fdate } from '../lib/format';
import { Dialog } from './QuoteDialogs';
import { toast } from './ui-shared';
import { useT } from '../i18n';

const LABEL: Record<CtnDoc, string> = { 'BL.pdf': 'BL', 'Packing List.xlsx': 'Packing List', 'Invoice.pdf': 'Facture', 'Telex Release.pdf': 'Telex release' };

export default function ContainerDocSearch({ c, byForwarder = false }: { c: Container; byForwarder?: boolean }) {
  const [open, setOpen] = useState(false);
  const { t } = useT();
  return (
    <>
      <button type="button" className="btn ctp-search" onClick={() => setOpen(true)} title={t('cl.searchDocsHint')}>
        <FolderSearch size={16} /> {t('cl.searchDocs')}
      </button>
      {open && <SearchDialog c={c} byForwarder={byForwarder} onClose={() => setOpen(false)} />}
    </>
  );
}

function SearchDialog({ c, byForwarder, onClose }: { c: Container; byForwarder: boolean; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const clientId = state.settings.driveClientId;
  const terms = containerTerms(state, c);
  const [phase, setPhase] = useState<'idle' | 'search' | 'done' | 'import'>('idle');
  const [docs, setDocs] = useState<FoundDoc[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [pick, setPick] = useState<Record<string, CtnDoc | ''>>({});

  const search = async () => {
    setPhase('search');
    try {
      const r = await searchContainerDocs(clientId!, terms);
      setDocs(r.docs);
      setErrors(r.errors);
      // Coché d'office : un fichier par type manquant (le plus récent)
      const taken = new Set(Object.keys(c.docFiles ?? {}));
      const p: Record<string, CtnDoc | ''> = {};
      for (const d of r.docs) {
        if (d.guess && !taken.has(d.guess)) {
          p[d.key] = d.guess;
          taken.add(d.guess);
        } else p[d.key] = '';
      }
      setPick(p);
      setPhase('done');
    } catch (e) {
      const m = (e as Error)?.message;
      setErrors([
        m === 'popup_blocked'
          ? 'La fenêtre de connexion Google a été bloquée par le navigateur : autorisez les fenêtres pop-up pour ce site puis relancez.'
          : m === 'popup_closed' || m === 'refused'
            ? 'Connexion Google annulée.'
            : m === 'timeout'
              ? 'Pas de réponse de Google : vérifiez la fenêtre de connexion (elle peut être derrière celle-ci) puis relancez.'
              : 'Connexion Google impossible.',
      ]);
      setPhase('idle');
    }
  };

  const chosen = docs.filter((d) => pick[d.key]);
  const importAll = async () => {
    setPhase('import');
    let n = 0;
    for (const d of chosen) {
      try {
        const blob = await fetchFoundDoc(clientId!, d);
        const doc = pick[d.key] as CtnDoc;
        const scope = byForwarder && c.forwarder ? forwarderScope(c.forwarder) : supplierScope(c.supplierId);
        const fileId = newFileId(scope, `${c.id}-${doc.replace(/\W+/g, '-')}`, 0);
        await putBlob(fileId, blob);
        dispatch({ type: 'addContainerDoc', containerId: c.id, doc, file: { fileId, name: d.name, size: blob.size, type: blob.type || d.mimeType } });
        n++;
      } catch {
        toast(`Import impossible : ${d.name}`);
      }
    }
    toast(`${n} document(s) ajouté(s) au conteneur`);
    onClose();
  };

  return (
    <Dialog
      title="Rechercher les documents du conteneur"
      sub={`Dans tes mails (pièces jointes) et dans Google Drive · ${terms.join(' · ') || 'aucune référence'}`}
      onClose={onClose}
      className="cds-dialog"
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Fermer
          </button>
          {phase === 'done' && (
            <button type="button" className="btn primary" disabled={!chosen.length} onClick={importAll}>
              Ajouter {chosen.length} document(s) au conteneur
            </button>
          )}
        </>
      }
    >
      {!clientId ? (
        <p className="small muted">La connexion Google (Gmail et Drive) n’est pas configurée : Paramètres › Google Drive.</p>
      ) : !terms.length ? (
        <p className="small muted">Renseignez d’abord le n° de conteneur ou de booking : c’est ce qui est cherché dans les mails et le Drive.</p>
      ) : phase === 'idle' ? (
        <>
          <p className="small">On cherche le BL, la Packing List, la facture et le Telex release dans tes mails et dans le Drive. Rien n’est modifié dans Gmail ni dans Drive.</p>
          <button type="button" className="btn primary" onClick={search}>
            <FolderSearch size={16} /> Lancer la recherche
          </button>
        </>
      ) : phase === 'search' || phase === 'import' ? (
        <p className="small">
          <Loader2 size={15} className="spin" />{' '}
          {phase === 'search' ? 'Connexion Google puis recherche dans les mails et le Drive (quelques secondes ; acceptez l’autorisation Google si elle s’affiche)…' : 'Ajout des documents…'}
        </p>
      ) : !docs.length ? (
        <p className="small muted">Aucun document trouvé avec ces références.</p>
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
              <select className="input" aria-label={`Type de document : ${d.name}`} value={pick[d.key] ?? ''} onChange={(e) => setPick({ ...pick, [d.key]: e.target.value as CtnDoc | '' })}>
                <option value="">Ne pas ajouter</option>
                {CTN_DOCS.map((x) => (
                  <option key={x} value={x}>
                    {LABEL[x]}
                  </option>
                ))}
              </select>
              {d.link && (
                <a className="icon-btn" href={d.link} target="_blank" rel="noreferrer" aria-label={`Ouvrir ${d.name}`} title="Ouvrir">
                  <ExternalLink size={15} />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {errors.map((e) => (
        <p key={e} className="small red">
          {e}
        </p>
      ))}
    </Dialog>
  );
}
