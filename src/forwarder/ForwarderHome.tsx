import { useState, type ReactNode } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { Anchor, CalendarCheck, Check, ClipboardCheck, FileUp, Search, Ship, Truck, Warehouse, X } from 'lucide-react';
import { byId, containerCbm, containerEta, containerEtd, containerProformas, containerQty, currentUser, pfContainers, shortNoticePending, useStore, type State } from '../data/store';
import type { Container, Proforma } from '../data/types';
import BookingEntry from '../components/BookingEntry';
import BookingReview, { LastRejection } from '../components/BookingReview';
import { ProductThumb, SupplierLogo } from '../components/ui';
import { toast, backdrop } from '../components/ui-shared';
import { CarrierBadge } from '../components/ContainerCard';
import { TODAY, addDays, diffDays } from '../lib/format';
import { useT } from '../i18n';
import { ContainerDocUpload } from '../components/ContainerDoc';
import { downloadContainerDoc } from '../lib/containerDocs';
import { DOC_KEY, REQUIRED_DOCS, STAGES, fwdBookings, fwdStages, type FwdStage } from './fwd';

type Dialog = { mode: 'confirm' | 'eta' | 'delivery'; c: Container } | null;

export default function ForwarderHome() {
  const { state } = useStore();
  const user = currentUser(state);
  const { etape } = useParams();
  const [q, setQ] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [booking, setBooking] = useState<Proforma | null>(null);
  const { t } = useT();
  if (!STAGES.includes(etape as FwdStage)) return <Navigate to="/transitaire/a-booker" replace />;
  const stage = etape as FwdStage;
  const s = q.trim().toLowerCase();
  const list = fwdStages(state, user)[stage].filter((c) => {
    if (!s) return true;
    const sup = byId(state.suppliers, c.supplierId);
    return `${c.id} ${c.number ?? ''} ${c.bookingNo ?? ''} ${c.booking?.vessel ?? ''} ${sup.name} ${containerProformas(c).join(' ')}`.toLowerCase().includes(s);
  });
  const toBook = fwdBookings(state, user).filter((pf) => !s || `${pf.id} ${pf.title} ${byId(state.suppliers, pf.supplierId).name}`.toLowerCase().includes(s));
  const count = stage === 'a-booker' ? toBook.length : list.length;
  const Icon = { 'a-booker': ClipboardCheck, pret: CalendarCheck, 'en-mer': Ship, 'au-port': Anchor, livres: Warehouse }[stage];
  const tone = { 'a-booker': 'orange', pret: 'violet', 'en-mer': 'green', 'au-port': 'orange', livres: 'grey' }[stage];

  return (
    <div className="pf-page">
      <div className={`fw-head bk-stage bk-${tone}`}>
        <span className="bk-ico">
          <Icon size={34} strokeWidth={1.8} />
        </span>
        <div>
          <h1>{t(`fw.st.${stage}.title`)}</h1>
          <span>{t(`fw.st.${stage}.sub`)}</span>
        </div>
        <span className="pf-count">{stage === 'a-booker' ? t('fw.count.requests', { n: count }) : t('fw.count.containers', { n: count })}</span>
      </div>

      <div className="pf-toolbar">
        <label className="pf-search">
          <Search size={20} />
          <input placeholder={t('fw.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      <div className="card bk-body fw-list">
        {count === 0 && <div className="empty small">{s ? t('fw.noResult') : t(`fw.st.${stage}.empty`)}</div>}
        {stage === 'a-booker'
          ? toBook.map((pf) => <BookingRow key={pf.id} s={state} pf={pf} onBook={() => setBooking(pf)} />)
          : list.map((c) => <ShipRow key={c.id} s={state} c={c} onDialog={setDialog} />)}
      </div>

      {dialog && <FwdDialog key={dialog.c.id + dialog.mode} mode={dialog.mode} c={dialog.c} onClose={() => setDialog(null)} />}
      {booking && <BookingDialog key={booking.id} s={state} pf={booking} onClose={() => setBooking(null)} />}
    </div>
  );
}

/** Ligne d'un conteneur confirmé : dates, documents, douane, livraison et action suivante */
function ShipRow({ s, c, onDialog }: { s: State; c: Container; onDialog: (d: Dialog) => void }) {
  const { dispatch } = useStore();
  const { t, fmt } = useT();
  const { fshort } = fmt;
  const doc = (d: string) => t(DOC_KEY[d]);
  const eta = containerEta(c);
  const left = diffDays(eta, TODAY);
  const missing = REQUIRED_DOCS.filter((d) => !c.documents.includes(d));
  const atPort = c.status === 'en_transit' && !!c.etaReal;
  return (
    <Row s={s} c={c}>
      <div className="bk-info">
        <small>
          <Ship size={12} /> {c.booking?.vessel ?? t('fw.vesselTbd')} · {c.bookingNo ?? '—'}
        </small>
        {c.status === 'booke' ? (
          <b>{t('fw.departCutoff', { etd: fshort(containerEtd(c)), cut: fshort(c.booking?.cutoff) })}</b>
        ) : atPort ? (
          <b>{t('fw.atPortSince', { port: c.portTo, date: fshort(c.etaReal) })}</b>
        ) : c.status === 'en_transit' ? (
          <b className={c.etaRevised ? 'red' : ''}>
            {t('fw.arrival', { port: c.portTo, date: fshort(eta) })} · {left >= 0 ? t('fw.daysLeft', { n: left }) : t('fw.late', { n: -left })}
          </b>
        ) : (
          <b>{t('fw.deliveredAt', { wh: c.warehouse, date: fshort(c.receivedOn ?? c.deliveryDate) })}</b>
        )}
        <span className="fw-tags">
          {c.status !== 'booke' &&
            REQUIRED_DOCS.map((d) =>
              c.docFiles?.[d] ? (
                <button key={d} type="button" className="fw-doc ok" title={c.docFiles[d].name} onClick={() => downloadContainerDoc(c, d)}>
                  <Check size={11} /> {doc(d)}
                </button>
              ) : (
                <ContainerDocUpload key={d} c={c} doc={d} byForwarder className="fw-doc missing" title={t('fw.uploadDoc', { doc: doc(d) })} done={t('fw.docUploaded', { doc: doc(d) })}>
                  <FileUp size={11} /> {doc(d)}
                </ContainerDocUpload>
              ),
            )}
          {c.customs && <span className={`fw-doc ${c.customs === 'dedouane' ? 'ok' : 'wait'}`}>{c.customs === 'dedouane' ? t('fw.cleared') : t('fw.customsOn')}</span>}
          {c.deliveryDate && (
            <span className="fw-doc ok">
              <Warehouse size={11} /> {t('fw.delivery', { date: fshort(c.deliveryDate) })}
            </span>
          )}
        </span>
      </div>
      <div className="bk-actions">
        {c.status === 'booke' && (
          <>
            <button className={`btn sm ${c.number ? 'ghost' : 'primary'}`} onClick={() => onDialog({ mode: 'confirm', c })}>
              {c.number ? t('fw.edit') : t('fw.ctnNo')}
            </button>
            <button
              className={`btn sm ${c.number ? 'primary' : ''}`}
              disabled={!c.number}
              title={c.number ? undefined : t('fw.ctnFirst')}
              onClick={() => {
                dispatch({ type: 'ship', containerId: c.id });
                toast(t('fw.sailedToast', { c: c.number ?? c.id }));
              }}
            >
              <Ship size={14} /> {t('fw.sailed')}
            </button>
          </>
        )}
        {c.status === 'en_transit' && !atPort && (
          <>
            <button className="btn sm ghost" onClick={() => onDialog({ mode: 'eta', c })}>
              {t('fw.newEta')}
            </button>
            <button
              className={`btn sm ${left <= 3 ? 'primary' : ''}`}
              onClick={() => {
                dispatch({ type: 'portArrival', containerId: c.id });
                toast(t('fw.arrivedToast', { c: c.number ?? c.id, port: c.portTo }));
              }}
            >
              <Anchor size={14} /> {t('fw.arrived')}
            </button>
          </>
        )}
        {atPort && !c.customs && (
          <button
            className="btn sm primary"
            disabled={missing.length > 0}
            title={missing.length ? t('fw.missingDocs', { docs: missing.map(doc).join(', ') }) : undefined}
            onClick={() => {
              dispatch({ type: 'setCustoms', containerId: c.id, status: 'en_cours' });
              toast(t('fw.customsStarted'));
            }}
          >
            {t('fw.startCustoms')}
          </button>
        )}
        {atPort && c.customs === 'en_cours' && (
          <button
            className="btn sm primary"
            onClick={() => {
              dispatch({ type: 'setCustoms', containerId: c.id, status: 'dedouane' });
              toast(t('fw.clearedToast'));
            }}
          >
            <Check size={14} /> {t('fw.cleared')}
          </button>
        )}
        {atPort && c.customs === 'dedouane' && (
          <button className={`btn sm ${c.deliveryDate ? 'ghost' : 'primary'}`} onClick={() => onDialog({ mode: 'delivery', c })}>
            <Truck size={14} /> {c.deliveryDate ? t('fw.editDelivery') : t('fw.planDelivery')}
          </button>
        )}
      </div>
    </Row>
  );
}

/** Demande de boîtes d'un fournisseur : booking à faire */
function BookingRow({ s, pf, onBook }: { s: State; pf: Proforma; onBook: () => void }) {
  const b = pf.booking!;
  const sup = byId(s.suppliers, pf.supplierId);
  const cs = pfContainers(s, pf.id);
  const cbm = cs.reduce((t, c) => t + containerCbm(s, c), 0);
  const top = pf.lines[0] ? byId(s.products, pf.lines[0].productId) : undefined;
  const wait = diffDays(TODAY, b.ackAt!.slice(0, 10));
  const { t, fmt } = useT();
  const { dec, fdate, fshort, weekLabel } = fmt;
  return (
    <div className="bk-row">
      <div className="bk-ctn">
        {top && <ProductThumb product={top} size={44} />}
        <div>
          <span className="bk-num">
            <strong>{pf.id}</strong>
            <span className="ct-type">{cs.length || b.containers} × 40HC</span>
          </span>
          <small>
            {pf.title} · {dec(cbm, 1)} m³
          </small>
        </div>
      </div>
      <div className="bk-sup">
        <SupplierLogo supplier={sup} size={32} />
        <span>
          <b>{sup.shortName}</b>
          <small>{sup.port} → Le Havre</small>
        </span>
      </div>
      <div className="bk-who">
        {b.proposal ? (
          <span className="pill green">{t('fw.proposalSent')}</span>
        ) : (
          <span className={`pill ${wait > 2 ? 'red' : 'orange'}`}>{wait === 0 ? t('fw.askedToday') : t('fw.askedAgo', { n: wait })}</span>
        )}
      </div>
      <div className="bk-info">
        <small>{t('fw.sentBy', { who: b.ackBy ?? sup.shortName, date: fdate(b.ackAt!.slice(0, 10)) })}</small>
        <b>{t('fw.readyOn', { date: fshort(b.readyDate), week: weekLabel(b.readyDate!) })}</b>
        <span>{t('fw.wanted', { date: fshort(b.dateWanted), wh: cs[0]?.warehouse ?? 'Péronne' })}</span>
        {b.ackNote && <span className="muted">« {b.ackNote} »</span>}
        <LastRejection pf={pf} />
      </div>
      {b.proposal ? (
        <div className="bk-span">
          <BookingReview pf={pf} compact />
        </div>
      ) : (
        <div className="bk-actions">
          {shortNoticePending(pf) ? (
            <span className="pill orange">{t('fw.shortWait')}</span>
          ) : (
            <button className="btn sm primary" onClick={onBook}>
              <Check size={14} /> {t('fw.makeProposal')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function BookingDialog({ s, pf, onClose }: { s: State; pf: Proforma; onClose: () => void }) {
  const sup = byId(s.suppliers, pf.supplierId);
  const { t } = useT();
  return (
    <div className="palette-back" {...backdrop(onClose)}>
      <div className="card rc-dialog bk-dialog" role="dialog" aria-label={t('fw.proposalTitle', { pf: pf.id })} onMouseDown={(e) => e.stopPropagation()}>
        <header className="rc-head">
          <div>
            <h2>{t('fw.proposalTitle', { pf: pf.id })}</h2>
            <span className="muted small">
              {sup.shortName} · {sup.port} → Le Havre · {pf.booking!.containers} × 40HC
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('fw.close')}>
            <X size={20} />
          </button>
        </header>
        <div className="bk-form">
          <BookingEntry pf={pf} onDone={onClose} onCancel={onClose} />
        </div>
      </div>
    </div>
  );
}

function Row({ s, c, children }: { s: State; c: Container; children: ReactNode }) {
  const sup = byId(s.suppliers, c.supplierId);
  const top = [...c.allocations].sort((a, b) => b.qty - a.qty)[0];
  const p = top ? byId(s.products, top.productId) : undefined;
  const { t, fmt } = useT();
  return (
    <div className="bk-row">
      <div className="bk-ctn">
        {p && <ProductThumb product={p} size={44} />}
        <div>
          <span className="bk-num">
            {c.number ? <strong>{c.number}</strong> : <strong className="wait">{t('fw.noTbd')}</strong>}
            <span className="ct-type">{c.type}</span>
          </span>
          <small>
            {containerProformas(c).join(', ')} · {fmt.num(containerQty(c))} pcs · {fmt.dec(containerCbm(s, c), 1)} m³
          </small>
        </div>
      </div>
      <div className="bk-sup">
        <SupplierLogo supplier={sup} size={32} />
        <span>
          <b>{sup.shortName}</b>
          <small>
            {c.portFrom} → {c.portTo}
          </small>
        </span>
      </div>
      <div className="bk-who">
        <CarrierBadge carrier={c.carrier} />
      </div>
      {children}
    </div>
  );
}

const CARRIERS_PREFIX: Record<string, string> = { MSC: 'MSCU', 'CMA CGM': 'CMAU', Maersk: 'MSKU', COSCO: 'CSNU', 'Hapag-Lloyd': 'HLXU' };

function FwdDialog({ mode, c, onClose }: { mode: 'confirm' | 'eta' | 'delivery'; c: Container; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const sup = byId(state.suppliers, c.supplierId);
  const { t, fmt } = useT();
  const { fdate, fshort } = fmt;
  const [number, setNumber] = useState(c.number ?? CARRIERS_PREFIX[c.carrier ?? ''] ?? '');
  const [seal, setSeal] = useState(c.seal ?? '');
  const [vessel, setVessel] = useState(c.booking?.vessel ?? '');
  const [cutoff, setCutoff] = useState(c.booking?.cutoff ?? addDays(c.etdPlanned, -3));
  const [etd, setEtd] = useState(c.etdPlanned);
  const [date, setDate] = useState(mode === 'eta' ? containerEta(c) : addDays(containerEta(c), 4));
  const title = t(`fw.dlg.${mode}`);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'confirm') {
      if (!/^[A-Z]{4}\d{7}$/.test(number.trim().toUpperCase())) return toast(t('fw.badNo'));
      if (!vessel.trim()) return toast(t('fw.needVessel'));
      dispatch({ type: 'fwdConfirm', containerId: c.id, number: number.trim().toUpperCase(), seal: seal.trim() || undefined, vessel: vessel.trim().toUpperCase(), cutoff, etd });
      toast(t('fw.ctnSaved', { no: number.trim().toUpperCase() }));
    } else if (mode === 'eta') {
      dispatch({ type: 'reviseEta', containerId: c.id, eta: date });
      toast(t('fw.etaSaved', { date: fdate(date) }));
    } else {
      dispatch({ type: 'planDelivery', containerId: c.id, date });
      toast(t('fw.deliverySaved', { date: fdate(date), wh: c.warehouse }));
    }
    onClose();
  };

  return (
    <div className="palette-back" {...backdrop(onClose)}>
      <form className="card rc-dialog bk-dialog" role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <header className="rc-head">
          <div>
            <h2>{title}</h2>
            <span className="muted small">
              {c.number ?? c.id} · {sup.shortName} · {c.portFrom} → {c.portTo} · {containerProformas(c).join(', ')}
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('fw.close')}>
            <X size={20} />
          </button>
        </header>
        <div className="bk-form">
          {mode === 'confirm' ? (
            <>
              <label htmlFor="fw-num">
                {t('fw.ctnNo')}
                <input id="fw-num" className="input" autoFocus placeholder="MSCU1234567" value={number} onChange={(e) => setNumber(e.target.value)} />
              </label>
              <label htmlFor="fw-seal">
                {t('fw.seal')}
                <input id="fw-seal" className="input" value={seal} onChange={(e) => setSeal(e.target.value)} />
              </label>
              <label htmlFor="fw-vessel">
                {t('fw.vessel')}
                <input id="fw-vessel" className="input" placeholder="Ex. MSC ARINA" value={vessel} onChange={(e) => setVessel(e.target.value)} />
              </label>
              <label htmlFor="fw-cut">
                {t('fw.cutoff')}
                <input id="fw-cut" className="input" type="date" value={cutoff} onChange={(e) => setCutoff(e.target.value)} />
              </label>
              <label htmlFor="fw-etd">
                {t('fw.etd')}
                <input id="fw-etd" className="input" type="date" value={etd} onChange={(e) => setEtd(e.target.value)} />
              </label>
              <p className="small muted">{t('fw.bookingLine', { carrier: c.carrier ?? '', no: c.bookingNo ?? '', date: fshort(c.loading?.date) })}</p>
            </>
          ) : (
            <>
              <label htmlFor="fw-date">
                {mode === 'eta' ? t('fw.newEtaAt', { port: c.portTo }) : t('fw.deliveryAt', { wh: c.warehouse })}
                <input id="fw-date" className="input" type="date" autoFocus value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <p className="small muted">{mode === 'eta' ? t('fw.etaNote', { date: fdate(containerEta(c)) }) : t('fw.deliveryNote')}</p>
            </>
          )}
        </div>
        <footer className="rc-foot">
          <span />
          <button type="button" className="btn" onClick={onClose}>
            {t('fw.cancel')}
          </button>
          <button type="submit" className="btn primary">
            <Check size={16} /> {t('fw.save')}
          </button>
        </footer>
      </form>
    </div>
  );
}
