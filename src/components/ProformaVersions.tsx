import { useState } from 'react';
import { Ban, Download, Eye, FilePen, FileText, Loader2, PenLine, RefreshCw, Stamp, Upload, X } from 'lucide-react';
import { byId, canForceSign, currentUser, pendingVersion, signChecks, signedVersion, useAuth, useStore, validEan } from '../data/store';
import { ROLE_DEFS } from '../data/permissions';
import type { Company, ImportLine, Proforma, ProformaDoc } from '../data/types';
import PdfViewer from './PdfViewer';
import { getBlob, newFileId, openIfDrive, putBlob, saveBlob, fsize, supplierScope } from '../lib/files';
import { purchaseOrderPdf, versionFileName, versionPdf } from '../lib/proformaPdf';
import { addDays, amount, diffDays, fdate, money, num, weekLabel, TODAY } from '../lib/format';
import { useT } from '../i18n';
import { toast, backdrop } from './ui-shared';
import { Dialog } from './QuoteDialogs';
import FileDrop from './FileDrop';
import LinesEditor from './LinesEditor';
import { fromExtraction, toImport, withLinePhotos, type EditLine } from '../lib/editLines';
import { extractProforma } from '../lib/proformaExtract';
import { isSheet, sheetMime, SHEET_ACCEPT } from '../lib/excelImport';

const OK_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const PROFORMA_ACCEPT = `.pdf,.png,.jpg,.jpeg,${SHEET_ACCEPT},application/pdf,image/png,image/jpeg`;
const STATUS_COLOR: Record<ProformaDoc['status'], string> = { a_signer: 'orange', signee: 'green', annulee: 'red', refusee: 'red', remplacee: 'grey' };

/** Télécharge le PDF d'une version (signée : avec signature et tampon ; annulée : avec bandeau) */
function useDownload() {
  const { state } = useStore();
  const { t } = useT();
  return async (pf: Proforma, v: ProformaDoc) => {
    // PI restée dans Google Drive (reprise des dossiers fournisseurs) : ouverte dans Drive
    if (openIfDrive(v.fileId)) return;
    const blob = await versionPdf(pf, v, { supplier: byId(state.suppliers, pf.supplierId), products: state.products, company: state.settings.company });
    const name = versionFileName(pf, v);
    const r = await saveBlob(blob, name);
    if (r === 'saved' || r === 'zipped') toast(t('pv.downloaded', { file: name }));
  };
}

type Viewed = { blob: Blob; name: string; title: string } | null;

/**
 * Proforma déposée par le fournisseur, version par version.
 * Fournisseur : dépôt, puis demandes de modification (nouvelle version + motif).
 * JONAS : signature (tampon + date + date d'expédition demandée), refus d'une modification.
 */
