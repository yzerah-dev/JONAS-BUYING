import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Download, ExternalLink, FolderSearch, Loader2, Square } from 'lucide-react';
import { byId, canDriveImport, canDriveSearch, canPackFiles, currentUser, useAuth, useStore, type Action, type State } from '../data/store';
import type { PackFile, PackFileKind, Product, ProductPhoto, User } from '../data/types';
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
const TEAM_DOMAIN = 'jonas-france.com';
const SEARCH_TITLE = 'Chercher dans Google Drive die cuts, anciens packs, photos, FDS, certificats et rapports d’essai';

type Pick = Record<string, DriveKind | ''>;
/** Fichier déjà dans le pack du produit (même type, même nom) */
const isDupIn = (p: Product, f: DriveFile) => (p.pack.files ?? []).some((x) => x.kind === (QUALITY_OF[f.kind] ? 'quality' : f.kind) && x.name === f.name);
/** Coché d'office : les fichiers importables pas encore dans le pack (une photo trop lourde ne peut pas être importée) */
const defaultPick = (p: Product, found: DriveFile[]): Pick =>
  Object.fromEntries(found.map((f) => [f.id, !isDupIn(p, f) && !(f.size > DRIVE_MAX && f.kind === 'photo') ? f.kind : '']));
/** Photo qui deviendra la principale à l'import (d'après le nom), parmi les photos cochées */
const mainPhotoOf = (p: Product, files: DriveFile[], pick: Pick) =>
  pickMainPhoto(
    files.filter((f) => pick[f.id] === 'photo' && isImage(f) && f.size <= DRIVE_MAX),
    (f) => f.name,
    p,
  );

interface ImportCtx {
  tok: string;
  state: State;
  me: User;
  dispatch: (a: Action) => void;
  /** Droit d'ajouter des photos à ce produit */
  canPhotos: (productId: string) => boolean;
}
interface ImportResult {
  n: number;
  photos: number;
  /** Trop lourds : laissés dans Drive, ajoutés comme lien */
  linked: DriveFile[];
  mainName?: string;
  /** Téléchargements en échec (les autres fichiers sont importés) */
  failed: number;
}

/**
 * Import dans un produit des fichiers Drive choisis : photos dans la galerie (photo principale d'après le nom),
 * die cut / pack / ancien pack dans le pack, FDS / certificats / rapports dans les fiches qualité ; trop lourd : lien Drive.
 * Même règle pour la recherche d'un produit et pour la recherche groupée.
 */
async function importDriveFiles(ctx: ImportCtx, p: Product, files: DriveFile[], pick: Pick): Promise<ImportResult> {
  const { tok, state, me, dispatch } = ctx;
  const canPhotos = ctx.canPhotos(p.id);
  const byKind = new Map<PackFileKind, Omit<PackFile, 'kind' | 'version' | 'uploadedAt' | 'uploadedBy'>[]>();
  const photos: ProductPhoto[] = [];
  const photoName = new Map<string, string>();
  const linked: DriveFile[] = [];
  let n = 0;
  let failed = 0;
  for (const [i, f] of files.filter((x) => pick[x.id]).entries()) {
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
    try {
      const raw = await downloadDriveFile(tok, f);
      const blob = kind === 'photo' ? await lightenPhoto(raw, raw.type || f.mimeType) : raw;
      const id = newFileId(supplierScope(p.supplierId), `${p.id}-${kind}`, i);
      await putBlob(id, blob);
      if (kind === 'photo') {
        photos.push({ fileId: id, mime: blob.type || f.mimeType });
        photoName.set(id, f.name);
      } else
        byKind.set(packKind!, [
          ...(byKind.get(packKind!) ?? []),
          { id, name: f.name, path: f.folder ? `${f.folder}/${f.name}` : f.name, size: blob.size, type: blob.type || f.mimeType, ...(quality ? { docType: quality } : {}) },
        ]);
      n++;
    } catch {
      failed++;
    }
  }
  // Fiches qualité : un envoi par type de document
  for (const [kind, list] of byKind)
    if (kind === 'quality')
      for (const t of new Set(list.map((x) => x.docType))) dispatch({ type: 'addPackFiles', productId: p.id, kind, files: list.filter((x) => x.docType === t), fromDrive: true });
    else dispatch({ type: 'addPackFiles', productId: p.id, kind, files: list, fromDrive: true });
  // Photo principale choisie d'après le nom : « RÉF$all » (tous les coloris), sinon « RÉF » (sans suffixe)
  const main = pickMainPhoto(photos, (x) => photoName.get(x.fileId) ?? '', p);
  if (photos.length) dispatch({ type: 'addProductPhotos', items: [{ productId: p.id, photos, main: main?.fileId }] });
  return { n, photos: photos.length, linked, mainName: main ? photoName.get(main.fileId) : undefined, failed };
}

