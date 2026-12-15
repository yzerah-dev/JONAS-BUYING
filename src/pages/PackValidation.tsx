import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, Download, FileQuestion, X, ZoomIn } from 'lucide-react';
import { byId, currentUser, trackOf, useAuth, useStore } from '../data/store';
import { VALIDATION_LABELS, type PackFile } from '../data/types';
import { getBlob, isDriveId, openIfDrive, saveBlob } from '../lib/files';
import { driveThumb, useBlobUrl } from '../lib/blobUrl';
import { pdfPageImages } from '../lib/proformaExtract';
import { fshort, TODAY } from '../lib/format';
import { packsToValidate, type PackItem } from '../lib/packQueue';
import { ProductThumb, Toaster } from '../components/ui';
import { toast } from '../components/ui-shared';
import NotificationBell from '../components/NotificationBell';
import UserSwitcher from '../components/UserSwitcher';
import { UploadProgress } from '../components/UploadProgress';

const isPdfLike = (f: PackFile) => f.type === 'application/pdf' || /\.(pdf|ai)$/i.test(f.name);
const isImage = (f: PackFile) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|svg)$/i.test(f.name);

/** Première page d'un PDF (ou .ai compatible PDF) en image, rendue une seule fois par fichier et par taille */
const pdfCache = new Map<string, Promise<string | undefined>>();
function pdfImage(id: string, side: number) {
  const k = `${id}@${side}`;
  let p = pdfCache.get(k);
  if (!p) {
    p = getBlob(id)
      .then(async (b) => (b ? (await pdfPageImages(await b.arrayBuffer(), 1, side))[0] : undefined))
      .then((img) => (img ? `data:${img.type};base64,${img.data}` : undefined))
      .catch(() => undefined);
    pdfCache.set(k, p);
  }
  return p;
}

/** Adresse de l'image à afficher pour un fichier pack (photo, PDF rendu, miniature Drive) */
function usePackImage(f: PackFile | undefined, side: number): { url?: string; loading: boolean } {
  // Aperçu allégé enregistré au dépôt : affichage immédiat, sans charger le fichier d'origine
  const light = f && !isDriveId(f.id) && side > 300 ? f.preview : undefined;
  const direct = useBlobUrl(f && !isDriveId(f.id) ? (light ?? (isImage(f) ? f.id : undefined)) : undefined);
  const [pdf, setPdf] = useState<{ id: string; url?: string }>();
  const wantPdf = !!f && !light && !isDriveId(f.id) && !isImage(f) && isPdfLike(f);
  useEffect(() => {
    if (!f || !wantPdf) return;
    let live = true;
    pdfImage(f.id, side).then((url) => live && setPdf({ id: `${f.id}@${side}`, url }));
    return () => {
      live = false;
    };
  }, [f, side, wantPdf]);
  if (!f) return { loading: false };
  if (isDriveId(f.id)) return { url: driveThumb(f.id, side), loading: false };
  if (light || isImage(f)) return { url: direct, loading: !direct };
  if (wantPdf) return pdf?.id === `${f.id}@${side}` ? { url: pdf.url, loading: false } : { loading: true };
  return { loading: false };
}

async function openFile(f: PackFile) {
  if (openIfDrive(f.id)) return;
  const b = await getBlob(f.id).catch(() => undefined);
  if (!b) return toast('Fichier introuvable');
  await saveBlob(b, f.name);
}

/** Le pack en grand : un clic l'ouvre en plein écran */
function Visual({ f, onZoom }: { f?: PackFile; onZoom: () => void }) {
  const { url, loading } = usePackImage(f, 1400);
  if (!f) return <div className="vp-none">Fichier du pack non joint à cette version : ouvrez la fiche produit.</div>;
  if (url)
    return (
      <button type="button" className="vp-visual" onClick={onZoom} aria-label={`Agrandir ${f.name}`}>
        <img src={url} alt={f.name} />
        <span className="vp-zoom-hint">
          <ZoomIn size={16} /> Cliquer pour zoomer
        </span>
      </button>
    );
  if (loading) return <div className="vp-none">Chargement du pack…</div>;
  return (
    <div className="vp-none">
      <FileQuestion size={40} />
      <span>Aperçu impossible pour {f.name}</span>
      <button type="button" className="btn" onClick={() => void openFile(f)}>
        <Download size={16} /> Ouvrir le fichier
      </button>
    </div>
  );
}