export default function ProformaVersions({ pf }: { pf: Proforma }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const { t, fmt } = useT();
  const me = currentUser(state);
  const supplierSide = ROLE_DEFS[me.role].portal;
  const download = useDownload();
  const [viewed, setViewed] = useState<Viewed>(null);
  const viewVersion = async (v: ProformaDoc) =>
    openIfDrive(v.fileId) ||
    setViewed({
      blob: await versionPdf(pf, v, { supplier: byId(state.suppliers, pf.supplierId), products: state.products, company: state.settings.company }),
      name: versionFileName(pf, v),
      title: `${pf.id} · v${v.version}`,
    });
  const [signing, setSigning] = useState(false);
  const [refusing, setRefusing] = useState(false);
  const [refuseReason, setRefuseReason] = useState('');
  const versions = [...(pf.versions ?? [])].sort((a, b) => b.version - a.version);
  const pending = pendingVersion(pf);
  const signed = signedVersion(pf);
  const canSign = auth.allowed({ type: 'signProforma', id: pf.id, etdWanted: pf.etd });
  const canRefuse = auth.allowed({ type: 'refuseProformaVersion', id: pf.id, reason: 'x' });
  const canUpload = auth.allowed({ type: 'uploadProforma', id: pf.id, fileId: '', name: '', size: 0, mime: '', reason: signed ? 'x' : undefined });
  const canAskNew = !supplierSide && auth.allowed({ type: 'askNewProforma', id: pf.id, reason: 'x' });
  const [uploadOpen, setUploadOpen] = useState(!signed && !pending);
  // Glisser un fichier au-dessus de la carte ouvre la zone de dépôt
  const dragProps = canUpload
    ? {
        onDragEnter: (e: React.DragEvent) => {
          if (e.dataTransfer.types.includes('Files')) setUploadOpen(true);
        },
        onDragOver: (e: React.DragEvent) => e.preventDefault(),
        onDrop: (e: React.DragEvent) => e.preventDefault(),
      }
    : {};

  if (pf.split && pf.split.part > 1)
    return (
      <div className="card pad pv-card">
        <div className="card-title">
          <FileText size={18} /> {t('pv.title')}
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {t('sp.proformaOf', { id: pf.split.root })}
        </p>
      </div>
    );
  return (
    <div className="card pad pv-card" {...dragProps}>
      <div className="card-title">
        <FileText size={18} /> {t('pv.title')}
      </div>
      {pf.order && <OrderBox pf={pf} supplierSide={!!supplierSide} waiting={versions.length === 0} />}
      {/* Côté JONAS, le bandeau est en haut de la proforma */}
      {supplierSide && <AskedBanner pf={pf} />}
      {canAskNew && (
        <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 8 }}>
          <AskNewProformaButton pf={pf} />
        </div>
      )}
      {pending && (
        <div className="pv-alert">
          <Stamp size={18} />
          <span className="grow">{signed ? t('pv.pendingRevision', { n: pending.version }) : t('pv.pendingSign', { n: pending.version })}</span>
          {canRefuse && !refusing && (
            <button className="btn sm ghost" onClick={() => setRefusing(true)}>
              <Ban size={14} /> {t('pv.refuse')}
            </button>
          )}
          {canSign && (
            <button className="btn sm primary" onClick={() => setSigning(true)}>
              <PenLine size={14} /> {t('pv.sign')}
            </button>
          )}
        </div>
      )}
      {refusing && (
        <form
          className="pv-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!refuseReason.trim()) return toast(t('pv.refuseReason'));
            dispatch({ type: 'refuseProformaVersion', id: pf.id, reason: refuseReason.trim() });
            toast(t('pv.refusedToast'));
            setRefusing(false);
          }}
        >
          <label htmlFor={`pv-refuse-${pf.id}`}>
            {t('pv.refuseReason')}
            <input id={`pv-refuse-${pf.id}`} className="input" autoFocus value={refuseReason} onChange={(e) => setRefuseReason(e.target.value)} />
          </label>
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn sm" onClick={() => setRefusing(false)}>
              {t('pv.cancel')}
            </button>
            <button type="submit" className="btn sm danger">
              {signed ? t('pv.refuseSend') : t('pv.refuse')}
            </button>
          </div>
        </form>
      )}

      {versions.length === 0 && <p className="small muted">{supplierSide ? t('pv.noneSup') : t('pv.none')}</p>}
      <div className="pv-list">
        {versions.map((v) => (
          <div key={v.version} className={`pv-row ${v.status}`}>
            <span className="pv-num">v{v.version}</span>
            <div className="pv-info">
              <b>{v.name}</b>
              <small>
                {t('pv.uploaded', { date: fmt.fdate(v.uploadedAt.slice(0, 10)), by: v.uploadedBy })}
                {v.size ? ` · ${fsize(v.size)}` : ''}
              </small>
              {v.reason && <small className="pv-reason">{t('pv.reason', { reason: v.reason })}</small>}
              {v.signature && (
                <small className="green bold">
                  <Stamp size={12} /> {t('pv.etd', { date: fmt.fdate(v.signature.etdWanted) })}
                </small>
              )}
              {v.refused && <small className="red">{t('pv.refusedReason', { reason: v.refused.reason })}</small>}
            </div>
            <span className={`pill ${STATUS_COLOR[v.status]}`}>
              {v.status === 'signee'
                ? t('pv.st.signee', { date: fmt.fdate(v.signature!.date), by: v.signature!.by })
                : v.status === 'annulee'
                  ? t('pv.st.annulee', { n: v.cancelledBy!.version })
                  : t(`pv.st.${v.status}`)}
            </span>
            <button className="btn sm" onClick={() => void viewVersion(v)} aria-label={`${t('pv.view')} v${v.version}`}>
              <Eye size={13} /> {t('pv.view')}
            </button>
            <button className="btn sm" onClick={() => download(pf, v)} aria-label={`${t('pv.download')} v${v.version}`}>
              <Download size={13} /> {t('pv.download')}
            </button>
          </div>
        ))}
      </div>
      {viewed && <PdfViewer {...viewed} onClose={() => setViewed(null)} />}

      {canUpload && <UploadBox pf={pf} revision={!!signed} hasPending={!!pending} open={uploadOpen} setOpen={setUploadOpen} />}
      {signing && pending && <SignDialog pf={pf} doc={pending} onClose={() => setSigning(false)} />}
    </div>
  );
}