/** Fichiers trop lourds (lien Drive) : accès en lecture donné à l'équipe JONAS et aux contacts du fournisseur ; texte du résultat */
async function shareLinked(clientId: string, linked: { f: DriveFile; emails: string[] }[], okText: string): Promise<string> {
  if (!linked.length) return '';
  try {
    const st = await driveShareToken(clientId);
    const fails = new Set<string>();
    for (const { f, emails } of linked) (await shareDriveFile(st, f.id, { domain: TEAM_DOMAIN, emails })).failed.forEach((x) => fails.add(x));
    return fails.size ? ` · partage refusé par Drive pour ${[...fails].join(', ')}` : okText;
  } catch {
    return ' · partage non fait (autorisation Google refusée)';
  }
}

/** Google Drive pas utilisable ici (démo, ou pas encore connecté par le pilote) */
function DriveNotReady({ me }: { me: User }) {
  return import.meta.env.VITE_ARTIFACT ? (
    <p className="bk-wide small orange">Démo : la recherche Google Drive est disponible sur la plateforme (jonas-buying.vercel.app).</p>
  ) : (
    <p className="bk-wide small orange">
      Google Drive n’est pas encore connecté à la plateforme : le pilote renseigne l’identifiant client Google dans{' '}
      {me.role === 'pilote' ? <Link to="/parametres">Paramètres › Google Drive</Link> : 'Paramètres › Google Drive'}.
    </p>
  );
}

