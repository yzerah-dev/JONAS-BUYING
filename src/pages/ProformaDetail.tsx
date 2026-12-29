import { DriveDocsBulkButton } from '../components/DriveDocs';
import { SupplierAskButton } from '../components/SupplierAsk';
import ImportedTag from '../components/ImportedTag';
import ProformaTitle from '../components/ProformaTitle';
import ProformaSource from '../components/ProformaSource';
import { DeliveredButton, DeliveredPill } from '../components/ProformaDelivered';
import { SupplierAgreementButton, UnsignButton } from '../components/ProformaSignatureTools';
import { useMemo, useState } from 'react';
import { usePricesHidden } from '../data/usePricesHidden';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CancelledLines, CancelledProforma, LineCancelButton, ProformaCancelButtons } from '../components/ProformaCancel';
import { generatedPiPdf, proformaDocPdf } from '../lib/proformaPdf';
import { PaymentProofUpload } from '../components/PaymentProof';
import { downloadPaymentProof } from '../lib/paymentProof';
import { newFileId, putBlob, saveBlob, supplierScope } from '../lib/files';
import {
  ArrowLeft,
  Send,
  Boxes,
  Calendar,
  Check,
  ClipboardList,
  Container as Ctn,
  Download,
  Euro,
  FileText,
  GripVertical,
  History,
  LayoutGrid,
  List,
  Lock,
  Mail,
  MessageCircle,
  PenLine,
  Pencil,
  Phone,
  Plus,
  Ship,
  Trash2,
  Truck,
  User,
  Upload,
  Search,
} from 'lucide-react';
import {
  allocatedQty,
  maxAllocQty,
  packDone,
  packLate,
  packState,
  hasDeposit,
  depositDue,
  balanceDaysOf,
  realDeparture,
  byId,
  containerCapacity,
  containerEta,
  containerEtd,
  containerCbm,
  containerQty,
  lineCbm,
  pendingRevision,
  shipmentLabel,
  pendingVersion,
  proformaTotals,
  useAuth,
  useStore,
  UNASSIGNED,
  type State,
  canCancelLines,
  canEditProduct,
  currentUser,
  canEditLines,
  canProposeAmendment,
  pfNumbers,
  piDiffs,
  pfLocked,
  signChecks,
} from '../data/store';
import type { Container, Product, Proforma, ProformaStatus } from '../data/types';
import { ProductPic, ContainerStatusPill, PackPill, Pill, ProductThumb, ProformaStatusPill, Progress, Ring, Seg, SupplierLogo, Tabs } from '../components/ui';
import { designerColor, toast } from '../components/ui-shared';
import AssignDesigner from '../components/AssignDesigner';
import PaymentsList from '../components/PaymentsList';
import PriceReview from '../components/PriceReview';
import OrderDocsButtons from '../components/OrderDocsButtons';
import { BrandCell, DesignerCell, PackExistingToggle, PriceCell, QtyCell } from '../components/OrderLineEdit';
import { RequestChange } from '../portal/OrderChanges';
import AddProformaLines from '../components/AddProformaLines';
import ContainerLogistics from '../components/ContainerLogistics';
import { LineDuplicateButton } from '../components/DuplicateProduct';
import LoadingPlanButtons, { GlobalPlanButtons } from '../components/LoadingPlanButtons';
import { BookingRequestButton } from '../components/BookingDialog';
import BookingReview, { LastRejection } from '../components/BookingReview';
import ProformaVersions, { AskedBanner, AskNewProformaButton, SignDialog } from '../components/ProformaVersions';
import { CartonBanner } from '../components/CartonAlert';
import ShipmentsPanel from '../components/Shipments';
import { TODAY, addDays, amount, dec, diffDays, fdate, initials, m3, money, num, weekLabel, weekStart } from '../lib/format';
import { useT, type I18n } from '../i18n/context';
import type { Key } from '../i18n/dict';

type Tab = 'produits' | 'details' | 'documents' | 'logistique' | 'historique';

export default function ProformaDetail() {
  const { id } = useParams();
  const { state } = useStore();
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Retour : la vraie page précédente ; page ouverte directement (lien, nouvel onglet) : la liste des proformas
  const back = () => (location.key !== 'default' ? navigate(-1) : navigate('/proformas'));
  const pf = state.proformas.find((p) => p.id === id);
  // « ?onglet=logistique&c=PLAN-… » : ouvert depuis un conteneur (modifier son contenu)
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (params.get('onglet') === 'logistique' ? 'logistique' : 'produits'));
  // Galerie / liste des produits : choix gardé (retour depuis une fiche produit)
  const [mode, setModeState] = useState<'galerie' | 'liste'>(() => {
    try {
      return localStorage.getItem('jonas-buying-pfp-mode') === 'liste' ? 'liste' : 'galerie';
    } catch {
      return 'galerie';
    }
  });
  const setMode = (m: 'galerie' | 'liste') => {
    setModeState(m);
    try {
      localStorage.setItem('jonas-buying-pfp-mode', m);
    } catch {
      /* choix gardé le temps de la page */
    }
  };
  const cancelled = state.archived?.find((p) => p.id === id);
  if (!pf && cancelled) return <CancelledProforma pf={cancelled} />;
  if (!pf) return <div className="card empty">Proforma introuvable (supprimée ?).</div>;
  const sup = byId(state.suppliers, pf.supplierId);
  const t = proformaTotals(state, pf);
  const showMoney = auth.can('finance.view');

  return (
    <>
      <div className="page-head">
        <button className="btn ghost" onClick={back} aria-label="Retour" title="Retour à la page précédente">
          <ArrowLeft size={20} />
        </button>
        <h1>
          {pf.order?.draft ? 'Commande' : 'Proforma'} {pf.id}
        </h1>
        {shipmentLabel(state, pf) && <span className="pill violet">{shipmentLabel(state, pf)}</span>}
        {pf.order?.draft ? <span className="pill orange">Brouillon · non envoyée</span> : <ProformaStatusPill status={pf.status} />}
        <DeliveredPill pf={pf} />
        <ImportedTag tag={pf.imported} />
        <PfNumberChips pf={pf} />
        <div className="grow" />
        <OrderDocsButtons pf={pf} />
        <BookingRequestButton pf={pf} />
        {pf.booking && <BookingState pf={pf} />}
        <AskNewProformaButton pf={pf} />
        {!pf.order?.draft && <SignButton pf={pf} />}
        <ProformaCancelButtons pf={pf} />
      </div>
      <ProformaTitle pf={pf} />
      <DraftBanner pf={pf} />
      <ChangeRequestsBanner pf={pf} />
      <PiDiffBanner pf={pf} />
      <AskedBanner pf={pf} onUpload={() => setTab('documents')} />
      <CartonBanner pf={pf} />

      <div className="row wrap gap-lg" style={{ alignItems: 'stretch' }}>
        <div className="card pad row pfd-sup" style={{ gap: 14 }}>
          <SupplierLogo supplier={sup} size={56} />
          <div className="col">
            <Link to={`/fournisseurs/${sup.id}`} style={{ fontSize: 18, fontWeight: 800 }}>
              {sup.name}
            </Link>
            <span className="small row" style={{ gap: 6 }}>
              <User size={13} /> {sup.contact.name}
            </span>
            <span className="small row" style={{ gap: 6 }}>
              <Phone size={13} /> {sup.contact.phone}
            </span>
            <span className="small row" style={{ gap: 6 }}>
              <Mail size={13} /> {sup.contact.email}
            </span>
          </div>
          {sup.contact.wechat && (
            <span
              title={`WeChat : ${sup.contact.wechat}`}
              className="kpi-icon"
              style={{ background: '#2dc100', color: '#fff', width: 36, height: 36, borderRadius: 10, display: 'grid', placeItems: 'center' }}
            >
              <MessageCircle size={20} />
            </span>
          )}
        </div>
        <div className="card pad pfd-info">
          <div className="kpis" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))' }}>
            <Info icon={<ClipboardList size={18} />} label="N° commande Jonas" value={pf.poNumber} />
            <Info icon={<Calendar size={18} />} label="Date de la proforma" value={fdate(pf.date)} />
            <EtdWeek pf={pf} />
            <Info icon={<Ship size={18} />} label="ETA" value={weekLabel(pf.eta)} sub={`du ${fdate(pf.eta)}`} />
            <Info icon={<Ctn size={18} />} label="Conteneurs" value={dec(t.eq40)} sub="(40HC)" />
            <Info icon={<Boxes size={18} />} label="CBM total" value={m3(t.cbm)} />
            {showMoney && <Info icon={<Euro size={18} />} label="Montant total" value={amount(t.amountCur, t.currency)} />}
          </div>
        </div>
      </div>

      <div className="mt">
        <ShipmentsPanel pf={pf} />
      </div>

      <div className="row wrap">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'produits', label: `Produits (${pf.lines.length})`, icon: <Boxes size={16} /> },
            { id: 'details', label: 'Détails', icon: <ClipboardList size={16} /> },
            { id: 'documents', label: `Documents (${pf.documents.length + (pf.versions?.length ?? 0)})`, icon: <FileText size={16} /> },
            { id: 'logistique', label: 'Suivi & Logistique', icon: <Truck size={16} /> },
            { id: 'historique', label: 'Historique', icon: <History size={16} /> },
          ]}
        />
        <div className="grow" />
        {tab === 'produits' && (
          <Seg
            value={mode}
            onChange={setMode}
            options={[
              { id: 'liste', label: 'Liste', icon: <List size={16} /> },
              { id: 'galerie', label: 'Galerie', icon: <LayoutGrid size={16} /> },
            ]}
          />
        )}
      </div>

      {tab === 'produits' && <ProductsTab pf={pf} state={state} mode={mode} />}
      {tab === 'details' && <DetailsTab pf={pf} state={state} />}
      {tab === 'documents' && <DocumentsTab pf={pf} />}
      {tab === 'logistique' && <LogisticsTab pf={pf} />}
      {tab === 'historique' && (
        <div className="card pad">
          {[...pf.history].reverse().map((h, i) => (
            <div key={i} className="alert-line">
              <History size={15} className="muted" />
              <span className="bold">{fdate(h.date)}</span>
              <span>{h.text}</span>
              <span className="grow" />
              <span className="muted small">{h.user}</span>
            </div>
          ))}
        </div>
      )}

      <div className="card summary-bar">
        <div className="btn primary lg" style={{ cursor: 'default' }}>
          <Boxes size={18} /> Récapitulatif · {pf.lines.length} produits
        </div>
        <Metric l="Qté totale" v={`${num(t.qty)} pcs`} />
        <Metric l="CBM total" v={m3(t.cbm)} />
        <Metric l="Conteneurs" v={`${dec(t.eq40)} (40HC)`} />
        {showMoney && <Metric l="Montant total" v={amount(t.amountCur, t.currency)} />}
        <Metric l="Packs validés" v={`${t.packsOk}/${t.packsTotal}`} />
        <div className="grow" />
        <Pill color="green">
          <Calendar size={14} /> {weekLabel(pf.etd)} Expédition
        </Pill>
        <Pill color="green">
          <Calendar size={14} /> {weekLabel(pf.eta)} Arrivée
        </Pill>
      </div>
    </>
  );
}

