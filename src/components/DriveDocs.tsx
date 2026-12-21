import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ExternalLink, FolderSearch, Loader2 } from 'lucide-react';
import { byId, canDriveImport, canPackFiles, currentUser, useAuth, useStore } from '../data/store';
import type { PackFile, PackFileKind, Product, ProductPhoto } from '../data/types';
import { lightenPhoto, pickMainPhoto } from '../lib/productPhotos';
import { DRIVE_MAX, downloadDriveFile, driveShareToken, driveToken, searchProductDocs, searchTerms, shareDriveFile, type DriveFile, type DriveKind } from '../lib/drive';
import { mailRecipients } from '../lib/mail/outbox';
import { fsize, newFileId, putBlob, supplierScope } from '../lib/files';
import { fdate } from '../lib/format';
import { Dialog } from './QuoteDialogs';
import { toast } from './ui-shared';

const KIND_LABEL: Record<DriveKind, string> = {
  pack: 'Pack',
  diecut: 'Die cut',
  oldpack: 'Ancien pack',
  photo: 'Photo du produit',
  fds: 'FDS (fiche de sécurité)',
  certificat: 'Certificat',
  test: 'Rapport d’essai',
  document: 'Document',
};
/** Documents rangés dans les fiches qualité du pack, avec leur type */
const QUALITY_OF: Partial<Record<DriveKind, string>> = {
  fds: 'MSDS (fiche de sécurité)',
  certificat: 'Certificat de conformité',
  test: 'Rapport de test',
  document: 'Autre',
};
const isImage = (f: DriveFile, blob?: Blob) => /^image\//.test(blob?.type || f.mimeType) || /\.(jpe?g|png|webp|gif)$/i.test(f.name);

/**
 * Fiche produit › « Rechercher docs existants » : la plateforme cherche dans Google Drive (Mon Drive et Drive partagés)
 * les fichiers au nom de la réf. JONAS, de la réf. fournisseur ou de l'EAN du produit, propose die cut / ancien pack,
 * et importe ceux qu'on coche dans le pack du produit.
 */
export function DriveDocsButton({ p, compact }: { p: Product; compact?: boolean }) {
  const { state } = useStore();
  const me = currentUser(state);
  const [open, setOpen] = useState(false);
  if (!canPackFiles(state, me, p.id, 'oldpack') && !canPackFiles(state, me, p.id, 'diecut') && !canDriveImport(state, me, p.id)) return null;
  const title = 'Chercher dans Google Drive die cuts, anciens packs, photos, FDS, certificats et rapports d’essai de ce produit';
  return (
    <>
      {compact ? (
        <button
          type="button"
          className="pk-drive"
          title={title}
          aria-label={`Rechercher docs existants : ${p.ref}`}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <FolderSearch size={15} />
        </button>
      ) : (
        <button className="btn" onClick={() => setOpen(true)} title={title}>
          <FolderSearch size={16} /> Rechercher docs existants
        </button>
      )}
      {open && (
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} style={{ display: 'contents' }}>
          <DriveDocsDialog p={p} onClose={() => setOpen(false)} />
        </span>
      )}
    </>
  );
}