/** Une ligne de résultat : à importer ou non, type proposé (modifiable), lien vers Drive */
function FileRow({
  f,
  kind,
  dup,
  main,
  onPick,
  onKind,
}: {
  f: DriveFile;
  kind: DriveKind | '';
  dup: boolean;
  main: boolean;
  onPick: (on: boolean) => void;
  onKind: (k: DriveKind) => void;
}) {
  const tooBig = f.size > DRIVE_MAX;
  return (
    <div className={`drv-row ${kind ? 'on' : ''}`} role="row">
      <input type="checkbox" aria-label={`Importer ${f.name}`} checked={!!kind} onChange={(e) => onPick(e.target.checked)} />
      <div className="grow" style={{ minWidth: 0 }}>
        <b className="drv-name" title={f.name}>
          {f.name}
        </b>
        <small className="muted drv-meta" title={f.folder ? `dossier ${f.folder}` : undefined}>
          {fsize(f.size)}
          {f.modifiedTime ? ` · ${fdate(f.modifiedTime.slice(0, 10))}` : ''}
          {f.folder ? ` · dossier ${f.folder}` : ''} · trouvé par {f.match}
          {dup ? ' · déjà dans le pack' : ''}
          {main ? ' · ' : ''}
          {main && <b className="green">photo principale</b>}
          {tooBig ? ' · trop lourd : ajouté comme lien Google Drive' : ''}
        </small>
      </div>
      <select className="input" aria-label={`Type de ${f.name}`} value={kind || f.kind} onChange={(e) => onKind(e.target.value as DriveKind)}>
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
}

/** Résultats d'un produit : type changé (et gardé coché s'il l'était), case cochée ou non */
const withKind = (files: DriveFile[], pick: Pick, id: string, k: DriveKind) => ({
  files: files.map((x) => (x.id === id ? { ...x, kind: k } : x)),
  pick: pick[id] ? { ...pick, [id]: k } : pick,
});

/**
 * Fiche produit › « Rechercher docs existants » : la plateforme cherche dans Google Drive (Mon Drive et Drive partagés)
 * les fichiers au nom de la réf. JONAS, de la réf. fournisseur ou de l'EAN du produit, propose die cut / ancien pack,
 * et importe ceux qu'on coche dans le pack du produit.
 */
export function DriveDocsButton({ p, compact }: { p: Product; compact?: boolean }) {
  const { state } = useStore();
  const me = currentUser(state);
  const [open, setOpen] = useState(false);
  if (!canDriveSearch(state, me, p.id)) return null;
  const title = `${SEARCH_TITLE} de ce produit`;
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
  const clientId = state.settings.driveClientId;
  const ready = !import.meta.env.VITE_ARTIFACT && !!clientId;
  const [phase, setPhase] = useState<'idle' | 'search' | 'done' | 'import'>('idle');
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [pick, setPick] = useState<Pick>({});
  const [error, setError] = useState('');
  // Fichiers trop lourds : laissés dans Drive, ajoutés comme lien, et partagés avec l'équipe et le fournisseur
  const [share, setShare] = useState(true);
  const supplier = byId(state.suppliers, p.supplierId);
  const supplierEmails = mailRecipients(supplier).map((r) => r.email);
  const terms = searchTerms(p);

  const search = async () => {
    setError('');
    setPhase('search');
    try {
      const tok = await driveToken(clientId!);
      const found = await searchProductDocs(tok, p);
      setFiles(found);
      setPick(defaultPick(p, found));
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
  const mainPick = mainPhotoOf(p, files, pick);
  const importAll = async () => {
    setPhase('import');
    try {
      const tok = await driveToken(clientId!);
      const canPhotos = (productId: string) => auth.allowed({ type: 'addProductPhotos', items: [{ productId, photos: [{ fileId: 'x', mime: 'image/jpeg' }] }] });
      const r = await importDriveFiles({ tok, state, me, dispatch, canPhotos }, p, files, pick);
      if (!r.n) {
        toast('Import impossible : réessayez');
        setPhase('done');
        return;
      }
      const shared = share
        ? await shareLinked(
            clientId!,
            r.linked.map((f) => ({ f, emails: supplierEmails })),
            ` · accès donné à l’équipe JONAS${supplierEmails.length ? ` et à ${supplier.shortName}` : ''}`,
          )
        : '';
      toast(
        `${r.n} fichier(s) ajouté(s) depuis Google Drive pour ${p.ref}${r.photos ? ` dont ${r.photos} photo(s)` : ''}${r.linked.length ? ` · ${r.linked.length} en lien Drive` : ''}${shared}${r.mainName ? ` · photo principale : ${r.mainName}` : ''}${r.failed ? ` · ${r.failed} fichier(s) n’ont pas pu être téléchargés` : ''}`,
      );
      onClose();
    } catch {
      toast('Import impossible : réessayez');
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
            <button type="button" className="btn primary" disabled={!ready || !terms.length || phase === 'search'} onClick={search}>
              {phase === 'search' ? <Loader2 size={16} className="spin" /> : <FolderSearch size={16} />} {phase === 'search' ? 'Recherche…' : 'Rechercher dans Google Drive'}
            </button>
          )}
        </>
      }
    >
      {!ready ? (
        <DriveNotReady me={me} />
      ) : phase === 'idle' || phase === 'search' ? (
        <p className="bk-wide small muted">
          La plateforme cherche les fichiers dont le nom contient <b>{terms.join('</b>, <b>') || '—'}</b> (réf. JONAS, réf. fournisseur, EAN), et ceux des dossiers à ce nom. Le
          type est proposé d’après le nom (die cut, FDS / SDS, certificat, rapport d’essai, photo) ; vous pouvez le changer avant l’import. Les photos vont dans la galerie du
          produit, les FDS, certificats et rapports dans les fiches qualité. Une fenêtre Google demande votre accord (lecture seule) la première fois.
        </p>
      ) : null}
      {error && <p className="bk-wide small red">{error}</p>}
      {phase !== 'idle' && phase !== 'search' && files.some((f) => f.size > DRIVE_MAX) && (
        <label className="bk-wide small drv-share">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> Fichiers trop lourds (lien Drive) : donner l’accès en lecture à l’équipe JONAS (
          {TEAM_DOMAIN}){supplierEmails.length ? ` et à ${supplier.shortName} (${supplierEmails.join(', ')})` : ''}. Google demande une fois l’autorisation de gérer les partages.
        </label>
      )}
      {phase !== 'idle' && phase !== 'search' && (
        <div className="bk-wide drv-list" role="table" aria-label="Fichiers trouvés dans Google Drive">
          {!files.length && <div className="empty small">Aucun fichier au nom de {terms.join(', ')} dans Google Drive.</div>}
          {files.map((f) => (
            <FileRow
              key={f.id}
              f={f}
              kind={pick[f.id] ?? ''}
              dup={isDupIn(p, f)}
              main={mainPick?.id === f.id}
              onPick={(on) => setPick({ ...pick, [f.id]: on ? f.kind : '' })}
              onKind={(k) => {
                const next = withKind(files, pick, f.id, k);
                setFiles(next.files);
                setPick(next.pick);
              }}
            />
          ))}
        </div>
      )}
    </Dialog>
  );
}

/** Produits cherchés en même temps (Google Drive : quelques requêtes par produit) */
const CONCURRENCY = 3;
interface Found {
  files: DriveFile[];
  pick: Pick;
  /** Recherche en échec pour ce produit */
  failed?: boolean;
}
/** Résultats affichés par paquets pendant la recherche (ms) */
const FLUSH_MS = 400;
/** Au-delà : la recherche prend plusieurs minutes, on le dit */
const LONG_SEARCH = 100;
const searchError = (e: unknown) =>
  (e as Error).message === 'refused' || (e as Error).message === 'popup_closed'
    ? 'Connexion Google annulée.'
    : 'Recherche impossible : vérifiez la connexion Google (compte jonas-france.com) puis réessayez.';

/**
 * Listes de produits (Développement, Total – Produits, fiche proforma) › sélection : « Rechercher die cut, pack, photos, docs ».
 * Une seule recherche Google Drive pour tous les produits cochés, résultats produit par produit, import groupé.
 */
export function DriveDocsBulkButton({ products, className = 'btn sm', onDone }: { products: Product[]; className?: string; onDone?: () => void }) {
  const { state } = useStore();
  const me = currentUser(state);
  const [open, setOpen] = useState(false);
  const usable = products.filter((p) => canDriveSearch(state, me, p.id));
  if (!usable.length) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} title={`${SEARCH_TITLE} des produits sélectionnés`}>
        <FolderSearch size={14} /> Rechercher die cut, pack, photos, docs ({usable.length})
      </button>
      {open && createPortal(<DriveDocsBulkDialog products={usable} skipped={products.length - usable.length} onClose={() => setOpen(false)} onDone={onDone} />, document.body)}
    </>
  );
}