/** ETD : la semaine d'expédition se change ici (même jour de la semaine, ETA et échéance du solde suivent) */
function EtdWeek({ pf }: { pf: Proforma }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const canMove = auth.allowed({ type: 'setProformaEtd', id: pf.id, etd: addDays(pf.etd, 7) });
  if (!canMove) return <Info icon={<Ship size={18} />} label="ETD" value={weekLabel(pf.etd)} sub={`du ${fdate(pf.etd)}`} />;
  const offset = diffDays(pf.etd, weekStart(pf.etd));
  const first = weekStart(addDays(TODAY, -28));
  const weeks = Array.from({ length: 40 }, (_, i) => addDays(first, i * 7));
  if (!weeks.includes(weekStart(pf.etd))) weeks.unshift(weekStart(pf.etd));
  return (
    <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
      <span className="muted" style={{ marginTop: 2 }}>
        <Ship size={18} />
      </span>
      <div>
        <label className="muted xs" htmlFor={`etd-${pf.id}`}>
          ETD · semaine d’expédition
        </label>
        <select
          id={`etd-${pf.id}`}
          className="input etd-select"
          value={weekStart(pf.etd)}
          onChange={(e) => {
            const etd = addDays(e.target.value, offset);
            dispatch({ type: 'setProformaEtd', id: pf.id, etd });
            toast(`${pf.id} déplacée en ${weekLabel(etd)} (départ ${fdate(etd)})`);
          }}
        >
          {weeks.map((w) => (
            <option key={w} value={w}>
              {weekLabel(w)} · {fdate(addDays(w, offset))}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function Info({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
      <span className="muted" style={{ marginTop: 2 }}>
        {icon}
      </span>
      <div>
        <div className="muted xs">{label}</div>
        <div className="bold" style={{ fontSize: 17 }}>
          {value}
        </div>
        {sub && <div className="muted xs">{sub}</div>}
      </div>
    </div>
  );
}

function Metric({ l, v }: { l: string; v: string }) {
  return (
    <div className="metric">
      <div className="l">{l}</div>
      <div className="v">{v}</div>
    </div>
  );
}

type PackFilter = 'all' | 'missing' | 'late' | 'ok';
/** Couleur d'une carte / ligne produit : pack validé (vert) ou en retard (rouge) */
const packTone = (p: Product) => (packDone(p) ? 'pk-ok' : packLate(p) ? 'pk-late' : '');

function ProductsTab({ pf, state, mode }: { pf: Proforma; state: State; mode: 'galerie' | 'liste' }) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<PackFilter>('all');
  // Sélection de plusieurs produits pour les affecter à un designer
  const canAssign = useAuth().can('pack.assign');
  const noPrices = usePricesHidden();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setSel((x) => {
      const n = new Set(x);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const cur = pf.currency ?? 'EUR';
  const all = pf.lines.map((l) => ({ l, p: byId(state.products, l.productId) }));
  const match = (f: PackFilter, p: Product) => (f === 'all' ? true : f === 'missing' ? !packDone(p) : f === 'late' ? packLate(p) : packDone(p));
  const rows = all.filter(({ p }) => match(filter, p));
  const lines = rows.map((r) => r.l);
  // Proforma pas encore signée : chaque produit peut être annulé
  const cancellable = canCancelLines(currentUser(state), pf);
  // Dupliquer un produit de la proforma (nouvelle réf., nouveau code-barres)
  const canDup = canEditProduct(currentUser(state));
  const bar = (
    <>
      {!noPrices && <PriceReview pf={pf} />}
      <div className="row wrap mb" style={{ gap: 8 }}>
        <Seg
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: `Tous (${all.length})` },
            { id: 'missing', label: `Pack manquant (${all.filter(({ p }) => match('missing', p)).length})` },
            { id: 'late', label: `En retard (${all.filter(({ p }) => match('late', p)).length})` },
            { id: 'ok', label: `Pack OK (${all.filter(({ p }) => match('ok', p)).length})` },
          ]}
        />
        <AddProformaLines pf={pf} />
        <AskNewProformaButton pf={pf} />
        <SupplierAskButton products={all.map((r) => r.p)} pfId={pf.id} />
        {canAssign && rows.length > 0 && (
          <label className="row small" style={{ gap: 6, marginLeft: 'auto', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={rows.every((r) => sel.has(r.p.id))}
              onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.p.id)) : new Set())}
              aria-label="Tout sélectionner"
            />{' '}
            Tout sélectionner
          </label>
        )}
      </div>
    </>
  );
  const bulk = sel.size > 0 && (
    <div className="pfp-bulk">
      <b>
        {sel.size} produit{sel.size > 1 ? 's' : ''} sélectionné{sel.size > 1 ? 's' : ''}
      </b>
      <button type="button" className="btn sm ghost" onClick={() => setSel(new Set())}>
        Désélectionner
      </button>
      <AssignDesigner ids={[...sel]} onDone={() => setSel(new Set())} dark />
      <DriveDocsBulkButton products={rows.filter((r) => sel.has(r.p.id)).map((r) => r.p)} />
      <SupplierAskButton products={rows.filter((r) => sel.has(r.p.id)).map((r) => r.p)} pfId={pf.id} label="Demander die cut + photos HD de la sélection" />
    </div>
  );
  const Who = ({ p }: { p: Product }) => (
    <span className="pfp-who" title="Designer du pack">
      <span className="dev-avatar" style={{ background: designerColor(p.pack.designer) }}>
        {p.pack.designer === UNASSIGNED ? '?' : initials(p.pack.designer)}
      </span>
      {p.pack.designer}
    </span>
  );
  if (!rows.length)
    return (
      <>
        {bar}
        <div className="card empty">Aucun produit dans cette sélection.</div>
        <CancelledLines pf={pf} />
      </>
    );
  // Prix et quantités : modifiables jusqu'au départ de la marchandise
  const editable = canEditLines(currentUser(state), pf);
  // Marchandise partie ou expédition partielle : prix et quantités figés (une commande seulement signée passe par un avenant)
  const frozen = !editable && !pf.cancelled && (['en_transit', 'arrive'].includes(pf.status) || !!pf.split) && (canAssign || canDup) && (
    <div className="small muted mb">Marchandise partie ou expédition partielle en cours : prix et quantités figés.</div>
  );
  // Commande signée : prix et quantités verrouillés ; un changement passe par un avenant (avant, après, motif) accepté par le fournisseur
  const amend = canProposeAmendment(currentUser(state), pf);
  const afterSign = pfLocked(pf) && !['en_transit', 'arrive'].includes(pf.status) && !pf.cancelled && (
    <div className="small muted mb">
      <Lock size={13} /> Commande signée : prix et quantités verrouillés. Pour les changer, proposez un avenant (colonne « Avenant ») : le fournisseur doit l’accepter.{' '}
      <UnsignButton pf={pf} />
    </div>
  );
  if (mode === 'liste')
    return (
      <>
        {bar}
        {bulk}
        {frozen}
        {afterSign}
        <div className="card tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                {canAssign && <th />}
                <th>Produit</th>
                <th>Marque</th>
                {!noPrices && <th className="num">PA</th>}
                <th className="num">PCB</th>
                <th className="num">Qté</th>
                <th className="num">CBM/carton</th>
                <th className="num">CBM total</th>
                {!noPrices && <th className="num">Montant</th>}
                <th>Date max artwork</th>
                <th>Designer</th>
                <th>Die cut</th>
                <th>État pack</th>
                {amend && <th>Avenant</th>}
                {(cancellable || canDup) && <th />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const p = byId(state.products, l.productId);
                return (
                  <tr
                    key={p.id}
                    className={`clickable ${packTone(p)}`}
                    onClick={() => navigate(`/produits/${p.id}`, { state: { back: `/proformas/${pf.id}`, backLabel: pf.id, list: rows.map((r) => r.p.id) } })}
                  >
                    {canAssign && (
                      <td onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={sel.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Sélectionner ${p.ref}`} />
                      </td>
                    )}
                    <td>
                      <div className="row">
                        <ProductThumb product={p} size={40} />
                        <div>
                          <span className="ref-tag">{p.ref}</span>
                          {p.supplierRef && (
                            <span className="ref-sup" title="Réf. fournisseur">
                              {p.supplierRef}
                            </span>
                          )}
                          <div className="small">{p.name}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <BrandCell p={p} />
                    </td>
                    {!noPrices && (
                      <td className="num">
                        <PriceCell pf={pf} p={p} price={l.price} editable={editable} />
                      </td>
                    )}
                    <td className="num">{p.pcb}</td>
                    <td className="num">
                      <QtyCell pf={pf} p={p} qty={l.qty} editable={editable} />
                    </td>
                    <td className="num">{dec(p.cbmCarton, 3)}</td>
                    <td className="num bold">{dec(lineCbm(p, l.qty), 2)} m³</td>
                    {!noPrices && <td className="num">{money(l.qty * l.price, cur)}</td>}
                    <td>{fdate(p.pack.artworkDeadline)}</td>
                    <td>
                      <DesignerCell p={p} fallback={<Who p={p} />} />
                    </td>
                    <td>
                      <DieCutCell p={p} />
                    </td>
                    <td>
                      <PackPill product={p} />
                      <div>
                        <PackExistingToggle p={p} compact />
                      </div>
                    </td>
                    {amend && (
                      <td onClick={(e) => e.stopPropagation()}>
                        <RequestChange pf={pf} p={p} label="Proposer un avenant" />
                      </td>
                    )}
                    {(cancellable || canDup) && (
                      <td>
                        <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                          <LineDuplicateButton pf={pf} p={p} compact />
                          {cancellable && <LineCancelButton pf={pf} productId={p.id} compact />}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <CancelledLines pf={pf} />
      </>
    );
  return (
    <>
      {bar}
      {bulk}
      {afterSign}
      <div className="gallery">
        {lines.map((l) => {
          const p = byId(state.products, l.productId);
          return (
            <div
              key={p.id}
              className={`pcard pfp-card ${packTone(p)} ${sel.has(p.id) ? 'checked' : ''}`}
              onClick={() => navigate(`/produits/${p.id}`, { state: { back: `/proformas/${pf.id}`, backLabel: pf.id, list: rows.map((r) => r.p.id) } })}
            >
              {canAssign && (
                <input type="checkbox" className="pfp-check" checked={sel.has(p.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(p.id)} aria-label={`Sélectionner ${p.ref}`} />
              )}
              <div className="photo" style={{ background: p.tint }}>
                <ProductPic product={p} />
              </div>
              <div>
                <span className="ref-tag">{p.ref}</span>
                {p.supplierRef && (
                  <span className="ref-sup" title="Réf. fournisseur">
                    {p.supplierRef}
                  </span>
                )}
                <div className="pfp-name">{p.name}</div>
                <Who p={p} />
              </div>
              <div className="pfp-figs">
                <div>
                  <b>{num(l.qty)}</b>
                  <small>pcs</small>
                </div>
                <div>
                  <b>{dec(lineCbm(p, l.qty), 1)}</b>
                  <small>m³</small>
                </div>
                {!noPrices && (
                  <div>
                    <b title={money(l.price, cur)}>
                      {new Intl.NumberFormat('fr-FR', {
                        style: 'currency',
                        currency: cur,
                        currencyDisplay: cur === 'EUR' ? 'symbol' : 'code',
                        maximumFractionDigits: 2,
                        minimumFractionDigits: 2,
                      }).format(l.price)}
                    </b>
                    <small>PA</small>
                  </div>
                )}
              </div>
              <div className={`pfp-pack ${packDone(p) ? 'ok' : packLate(p) ? 'late' : 'todo'}`}>
                {packDone(p)
                  ? 'Pack OK'
                  : packLate(p)
                    ? `Pack en retard · ${fdate(p.pack.artworkDeadline)}`
                    : `Pack ${packState(p) === 'en_cours' ? 'en cours' : 'à faire'} · avant le ${fdate(p.pack.artworkDeadline)}`}
              </div>
              {(cancellable || canDup) && (
                <div className="row pfl-acts">
                  <LineDuplicateButton pf={pf} p={p} />
                  {cancellable && <LineCancelButton pf={pf} productId={p.id} />}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <CancelledLines pf={pf} />
    </>
  );
}

function DetailsTab({ pf, state }: { pf: Proforma; state: State }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const t = proformaTotals(state, pf);
  return (
    <div className="grid2">
      <div className="card pad">
        <div className="card-title">Conditions d’achat</div>
        <dl className="kv">
          <dt>Incoterm</dt>
          <dd>FOB {byId(state.suppliers, pf.supplierId).port}</dd>
          <dt>Devise</dt>
          <dd>
            {pf.currency ?? 'EUR'} <span className="xs muted">· paramètre du fournisseur</span>
          </dd>
          <dt>Paiement</dt>
          <dd>
            {pf.depositPct} % d’acompte · solde le {fdate(pf.balanceDue)}{' '}
            <Link className="xs" to={`/fournisseurs/${pf.supplierId}`}>
              conditions du fournisseur
            </Link>
          </dd>
          <dt>Port de départ</dt>
          <dd>{byId(state.suppliers, pf.supplierId).port}</dd>
          <dt>Port d’arrivée</dt>
          <dd>Le Havre</dd>
          <dt>ETD</dt>
          <dd>
            {weekLabel(pf.etd)} – {fdate(pf.etd)}
          </dd>
          <dt>ETA</dt>
          <dd>
            {weekLabel(pf.eta)} – {fdate(pf.eta)}
          </dd>
        </dl>
        <PfNumbersEdit pf={pf} />
        <div className="mt">
          <div className="muted small mb">
            {auth.can('proforma.sign') ? 'Forcer le statut (Direction, Pilote)' : 'Statut automatique : signature, conteneurs, réception. Seuls la Direction et le Pilote peuvent le forcer.'}
          </div>
          <select
            className="input"
            aria-label="Forcer le statut"
            disabled={!auth.can('proforma.sign')}
            value={pf.status}
            onChange={(e) => dispatch({ type: 'setProformaStatus', id: pf.id, status: e.target.value as ProformaStatus })}
          >
            <option value="a_signer">À signer</option>
            <option value="en_dev">En dev</option>
            <option value="en_production">En production</option>
            <option value="booke">Booké</option>
            <option value="en_transit">En transit</option>
            <option value="arrive">Arrivé</option>
          </select>
        </div>
      </div>
      {auth.can('finance.view') && (
        <div className="card pad">
          <div className="card-title">Finance</div>
          <dl className="kv">
            <dt>Montant total</dt>
            <dd>
              {amount(t.amountCur, t.currency)}
              {t.currency !== 'EUR' && (
                <div className="small muted">
                  Devise du fournisseur · 1 {t.currency} = {state.settings.fx[t.currency]} €
                </div>
              )}
            </dd>
            <dt>Acompte ({t.amountCur ? Math.round((t.depositCur / t.amountCur) * 1000) / 10 : pf.depositPct} %)</dt>
            <dd>
              {hasDeposit(pf) ? (
                <PayLine pf={pf} kind="deposit" amountCur={t.depositCur} currency={t.currency} paid={pf.depositPaid} due={depositDue(pf)} />
              ) : (
                <span className="muted">Pas d’acompte : rien à payer à la commande</span>
              )}
            </dd>
            <dt>Solde</dt>
            <dd>
              <PayLine pf={pf} kind="balance" amountCur={t.balanceCur} currency={t.currency} paid={pf.balancePaid} due={pf.balanceDue} />
              <div className="xs muted">
                {realDeparture(state, pf)
                  ? `Échéance : départ réel du ${fdate(realDeparture(state, pf))} + ${balanceDaysOf(state, pf)} j`
                  : `Échéance : départ prévu du ${fdate(pf.etd)} + ${balanceDaysOf(state, pf)} j (recalculée au départ réel)`}
              </div>
            </dd>
          </dl>
          <div className="row mt wrap">
            {hasDeposit(pf) && !pf.depositPaid && auth.can('finance.pay') && (
              <button className="btn" onClick={() => dispatch({ type: 'payDeposit', id: pf.id })}>
                <Check size={16} /> Marquer l’acompte payé
              </button>
            )}
            {(pf.depositPaid || !hasDeposit(pf)) && !pf.balancePaid && auth.can('finance.pay') && (
              <button className="btn" onClick={() => dispatch({ type: 'payBalance', id: pf.id })}>
                <Check size={16} /> Marquer le solde payé
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Une échéance (acompte ou solde) : montant dans la devise du fournisseur, état, copie du virement à déposer / télécharger */
function PayLine({ pf, kind, amountCur, currency, paid, due }: { pf: Proforma; kind: 'deposit' | 'balance'; amountCur: number; currency: string; paid: boolean; due: string }) {
  const auth = useAuth();
  const proof = kind === 'deposit' ? pf.depositProof : pf.balanceProof;
  return (
    <div className="pay-line">
      <b>{amount(amountCur, currency)}</b>
      {paid ? <Pill color="green">Payé</Pill> : <Pill color={kind === 'deposit' ? 'red' : 'orange'}>Échéance {fdate(due)}</Pill>}
      {proof && (
        <button
          type="button"
          className="btn sm"
          onClick={async () => {
            if (!(await downloadPaymentProof(pf, kind))) toast('Fichier introuvable');
          }}
        >
          <Download size={13} /> {proof.name}
        </button>
      )}
      {auth.allowed({ type: 'setPaymentProof', id: pf.id, kind, file: { fileId: '', name: '', size: 0, type: '' } }) && (
        <PaymentProofUpload pf={pf} kind={kind} className="btn sm primary">
          <Upload size={13} /> {proof ? 'Remplacer la copie du virement' : 'Déposer la copie du virement'}
        </PaymentProofUpload>
      )}
      <PaymentsList pf={pf} kind={kind} />
    </div>
  );
}

/**
 * Commande en brouillon : on la travaille (produits, quantités, prix) sans que le fournisseur la voie ;
 * « Valider et demander la proforma » envoie le bon de commande et ouvre la commande dans son portail.
 */
/** Écarts entre les lignes et le fichier de la PI à signer : la signature est bloquée, on demande une v2 */
function PiDiffBanner({ pf }: { pf: Proforma }) {
  const { state } = useStore();
  const diffs = piDiffs(pf);
  if (!diffs.length) return null;
  const cur = pf.currency ?? 'EUR';
  const ref = (id: string) => state.products.find((p) => p.id === id)?.ref ?? id;
  return (
    <section className="card pad mb pi-diff" role="region" aria-label="Écarts entre les lignes et le fichier de la PI">
      <div className="card-title red">
        <Lock size={18} /> Signature bloquée : {diffs.length} écart(s) entre les lignes et le fichier de la PI v{pendingVersion(pf)?.version}
      </div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Produit</th>
            <th className="num">Fichier : qté</th>
            <th className="num">Fichier : prix</th>
            <th className="num">Commande : qté</th>
            <th className="num">Commande : prix</th>
          </tr>
        </thead>
        <tbody>
          {diffs.map((d) => (
            <tr key={d.productId}>
              <td className="bold">{ref(d.productId)}</td>
              <td className="num">{d.fileQty !== undefined ? num(d.fileQty) : '—'}</td>
              <td className="num">{d.filePrice !== undefined ? money(d.filePrice, cur) : '—'}</td>
              <td className={`num ${d.qty !== d.fileQty ? 'red bold' : ''}`}>{d.qty !== undefined ? num(d.qty) : '—'}</td>
              <td className={`num ${d.price !== d.filePrice ? 'red bold' : ''}`}>{d.price !== undefined ? money(d.price, cur) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row wrap mt" style={{ gap: 8 }}>
        <span className="small muted grow">Demandez une v2 au fournisseur (« Demander une nouvelle proforma »), ou générez la PI depuis les lignes de la commande.</span>
        <GeneratePiButton pf={pf} />
      </div>
    </section>
  );
}

/** Génère une PI (PDF) depuis les lignes de la commande : nouvelle version à signer, la version du fournisseur est remplacée */
function GeneratePiButton({ pf }: { pf: Proforma }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const probe = { type: 'generatePiFromLines' as const, id: pf.id, file: { fileId: 'x', name: 'x', size: 0 } };
  if (!auth.allowed(probe)) return null;
  const go = async () => {
    setBusy(true);
    try {
      const n = Math.max(...(pf.versions ?? []).map((v) => v.version)) + 1;
      const blob = await generatedPiPdf(pf, { supplier: byId(state.suppliers, pf.supplierId), products: state.products, company: state.settings.company, fx: state.settings.fx });
      const fileId = newFileId(supplierScope(pf.supplierId), pf.id, n);
      await putBlob(fileId, blob);
      dispatch({ type: 'generatePiFromLines', id: pf.id, file: { fileId, name: `${pf.id}_PI-v${n}_generee-depuis-la-commande.pdf`, size: blob.size } });
      toast(`PI v${n} générée depuis les lignes : à signer, et à faire confirmer par le fournisseur`);
    } catch {
      toast('PI non générée : réessayez');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="btn" disabled={busy} onClick={go}>
      <FileText size={15} /> Générer la PI depuis les lignes
    </button>
  );
}

/** Demandes de modification du fournisseur (commande signée) : JONAS accepte (appliquée à la ligne) ou refuse */
function ChangeRequestsBanner({ pf }: { pf: Proforma }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const pending = (pf.changeRequests ?? []).filter((r) => r.status === 'pending' && r.side !== 'jonas');
  const amendments = (pf.changeRequests ?? []).filter((r) => r.status === 'pending' && r.side === 'jonas');
  const cur = pf.currency ?? 'EUR';
  // Avenants proposés par JONAS : en attente de l'accord du fournisseur
  const waiting = amendments.length > 0 && (
    <section className="card pad mb chg-banner" role="region" aria-label="Avenants en attente du fournisseur">
      <div className="card-title">
        <PenLine size={18} className="blue" /> {amendments.length} avenant(s) en attente de l’accord du fournisseur
        <span className="grow" />
        <SupplierAgreementButton pf={pf} />
      </div>
      {amendments.map((r) => (
        <div key={r.id} className="alert-line">
          <span className="bold">{state.products.find((x) => x.id === r.productId)?.ref ?? r.productId}</span>
          <span>
            {r.qty !== undefined && (r.qty === 0 ? `Produit annulé (${num(r.qtyBefore)} pcs → 0) · ` : `Qté ${num(r.qtyBefore)} → ${num(r.qty)} · `)}
            {r.price !== undefined && `Prix ${money(r.priceBefore, cur)} → ${money(r.price, cur)} · `}« {r.reason} » · {r.by}
          </span>
        </div>
      ))}
    </section>
  );
  if (!pending.length) return waiting || null;
  return (
    <>
      {waiting}
      <section className="card pad mb chg-banner" role="region" aria-label="Demandes de modification du fournisseur">
        <div className="card-title">
          <PenLine size={18} className="orange" /> {pending.length} demande(s) de modification du fournisseur
        </div>
        {pending.map((r) => {
          const p = state.products.find((x) => x.id === r.productId);
          const can = auth.allowed({ type: 'decideLineChange', id: pf.id, requestId: r.id, accept: true });
          return (
            <div key={r.id} className="alert-line">
              <span className="bold">{p?.ref ?? r.productId}</span>
              <span>
                {r.qty !== undefined && (r.qty === 0 ? `Produit annulé (${num(r.qtyBefore)} pcs → 0) · ` : `Qté ${num(r.qtyBefore)} → ${num(r.qty)} · `)}
                {r.price !== undefined && `Prix ${money(r.priceBefore, cur)} → ${money(r.price, cur)} · `}« {r.reason} » · {r.by}
              </span>
              <span className="grow" />
              {can && (
                <>
                  <button
                    type="button"
                    className="btn sm primary"
                    onClick={() => {
                      dispatch({ type: 'decideLineChange', id: pf.id, requestId: r.id, accept: true });
                      toast(`Modification acceptée : ${p?.ref ?? r.productId}`);
                    }}
                  >
                    Accepter
                  </button>
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => {
                      const answer = window.prompt('Motif du refus (envoyé au fournisseur)') ?? '';
                      dispatch({ type: 'decideLineChange', id: pf.id, requestId: r.id, accept: false, answer });
                      toast(`Modification refusée : ${p?.ref ?? r.productId}`);
                    }}
                  >
                    Refuser
                  </button>
                </>
              )}
            </div>
          );
        })}
      </section>
    </>
  );
}

function DraftBanner({ pf }: { pf: Proforma }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  if (!pf.order?.draft) return null;
  const sup = byId(state.suppliers, pf.supplierId);
  const can = auth.allowed({ type: 'requestProforma', id: pf.id });
  return (
    <section className="card pad draft-banner" aria-label="Commande en brouillon">
      <div>
        <b>Commande en brouillon : pas encore envoyée à {sup.name}</b>
        <div className="small muted">Ajoutez, retirez des produits, changez les quantités et les prix (onglet Produits). Le fournisseur ne voit rien tant que la commande n’est pas validée.</div>
      </div>
      {can && (
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            dispatch({ type: 'requestProforma', id: pf.id });
            toast(`Commande ${pf.id} validée : bon de commande envoyé à ${sup.shortName || sup.name}, qui dépose sa proforma`);
          }}
        >
          <Send size={16} /> Valider et demander la proforma
        </button>
      )}
    </section>
  );
}

/** Signer : la version déposée par le fournisseur (ou la demande de modification), sinon attente du fournisseur */
function SignButton({ pf }: { pf: Proforma }) {
  const auth = useAuth();
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  if (!auth.can('proforma.sign')) return null;
  const pending = pendingVersion(pf);
  const revision = pendingRevision(pf);
  if (!pending) {
    if (pf.status !== 'a_signer') return null;
    return (
      <button className="btn locked" onClick={() => toast('En attente de la proforma du fournisseur : il doit la déposer dans son portail')}>
        <Lock size={16} /> Signer
      </button>
    );
  }
  if (pf.priceReview?.length)
    return (
      <button className="btn locked" onClick={() => toast(`Validez ou refusez d’abord les ${pf.priceReview!.length} prix proposés par le fournisseur (onglet Produits)`)}>
        <Lock size={16} /> Signer
      </button>
    );
  // Contrôle bloquant (écarts avec le fichier, prix 0, produit sans réf. ni EAN…) : l'écran de contrôle s'ouvre quand même
  // (comparaison ligne par ligne) ; seule la Direction peut y forcer la signature, avec un motif
  const blocked = signChecks(state, pf).filter((c) => c.block);
  return (
    <>
      <button className={`btn ${blocked.length ? 'locked' : 'primary'}`} onClick={() => setOpen(true)} title={blocked.map((c) => c.text).join(' · ') || undefined}>
        {blocked.length ? <Lock size={16} /> : <PenLine size={16} />} {revision ? `Signer la modification v${revision.version}` : 'Signer'}
        {blocked.length ? ` · ${blocked.length} contrôle(s) bloquant(s)` : ''}
      </button>
      {open && <SignDialog pf={pf} doc={pending} onClose={() => setOpen(false)} />}
    </>
  );
}

function DocumentsTab({ pf }: { pf: Proforma }) {
  const { state } = useStore();
  const download = async (d: string) => {
    const r = await proformaDocPdf(pf, d, { supplier: byId(state.suppliers, pf.supplierId), products: state.products, company: state.settings.company });
    if (!r) return toast(`${d} : pas de fichier joint`);
    await saveBlob(r.blob, r.name);
  };
  return (
    <>
      <ProformaVersions pf={pf} />
      {!pf.versions?.length && <ProformaSource pf={pf} />}
      <div className="card pad mt">
        {pf.documents.map((d) => (
          <div key={d} className="alert-line">
            <FileText size={16} className="green" />
            <span className="bold">{d}</span>
            <span className="grow" />
            <button className="btn sm" onClick={() => download(d)}>
              <Download size={13} /> Télécharger
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Suivi d'expédition + plan de chargement (drag & drop)

const TRACK_STEPS: { label: string; reached: (pf: Proforma) => boolean; date: (pf: Proforma, i: I18n) => string }[] = [
  { label: 'Proforma validée', reached: (p) => p.status !== 'a_signer', date: (p, { fmt }) => fmt.fshort(addDays(p.date, 2)) },
  { label: 'Développement produit', reached: (p) => !['a_signer', 'en_dev'].includes(p.status), date: (p, { fmt }) => fmt.fshort(addDays(p.date, 5)) },
  { label: 'Production en cours', reached: (p) => !['a_signer', 'en_dev'].includes(p.status), date: (p, { fmt }) => fmt.fshort(addDays(p.date, 9)) },
  { label: 'Booking conteneur', reached: (p) => ['booke', 'en_transit', 'arrive'].includes(p.status), date: (p, { fmt }) => fmt.fshort(addDays(p.etd, -14)) },
  { label: 'Prêt à charger', reached: (p) => ['en_transit', 'arrive'].includes(p.status), date: (p, { fmt }) => fmt.fshort(addDays(p.etd, -3)) },
  { label: 'En transit', reached: (p) => ['en_transit', 'arrive'].includes(p.status), date: (p, { fmt, t }) => t('track.since', { date: fmt.fshort(p.etd) }) },
  { label: 'Arrivée port', reached: (p) => p.status === 'arrive', date: (p, { fmt }) => fmt.fshort(p.eta) },
  { label: 'Réception', reached: (p) => p.status === 'arrive', date: (p, { fmt }) => (p.delivered ? fmt.fshort(p.delivered.on) : fmt.weekLabel(addDays(p.eta, 3))) },
];

/** En-tête : les 3 numéros (proforma fournisseur, commande fournisseur, commande TCI) bien visibles */
function PfNumberChips({ pf }: { pf: Proforma }) {
  const n = pfNumbers(pf);
  return (
    <span className="pfd-nums" aria-label="Numéros de la commande">
      {(
        [
          ['pi', 'N° proforma'],
          ['four', 'Commande four.'],
          ['tci', 'Commande TCI'],
        ] as const
      ).map(([k, l]) => (
        <span key={k} className={`pfd-num ${n[k] ? '' : 'empty'}`} title={n[k] ? undefined : 'À renseigner dans Détails'}>
          <small>{l}</small>
          <b>{n[k] || '—'}</b>
        </span>
      ))}
    </span>
  );
}

/** N° de proforma du fournisseur, de commande fournisseur et de commande TCI : modifiables */
function PfNumbersEdit({ pf }: { pf: Proforma }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const n = pfNumbers(pf);
  const [v, setV] = useState(n);
  const can = auth.allowed({ type: 'setProformaNumbers', id: pf.id });
  const changed = v.pi !== n.pi || v.four !== n.four || v.tci !== n.tci;
  return (
    <div className="mt pf-nums">
      {(
        [
          ['pi', 'N° proforma (fournisseur)'],
          ['four', 'N° commande fournisseur'],
          ['tci', 'N° commande TCI'],
        ] as const
      ).map(([k, label]) => (
        <label key={k}>
          <span className="muted small">{label}</span>
          <input className="input" value={v[k]} disabled={!can} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
        </label>
      ))}
      {can && (
        <button
          type="button"
          className="btn primary"
          disabled={!changed}
          onClick={() => {
            dispatch({ type: 'setProformaNumbers', id: pf.id, piNumber: v.pi, supplierOrder: v.four, tciOrder: v.tci });
            toast('Numéros enregistrés');
          }}
        >
          Enregistrer les n°
        </button>
      )}
    </div>
  );
}

/** Suivi conteneur par conteneur : booking demandé, booké, chargé, arrivé au port, livré (avec les dates) */
function CtnTracks({ pf, containers, onPick }: { pf: Proforma; containers: Container[]; onPick: (id: string) => void }) {
  const { state } = useStore();
  const { t, fmt } = useT();
  const mine = state.containers.filter((c) => c.allocations.some((a) => a.proformaId === pf.id));
  if (!mine.length) return null;
  const order: Container['status'][] = ['a_booker', 'booking_demande', 'booke', 'en_transit', 'arrive'];
  const d = (x?: string) => (x ? fmt.fshort(x.slice(0, 10)) : '');
  return (
    <div className="ctk" aria-label={t('ctk.title')}>
      <div className="ctk-title small bold">{t('ctk.title')}</div>
      {mine.map((c) => {
        const i = order.indexOf(c.status);
        const eta = c.etaReal ?? c.etaRevised ?? c.etaPlanned;
        const etd = c.etdReal ?? c.etdPlanned;
        const steps = [
          { k: 'ctk.req', done: i >= 1, date: d(c.booking?.requestedAt) },
          { k: 'ctk.booked', done: i >= 2, date: c.bookingNo ?? d(c.booking?.confirmedAt) },
          { k: 'ctk.loaded', done: i >= 3, date: d(etd), planned: !c.etdReal },
          { k: 'ctk.port', done: i >= 4 || !!c.etaReal, date: d(eta), planned: !c.etaReal },
          { k: 'ctk.delivered', done: !!c.receivedOn, date: d(c.receivedOn ?? c.deliveryDate), planned: !c.receivedOn },
        ];
        const n = containers.indexOf(c);
        return (
          <button type="button" key={c.id} className="ctk-row" onClick={() => onPick(c.id)} data-ctn={c.id}>
            <span className="ctk-id">
              {n >= 0 && <b className="ctk-c">C{n + 1}</b>} {c.number ?? c.label ?? c.id}
            </span>
            <span className="ctk-steps">
              {steps.map((s) => (
                <span key={s.k} className={`ctk-step ${s.done ? 'done' : ''}`}>
                  <span className="ctk-dot">{s.done ? <Check size={11} strokeWidth={3} /> : null}</span>
                  <span className="ctk-l">{t(s.k as Key)}</span>
                  {s.date && <span className={`ctk-d ${s.done ? '' : 'muted'}`}>{s.date}</span>}
                </span>
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function LogisticsTab({ pf, portal }: { pf: Proforma; portal?: boolean }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  // Ouvert depuis un conteneur : ce conteneur sélectionné, et toutes les proformas du fournisseur pour ajouter les lignes manquantes
  const [params] = useSearchParams();
  const fromCtn = params.get('c');
  const [scope, setScope] = useState<'pf' | 'others' | 'all'>(fromCtn ? 'all' : 'pf');
  const [selected, setSelected] = useState<string | null>(fromCtn);
  const [lineQ, setLineQ] = useState('');
  const [lineSort, setLineSort] = useState<'pf' | 'ref' | 'rest'>('pf');
  const [dragOver, setDragOver] = useState<string | null>(null);
  // Alternative tactile au glisser-déposer : toucher une ligne, puis un conteneur
  const [picked, setPicked] = useState<string | null>(null);
  const i18n = useT(); // français hors portail
  const { t, fmt } = i18n;
  const { dec, m3, num } = fmt;

  const lastReached = TRACK_STEPS.map((s) => s.reached(pf)).lastIndexOf(true);

  // Conteneurs de cette proforma (et conteneurs vides pas encore utilisés) ; ceux des autres proformas du fournisseur
  // seulement pour consolider (« Autres PF » / « Tout »)
  const containers = useMemo(() => {
    const open = (c: Container) => c.supplierId === pf.supplierId && ['a_booker', 'booking_demande'].includes(c.status);
    return state.containers.filter((c) => c.allocations.some((a) => a.proformaId === pf.id) || (open(c) && (scope !== 'pf' || c.allocations.length === 0)));
  }, [state.containers, pf, scope]);
  const sel = containers.find((c) => c.id === selected) ?? containers[0];

  const otherPfs = state.proformas.filter((p) => p.supplierId === pf.supplierId && p.id !== pf.id && !['arrive', 'en_transit'].includes(p.status));
  const sourcePfs = scope === 'pf' ? [pf] : scope === 'others' ? otherPfs : [pf, ...otherPfs];
  // Produit invisible (portail : rattaché à un autre fournisseur) : la ligne n'est pas proposée au chargement
  const known = new Set(state.products.map((p) => p.id));
  const all = sourcePfs.flatMap((p) => p.lines.filter((l) => known.has(l.productId)).map((l) => ({ pf: p, line: l })));
  // Recherche (réf., désignation, réf. fournisseur, EAN, proforma) et tri, pour retrouver vite la ligne à ajouter
  const needle = lineQ.trim().toLowerCase();
  const prodOf = (id: string) => state.products.find((p) => p.id === id);
  const restOf = (x: (typeof all)[number]) => x.line.qty - allocatedQty(state, x.pf.id, x.line.productId);
  const lines = all
    .filter((x) => {
      if (!needle) return true;
      const p = prodOf(x.line.productId);
      return [p?.ref, p?.name, p?.supplierRef, p?.ean, x.pf.id, x.pf.title].some((v) => v?.toLowerCase().includes(needle));
    })
    .sort((a, b) => (lineSort === 'ref' ? (prodOf(a.line.productId)?.ref ?? '').localeCompare(prodOf(b.line.productId)?.ref ?? '') : lineSort === 'rest' ? restOf(b) - restOf(a) : 0));

  const totalQty = pf.lines.reduce((s, l) => s + l.qty, 0);
  const totalCbm = proformaTotals(state, pf).cbm;
  const loadedQty = pf.lines.reduce((s, l) => s + Math.min(l.qty, allocatedQty(state, pf.id, l.productId)), 0);
  const loadedCbm = pf.lines.reduce((s, l) => s + lineCbm(byId(state.products, l.productId), Math.min(l.qty, allocatedQty(state, pf.id, l.productId))), 0);

  function drop(c: Container, payload: string) {
    const [proformaId, productId] = payload.split('|');
    const src = state.proformas.find((p) => p.id === proformaId)!;
    const line = src.lines.find((l) => l.productId === productId)!;
    const p = byId(state.products, productId);
    const remaining = line.qty - allocatedQty(state, proformaId, productId);
    if (remaining <= 0) return toast(t('log.toast.full'));
    if (!auth.allowed({ type: 'allocate', containerId: c.id, proformaId, productId, qty: 1 })) return toast(t('log.toast.locked'));
    if (['en_transit', 'arrive'].includes(c.status) && !auth.can('logistics.correct')) return toast(t('log.toast.gone'));
    const free = containerCapacity(c) - containerCbm(state, c);
    const maxCartons = Math.floor(free / p.cbmCarton);
    const qty = Math.min(remaining, maxCartons * p.pcb);
    if (qty <= 0) return toast(t('log.toast.capacity', { c: c.id }));
    dispatch({ type: 'allocate', containerId: c.id, proformaId, productId, qty });
    toast(`${num(qty)} pcs ${p.ref} → ${c.number ?? c.id}${qty < remaining ? t('log.toast.limited') : ''}`);
    setSelected(c.id);
  }

  return (
    <>
      {!portal && <BookingBanner pf={pf} />}
      <div className="card pad mb">
        <div className="row mb">
          <Truck className="green" />
          <span className="bold" style={{ fontSize: 16 }}>
            {t('log.tracking')}
          </span>
          {!portal && (
            <>
              <div className="grow" />
              <DeliveredPill pf={pf} />
              <DeliveredButton pf={pf} />
            </>
          )}
        </div>
        <div className="stepper">
          {TRACK_STEPS.map((s, i) => (
            <div key={s.label} className={`step ${i < lastReached ? 'done' : i === lastReached ? 'current done' : ''}`}>
              <div className="bullet">{i <= lastReached ? <Check size={15} strokeWidth={3} /> : null}</div>
              <div className="lbl">{t(`track.${i}` as Key)}</div>
              <div className="muted xs">{s.date(pf, i18n)}</div>
            </div>
          ))}
        </div>
        <CtnTracks pf={pf} containers={containers} onPick={setSelected} />
      </div>

      <div className="split3">
        <div className="card pad">
          <div className="card-title">
            <Boxes size={18} className="green" /> {t('log.toConsolidate')}
          </div>
          <div className="mb">
            <Seg
              value={scope}
              onChange={setScope}
              options={[
                { id: 'pf', label: `${pf.id.slice(-4)} (${pf.lines.length})` },
                { id: 'others', label: t('log.otherPfs', { n: otherPfs.length }) },
                { id: 'all', label: t('log.all') },
              ]}
            />
          </div>
          <div className="row mb lg-find" style={{ gap: 8 }}>
            <label className="pp-search grow">
              <Search size={16} />
              <input className="input" type="search" value={lineQ} placeholder={t('log.search')} aria-label={t('log.search')} onChange={(e) => setLineQ(e.target.value)} />
            </label>
            <select className="input" style={{ width: 'auto' }} value={lineSort} aria-label={t('log.sort')} onChange={(e) => setLineSort(e.target.value as 'pf' | 'ref' | 'rest')}>
              <option value="pf">{t('log.sort.pf')}</option>
              <option value="ref">{t('log.sort.ref')}</option>
              <option value="rest">{t('log.sort.rest')}</option>
            </select>
          </div>
          <div className="tbl-wrap">
            <table className="tbl lg-tbl">
              <thead>
                <tr>
                  <th />
                  <th>{t('col.refShort')}</th>
                  <th className="num">{t('col.qty')}</th>
                  <th className="num">{t('col.allocated')}</th>
                  <th className="num">{t('col.remaining')}</th>
                  <th className="num">{t('col.cbm')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map(({ pf: src, line }) => {
                  const p = byId(state.products, line.productId);
                  const alloc = allocatedQty(state, src.id, p.id);
                  const rest = Math.max(0, line.qty - alloc);
                  return (
                    <tr
                      key={src.id + p.id}
                      draggable={rest > 0}
                      className={`${rest > 0 ? 'clickable' : ''} ${picked === `${src.id}|${p.id}` ? 'selected' : ''}`}
                      onClick={() => rest > 0 && setPicked(picked === `${src.id}|${p.id}` ? null : `${src.id}|${p.id}`)}
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', `${src.id}|${p.id}`)}
                      title={rest > 0 ? t('log.dragTitle') : t('log.fullyAllocated')}
                    >
                      <td>
                        <GripVertical size={14} className="drag-handle" />
                      </td>
                      <td>
                        <div className="lg-prod">
                          <ProductThumb product={p} size={52} />
                          <div style={{ minWidth: 0 }}>
                            <span className="ref-tag">{p.ref}</span>
                            {p.supplierRef && (
                              <span className="ref-sup" title="Réf. fournisseur">
                                {p.supplierRef}
                              </span>
                            )}
                            <div className="lg-prod-name" title={p.name}>
                              {p.name}
                            </div>
                            {src.id !== pf.id && <div className="xs muted">{src.id}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="num">{num(line.qty)}</td>
                      <td className="num green bold">{num(alloc)}</td>
                      <td className="num">{rest > 0 ? <Pill color="orange">{num(rest)}</Pill> : <span className="muted">0</span>}</td>
                      <td className="num">{dec(lineCbm(p, line.qty), 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="xs muted mt">{t('log.help')}</div>
        </div>

        <div className="card pad log-follow">
          <div className="card-title">
            <Ctn size={18} className="green" /> {t('log.planTitle', { n: containers.length, s: containers.length > 1 ? 's' : '' })}
            <div className="grow" />
            <span className="pill grey">{t('log.capacity', { v: m3(containers.reduce((s, c) => s + containerCapacity(c), 0)) })}</span>
          </div>
          {!portal && <GlobalPlanButtons pf={pf} containers={containers.filter((c) => c.allocations.some((a) => a.proformaId === pf.id))} />}
          {picked && (
            <div className="pill orange mb" style={{ whiteSpace: 'normal' }}>
              {t('log.picked', { ref: byId(state.products, picked.split('|')[1]).ref })}
            </div>
          )}
          <div className="cgrid">
            {containers.map((c, i) => {
              const cbm = containerCbm(state, c);
              const ratio = cbm / containerCapacity(c);
              return (
                <div
                  key={c.id}
                  className={`ccard ${sel?.id === c.id ? 'selected' : ''} ${dragOver === c.id ? 'drop' : ''}`}
                  onClick={() => {
                    if (picked) {
                      drop(c, picked);
                      setPicked(null);
                    } else setSelected(c.id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(c.id);
                  }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(null);
                    drop(c, e.dataTransfer.getData('text/plain'));
                  }}
                >
                  <div className="row">
                    <span className={`ctag ${ratio < 0.6 ? 'orange' : ''}`}>C{i + 1}</span>
                    <span className="bold small">{c.type}</span>
                    <div className="grow" />
                    {c.planValidated && <Check size={16} className="green" />}
                    {auth.allowed({ type: 'deleteContainer', containerId: c.id }) && (
                      <button
                        type="button"
                        className="icon-btn danger-ico ccard-del"
                        title={t('cp.delete')}
                        aria-label={`${t('cp.delete')} ${c.number ?? c.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const n = containerQty(c);
                          if (n > 0 && !window.confirm(t('cp.deleteConfirm', { id: c.number ?? c.id, n: num(n) }))) return;
                          dispatch({ type: 'deleteContainer', containerId: c.id });
                          toast(t('cp.deleted', { id: c.number ?? c.id }));
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                  <ContainerName c={c} />
                  <div className="xs muted">
                    {c.label ? `${c.number ?? c.id}` : c.number ? c.id : ''}
                    {c.client ? ` · ${c.client}` : ''}
                    {c.supplierRef ? ` · ${c.supplierRef}` : ''}
                  </div>
                  <div className="row">
                    <span className="bold" style={{ fontSize: 18 }}>
                      {Math.round(ratio * 100)} %
                    </span>
                    <div className="grow" />
                    <ContainerStatusPill status={c.status} />
                  </div>
                  <Progress value={ratio} warnAt={0.98} />
                  <div className="xs muted">
                    {dec(cbm, 2)} / {dec(containerCapacity(c), 2)} m³
                  </div>
                  <div className="bold">{num(containerQty(c))} pcs</div>
                  {/* Dates : chargement (proposé / validé, sinon prévu) et arrivée */}
                  <div className="ccard-dates xs">
                    <span className={c.loading?.status === 'validated' ? 'green' : c.loading ? 'orange' : ''}>
                      {t('cl.loadShort')} {fmt.fdate(c.loading?.date ?? containerEtd(c))}
                    </span>
                    <span>
                      {t('cl.etaShort')} {fmt.fdate(containerEta(c))}
                    </span>
                  </div>
                </div>
              );
            })}
            {auth.allowed({ type: 'createContainer', supplierId: pf.supplierId, etd: pf.etd, eta: pf.eta }) && (
              <div
                className="ccard center"
                style={{ justifyContent: 'center', alignItems: 'center', borderStyle: 'dashed', minHeight: 150 }}
                onClick={() => {
                  dispatch({ type: 'createContainer', supplierId: pf.supplierId, etd: pf.etd, eta: pf.eta });
                  toast(t('log.toast.created'));
                }}
              >
                <Plus className="green" />
                <span className="bold small">{t('log.newContainer')}</span>
              </div>
            )}
          </div>
        </div>

        <div className="card pad log-follow">{sel ? <ContainerPanel c={sel} index={containers.indexOf(sel) + 1} portal={portal} /> : <div className="empty">{t('log.noContainer')}</div>}</div>
      </div>

      <div className="card summary-bar">
        <Ring value={totalQty ? loadedQty / totalQty : 0} size={78} stroke={9} />
        <div className="col">
          <div className="bold" style={{ fontSize: 16 }}>
            {t('log.consolidation', { pf: pf.id })}
          </div>
          <span className="small">
            <Check size={13} className="green" /> {t('log.loaded', { qty: num(loadedQty), cbm: m3(loadedCbm) })}
          </span>
          <span className="small orange">{t('log.remaining', { qty: num(totalQty - loadedQty), cbm: m3(totalCbm - loadedCbm) })}</span>
        </div>
        <div className="grow" />
        <Metric l={t('log.m.containers')} v={`${containers.length} × 40HC`} />
        <Metric l={t('log.m.totalQty')} v={`${num(totalQty)} pcs`} />
        <Metric l={t('log.m.totalCbm')} v={m3(totalCbm)} />
      </div>
    </>
  );
}

/** Champ modifiable du plan : quantité ou nombre de cartons d'une ligne du conteneur (validé à la sortie du champ ou par Entrée) */
function AllocInput({ c, a, value, label, toQty }: { c: Container; a: Container['allocations'][number]; value: number; step: number; label: string; toQty: (v: number) => number }) {
  const { state, dispatch } = useStore();
  const { t, fmt } = useT();
  const shown = Number.isInteger(value) ? String(value) : value.toFixed(1);
  const [v, setV] = useState(shown);
  const [prev, setPrev] = useState(shown);
  if (prev !== shown) {
    setPrev(shown);
    setV(shown);
  }
  const commit = () => {
    const n = Number(v.replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) return setV(shown);
    const qty = Math.round(toQty(n));
    if (qty === a.qty) return setV(shown);
    const max = maxAllocQty(state, c.id, a.proformaId, a.productId);
    const ref = byId(state.products, a.productId).ref;
    if (qty > max) {
      toast(t('cp.max', { n: fmt.num(max), ref }));
      return setV(shown);
    }
    dispatch({ type: 'setAllocationQty', containerId: c.id, proformaId: a.proformaId, productId: a.productId, qty });
    toast(t('cp.qtySet', { ref, n: fmt.num(qty) }));
  };
  return (
    <input
      className="input alloc-input"
      inputMode="decimal"
      aria-label={label}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setV(shown);
      }}
    />
  );
}

function ContainerPanel({ c, index, portal }: { c: Container; index: number; portal?: boolean }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const cbm = containerCbm(state, c);
  const ratio = cbm / containerCapacity(c);
  const { t, fmt } = useT(); // français hors portail
  const { dec, num } = fmt;
  // Plan ouvert, ou correction d'un plan validé / en transit (droit « logistics.correct »)
  const editable = auth.allowed({ type: 'deallocate', containerId: c.id, proformaId: '', productId: '' }) && (['a_booker', 'booking_demande'].includes(c.status) || auth.can('logistics.correct'));
  return (
    <>
      <div className="card-title">
        <Ctn size={18} className="green" /> {t('cp.title', { n: index })}
      </div>
      <div className="row mb">
        <div className="grow">
          <div className="small">
            {dec(cbm, 2)} / {dec(containerCapacity(c), 2)} m³
          </div>
          <Progress value={ratio} warnAt={0.98} />
        </div>
        <span className="bold">{Math.round(ratio * 100)} %</span>
        <span className="bold">{num(containerQty(c))} pcs</span>
      </div>
      {ratio > 1 && <div className="pill red mb">{t('cp.over')}</div>}
      <div className="row wrap mb">{c.loading?.status === 'validated' && <Pill color="green">{t('cp.loadingOk', { date: fmt.fshort(c.loading.date) })}</Pill>}</div>
      <table className="tbl">
        <thead>
          <tr>
            <th>{t('col.refShort')}</th>
            <th className="num">{t('cp.pcb')}</th>
            <th className="num">{t('col.qty')}</th>
            <th className="num">{t('col.cartons')}</th>
            <th className="num">{t('col.cbm')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {c.allocations.map((a) => {
            const p = state.products.find((x) => x.id === a.productId);
            if (!p) return null;
            return (
              <tr key={a.proformaId + a.productId}>
                <td>
                  <div className="lg-prod">
                    <ProductThumb product={p} size={44} />
                    <div style={{ minWidth: 0 }}>
                      <span className="ref-tag">{p.ref}</span>
                      {p.supplierRef && (
                        <span className="ref-sup" title="Réf. fournisseur">
                          {p.supplierRef}
                        </span>
                      )}
                      <div className="lg-prod-name" title={p.name}>
                        {p.name}
                      </div>
                      <div className="xs muted">{a.proformaId}</div>
                    </div>
                  </div>
                </td>
                <td className="num small muted">{t('cp.pcbUnit', { n: num(p.pcb) })}</td>
                <td className="num">{editable ? <AllocInput c={c} a={a} value={a.qty} step={1} label={t('cp.qtyOf', { ref: p.ref })} toQty={(v) => v} /> : num(a.qty)}</td>
                <td className="num">
                  {editable && p.pcb > 0 ? <AllocInput c={c} a={a} value={a.qty / p.pcb} step={1} label={t('cp.ctnOf', { ref: p.ref })} toQty={(v) => v * p.pcb} /> : num(a.qty / p.pcb)}
                  {p.pcb > 1 && a.qty % p.pcb !== 0 && (
                    <div className="xs" style={{ color: '#b45309' }}>
                      {t('cp.partial', { n: num(a.qty % p.pcb) })}
                    </div>
                  )}
                </td>
                <td className="num">{dec(lineCbm(p, a.qty), 2)}</td>
                <td>
                  {editable && (
                    <button
                      className="btn ghost sm danger"
                      title={t('cp.remove')}
                      onClick={() => dispatch({ type: 'deallocate', containerId: c.id, proformaId: a.proformaId, productId: a.productId })}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
          {c.allocations.length === 0 && (
            <tr>
              <td colSpan={6} className="empty">
                {t('cp.dropHere')}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <ContainerLogistics key={c.id} c={c} />
      <div className="col mt" style={{ gap: 8 }}>
        <LoadingPlanButtons c={c} send={!portal} />
        {!portal && auth.canSee('conteneurs') && (
          <Link to={`/conteneurs?c=${c.id}`} className="btn ghost sm">
            {t('cp.seeContainers')}
          </Link>
        )}
      </div>
    </>
  );
}

/** État du booking dans l'en-tête de la proforma */
function BookingState({ pf }: { pf: Proforma }) {
  const b = pf.booking!;
  if (!b.answeredAt)
    return (
      <Link to="/booking" className="pill orange pf-bk-state" title={`Demandé le ${fdate(b.requestedAt.slice(0, 10))}`}>
        <Ship size={14} /> Booking demandé · {b.containers} × 40HC · {b.proposal ? 'proposition à valider' : b.ackAt ? `attente ${b.forwarder}` : 'attente fournisseur'}
      </Link>
    );
  return (
    <Link to="/booking" className="pill green pf-bk-state">
      <Check size={14} /> Booké · chargement {fdate(b.loadingDate)} · départ {fdate(b.etd)}
    </Link>
  );
}

/** Onglet Suivi & Logistique : demande de booking et son état, au-dessus du plan de chargement */
function BookingBanner({ pf }: { pf: Proforma }) {
  const b = pf.booking;
  if (!b && ['booke', 'en_transit', 'arrive'].includes(pf.status)) return null;
  return (
    <div className={`card pad mb pf-bk-banner ${b?.answeredAt ? 'done' : b ? 'wait' : ''}`}>
      <Ship size={22} />
      <div className="grow">
        {!b && (
          <>
            <b>{pf.status === 'a_signer' ? 'Booking : proforma à signer d’abord' : 'Booking à demander'}</b>
            <span>JONAS choisit le transitaire ; le fournisseur prend en compte, le transitaire propose, le fournisseur et JONAS acceptent.</span>
          </>
        )}
        {b && !b.answeredAt && (
          <>
            <b>
              Booking demandé · {b.containers} × 40HC · chargement souhaité {fdate(b.dateWanted)} · {b.forwarder}
            </b>
            <span>
              {b.proposal
                ? `Proposition de ${b.forwarder} à valider par le fournisseur et JONAS`
                : b.ackAt
                  ? `Pris en compte par le fournisseur le ${fdate(b.ackAt.slice(0, 10))} · marchandise prête le ${fdate(b.readyDate)} · en attente de la proposition de ${b.forwarder}`
                  : `Envoyé le ${fdate(b.requestedAt.slice(0, 10))} · en attente de la prise en compte du fournisseur`}
              {b.reminders.length ? ` · ${b.reminders.length} relance(s)` : ''}
            </span>
            {b.proposal && <BookingReview pf={pf} />}
            <LastRejection pf={pf} />
          </>
        )}
        {b?.answeredAt && (
          <>
            <b>
              Booké · chargement {fdate(b.loadingDate)} · départ {fdate(b.etd)} · arrivée {fdate(b.eta)}
            </b>
            <span>
              {b.bookedBy === 'transitaire' ? `Proposé par ${b.forwarder}` : `Saisi par le fournisseur pour ${b.forwarder ?? 'le transitaire'}`}, accepté le {fdate(b.answeredAt.slice(0, 10))}
              {b.carrier ? ` · ${b.carrier}` : ''}
              {b.bookingNo ? ` · ${b.bookingNo}` : ''}
            </span>
          </>
        )}
      </div>
      <BookingRequestButton pf={pf} />
    </div>
  );
}

/** Nom du conteneur sur sa carte du plan de chargement : clic pour le renommer (Entrée pour enregistrer, Échap pour annuler) */
function ContainerName({ c }: { c: Container }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const { t } = useT();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(c.label ?? '');
  const noClient = usePricesHidden();
  const can = auth.allowed({ type: 'setContainerInfo', containerId: c.id, info: { label: 'x' } }) && !noClient;
  const shown = c.label || c.number || c.id;
  if (!edit)
    return (
      <div className="ccard-name">
        <b title={shown}>{shown}</b>
        {can && (
          <button
            type="button"
            className="icon-btn"
            aria-label={`${t('cl.rename')} ${c.id}`}
            title={t('cl.rename')}
            onClick={(e) => {
              e.stopPropagation();
              setV(c.label ?? '');
              setEdit(true);
            }}
          >
            <Pencil size={13} />
          </button>
        )}
      </div>
    );
  const save = () => {
    if (v.trim() !== (c.label ?? '')) {
      dispatch({ type: 'setContainerInfo', containerId: c.id, info: { label: v.trim() } });
      toast(v.trim() ? `${c.id} → ${v.trim()}` : `${c.id} : nom retiré`);
    }
    setEdit(false);
  };
  return (
    <input
      className="input ccard-name-in"
      autoFocus
      aria-label={`${t('cl.label')} ${c.id}`}
      placeholder={c.number ?? c.id}
      value={v}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setV(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') save();
        if (e.key === 'Escape') setEdit(false);
      }}
    />
  );
}

/** Die cut du pack : reçu (fichier déposé), demandé au fournisseur, ou manquant */
function DieCutCell({ p }: { p: Product }) {
  if (p.pack.existing) return <span className="muted small">—</span>;
  const n = (p.pack.files ?? []).filter((f) => f.kind === 'diecut').length;
  const st = n || p.pack.dieCut === 'received' ? 'received' : p.pack.dieCut;
  const [tone, label] = st === 'received' ? ['green', n > 1 ? `Reçu (${n})` : 'Reçu'] : st === 'requested' ? ['orange', 'Demandé'] : ['red', 'Manquant'];
  return (
    <span className={`pill ${tone}`} aria-label={`Die cut ${p.ref} : ${label}`}>
      {label}
    </span>
  );
}