/** Plein écran : clic = zoom à l'endroit cliqué, la souris déplace l'image, clic à nouveau = vue entière */
function Zoom({ files, index, onIndex, onClose }: { files: PackFile[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const f = files[index];
  const { url } = usePackImage(f, 2600);
  const [zoom, setZoom] = useState(false);
  const [origin, setOrigin] = useState('50% 50%');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && index < files.length - 1) onIndex(index + 1);
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [files.length, index, onClose, onIndex]);
  const at = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}% ${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`;
  };
  return (
    <div className="vp-lightbox" role="dialog" aria-label={`Zoom ${f.name}`} onClick={onClose}>
      <header onClick={(e) => e.stopPropagation()}>
        <b>{f.name}</b>
        <span className="grow" />
        {files.length > 1 && (
          <span>
            {index + 1} / {files.length}
          </span>
        )}
        <button type="button" className="vp-lb-btn" onClick={onClose} aria-label="Fermer le zoom">
          <X size={22} />
        </button>
      </header>
      <div className="vp-lb-stage" onClick={(e) => e.stopPropagation()}>
        {url ? (
          <img
            src={url}
            alt={f.name}
            className={zoom ? 'on' : ''}
            style={{ transformOrigin: origin }}
            onClick={(e) => {
              setOrigin(at(e));
              setZoom(!zoom);
            }}
            onMouseMove={(e) => zoom && setOrigin(at(e))}
          />
        ) : (
          <span>Chargement…</span>
        )}
      </div>
      {files.length > 1 && (
        <>
          <button type="button" className="vp-lb-nav prev" disabled={index === 0} onClick={(e) => (e.stopPropagation(), onIndex(index - 1))} aria-label="Fichier précédent">
            <ChevronLeft size={30} />
          </button>
          <button type="button" className="vp-lb-nav next" disabled={index === files.length - 1} onClick={(e) => (e.stopPropagation(), onIndex(index + 1))} aria-label="Fichier suivant">
            <ChevronRight size={30} />
          </button>
        </>
      )}
    </div>
  );
}

function FileThumb({ f, on, onClick }: { f: PackFile; on: boolean; onClick: () => void }) {
  const { url } = usePackImage(f, 240);
  return (
    <button type="button" className={`vp-fthumb ${on ? 'on' : ''}`} onClick={onClick} title={f.name} aria-label={f.name}>
      {url ? <img src={url} alt="" /> : <span>{f.name.split('.').pop()?.toUpperCase()}</span>}
    </button>
  );
}

/** Une diapositive : le pack, ses fichiers, et la décision */
function Slide({ it, pos, total, onPrev, onNext }: { it: PackItem; pos: number; total: number; onPrev: () => void; onNext: () => void }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const { p, target } = it;
  const tr = trackOf(p, target);
  const files = it.files;
  const [fi, setFi] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');
  const sup = byId(state.suppliers, p.supplierId);
  const brand = state.brands.find((b) => b.id === p.brandId);
  const what = target === 'display' ? 'Display' : 'Pack';
  const f = files[Math.min(fi, files.length - 1)];
  const canRefuse = auth.allowed({ type: 'rejectPack', productId: p.id, target });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (zoomed || refusing || (e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.key === 'ArrowRight') onNext();
      if (e.key === 'ArrowLeft') onPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomed, refusing, onNext, onPrev]);

  return (
    <section className="vp-slide" aria-label={`${what} ${p.ref}`}>
      <header className="vp-slide-h">
        <ProductThumb product={p} size={48} />
        <div className="grow">
          <div className="vp-ref">
            {p.ref}{' '}
            <span className="vp-ver">
              {what} V{it.version}
            </span>
          </div>
          <div className="vp-name">{p.name}</div>
          <div className="vp-meta">
            {sup.name}
            {brand ? ` · ${brand.name}` : ''} · {p.pack.type}
            {auth.canSee('produits') && (
              <>
                {' · '}
                <Link to={`/produits/${p.id}`}>fiche produit</Link>
              </>
            )}
          </div>
        </div>
        <div className="vp-pos">
          <button type="button" className="btn ghost" onClick={onPrev} disabled={pos === 0} aria-label="Pack précédent">
            <ChevronLeft size={20} />
          </button>
          <span>
            {pos + 1} / {total}
          </span>
          <button type="button" className="btn ghost" onClick={onNext} disabled={pos === total - 1} aria-label="Pack suivant">
            <ChevronRight size={20} />
          </button>
        </div>
      </header>

      {tr.rejection && (
        <div className="vp-prev-reject">
          Refus précédent (V{tr.rejection.version}, {tr.rejection.by}) : {tr.rejection.reason}
        </div>
      )}

      <Visual f={f} onZoom={() => setZoomed(true)} />

      {files.length > 1 && (
        <div className="vp-files" role="group" aria-label="Fichiers du pack">
          {files.map((x, i) => (
            <FileThumb key={x.id} f={x} on={x === f} onClick={() => setFi(i)} />
          ))}
        </div>
      )}

      {refusing ? (
        <form
          className="vp-refuse"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return;
            dispatch({ type: 'rejectPack', productId: p.id, reason, target });
            toast(`${p.ref} : refusé, commentaire envoyé au designer`);
          }}
        >
          <label className="bold" htmlFor="vp-reason">
            Pourquoi refusez-vous ce {what.toLowerCase()} ?
          </label>
          <textarea
            id="vp-reason"
            className="input"
            placeholder="Ex. mention légale manquante, logo trop petit, poids net à corriger…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            autoFocus
          />
          <div className="vp-actions">
            <button type="button" className="btn vp-big" onClick={() => setRefusing(false)}>
              Annuler
            </button>
            <button type="submit" className="btn danger vp-big" disabled={!reason.trim()}>
              <X size={20} /> Envoyer le refus
            </button>
          </div>
        </form>
      ) : (
        <div className="vp-actions">
          {canRefuse && (
            <button type="button" className="btn vp-big vp-no" onClick={() => setRefusing(true)}>
              <X size={22} /> Refuser
            </button>
          )}
          <button
            type="button"
            className="btn primary vp-big vp-yes"
            onClick={() => {
              dispatch({ type: 'validatePack', productId: p.id, target });
              toast(`${p.ref} : ${what.toLowerCase()} validé`);
            }}
          >
            <Check size={22} /> Valider
          </button>
        </div>
      )}
      {zoomed && f && <Zoom files={files} index={files.indexOf(f)} onIndex={setFi} onClose={() => setZoomed(false)} />}
    </section>
  );
}

/**
 * Validation des packs (Moinard et autres valideurs) : la liste des packs à valider et un diaporama.
 * On regarde le pack, on zoome d'un clic, on valide ou on refuse avec un commentaire. Rien d'autre.
 */
export default function PackValidation() {
  const { state } = useStore();
  const auth = useAuth();
  const me = currentUser(state);
  const items = packsToValidate(state, auth.allowed).sort((a, b) => (a.p.pack.artworkDeadline || '9').localeCompare(b.p.pack.artworkDeadline || '9') || a.p.ref.localeCompare(b.p.ref));
  const [idx, setIdx] = useState(0);
  const pos = Math.min(idx, Math.max(0, items.length - 1));
  const it = items[pos];
  const step = me.validationStep;
  const doneToday = step ? state.products.filter((p) => (['pack', 'display'] as const).some((t) => (t === 'pack' || p.display) && trackOf(p, t).validations[step].date === TODAY)).length : 0;

  return (
    <div className="vp-app">
      <header className="vp-top">
        <span className="logo-mark">J</span>
        <div className="grow">
          <b>Validation des packs</b>
          <small>
            {me.name}
            {step ? ` · étape ${VALIDATION_LABELS[step]}` : ''}
          </small>
        </div>
        <span className="vp-count">
          <b>{items.length}</b> à valider
          {doneToday > 0 && <small> · {doneToday} validé(s) aujourd’hui</small>}
        </span>
        <NotificationBell key={me.id} />
        <UserSwitcher />
      </header>
      <main className="vp-main">
        {items.length ? (
          <>
            <nav className="vp-list" aria-label="Packs à valider">
              {items.map((x, i) => (
                <button key={`${x.p.id}-${x.target}`} type="button" className={`vp-item ${i === pos ? 'on' : ''}`} aria-current={i === pos ? 'true' : undefined} onClick={() => setIdx(i)}>
                  <ProductThumb product={x.p} size={40} />
                  <span className="vp-item-t">
                    <b>
                      {x.p.ref}
                      {x.target === 'display' ? ' · Display' : ''}
                    </b>
                    <small>{x.p.name}</small>
                  </span>
                  {x.p.pack.artworkDeadline && x.p.pack.artworkDeadline < TODAY ? <i className="vp-late">{fshort(x.p.pack.artworkDeadline)}</i> : <i>V{x.version}</i>}
                </button>
              ))}
            </nav>
            <Slide
              key={`${it.p.id}-${it.target}-${it.version}`}
              it={it}
              pos={pos}
              total={items.length}
              onPrev={() => setIdx(Math.max(0, pos - 1))}
              onNext={() => setIdx(Math.min(items.length - 1, pos + 1))}
            />
          </>
        ) : (
          <div className="vp-empty">
            <Check size={48} />
            <b>Aucun pack à valider</b>
            <span>Les nouveaux packs apparaîtront ici dès que le designer les enverra.</span>
          </div>
        )}
      </main>
      <Toaster />
      <UploadProgress />
    </div>
  );
}
