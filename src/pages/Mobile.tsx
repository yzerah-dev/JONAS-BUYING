import { useEffect, useState } from 'react';
import { UploadProgress } from '../components/UploadProgress';
import { Link } from 'react-router-dom';
import { Check, Download, FileSignature, LayoutGrid, Monitor, Package, RefreshCw, Ship, X } from 'lucide-react';
import { byId, containerEta, currentUser, pendingVersion, proformaTotals, signedVersion, toSign, trackDone, trackOf, useAuth, useStore, type State } from '../data/store';
import { VALIDATION_LABELS, VALIDATION_STEPS, type PackFile, type PackTarget, type Product, type Proforma, type User } from '../data/types';
import { can } from '../data/permissions';
import { getBlob, openIfDrive, saveBlob } from '../lib/files';
import { versionFileName, versionPdf } from '../lib/proformaPdf';
import { addDays, fdate, money, num, TODAY } from '../lib/format';
import { SignDialog } from '../components/ProformaVersions';
import { ProductThumb, Toaster } from '../components/ui';
import { toast } from '../components/ui-shared';

type Tab = 'packs' | 'pi' | 'apercu';
type PackItem = { p: Product; target: PackTarget; file?: PackFile; version: number; step: (typeof VALIDATION_STEPS)[number] };

/** Packs (et displays) dont la prochaine validation revient à l'utilisateur, avec un fichier à regarder */
function packsToValidate(s: State, allowed: (a: { type: 'validatePack'; productId: string; target?: PackTarget }) => boolean): PackItem[] {
  const out: PackItem[] = [];
  for (const p of s.products) {
    for (const target of ['pack', 'display'] as const) {
      if (target === 'display' && !p.display) continue;
      if (trackDone(p, target) || !allowed({ type: 'validatePack', productId: p.id, target })) continue;
      const tr = trackOf(p, target);
      const file = (tr.files ?? []).filter((f) => f.kind === 'pack').sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
      const version = Math.max(tr.artworkVersions, file?.version ?? 0);
      if (!version) continue;
      if (tr.rejection && tr.rejection.version >= version) continue; // modification demandée : en attente du designer
      const step = VALIDATION_STEPS.find((st) => tr.validations[st].state !== 'done')!;
      out.push({ p, target, file, version, step });
    }
  }
  return out;
}

/** Proformas que l'utilisateur peut signer depuis son téléphone */
const proformasToSign = (s: State, u: User) => (can(u, 'proforma.sign') ? s.proformas.filter((pf) => toSign(pf) && !!pendingVersion(pf)) : []);

/** Aperçu du fichier pack : image en grand, sinon bouton pour l'ouvrir */
function PackPreview({ f }: { f?: PackFile }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!f || !f.type.startsWith('image/')) return;
    let u: string | null = null;
    getBlob(f.id).then((b) => {
      if (b) setUrl((u = URL.createObjectURL(b)));
    });
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [f]);
  if (!f) return <div className="mb-nofile">Fichier du pack à voir dans la version complète</div>;
  if (url) return <img className="mb-preview" src={url} alt={f.name} />;
  return (
    <button
      type="button"
      className="btn mb-open"
      onClick={async () => {
        if (openIfDrive(f.id)) return;
        const b = await getBlob(f.id).catch(() => undefined);
        if (!b) return toast('Fichier introuvable sur cet appareil');
        await saveBlob(b, f.name);
      }}
    >
      <Download size={16} /> Ouvrir {f.name}
    </button>
  );
}