/** Résultats d'un produit (redessiné seulement quand ses propres résultats changent) */
const ProductResult = memo(function ProductResult({ p, r, onChange }: { p: Product; r: Found; onChange: (id: string, next: Partial<Found>) => void }) {
  const on = r.files.filter((f) => r.pick[f.id]).length;
  const main = mainPhotoOf(p, r.files, r.pick);
  return (
    <section className="drv-prod" aria-label={`Fichiers de ${p.ref}`}>
      <header className="drv-prod-head">
        <input
          type="checkbox"
          aria-label={`Tout importer pour ${p.ref}`}
          checked={on === r.files.length}
          onChange={(e) => onChange(p.id, { pick: e.target.checked ? Object.fromEntries(r.files.map((f) => [f.id, f.size > DRIVE_MAX && f.kind === 'photo' ? '' : f.kind])) : {} })}
        />
        <Link to={`/produits/${p.id}`} target="_blank" rel="noreferrer">
          <b>{p.ref}</b>
        </Link>
        <span className="muted drv-name">{p.name}</span>
        <span className="grow" />
        <small className="muted">
          {r.files.length} trouvé(s) · {on} à importer
        </small>
      </header>
      <div className="drv-list" role="table" aria-label={`Fichiers trouvés pour ${p.ref}`}>
        {r.files.map((f) => (
          <FileRow
            key={f.id}
            f={f}
            kind={r.pick[f.id] ?? ''}
            dup={isDupIn(p, f)}
            main={main?.id === f.id}
            onPick={(v) => onChange(p.id, { pick: { ...r.pick, [f.id]: v ? f.kind : '' } })}
            onKind={(k) => onChange(p.id, withKind(r.files, r.pick, f.id, k))}
          />
        ))}
      </div>
    </section>
  );
});