function UploadBox({ pf, revision, hasPending, open, setOpen }: { pf: Proforma; revision: boolean; hasPending: boolean; open: boolean; setOpen: (o: boolean) => void }) {
  const { dispatch } = useStore();
  const { t } = useT();
  const { state } = useStore();
  const [reason, setReason] = useState('');
  const [reading, setReading] = useState(false);
  const [review, setReview] = useState<{ file: File; lines: EditLine[] } | null>(null);
  const products = state.products.filter((p) => p.supplierId === pf.supplierId);
  const send = async (file: File, lines?: ImportLine[]) => {
    const fileId = newFileId(supplierScope(pf.supplierId), pf.id, 0);
    await putBlob(fileId, file);
    const n = (pf.versions ?? []).reduce((m, v) => Math.max(m, v.version), 0) + 1;
    dispatch({ type: 'uploadProforma', id: pf.id, fileId, name: file.name, size: file.size, mime: isSheet(file) ? sheetMime(file) : file.type, reason: revision ? reason.trim() : undefined, lines });
    const created = lines?.filter((l) => l.newProduct).length ?? 0;
    toast(t('pv.uploadedToast', { n }) + (created ? ` · ${t('ex.created', { n: created })}` : ''));
    setReason('');
    setReview(null);
    setOpen(false);
  };
  // Dépôt : on lit les lignes du document, à vérifier avant d'enregistrer
  const pick = async (file?: File) => {
    if (!file) return;
    if (!OK_TYPES.includes(file.type) && !isSheet(file)) return toast(t('pv.badType'));
    if (revision && !reason.trim()) return toast(t('pv.needReason'));
    setReading(true);
    const ex = await extractProforma(file, file.type, file.name).catch(() => ({ lines: [], engine: 'aucun' as const }));
    setReading(false);
    if (!ex.lines.length) {
      toast(t('ex.none'));
      return send(file);
    }
    setReview({ file, lines: fromExtraction(ex.lines, products, state.products) });
  };
  if (!open)
    return (
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
        <button className="btn" onClick={() => setOpen(true)}>
          {revision ? <FilePen size={16} /> : <Upload size={16} />} {revision ? t('pv.revise') : hasPending ? t('pv.replace') : t('pv.upload')}
        </button>
      </div>
    );
  return (
    <div className="pv-form pv-upload">
      {revision && (
        <>
          <p className="small muted">{t('pv.reviseHint')}</p>
          <label htmlFor={`pv-reason-${pf.id}`}>
            {t('pv.reviseReason')}
            <input id={`pv-reason-${pf.id}`} className="input" placeholder={t('pv.revisePh')} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </>
      )}
      <FileDrop onFile={pick} ariaLabel={revision ? t('pv.revise') : t('pv.upload')} accept={PROFORMA_ACCEPT} />
      {reading && (
        <span className="small muted row" style={{ gap: 6 }}>
          <Loader2 size={14} className="spin" /> {t('ex.reading')}
        </span>
      )}
      {review && (
        <div className="palette-back" {...backdrop(() => setReview(null))}>
          <div className="card rc-dialog bk-dialog np-dialog" role="dialog" aria-label={t('ex.title', { file: review.file.name })} onMouseDown={(e) => e.stopPropagation()}>
            <header className="rc-head">
              <div>
                <h2>{t('ex.title', { file: review.file.name })}</h2>
                <span className="muted small">
                  {t('ex.hint')} {revision ? t('ex.applyAtSign') : t('ex.applyNow')}
                </span>
              </div>
              <button type="button" className="icon-btn" onClick={() => setReview(null)} aria-label={t('ex.cancel')}>
                <X size={20} />
              </button>
            </header>
            <div className="bk-form">
              <div className="bk-wide">
                <LinesEditor supplierId={pf.supplierId} currency={pf.currency ?? 'EUR'} lines={review.lines} setLines={(l) => setReview({ ...review, lines: l })} />
              </div>
            </div>
            <footer className="rc-foot">
              <span />
              <button type="button" className="btn" onClick={() => send(review.file)}>
                {t('ex.skip')}
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={async () => {
                  const ls = toImport(review.lines, state.products);
                  if (!ls) return toast(t('ex.invalid'));
                  send(review.file, await withLinePhotos(review.lines, ls, pf.supplierId, pf.id));
                }}
              >
                <Upload size={16} /> {t('ex.save')}
              </button>
            </footer>
          </div>
        </div>
      )}
      {(revision || hasPending) && (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn sm" onClick={() => setOpen(false)}>
            <X size={14} /> {t('pv.cancel')}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Écran de contrôle avant signature (lot 7) : comparaison ligne par ligne fichier / commande, contrôles bloquants et à vérifier,
 * puis signature + tampon + date d'expédition demandée. « Signer » est désactivé tant qu'un contrôle est bloquant ;
 * seule la Direction peut forcer, avec un motif noté au journal.
 */
export function SignDialog({ pf, doc, onClose }: { pf: Proforma; doc: ProformaDoc; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const me = currentUser(state);
  const sup = byId(state.suppliers, pf.supplierId);
  const prev = signedVersion(pf);
  const download = useDownload();
  const [etd, setEtd] = useState(pf.etd);
  const [force, setForce] = useState('');
  const checks = signChecks(state, pf);
  const blocking = checks.filter((c) => c.block);
  const warnings = checks.filter((c) => !c.block);
  const mayForce = blocking.length > 0 && canForceSign(me);
  const cur = pf.currency ?? 'EUR';
  // Comparaison ligne par ligne : fichier de la PI (lignes lues) / commande
  const file = new Map((doc.lines ?? []).map((l) => [l.productId, l]));
  const order = new Map(pf.lines.map((l) => [l.productId, l]));
  const ids = [...new Set([...order.keys(), ...file.keys()])];
  const flagged = new Set(checks.flatMap((c) => c.productIds ?? []));
  const total = (m: Map<string, { qty: number; price: number }>) => [...m.values()].reduce((t, l) => t + l.qty * l.price, 0);
  const fileTotal = total(file);
  const orderTotal = total(order);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!etd) return toast('Indiquez la date d’expédition demandée');
    const forced = blocking.length ? force.trim() : '';
    const a = { type: 'signProforma' as const, id: pf.id, etdWanted: etd, ...(forced ? { force: forced } : {}) };
    if (!auth.allowed(a))
      return toast(blocking.length ? 'Signature impossible : contrôle(s) bloquant(s). Seule la Direction peut forcer, avec un motif (5 caractères minimum).' : 'Signature impossible');
    dispatch(a);
    toast(forced ? `${pf.id} signée (signature forcée, motif noté au journal)` : prev ? `${pf.id} v${doc.version} signée : annule et remplace la v${prev.version}` : `${pf.id} signée et tamponnée`);
    onClose();
  };
  return (
    <div className="palette-back" {...backdrop(onClose)}>
      <form className="card rc-dialog bk-dialog sg-dialog" role="dialog" aria-label={`Signer ${pf.id}`} onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <header className="rc-head">
          <div>
            <h2>{prev ? `Signer la modification v${doc.version}` : `Signer la proforma ${pf.id}`}</h2>
            <span className="muted small">
              {pf.id} · {sup.shortName} · {pf.title || 'sans titre'} · PI fournisseur : <b>{pf.piNumber || '—'}</b> · {doc.name}
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={20} />
          </button>
        </header>
        <div className="bk-form">
          <section className="bk-wide sg-checks" aria-label="Contrôles avant signature">
            <h3>1. Contrôles avant signature</h3>
            {!checks.length && <p className="green bold">Tous les contrôles sont passés.</p>}
            <ul>
              {blocking.map((c) => (
                <li key={c.code} className="block">
                  <span className="pill red">Bloquant</span> {c.text}
                </li>
              ))}
              {warnings.map((c) => (
                <li key={c.code} className="warn">
                  <span className="pill orange">À vérifier</span> {c.text}
                </li>
              ))}
            </ul>
          </section>
          <section className="bk-wide sg-compare" aria-label="Comparaison fichier et commande">
            <h3>2. Fichier de la PI et commande, ligne par ligne</h3>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th className="num">Fichier : qté</th>
                    <th className="num">Fichier : prix</th>
                    <th className="num">Commande : qté</th>
                    <th className="num">Commande : prix</th>
                    <th className="num">Écart</th>
                  </tr>
                </thead>
                <tbody>
                  {ids.map((id) => {
                    const p = state.products.find((x) => x.id === id);
                    const f = file.get(id);
                    const o = order.get(id);
                    const gap = (o ? o.qty * o.price : 0) - (f ? f.qty * f.price : 0);
                    const diff = !!doc.lines?.length && (!f || !o || f.qty !== o.qty || Math.abs(f.price - o.price) > 0.00001);
                    return (
                      <tr key={id} className={diff ? 'sg-diff' : flagged.has(id) ? 'sg-flag' : ''}>
                        <td>
                          <b>{p?.ref ?? id}</b> <span className="small muted">{p?.name}</span>
                          {p && !p.brandId && <span className="pill orange sm">sans marque</span>}
                          {p && !validEan(p.ean ?? '') && <span className="pill orange sm">sans EAN</span>}
                        </td>
                        <td className="num">{f ? num(f.qty) : '—'}</td>
                        <td className="num">{f ? money(f.price, cur) : '—'}</td>
                        <td className={`num ${diff && f?.qty !== o?.qty ? 'red bold' : ''}`}>{o ? num(o.qty) : '—'}</td>
                        <td className={`num ${diff && f?.price !== o?.price ? 'red bold' : ''}`}>{o ? money(o.price, cur) : '—'}</td>
                        <td className={`num ${Math.abs(gap) > 0.005 ? 'red bold' : 'muted'}`}>{doc.lines?.length ? amount(gap, cur) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th>Total</th>
                    <th />
                    <th className="num">{doc.lines?.length ? amount(fileTotal, cur) : 'non lu'}</th>
                    <th />
                    <th className="num">{amount(orderTotal, cur)}</th>
                    <th className={`num ${doc.lines?.length && Math.abs(orderTotal - fileTotal) > 0.005 ? 'red' : ''}`}>{doc.lines?.length ? amount(orderTotal - fileTotal, cur) : '—'}</th>
                  </tr>
                </tfoot>
              </table>
            </div>
            {!doc.lines?.length && <p className="small orange">Lignes du fichier non lues (PDF scanné ?) : comparez à l’œil avec le document.</p>}
            <button type="button" className="linkish small" onClick={() => download(pf, doc)}>
              Ouvrir le fichier déposé
            </button>
          </section>
          <h3 className="bk-wide">3. Signature</h3>
          <label htmlFor="sg-etd">
            Date d’expédition demandée
            <input id="sg-etd" className="input" type="date" required value={etd} onChange={(e) => setEtd(e.target.value)} />
          </label>
          <label>
            Date de signature
            <input className="input" value={fdate(TODAY)} readOnly />
          </label>
          <p className="small muted">
            {etd && etd !== pf.etd
              ? `Départ prévu actuellement ${fdate(pf.etd)} (${weekLabel(pf.etd)}) → ${fdate(etd)} (${weekLabel(etd)}), arrivée décalée de ${diffDays(etd, pf.etd)} j au ${fdate(addDays(pf.eta, diffDays(etd, pf.etd)))}.`
              : `Départ prévu ${fdate(pf.etd)} (${weekLabel(pf.etd)}).`}
          </p>
          <div className="pv-stamp-preview" aria-hidden>
            <CompanyStamp />
            <div className="pv-sig">
              <small>Bon pour accord, le {fdate(TODAY)}</small>
              <i>{me.name}</i>
              <small>{ROLE_DEFS[me.role].label}</small>
              <small>
                Expédition demandée : <b>{etd ? `${fdate(etd)} (${weekLabel(etd)})` : '—'}</b>
              </small>
              {prev && <small className="red bold">Annule et remplace la proforma v{prev.version}</small>}
            </div>
          </div>
          {(!state.settings.company.address || !state.settings.company.vat) && (
            <p className="small orange bold">Adresse ou n° de TVA de la société manquant sur le tampon : à compléter dans Paramètres.</p>
          )}
          {prev && (
            <p className="small red">
              La v{prev.version} signée le {fdate(prev.signature!.date)} sera annulée : son PDF portera la mention « ANNULÉE ».{' '}
              <button type="button" className="linkish" onClick={() => download(pf, doc)}>
                Voir la nouvelle version déposée
              </button>
            </p>
          )}
          {blocking.length > 0 &&
            (mayForce ? (
              <label htmlFor="sg-force" className="bk-wide sg-force">
                Forcer la signature malgré {blocking.length} contrôle(s) bloquant(s) : motif obligatoire (Direction, noté au journal)
                <textarea
                  id="sg-force"
                  className="input"
                  rows={2}
                  value={force}
                  onChange={(e) => setForce(e.target.value)}
                  placeholder="Ex. écart accepté par téléphone avec l’usine, v2 du fichier à venir"
                />
              </label>
            ) : (
              <p className="bk-wide small red bold">Signature impossible tant qu’un contrôle est bloquant. Seule la Direction peut forcer la signature, avec un motif.</p>
            ))}
        </div>
        <footer className="rc-foot">
          <span />
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          {blocking.length > 0 ? (
            mayForce && (
              <button type="submit" className="btn danger" disabled={force.trim().length < 5}>
                <Stamp size={16} /> Forcer la signature
              </button>
            )
          ) : (
            <button type="submit" className="btn primary">
              <Stamp size={16} /> Signer et tamponner
            </button>
          )}
        </footer>
      </form>
    </div>
  );
}

/** Aperçu du tampon de la société (identique à celui du PDF) */
export function CompanyStamp({ company }: { company?: Company }) {
  const { state } = useStore();
  const c = company ?? state.settings.company;
  return (
    <div className="pv-stamp">
      <b>{c.name || 'JONAS INTERNATIONAL'}</b>
      {c.address && <small>{c.address}</small>}
      {c.city && <small>{c.city}</small>}
      {c.vat && <small className="bold">N° TVA intracom. : {c.vat}</small>}
    </div>
  );
}

/** Commande JONAS : origine des articles, bon de commande à télécharger par le fournisseur */
function OrderBox({ pf, supplierSide, waiting }: { pf: Proforma; supplierSide: boolean; waiting: boolean }) {
  const { state } = useStore();
  const { t, fmt } = useT();
  const o = pf.order!;
  const ctx = () => ({ supplier: byId(state.suppliers, pf.supplierId), products: state.products, company: state.settings.company, fx: state.settings.fx });
  const save = async (blob: Blob | undefined, name: string) => {
    if (!blob) return;
    const r = await saveBlob(blob, name);
    if (r === 'saved' || r === 'zipped') toast(t('pv.downloaded', { file: name }));
  };
  const [viewed, setViewed] = useState<Viewed>(null);
  return (
    <div className={`po-box ${waiting ? 'waiting' : ''}`}>
      {viewed && <PdfViewer {...viewed} onClose={() => setViewed(null)} />}
      <div className="grow">
        <b>
          {t('po.card', { date: fmt.fdate(o.at.slice(0, 10)) })} · {t(`po.srcLabel.${o.source}`)}
        </b>
        <small>{waiting ? (supplierSide ? t('po.cardSup') : t('po.cardSub')) : `${pf.poNumber} · ${o.by}`}</small>
      </div>
      <button
        type="button"
        className="btn sm"
        onClick={async () => setViewed({ blob: await purchaseOrderPdf(pf, ctx()), name: `${pf.poNumber}_bon-de-commande.pdf`, title: `${pf.poNumber || pf.id}` })}
      >
        <Eye size={13} /> {t('pv.view')}
      </button>
      <button type="button" className="btn sm" onClick={async () => save(await purchaseOrderPdf(pf, ctx()), `${pf.poNumber}_bon-de-commande.pdf`)}>
        <Download size={13} /> {t('po.download')}
      </button>
      {o.file && (
        <button
          type="button"
          className="btn sm ghost"
          title={t('po.importedFile', { file: o.file.name })}
          onClick={async () => save(await getBlob(o.file!.fileId).catch(() => undefined), o.file!.name)}
        >
          <Download size={13} /> {o.file.name}
        </button>
      )}
    </div>
  );
}

/**
 * « Demander une nouvelle proforma » (commande modifiée avant la signature) : bouton + fenêtre.
 * Affiché en haut de la proforma, à côté de « Ajouter des produits » et dans l'onglet Documents.
 */
export function AskNewProformaButton({ pf, primary }: { pf: Proforma; primary?: boolean }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (ROLE_DEFS[currentUser(state).role].portal || !auth.allowed({ type: 'askNewProforma', id: pf.id, reason: 'x' })) return null;
  const close = () => {
    setOpen(false);
    setReason('');
  };
  return (
    <>
      <button type="button" className={`btn${primary ? ' primary' : ''}`} onClick={() => setOpen(true)} title={t('pv.askNewHint')}>
        <RefreshCw size={16} /> {t('pv.askNew')}
      </button>
      {open && (
        <Dialog
          title={t('pv.askNew')}
          sub={`${pf.id}${pf.title ? ` · ${pf.title}` : ''}`}
          onClose={close}
          foot={
            <>
              <span />
              <button type="button" className="btn ghost" onClick={close}>
                {t('pv.cancel')}
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={!reason.trim()}
                onClick={() => {
                  dispatch({ type: 'askNewProforma', id: pf.id, reason: reason.trim() });
                  toast(t('pv.askNewToast'));
                  close();
                }}
              >
                <RefreshCw size={16} /> {t('pv.askNewSend')}
              </button>
            </>
          }
        >
          <p className="small muted bk-wide" style={{ margin: 0 }}>
            {t('pv.askNewHint')}
          </p>
          <label className="bk-wide">
            <span>{t('pv.askNewReason')}</span>
            <textarea className="input" rows={4} autoFocus placeholder={t('pv.askNewPh')} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </Dialog>
      )}
    </>
  );
}

/** Bandeau « nouvelle proforma demandée » : côté JONAS (en attente du fournisseur), côté fournisseur (à redéposer) */
export function AskedBanner({ pf, onUpload }: { pf: Proforma; onUpload?: () => void }) {
  const { state } = useStore();
  const auth = useAuth();
  const { t, fmt } = useT();
  const asked = pf.newProformaAsked;
  if (!asked) return null;
  const supplierSide = ROLE_DEFS[currentUser(state).role].portal;
  const downloadPo = async () => {
    const name = `${pf.poNumber || pf.id}_bon-de-commande-mis-a-jour.pdf`;
    const r = await saveBlob(await purchaseOrderPdf(pf, { supplier: byId(state.suppliers, pf.supplierId), products: state.products, company: state.settings.company, fx: state.settings.fx }), name);
    if (r === 'saved' || r === 'zipped') toast(t('pv.downloaded', { file: name }));
  };
  return (
    <div className="pv-alert pv-asked" role="status">
      <RefreshCw size={18} />
      <span className="grow">
        {supplierSide
          ? t('pv.askedSup', { date: fmt.fdate(asked.at.slice(0, 10)), reason: asked.reason })
          : t('pv.askedJonas', { date: fmt.fdate(asked.at.slice(0, 10)), by: asked.by, reason: asked.reason })}
      </span>
      <button type="button" className="btn sm" onClick={downloadPo}>
        <Download size={14} /> {t('pv.downloadPo')}
      </button>
      {!supplierSide && onUpload && auth.allowed({ type: 'uploadProforma', id: pf.id, fileId: '', name: '', size: 0, mime: '' }) && (
        <button type="button" className="btn sm primary" onClick={onUpload}>
          <Upload size={14} /> {t('pv.uploadNew')}
        </button>
      )}
    </div>
  );
}