function PackCard({ it }: { it: PackItem }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const { p, target } = it;
  const sup = byId(state.suppliers, p.supplierId);
  const what = target === 'display' ? 'Display' : 'Pack';
  return (
    <article className="mb-card" aria-label={`${what} ${p.ref}`}>
      <header className="mb-card-h">
        <ProductThumb product={p} size={44} />
        <div className="grow">
          <b>
            {p.ref} · {what} V{it.version}
          </b>
          <small>
            {p.name} · {sup.shortName}
          </small>
        </div>
      </header>
      <PackPreview f={it.file} />
      <small className="muted">
        Votre validation : <b>{VALIDATION_LABELS[it.step]}</b> · designer {p.pack.designer}
      </small>
      {asking ? (
        <form
          className="mb-ask"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return;
            dispatch({ type: 'rejectPack', productId: p.id, reason, target });
            toast(`${p.ref} : modification demandée au designer`);
          }}
        >
          <textarea className="input" aria-label="Modification demandée" placeholder="Ce qu’il faut changer…" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} autoFocus />
          <div className="mb-btns">
            <button type="button" className="btn" onClick={() => setAsking(false)}>
              Annuler
            </button>
            <button type="submit" className="btn danger" disabled={!reason.trim()}>
              Envoyer
            </button>
          </div>
        </form>
      ) : (
        <div className="mb-btns">
          {auth.allowed({ type: 'rejectPack', productId: p.id, target }) && (
            <button type="button" className="btn" onClick={() => setAsking(true)}>
              <X size={16} /> Modifier
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              dispatch({ type: 'validatePack', productId: p.id, target });
              toast(`${p.ref} : ${what.toLowerCase()} validé (${VALIDATION_LABELS[it.step]})`);
            }}
          >
            <Check size={16} /> Valider
          </button>
        </div>
      )}
    </article>
  );
}

function PiCard({ pf }: { pf: Proforma }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [signing, setSigning] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const doc = pendingVersion(pf)!;
  const sup = byId(state.suppliers, pf.supplierId);
  const tot = proformaTotals(state, pf);
  const modif = !!signedVersion(pf);
  const canSign = auth.allowed({ type: 'signProforma', id: pf.id, etdWanted: pf.etd || TODAY });
  const canAsk = auth.allowed({ type: 'askNewProforma', id: pf.id, reason: 'x' });
  return (
    <article className="mb-card" aria-label={`Proforma ${pf.id}`}>
      <header className="mb-card-h">
        <span className="mb-ic">
          <FileSignature size={20} />
        </span>
        <div className="grow">
          <b>
            {pf.id}
            {modif ? ` · modification v${doc.version}` : ''}
          </b>
          <small>
            {sup.shortName} · déposée le {fdate(doc.uploadedAt.slice(0, 10))}
          </small>
        </div>
      </header>
      <dl className="mb-kv">
        <dt>Montant</dt>
        <dd>{money(tot.amountCur, pf.currency ?? 'EUR')}</dd>
        <dt>Quantité</dt>
        <dd>
          {num(tot.qty)} pcs · {pf.lines.length} réf.
        </dd>
        <dt>Packs validés</dt>
        <dd>
          {tot.packsOk} / {pf.lines.length}
        </dd>
        <dt>Expédition</dt>
        <dd>{fdate(pf.etd)}</dd>
      </dl>
      {doc.reason && <p className="small">Motif du fournisseur : {doc.reason}</p>}
      {!!pf.priceReview?.length && <p className="small orange">Prix différents de la commande : à vérifier dans la version complète avant de signer.</p>}
      <button
        type="button"
        className="btn mb-open"
        onClick={async () => {
          const blob = (await getBlob(doc.fileId).catch(() => undefined)) ?? (await versionPdf(pf, doc, { supplier: sup, products: state.products, company: state.settings.company }));
          await saveBlob(blob, versionFileName(pf, doc));
        }}
      >
        <Download size={16} /> Voir la proforma
      </button>
      {asking ? (
        <form
          className="mb-ask"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return;
            dispatch({ type: 'askNewProforma', id: pf.id, reason });
            toast(`${pf.id} : nouvelle proforma demandée au fournisseur`);
          }}
        >
          <textarea className="input" aria-label="Motif" placeholder="Ce qu’il faut corriger…" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} autoFocus />
          <div className="mb-btns">
            <button type="button" className="btn" onClick={() => setAsking(false)}>
              Annuler
            </button>
            <button type="submit" className="btn danger" disabled={!reason.trim()}>
              Envoyer
            </button>
          </div>
        </form>
      ) : (
        <div className="mb-btns">
          {canAsk && (
            <button type="button" className="btn" onClick={() => setAsking(true)}>
              <RefreshCw size={16} /> Nouvelle PI
            </button>
          )}
          {canSign && (
            <button type="button" className="btn primary" onClick={() => setSigning(true)}>
              <FileSignature size={16} /> Signer
            </button>
          )}
        </div>
      )}
      {signing && <SignDialog pf={pf} doc={doc} onClose={() => setSigning(false)} />}
    </article>
  );
}