function DriveDocsDialog({ p, onClose }: { p: Product; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const me = currentUser(state);
  const auth = useAuth();
  const canPhotos = auth.allowed({ type: 'addProductPhotos', items: [{ productId: p.id, photos: [{ fileId: 'x', mime: 'image/jpeg' }] }] });
  const clientId = state.settings.driveClientId;
  const demo = !!import.meta.env.VITE_ARTIFACT;
  const [phase, setPhase] = useState<'idle' | 'search' | 'done' | 'import'>('idle');
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [pick, setPick] = useState<Record<string, DriveKind | ''>>({});
  const [error, setError] = useState('');
  // Fichiers trop lourds : laissés dans Drive, ajoutés comme lien, et partagés avec l'équipe et le fournisseur
  const [share, setShare] = useState(true);
  const supplier = byId(state.suppliers, p.supplierId);
  const supplierEmails = mailRecipients(supplier).map((r) => r.email);
  const TEAM_DOMAIN = 'jonas-france.com';
  const terms = searchTerms(p);
  const already = new Set((p.pack.files ?? []).map((f) => `${f.kind}|${f.name}`));
  const isDup = (f: DriveFile) => already.has(`${QUALITY_OF[f.kind] ? 'quality' : f.kind}|${f.name}`);

  const search = async () => {
    setError('');
    setPhase('search');
    try {
      const tok = await driveToken(clientId!);
      const found = await searchProductDocs(tok, p);
      setFiles(found);
      // Coché d'office : les fichiers importables pas encore dans le pack
      setPick(Object.fromEntries(found.map((f) => [f.id, !isDup(f) && !(f.size > DRIVE_MAX && f.kind === 'photo') ? f.kind : ''])));
      setPhase('done');
    } catch (e) {
      setError(
        (e as Error).message === 'refused' || (e as Error).message === 'popup_closed'
          ? 'Connexion Google annulée.'
          : 'Recherche impossible : vérifiez la connexion Google (compte jonas-france.com) puis réessayez.',
      );
      setPhase('idle');
    }
  };

  const chosen = files.filter((f) => pick[f.id]);
  // Photo qui deviendra la principale à l'import (d'après le nom), parmi les photos cochées
  const mainPick = pickMainPhoto(
    chosen.filter((f) => pick[f.id] === 'photo' && isImage(f) && f.size <= DRIVE_MAX),
    (f) => f.name,
    p,
  );
  const importAll = async () => {
    setPhase('import');
    let n = 0;
    try {
      const tok = await driveToken(clientId!);
      const byKind = new Map<PackFileKind, Omit<PackFile, 'kind' | 'version' | 'uploadedAt' | 'uploadedBy'>[]>();
      const photos: ProductPhoto[] = [];
      const photoName = new Map<string, string>();
      const linked: DriveFile[] = [];
      for (const [i, f] of chosen.entries()) {
        const kind = pick[f.id] as DriveKind;
        const quality = QUALITY_OF[kind];
        const packKind: PackFileKind | null = kind === 'photo' ? null : quality ? 'quality' : (kind as PackFileKind);
        if (kind === 'photo' ? !canPhotos : !canPackFiles(state, me, p.id, packKind!) && !canDriveImport(state, me, p.id)) continue;
        if (kind === 'photo' && !isImage(f)) continue;
        // Trop lourd : lien vers le fichier resté dans Google Drive (aucun téléchargement)
        if (f.size > DRIVE_MAX) {
          if (kind === 'photo') continue;
          byKind.set(packKind!, [
            ...(byKind.get(packKind!) ?? []),
            { id: `drive:${f.id}`, name: f.name, path: f.folder ? `${f.folder}/${f.name}` : f.name, size: f.size, type: f.mimeType, ...(quality ? { docType: quality } : {}) },
          ]);
          linked.push(f);
          n++;
          continue;
        }
        const raw = await downloadDriveFile(tok, f);
        const blob = kind === 'photo' ? await lightenPhoto(raw, raw.type || f.mimeType) : raw;
        const id = newFileId(supplierScope(p.supplierId), `${p.id}-${kind}`, i);
        await putBlob(id, blob);
        if (kind === 'photo') {
          photos.push({ fileId: id, mime: blob.type || f.mimeType });
          photoName.set(id, f.name);
        }
        else
          byKind.set(packKind!, [
            ...(byKind.get(packKind!) ?? []),
            { id, name: f.name, path: f.folder ? `${f.folder}/${f.name}` : f.name, size: blob.size, type: blob.type || f.mimeType, ...(quality ? { docType: quality } : {}) },
          ]);
        n++;
      }
      // Fiches qualité : un envoi par type de document
      for (const [kind, list] of byKind)
        if (kind === 'quality')
          for (const t of new Set(list.map((x) => x.docType))) dispatch({ type: 'addPackFiles', productId: p.id, kind, files: list.filter((x) => x.docType === t), fromDrive: true });
        else dispatch({ type: 'addPackFiles', productId: p.id, kind, files: list, fromDrive: true });
      // Photo principale choisie d'après le nom : « RÉF$all » (tous les coloris), sinon « RÉF » (sans suffixe)
      const main = pickMainPhoto(photos, (x) => photoName.get(x.fileId) ?? '', p);
      if (photos.length) dispatch({ type: 'addProductPhotos', items: [{ productId: p.id, photos, main: main?.fileId }] });
      let shared = '';
      if (linked.length && share) {
        try {
          const st = await driveShareToken(clientId!);
          const fails = new Set<string>();
          for (const f of linked) (await shareDriveFile(st, f.id, { domain: TEAM_DOMAIN, emails: supplierEmails })).failed.forEach((x) => fails.add(x));
          shared = fails.size ? ` · partage refusé par Drive pour ${[...fails].join(', ')}` : ` · accès donné à l’équipe JONAS${supplierEmails.length ? ` et à ${supplier.shortName}` : ''}`;
        } catch {
          shared = ' · partage non fait (autorisation Google refusée)';
        }
      }
      toast(
        `${n} fichier(s) ajouté(s) depuis Google Drive pour ${p.ref}${photos.length ? ` dont ${photos.length} photo(s)` : ''}${linked.length ? ` · ${linked.length} en lien Drive` : ''}${shared}${main ? ` · photo principale : ${photoName.get(main.fileId)}` : ''}`,
      );
      onClose();
    } catch {
      toast(n ? `${n} document(s) importé(s), les autres n’ont pas pu être téléchargés` : 'Import impossible : réessayez');
      setPhase('done');
    }
  };

  return (
    <Dialog
      title="Rechercher les docs existants"
      className="drv-dialog"
      sub={`${p.ref} · ${p.name} — Google Drive (Mon Drive et Drive partagés)`}
      onClose={onClose}
      foot={
        <>
          <span>{phase === 'done' ? `${files.length} fichier(s) trouvé(s) · ${chosen.length} à importer` : `Recherche : ${terms.join(' · ') || '—'}`}</span>
          <button type="button" className="btn ghost" onClick={onClose}>
            Fermer
          </button>
          {phase === 'done' || phase === 'import' ? (
            <button type="button" className="btn primary" disabled={!chosen.length || phase === 'import'} onClick={importAll}>
              {phase === 'import' ? <Loader2 size={16} className="spin" /> : <Download size={16} />} Importer ({chosen.length})
            </button>
          ) : (
            <button type="button" className="btn primary" disabled={demo || !clientId || !terms.length || phase === 'search'} onClick={search}>
              {phase === 'search' ? <Loader2 size={16} className="spin" /> : <FolderSearch size={16} />} {phase === 'search' ? 'Recherche…' : 'Rechercher dans Google Drive'}
            </button>
          )}
        </>
      }
    >
      {demo ? (
        <p className="bk-wide small orange">Démo : la recherche Google Drive est disponible sur la plateforme (jonas-buying.vercel.app).</p>
      ) : !clientId ? (
        <p className="bk-wide small orange">
          Google Drive n’est pas encore connecté à la plateforme : le pilote renseigne l’identifiant client Google dans{' '}
          {me.role === 'pilote' ? <Link to="/parametres">Paramètres › Google Drive</Link> : 'Paramètres › Google Drive'}.
        </p>
      ) : phase === 'idle' || phase === 'search' ? (
        <p className="bk-wide small muted">
          La plateforme cherche les fichiers dont le nom contient <b>{terms.join('</b>, <b>') || '—'}</b> (réf. JONAS, réf. fournisseur, EAN), et ceux des dossiers à ce nom. Le type est proposé
          d’après le nom (die cut, FDS / SDS, certificat, rapport d’essai, photo) ; vous pouvez le changer avant l’import. Les photos vont dans la galerie du produit, les FDS, certificats et rapports
          dans les fiches qualité. Une fenêtre Google demande votre accord (lecture seule) la première fois.
        </p>
      ) : null}
      {error && <p className="bk-wide small red">{error}</p>}
      {phase !== 'idle' && phase !== 'search' && files.some((f) => f.size > DRIVE_MAX) && (
        <label className="bk-wide small drv-share">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> Fichiers trop lourds (lien Drive) : donner l’accès en lecture à l’équipe JONAS ({TEAM_DOMAIN})
          {supplierEmails.length ? ` et à ${supplier.shortName} (${supplierEmails.join(', ')})` : ''}. Google demande une fois l’autorisation de gérer les partages.
        </label>
      )}
      {phase !== 'idle' && phase !== 'search' && (
        <div className="bk-wide drv-list" role="table" aria-label="Fichiers trouvés dans Google Drive">
          {!files.length && <div className="empty small">Aucun fichier au nom de {terms.join(', ')} dans Google Drive.</div>}
          {files.map((f) => {
            const tooBig = f.size > DRIVE_MAX;
            const dup = isDup(f);
            return (
              <div key={f.id} className={`drv-row ${pick[f.id] ? 'on' : ''}`} role="row">
                <input type="checkbox" aria-label={`Importer ${f.name}`} checked={!!pick[f.id]} onChange={(e) => setPick({ ...pick, [f.id]: e.target.checked ? f.kind : '' })} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <b className="drv-name" title={f.name}>
                    {f.name}
                  </b>
                  <small className="muted drv-meta" title={f.folder ? `dossier ${f.folder}` : undefined}>
                    {fsize(f.size)}
                    {f.modifiedTime ? ` · ${fdate(f.modifiedTime.slice(0, 10))}` : ''}
                    {f.folder ? ` · dossier ${f.folder}` : ''} · trouvé par {f.match}
                    {dup ? ' · déjà dans le pack' : ''}
                    {mainPick?.id === f.id ? ' · ' : ''}
                    {mainPick?.id === f.id && <b className="green">photo principale</b>}
                    {tooBig ? ' · trop lourd : ajouté comme lien Google Drive' : ''}
                  </small>
                </div>
                <select
                  className="input"
                  aria-label={`Type de ${f.name}`}
                  value={pick[f.id] || f.kind}
                  onChange={(e) => {
                    const k = e.target.value as DriveKind;
                    setFiles(files.map((x) => (x.id === f.id ? { ...x, kind: k } : x)));
                    if (pick[f.id]) setPick({ ...pick, [f.id]: k });
                  }}
                >
                  {(Object.keys(KIND_LABEL) as DriveKind[]).map((k) => (
                    <option key={k} value={k} disabled={k === 'photo' && (!isImage(f) || tooBig)}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
                {f.webViewLink && (
                  <a className="icon-btn" href={f.webViewLink} target="_blank" rel="noreferrer" aria-label={`Ouvrir ${f.name} dans Drive`} title="Ouvrir dans Google Drive">
                    <ExternalLink size={15} />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}

/** Paramètres › Google Drive : identifiant client OAuth (public) de l'application Google de JONAS */
export function DriveSettingsCard() {
  const { state, dispatch } = useStore();
  const [v, setV] = useState(state.settings.driveClientId ?? '');
  const valid = /^[\w-]+\.apps\.googleusercontent\.com$/.test(v.trim());
  return (
    <section className="card pad" aria-label="Google Drive">
      <div className="card-title">
        <FolderSearch size={18} className="green" /> Google Drive · docs existants
      </div>
      <p className="small muted">
        Permet à « Rechercher docs existants » (fiche produit) de retrouver les die cuts et anciens packs dans Google Drive. Chaque utilisateur se connecte avec son compte Google, en lecture seule.
        Collez ici l’identifiant client OAuth de type « Application Web » (Google Cloud), avec l’origine autorisée {location.origin}.
      </p>
      <div className="row" style={{ gap: 8 }}>
        <input className="input grow" aria-label="Identifiant client Google" placeholder="123456789-xxxx.apps.googleusercontent.com" value={v} onChange={(e) => setV(e.target.value)} />
        <button
          type="button"
          className="btn primary"
          disabled={(!!v.trim() && !valid) || v.trim() === (state.settings.driveClientId ?? '')}
          onClick={() => {
            dispatch({ type: 'setDriveClientId', clientId: v });
            toast(v.trim() ? 'Google Drive connecté à la plateforme' : 'Google Drive déconnecté');
          }}
        >
          Enregistrer
        </button>
      </div>
      {!!v.trim() && !valid && <small className="red">L’identifiant se termine par « .apps.googleusercontent.com »</small>}
      <MailViaRow />
    </section>
  );
}

/** Paramètres : envoi des e-mails fournisseurs par Gmail (boîte de chacun) ou par Resend (serveur) */
function MailViaRow() {
  const { state, dispatch } = useStore();
  const via = state.settings.mailVia ?? (state.settings.driveClientId ? 'gmail' : 'resend');
  const clientId = state.settings.driveClientId;
  return (
    <div className="mt" style={{ display: 'grid', gap: 8 }}>
      <label className="row" style={{ gap: 8 }}>
        <b className="small">Envoi des e-mails fournisseurs</b>
        <select
          className="input"
          style={{ width: 'auto' }}
          aria-label="Envoi des e-mails fournisseurs"
          value={via}
          onChange={(e) => {
            dispatch({ type: 'setMailVia', via: e.target.value as 'gmail' | 'resend' });
            toast(e.target.value === 'gmail' ? 'E-mails envoyés par Gmail' : 'E-mails envoyés par Resend');
          }}
        >
          <option value="gmail">Gmail (boîte de la personne qui agit)</option>
          <option value="resend">Resend (adresse unique, serveur)</option>
        </select>
      </label>
      {via === 'gmail' && (
        <div className="row small" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="muted grow">
            Chaque e-mail part de votre Gmail. Activez « Gmail API » dans le même projet Google Cloud. Autorisez une fois par session : les envois partent ensuite seuls pendant une heure (sinon un
            clic « Envoyer avec Gmail » sur la carte de l’e-mail).
          </span>
          <button
            type="button"
            className="btn sm"
            disabled={!clientId}
            onClick={async () => {
              try {
                const { gmailAuthorize } = await import('../lib/mail/gmail');
                await gmailAuthorize(clientId!);
                toast('Gmail autorisé : les e-mails partiront automatiquement pendant une heure');
              } catch {
                toast('Autorisation Gmail refusée ou impossible');
              }
            }}
          >
            Autoriser l’envoi Gmail
          </button>
        </div>
      )}
    </div>
  );
}