function DriveDocsBulkDialog({ products, skipped, onClose, onDone }: { products: Product[]; skipped: number; onClose: () => void; onDone?: () => void }) {
  const { state, dispatch } = useStore();
  const me = currentUser(state);
  const auth = useAuth();
  const clientId = state.settings.driveClientId;
  const ready = !import.meta.env.VITE_ARTIFACT && !!clientId;
  const searchable = products.filter((p) => searchTerms(p).length);
  const noTerms = products.filter((p) => !searchTerms(p).length);
  const [phase, setPhase] = useState<'idle' | 'search' | 'done' | 'import'>('idle');
  const [found, setFound] = useState<Record<string, Found>>({});
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [share, setShare] = useState(true);
  const stop = useRef(false);
  // Fenêtre fermée : la recherche s'arrête
  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );

  const search = async () => {
    setError('');
    setFound({});
    setProgress(0);
    stop.current = false;
    setPhase('search');
    let tok: string;
    try {
      tok = await driveToken(clientId!);
    } catch (e) {
      setError(searchError(e));
      setPhase('idle');
      return;
    }
    const queue = [...searchable];
    let authLost = false;
    // Résultats affichés par paquets (grande sélection : l'écran n'est pas redessiné à chaque produit)
    let buf: Record<string, Found> = {};
    let done = 0;
    const flush = () => {
      const add = buf;
      buf = {};
      if (Object.keys(add).length) setFound((cur) => ({ ...cur, ...add }));
      setProgress(done);
    };
    const timer = setInterval(flush, FLUSH_MS);
    const worker = async () => {
      while (queue.length && !stop.current && !authLost) {
        const p = queue.shift()!;
        try {
          const files = await searchProductDocs(tok, p);
          buf[p.id] = { files, pick: defaultPick(p, files) };
        } catch (e) {
          if ((e as Error).message === 'auth') authLost = true;
          buf[p.id] = { files: [], pick: {}, failed: true };
        }
        done++;
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    } finally {
      clearInterval(timer);
      flush();
    }
    if (authLost) setError('Connexion Google expirée : relancez la recherche.');
    setPhase('done');
  };

  const rows = searchable.filter((p) => found[p.id]);
  const withFiles = rows.filter((p) => found[p.id].files.length);
  const empty = rows.filter((p) => !found[p.id].files.length && !found[p.id].failed);
  const failedSearch = rows.filter((p) => found[p.id].failed);
  const picked = (p: Product) => found[p.id].files.filter((f) => found[p.id].pick[f.id]);
  const toImport = withFiles.filter((p) => picked(p).length);
  const chosenCount = toImport.reduce((t, p) => t + picked(p).length, 0);
  const fileCount = withFiles.reduce((t, p) => t + found[p.id].files.length, 0);
  const setOne = useCallback((id: string, next: Partial<Found>) => setFound((cur) => ({ ...cur, [id]: { ...cur[id], ...next } })), []);

  const importAll = async () => {
    setPhase('import');
    setProgress(0);
    let tok: string;
    try {
      tok = await driveToken(clientId!);
    } catch {
      toast('Import impossible : réessayez');
      setPhase('done');
      return;
    }
    const canPhotos = (productId: string) => auth.allowed({ type: 'addProductPhotos', items: [{ productId, photos: [{ fileId: 'x', mime: 'image/jpeg' }] }] });
    let n = 0;
    let photos = 0;
    let failed = 0;
    let prods = 0;
    const linked: { f: DriveFile; emails: string[] }[] = [];
    for (const p0 of toImport) {
      const p = state.products.find((x) => x.id === p0.id) ?? p0;
      const r = await importDriveFiles({ tok, state, me, dispatch, canPhotos }, p, found[p.id].files, found[p.id].pick);
      n += r.n;
      photos += r.photos;
      failed += r.failed;
      if (r.n) prods++;
      const emails = mailRecipients(byId(state.suppliers, p.supplierId)).map((x) => x.email);
      linked.push(...r.linked.map((f) => ({ f, emails })));
      setProgress((x) => x + 1);
    }
    if (!n) {
      toast('Import impossible : réessayez');
      setPhase('done');
      return;
    }
    const shared = share ? await shareLinked(clientId!, linked, ' · accès donné à l’équipe JONAS et aux contacts des fournisseurs') : '';
    toast(
      `${n} fichier(s) ajouté(s) depuis Google Drive pour ${prods} produit(s)${photos ? ` dont ${photos} photo(s)` : ''}${linked.length ? ` · ${linked.length} en lien Drive` : ''}${shared}${failed ? ` · ${failed} fichier(s) n’ont pas pu être téléchargés` : ''}`,
    );
    onDone?.();
    onClose();
  };

  const status =
    phase === 'idle'
      ? `${searchable.length} produit(s) à chercher`
      : phase === 'search'
        ? `Recherche : ${progress} / ${searchable.length} produit(s)…`
        : phase === 'import'
          ? `Import : ${progress} / ${toImport.length} produit(s)…`
          : `${fileCount} fichier(s) trouvé(s) pour ${withFiles.length} produit(s) · ${chosenCount} à importer`;

  return (
    <Dialog
      title="Rechercher les docs existants de la sélection"
      className="drv-dialog"
      sub={`${products.length} produit(s) — die cut, pack, photos, FDS, certificats, rapports d’essai — Google Drive (Mon Drive et Drive partagés)`}
      onClose={onClose}
      foot={
        <>
          <span role="status">{status}</span>
          <button type="button" className="btn ghost" onClick={onClose}>
            Fermer
          </button>
          {phase === 'search' ? (
            <button type="button" className="btn" onClick={() => (stop.current = true)}>
              <Square size={14} /> Arrêter
            </button>
          ) : phase === 'done' || phase === 'import' ? (
            <button type="button" className="btn primary" disabled={!chosenCount || phase === 'import'} onClick={importAll}>
              {phase === 'import' ? <Loader2 size={16} className="spin" /> : <Download size={16} />} Importer ({chosenCount})
            </button>
          ) : (
            <button type="button" className="btn primary" disabled={!ready || !searchable.length} onClick={search}>
              <FolderSearch size={16} /> Rechercher dans Google Drive
            </button>
          )}
        </>
      }
    >
      {!ready ? (
        <DriveNotReady me={me} />
      ) : phase === 'idle' ? (
        <p className="bk-wide small muted">
          Pour chaque produit, la plateforme cherche les fichiers dont le nom contient la réf. JONAS, la réf. fournisseur ou l’EAN, et ceux des dossiers à ce nom. Le type est
          proposé d’après le nom (die cut, pack, FDS / SDS, certificat, rapport d’essai, photo) ; vous pouvez le changer et décocher avant l’import. Une fenêtre Google demande
          votre accord (lecture seule) la première fois.
        </p>
      ) : null}
      {phase === 'idle' && ready && searchable.length > LONG_SEARCH && (
        <p className="bk-wide small orange">
          {searchable.length} produits : la recherche prend plusieurs minutes. Vous pouvez l’arrêter à tout moment, les résultats déjà trouvés restent affichés.
        </p>
      )}
      {skipped > 0 && <p className="bk-wide small muted">{skipped} produit(s) de la sélection ignoré(s) : pas de droit d’import pour ces produits.</p>}
      {noTerms.length > 0 && <p className="bk-wide small muted">Sans réf. ni EAN à chercher : {noTerms.map((p) => p.ref || p.name).join(', ')}</p>}
      {error && <p className="bk-wide small red">{error}</p>}
      {phase !== 'idle' && withFiles.some((p) => found[p.id].files.some((f) => f.size > DRIVE_MAX)) && (
        <label className="bk-wide small drv-share">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> Fichiers trop lourds (lien Drive) : donner l’accès en lecture à l’équipe JONAS (
          {TEAM_DOMAIN}) et aux contacts du fournisseur de chaque produit. Google demande une fois l’autorisation de gérer les partages.
        </label>
      )}
      {phase !== 'idle' && (
        <div className="bk-wide drv-bulk" aria-label="Résultats par produit">
          {withFiles.map((p) => (
            <ProductResult key={p.id} p={p} r={found[p.id]} onChange={setOne} />
          ))}
          {phase === 'search' && <p className="small muted">Recherche en cours…</p>}
          {empty.length > 0 && <p className="small muted">Rien trouvé dans Google Drive pour : {empty.map((p) => p.ref).join(', ')}</p>}
          {failedSearch.length > 0 && <p className="small red">Recherche impossible pour : {failedSearch.map((p) => p.ref).join(', ')}</p>}
          {phase === 'done' && !withFiles.length && !failedSearch.length && <div className="empty small">Aucun fichier trouvé pour ces produits dans Google Drive.</div>}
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