function Overview({ packs, pis }: { packs: number; pis: number }) {
  const { state } = useStore();
  const soon = addDays(TODAY, 14);
  const sea = state.containers.filter((c) => c.status === 'en_transit');
  const arriving = sea.filter((c) => containerEta(c) <= soon).sort((a, b) => containerEta(a).localeCompare(containerEta(b)));
  const late = state.products.filter((p) => !p.developed && p.devDeadline && p.devDeadline < TODAY).length;
  const tiles: { n: number; label: string; tone?: string }[] = [
    { n: pis, label: 'PI à signer', tone: pis ? 'orange' : 'green' },
    { n: packs, label: 'Packs à valider', tone: packs ? 'orange' : 'green' },
    { n: sea.length, label: 'Conteneurs en mer' },
    { n: late, label: 'Développements en retard', tone: late ? 'red' : 'green' },
  ];
  return (
    <div className="mb-overview">
      <div className="mb-tiles">
        {tiles.map((t) => (
          <div key={t.label} className={`mb-tile ${t.tone ?? ''}`}>
            <b>{num(t.n)}</b>
            <span>{t.label}</span>
          </div>
        ))}
      </div>
      <h2 className="mb-h2">
        <Ship size={18} /> Arrivées sous 15 jours
      </h2>
      {arriving.length ? (
        <ul className="mb-list">
          {arriving.map((c) => (
            <li key={c.id}>
              <b>{c.number ?? c.id}</b>
              <span>
                {byId(state.suppliers, c.supplierId)?.shortName ?? ''} · ETA {fdate(containerEta(c))}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Aucune arrivée prévue.</p>
      )}
    </div>
  );
}

/**
 * Accès téléphone de la Direction (et des valideurs) : packs à valider, proformas à signer, aperçu.
 * Grands boutons, une carte par décision ; tout le reste reste dans la version complète.
 */
export default function Mobile() {
  const { state } = useStore();
  const auth = useAuth();
  const me = currentUser(state);
  const packs = packsToValidate(state, auth.allowed);
  const pis = proformasToSign(state, me);
  const [tab, setTab] = useState<Tab>(() => (pis.length ? 'pi' : packs.length ? 'packs' : 'apercu'));
  const TABS: { id: Tab; label: string; n?: number; icon: typeof Package }[] = [
    { id: 'pi', label: 'PI à signer', n: pis.length, icon: FileSignature },
    { id: 'packs', label: 'Packs', n: packs.length, icon: Package },
    { id: 'apercu', label: 'Aperçu', icon: LayoutGrid },
  ];
  return (
    <div className="mb-app">
      <header className="mb-top">
        <span className="logo-mark">J</span>
        <div className="grow">
          <b>JONAS BUYING</b>
          <small>{me.name}</small>
        </div>
        <Link to="/" className="btn sm ghost" aria-label="Version complète">
          <Monitor size={16} /> Complète
        </Link>
      </header>
      <main className="mb-main">
        {tab === 'pi' && (pis.length ? pis.map((pf) => <PiCard key={pf.id} pf={pf} />) : <p className="mb-empty">Aucune proforma à signer. 👍</p>)}
        {tab === 'packs' && (packs.length ? packs.map((it) => <PackCard key={`${it.p.id}-${it.target}`} it={it} />) : <p className="mb-empty">Aucun pack à valider. 👍</p>)}
        {tab === 'apercu' && <Overview packs={packs.length} pis={pis.length} />}
      </main>
      <nav className="mb-tabs" aria-label="Vue mobile">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
            <t.icon size={22} />
            <span>{t.label}</span>
            {!!t.n && <i className="mb-badge">{t.n}</i>}
          </button>
        ))}
      </nav>
      <Toaster />
      <UploadProgress />
    </div>
  );
}
