import { useEffect, useRef, useState } from 'react';
import SupplierProfileCard from '../components/SupplierProfileCard';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { PriceCell, QtyCell } from '../components/OrderLineEdit';
import { matrixView } from '../lib/matrix';
import { AlertTriangle, Calendar, Check, Download, Euro, FileText, LayoutGrid, List, Package, Pencil, Send, Ship, Truck, Upload } from 'lucide-react';
import {
  allocatedQty,
  byId,
  containerCbm,
  containerProformas,
  containerQty,
  lineCbm,
  pfContainers,
  pendingVersion,
  shipmentsOf,
  signedVersion,
  containerCapacity,
  defaultForwarder,
  payments,
  pfTitleNumbers,
  proformaTotals,
  brandOf,
  hasDeposit,
  useAuth,
  balanceSchedule,
  bookingStage,
  shortNoticePending,
} from '../data/store';
import SupplierPackRounds from './SupplierPackRounds';
import { BrandLogo, ContainerStatusPill, Kpi, PackPill, Pill, ProductPic, ProductThumb, Seg, SupplierLogo, ValidationCircuit } from '../components/ui';
import { SupplierLogoEdit } from '../components/SupplierLogoEdit';
import { toast } from '../components/ui-shared';
import type { Proforma } from '../data/types';
import BookingEntry from '../components/BookingEntry';
import ProformaVersions from '../components/ProformaVersions';
import ShipmentsPanel from '../components/Shipments';
import BookingReview, { LastRejection } from '../components/BookingReview';
import { LogisticsTab } from '../pages/ProformaDetail';
import { TODAY, addDays, weekStart, cmpDate } from '../lib/format';
import { useT } from '../i18n';
import { usePortal } from './usePortal';
import { AmendmentBanner, LateBox, RequestChange } from './OrderChanges';
import { ctnEtd, ctnShipped, docsDue, groupTo, pfStage } from './supplierActions';
import BulkDocs, { type AddFiles } from './BulkDocs';
import { type ActionKind, type SupplierAction } from './supplierActions';
import type { Key } from '../i18n/dict';
import { productSize } from '../lib/productSize';
import { downloadPaymentProof } from '../lib/paymentProof';
import { ContainerDocLink } from '../components/ContainerDoc';
import { proformaDocPdf } from '../lib/proformaPdf';
import { saveBlob } from '../lib/files';
export { PortalProducts, PortalProductDetail } from './PortalProduct';
import SupplierDisplay from './SupplierDisplay';
import { PortalCompliance as ComplianceList } from './SupplierCompliance';
import PackDecision, { LastPackRejection } from './PackDecision';
import { amount, money } from '../lib/format';
import { PortalCartonForm } from '../components/CartonAlert';
import { TT_ACTIVE } from '../components/tableTools';

/** Montants par devise (jamais convertis) : « 12 000,00 USD + 3 000,00 € » */
function sumByCurrency(items: { cur: string; v: number }[]) {
  const by = new Map<string, number>();
  for (const x of items) by.set(x.cur, (by.get(x.cur) ?? 0) + x.v);
  if (!by.size) return money(0, 'EUR');
  return [...by].map(([c, v]) => money(Math.round(v), c).replace(/,00(?=\s|$)/, '')).join(' + ');
}

/** Tâches regroupées sur une seule ligne par section (« Déposer les documents de 4 conteneurs ») ; les autres : une ligne chacune */
const GROUPED: ActionKind[] = ['late', 'pfUpload', 'split', 'amendment', 'docs', 'pack', 'dieCut', 'compliance', 'message', 'rfq', 'offer'];
type HomeSection = 'late' | 'before' | 'next';
/** Section de l'accueil : en retard, avant le départ (échéance dans les 21 jours, délai du transitaire), ensuite */
export const homeSection = (a: SupplierAction, today = TODAY): HomeSection => (a.urgency === 'late' ? 'late' : a.due && a.due <= addDays(today, 21) ? 'before' : 'next');

export function PortalHome() {
  const { state, supplier, user, actions } = usePortal();
  const { t: tr, fmt } = useT();
  const { fdate, fshort, weekLabel } = fmt;
  // Accueil : UNE liste, la plus urgente en haut. Une ligne = une tâche (ou un groupe de tâches du même type), un seul bouton.
  const itemLabel = (a: SupplierAction) => {
    const c = a.containerId ? state.containers.find((x) => x.id === a.containerId) : undefined;
    const p = a.productIds.length === 1 ? state.products.find((x) => x.id === a.productIds[0]) : undefined;
    if (a.kind === 'fields') return `${a.pfIds[0]} · ${tr('home.item.fields', { n: a.n, f: a.fields ?? 0 })}`;
    if (a.kind === 'docs') return `${c?.number ?? c?.id} · ${(a.docs ?? []).map((d) => d.split('.')[0]).join(', ')}`;
    if (c) return `${c.number ?? c.id}${a.pfIds[0] ? ` · ${a.pfIds[0]}` : ''}`;
    if (p) return p.ref;
    if (a.productIds.length > 1) return `${a.pfIds[0] ?? tr('home.item.noOrder')} · ${tr('home.item.products', { n: a.productIds.length })}`;
    return a.pfIds[0] ?? a.id.replace(/^(rfq|of)-/, '');
  };
  type Row = { key: string; kind: ActionKind; items: SupplierAction[]; n: number; due?: string; to: string };
  const rowsOf = (list: SupplierAction[]): Row[] => {
    const out: Row[] = [];
    for (const a of list) {
      const g = GROUPED.includes(a.kind) ? out.find((r) => r.kind === a.kind) : undefined;
      if (g) {
        g.items.push(a);
        if (a.due && (!g.due || a.due < g.due)) g.due = a.due;
      } else out.push({ key: a.id, kind: a.kind, items: [a], n: 0, due: a.due, to: a.to });
    }
    for (const r of out) {
      r.n = r.items.some((i) => i.productIds.length) && r.kind !== 'fields' ? new Set(r.items.flatMap((i) => i.productIds)).size : r.kind === 'fields' ? r.items[0].n : r.items.length;
      r.to = groupTo(r.items);
    }
    return out.sort((x, y) => (x.due ?? '9999').localeCompare(y.due ?? '9999'));
  };
  const SECTIONS: HomeSection[] = ['late', 'before', 'next'];
  const bySection = SECTIONS.map((sec) => ({ sec, rows: rowsOf(actions.filter((a) => homeSection(a) === sec)) })).filter((x) => x.rows.length);
  const lateN = bySection.find((x) => x.sec === 'late')?.rows.length ?? 0;
  const total = bySection.reduce((n, x) => n + x.rows.length, 0);
  const chip = (r: Row, sec: HomeSection) => {
    if (sec === 'late') {
      const days = r.due ? Math.round((Date.parse(TODAY) - Date.parse(r.due)) / 864e5) : 0;
      return days > 0 ? tr('home.chip.daysLate', { n: days }) : tr('home.chip.late');
    }
    return r.due ? fshort(r.due) : tr(`home.chip.${r.kind}` as Key);
  };

  return (
    <>
      <div className="page-head">
        <SupplierLogo supplier={supplier!} size={48} />
        <div>
          <h1>{tr('home.welcome', { name: user.name })}</h1>
          <div className="page-sub">{tr('home.sub', { supplier: supplier!.name, date: fdate(TODAY), week: weekLabel(TODAY) })}</div>
        </div>
      </div>
      <div className="ph-head">
        <h2 className="ph-title">{total ? (lateN ? tr('home.count.late', { n: total, late: lateN }) : tr('home.count', { n: total })) : tr('home.todo.title')}</h2>
        {total > 0 && <span className="muted">{tr('home.sorted')}</span>}
      </div>
      {actions.some((a) => a.kind === 'docs') && <BulkDocs />}
      {total ? (
        bySection.map(({ sec, rows }) => (
          <section key={sec} className={`ph-sec ${sec}`} aria-label={tr(`home.sec.${sec}` as Key)}>
            <h3 className="ph-sec-title">
              {tr(`home.sec.${sec}` as Key)} <span className="muted">· {tr('home.secCount', { n: rows.length })}</span>
            </h3>
            <div className="ph-list">
              {rows.map((r) => (
                <div key={r.key} className={`ph-card ph-row ${sec}`} data-kind={r.kind}>
                  <span className={`ph-chip ${sec}`}>{chip(r, sec)}</span>
                  <div className="ph-body">
                    <div className="ph-line">
                      {r.kind === 'fields' ? (
                        <span className="ph-txt">{tr('home.row.fields', { n: r.n })}</span>
                      ) : (
                        <>
                          <span className="ph-n">{r.n}</span> <span className="ph-txt">{tr(`home.todo.k.${r.kind}` as Key)}</span>
                        </>
                      )}
                    </div>
                    <ul className="ph-items">
                      {r.items.slice(0, 6).map((a) => (
                        <li key={a.id}>
                          <Link to={a.to}>{itemLabel(a)}</Link>
                        </li>
                      ))}
                      {r.items.length > 6 && <li className="muted">+ {r.items.length - 6}</li>}
                    </ul>
                  </div>
                  <Link to={r.to} className={`btn ph-go${sec === 'late' ? ' primary' : ''}`}>
                    {tr(`home.btn.${r.kind}` as Key)}
                  </Link>
                </div>
              ))}
            </div>
          </section>
        ))
      ) : (
        <div className="card pad ph-done">{tr('home.allDone')}</div>
      )}
      {/* Conditions & usine : seulement tant que l'incoterm ou le port ne sont pas renseignés (le logo est dans « Mon profil ») */}
      {(!supplier!.incoterm || !supplier!.port) && <SupplierProfileCard key={`sp-${supplier!.id}`} supplier={supplier!} />}
    </>
  );
}

/** Mon profil : logo, conditions & usine (ouvert depuis le menu du compte) */
export function PortalProfile() {
  const { supplier } = usePortal();
  const { t } = useT();
  return (
    <>
      <div className="page-head">
        <SupplierLogo supplier={supplier!} size={48} />
        <h1>{t('profile.title')}</h1>
      </div>
      <div className="card pad mb">
        <SupplierLogoEdit supplier={supplier!} size={supplier!.logo ? 64 : undefined} />
      </div>
      <SupplierProfileCard key={`sp-${supplier!.id}`} supplier={supplier!} />
    </>
  );
}

/** Gros badge d'état : qui doit agir (JONAS doit signer, à vous de déposer…) et où en sont les produits */
function StageBadge({ pf }: { pf: Proforma }) {
  const { state } = usePortal();
  const { t } = useT();
  const pending = pendingVersion(pf);
  const tot = proformaTotals(state, pf);
  let cls = 'green';
  let text = t('pfl.stage.ok');
  if (pf.status === 'a_signer') {
    cls = pending ? 'violet' : 'orange';
    text = pending ? t('pfl.stage.sign') : pf.newProformaAsked ? t('pfl.stage.newAsked') : t('pfl.stage.upload');
  } else if (pending) {
    cls = 'violet';
    text = t('pfl.stage.revision', { n: pending.version });
  } else {
    // Statut tiré des conteneurs : en retard, « 3/5 conteneurs partis », en mer (jamais avant le départ), arrivé
    const st = pfStage(state, pf);
    if (st.stage === 'late') {
      cls = 'red';
      text = t('orders.st.late');
    } else if (st.stage === 'partial') {
      cls = 'blue';
      text = t('orders.st.partial', { n: st.shipped, total: st.total });
    } else if (st.stage === 'atSea' || st.stage === 'arrived') {
      cls = 'grey';
      text = t(`orders.st.${st.stage}`);
    } else if (st.stage === 'booked') {
      cls = 'green';
      text = t('orders.st.booked');
    } else if (pf.status === 'en_dev') {
      cls = 'blue';
      text = t('pfl.stage.dev', { ok: tot.packsOk, total: tot.packsTotal });
    }
  }
  return <span className={`pfl-stage ${cls}`}>{text}</span>;
}

// ---------------------------------------------------------------------------
export function PortalProformas() {
  const { state, proformas, supplier } = usePortal();
  const auth = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const openId = params.get('pf');
  const { t: tr, fmt } = useT();
  const { dec, fdate, fshort, num, weekLabel } = fmt;
  const [view, setView] = useState<'liste' | 'galerie'>(() => {
    try {
      return localStorage.getItem('jonas-portal-lines-view') === 'galerie' ? 'galerie' : 'liste';
    } catch {
      return 'liste';
    }
  });
  const pickView = (v: 'liste' | 'galerie') => {
    setView(v);
    try {
      localStorage.setItem('jonas-portal-lines-view', v);
    } catch {
      /* préférence non mémorisée */
    }
  };
  const sort = 'week' as 'week' | 'recent';
  // Une seule liste des commandes (« Mes commandes ») : ici, seulement la commande ouverte
  const shown = proformas.filter((p) => p.id === openId);
  const groups: { key: string; title?: string; items: Proforma[] }[] = [];
  if (sort === 'recent') groups.push({ key: 'all', items: [...shown].sort((x, y) => cmpDate(y.date, x.date)) });
  else
    for (const pf of [...shown].sort((x, y) => cmpDate(x.etd, y.etd))) {
      const ws = weekStart(pf.etd);
      let g = groups.find((x) => x.key === ws);
      if (!g) {
        g = { key: ws, title: tr('pfl.week', { week: weekLabel(pf.etd), from: fshort(ws), to: fshort(addDays(ws, 6)) }), items: [] };
        groups.push(g);
      }
      g.items.push(pf);
    }
  if (!openId) return <Navigate to="/portail/commandes" replace />;
  return (
    <>
      <Link to="/portail/commandes" className="small muted row" style={{ gap: 4, marginBottom: 8 }}>
        ‹ {tr('nav.orders')}
      </Link>
      {(() => {
        // N° du fournisseur en premier et en gros, puis le nôtre
        const pf = shown[0];
        const n = pf ? pfTitleNumbers(pf) : { supplier: '', ours: openId };
        return (
          <h1 className="pf-title pf-nos">
            <span className="pf-no-sup" title={tr('orders.col.pi')}>
              {n.supplier || n.ours}
            </span>
            {n.supplier && (
              <span className="pf-no-ours" title={tr('orders.col.jonas')}>
                {' '}
                // {n.ours}
              </span>
            )}
          </h1>
        );
      })()}
      {!shown.length && <div className="card empty">{tr('pfl.none')}</div>}
      {groups.map((g) => (
        <div key={g.key} className="pfl-group">
          {g.title && (
            <h3 className="pfl-week">
              {g.title} <span className="pill grey">{tr('pfl.count', { n: g.items.length })}</span>
            </h3>
          )}
          {g.items.map((pf) => {
            const t = proformaTotals(state, pf);
            const nos = pfTitleNumbers(pf);
            const open = openId === pf.id;
            return (
              <div key={pf.id} className="card week">
                <div
                  className={`week-head ${open ? 'open' : ''}`}
                  onClick={() => {
                    if (open) return navigate('/portail/commandes');
                    const next = new URLSearchParams(params);
                    next.set('pf', pf.id);
                    setParams(next);
                  }}
                >
                  <div className="cal-icon">
                    <FileText size={22} />
                  </div>
                  <div style={{ minWidth: 170 }}>
                    <div style={{ fontSize: 18, fontWeight: 800 }}>{nos.supplier || nos.ours}</div>
                    <div className="muted small">
                      {nos.supplier && <>JONAS {nos.ours} · </>}
                      {pf.id !== nos.ours && <>{pf.id} · </>}
                      {fdate(pf.date)}
                    </div>
                  </div>
                  <StageBadge pf={pf} />
                  {pf.status !== 'a_signer' && hasDeposit(pf) && (
                    <Pill color={pf.depositPaid ? 'green' : 'orange'}>{tr('pay.chip', { pct: pf.depositPct, state: pf.depositPaid ? tr('finance.paid') : tr('finance.upcoming') })}</Pill>
                  )}
                  {shipmentsOf(state, pf).length > 1 && <Pill color="violet">{tr('sp.part', { n: pf.split?.part ?? 1, total: shipmentsOf(state, pf).length })}</Pill>}
                  {pf.splitRequest && <Pill color="orange">{tr('sp.split')}</Pill>}
                  <div className="grow" />
                  <div className="metric pfl-loading">
                    <div className="l">{signedVersion(pf) ? tr('pfl.loading') : tr('pfl.loadingWish')}</div>
                    <div className="v">
                      {weekLabel(pf.etd)} · {fshort(pf.etd)}
                    </div>
                  </div>
                  <div className="metric">
                    <div className="l">{tr('col.eta')}</div>
                    <div className="v" style={{ fontSize: 16 }}>
                      {weekLabel(pf.eta)} · {fshort(pf.eta)}
                    </div>
                  </div>
                  <div className="metric">
                    <div className="l">{tr('col.cbm')}</div>
                    <div className="v" style={{ fontSize: 16 }}>
                      {dec(t.cbm)}
                    </div>
                  </div>
                  <div className="metric">
                    <div className="l">{tr('col.amount')}</div>
                    <div className="v" style={{ fontSize: 16 }}>
                      {amount(t.amountCur, t.currency)}
                    </div>
                  </div>
                </div>
                {open && (
                  <div style={{ padding: 16 }}>
                    <LateBox pf={pf} />
                    <AmendmentBanner pf={pf} />
                    <PortalCartonForm pf={pf} />
                    {/* Proforma : cadre de dépôt seulement quand JONAS l'attend ; PI déjà déposée → ses versions (et « Demander une modification ») ; reprise sans PI → rien. Paiements : « Factures & paiements » */}
                    {(pf.status === 'a_signer' || !!pf.newProformaAsked || !!pf.versions?.length) && (
                      <div className="mb">
                        <ProformaVersions pf={pf} />
                      </div>
                    )}
                    <div className="mb">
                      <ShipmentsPanel pf={pf} />
                    </div>
                    <div className="row mb">
                      <div className="grow" />
                      <Seg
                        value={view}
                        onChange={pickView}
                        options={[
                          { id: 'liste', label: tr('pp.view.list'), icon: <List size={15} /> },
                          { id: 'galerie', label: tr('pp.view.gallery'), icon: <LayoutGrid size={15} /> },
                        ]}
                      />
                    </div>
                    {view === 'galerie' ? (
                      <div className="gallery pp-gallery pf-lines-gallery">
                        {pf.lines.map((l) => {
                          const p = state.products.find((x) => x.id === l.productId);
                          if (!p) return null;
                          const size = productSize(p);
                          return (
                            <Link key={p.id} to={`/portail/produits/${p.id}`} className="pcard" aria-label={`${p.ref} · ${p.name}`}>
                              <div className="photo" style={{ background: p.tint }}>
                                <ProductPic product={p} />
                              </div>
                              <div className="row">
                                <span className="ref-tag">{p.ref}</span>
                                <div className="grow" />
                                <PackPill product={p} />
                              </div>
                              <div className="small pcard-name">{p.name}</div>
                              {size && (
                                <div className="xs">
                                  {tr('pp.size')} : <b>{size.text}</b>
                                </div>
                              )}
                              <div className="mini-grid">
                                <div>
                                  <div className="l">{tr('col.price')}</div>
                                  <div className="v">{money(l.price, t.currency)}</div>
                                </div>
                                <div>
                                  <div className="l">{tr('col.qty')}</div>
                                  <div className="v">{num(l.qty)}</div>
                                </div>
                                <div>
                                  <div className="l">{tr('col.cbm')}</div>
                                  <div className="v">{dec(lineCbm(p, l.qty), 2)}</div>
                                </div>
                                <div>
                                  <div className="l">{tr('col.amount')}</div>
                                  <div className="v">{amount(l.qty * l.price, t.currency)}</div>
                                </div>
                                <div>
                                  <div className="l">{tr('col.loaded')}</div>
                                  <div className="v">{num(allocatedQty(state, pf.id, p.id))}</div>
                                </div>
                                <div>
                                  <div className="l">{tr('col.artworkDeadline')}</div>
                                  <div className="v">{fshort(p.pack.artworkDeadline)}</div>
                                </div>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="tbl-wrap">
                        <table className="tbl">
                          <thead>
                            <tr>
                              <th>{tr('col.product')}</th>
                              <th className="num">{tr('col.price')}</th>
                              <th className="num">{tr('col.qty')}</th>
                              <th className="num">{tr('col.cbm')}</th>
                              <th className="num">{tr('col.amount')}</th>
                              <th className="num">{tr('col.loaded')}</th>
                              <th>{tr('col.artworkDeadline')}</th>
                              <th>{tr('col.packState')}</th>
                              <th>{tr('chg.col')}</th>
                              <th>{tr('pp.toFill')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pf.lines.map((l) => {
                              const p = state.products.find((x) => x.id === l.productId);
                              // Produit rattaché à un autre fournisseur : la ligne reste visible, sans fiche
                              if (!p)
                                return (
                                  <tr key={l.productId}>
                                    <td>
                                      <span className="ref-tag">{l.productId}</span>
                                    </td>
                                    <td className="num">{money(l.price, t.currency)}</td>
                                    <td className="num">{num(l.qty)}</td>
                                    <td className="num">{dec(l.cbm ?? 0, 2)}</td>
                                    <td className="num">{amount(l.qty * l.price, t.currency)}</td>
                                    <td className="num">{num(allocatedQty(state, pf.id, l.productId))}</td>
                                    <td />
                                    <td />
                                    <td />
                                    <td />
                                  </tr>
                                );
                              const editable = auth.allowed({ type: 'setProformaLine', id: pf.id, productId: p.id, qty: l.qty });
                              const missing = matrixView(p, supplier).missingBy.f;
                              return (
                                <tr
                                  key={p.id}
                                  className="clickable"
                                  onClick={(e) => {
                                    if (!(e.target as HTMLElement).closest('input, button, a, label')) navigate(`/portail/produits/${p.id}`);
                                  }}
                                >
                                  <td>
                                    <div className="row">
                                      <ProductThumb product={p} size={34} />
                                      <div>
                                        <span className="ref-tag">{p.ref}</span>
                                        <div className="small">{p.name}</div>
                                        {productSize(p) && (
                                          <div className="xs muted">
                                            {tr('pp.size')} : {productSize(p)!.text}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="num">
                                    <PriceCell pf={pf} p={p} price={l.price} editable={editable} confirm />
                                  </td>
                                  <td className="num">
                                    <QtyCell pf={pf} p={p} qty={l.qty} editable={editable} confirm />
                                  </td>
                                  <td className="num">{dec(lineCbm(p, l.qty), 2)}</td>
                                  <td className="num">{amount(l.qty * l.price, t.currency)}</td>
                                  <td className="num">{num(allocatedQty(state, pf.id, p.id))}</td>
                                  <td>{fdate(p.pack.artworkDeadline)}</td>
                                  <td>
                                    <PackPill product={p} />
                                  </td>
                                  <td>
                                    <RequestChange pf={pf} p={p} />
                                  </td>
                                  <td>
                                    <Link to={`/portail/produits/${p.id}`} className={`pill ${missing ? 'orange' : 'green'}`}>
                                      {missing ? tr('pp.missing', { n: missing }) : tr('pp.complete')} ›
                                    </Link>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {!!pf.cancelledLines?.length && (
                      <div className="mt pfl-portal">
                        <div className="small bold" style={{ color: '#b42318' }}>
                          {tr('pp.cancelledLines', { n: pf.cancelledLines.length })}
                        </div>
                        {pf.cancelledLines.map((l) => {
                          const p = state.products.find((x) => x.id === l.productId);
                          return (
                            <div key={l.productId} className="row small" style={{ gap: 8 }}>
                              {p && <ProductThumb product={p} size={28} />}
                              <s className="muted">
                                {p ? `${p.ref} · ${p.name}` : l.productId} · {num(l.qty)} · {money(l.price, t.currency)}
                              </s>
                              <span className="pill red">{tr('pp.cancelledTag')}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="row wrap mt">
                      {pf.documents.map((d) => (
                        <button
                          key={d}
                          className="btn sm"
                          onClick={async () => {
                            const r = await proformaDocPdf(pf, d, { supplier: byId(state.suppliers, pf.supplierId), products: state.products, company: state.settings.company });
                            if (r) await saveBlob(r.blob, r.name);
                            else toast(tr('proformas.download', { file: d }));
                          }}
                        >
                          <Download size={13} /> {d}
                        </button>
                      ))}
                      <div className="grow" />
                      {!['en_transit', 'arrive'].includes(pf.status) && (
                        <Link to={`/portail/chargement?pf=${pf.id}`} className="btn primary sm">
                          <Truck size={13} /> {tr('proformas.loadingPlan')}
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
export function PortalPacks() {
  const { state, products, packsToValidate, dieCutsRequested } = usePortal();
  const [params, setParams] = useSearchParams();
  const view = (params.get('vue') as 'valider' | 'diecut' | 'tous' | null) ?? 'valider';
  const list = (view === 'valider' ? packsToValidate : view === 'diecut' ? dieCutsRequested : products).slice().sort((a, b) => a.pack.artworkDeadline.localeCompare(b.pack.artworkDeadline));
  const [limit, setLimit] = useState(30);
  const { t, td, fmt } = useT();
  const { fdate } = fmt;
  return (
    <>
      <div className="page-head">
        <h1>{t('packs.title')}</h1>
        <span className="page-sub">{t('packs.sub')}</span>
      </div>
      <div className="mb">
        <Seg
          value={view}
          onChange={(v) => setParams({ vue: v })}
          options={[
            { id: 'valider', label: t('packs.tab.validate', { n: packsToValidate.length }) },
            { id: 'diecut', label: t('packs.tab.diecut', { n: dieCutsRequested.length }) },
            { id: 'tous', label: t('packs.tab.all', { n: products.length }) },
          ]}
        />
      </div>
      {list.length === 0 && <div className="card empty">{t('packs.empty')}</div>}
      <div className="gallery" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(400px, 100%), 1fr))' }}>
        {list.slice(0, limit).map((p) => {
          return (
            <div key={p.id} className="card pad col sr-card" style={{ gap: 10 }}>
              <Link to={`/portail/produits/${p.id}`} className="thumb sr-hero" style={{ background: p.tint }} aria-label={`${p.ref} · ${p.name}`}>
                <ProductPic product={p} />
              </Link>
              <div className="row">
                <div className="grow">
                  <Link to={`/portail/produits/${p.id}`} className="ref-tag">
                    {p.ref}
                  </Link>
                  <div className="bold">{p.name}</div>
                  <div className="xs muted">{t('packs.deadline', { type: td(p.pack.type), date: fdate(p.pack.artworkDeadline) })}</div>
                </div>
                <BrandLogo brand={brandOf(state.brands, p.brandId)} size={10} />
              </div>
              <SupplierPackRounds product={p} compact />
              <div className="sr-valid">
                <ValidationCircuit product={p} />
                <LastPackRejection product={p} />
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <PackDecision product={p} />
                </div>
              </div>
              <SupplierDisplay product={p} compact />
            </div>
          );
        })}
      </div>
      {list.length > limit && (
        <button className="btn mt" style={{ margin: '16px auto 0', display: 'flex' }} onClick={() => setLimit(limit + 30)}>
          {t('packs.more', { n: list.length - limit })}
        </button>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
/**
 * Plan de chargement et booking sur UNE page (lot 6) : choisir la commande, vérifier le plan, puis confirmer la date.
 * L'éditeur détaillé des conteneurs (glisser-déposer) s'ouvre avec « Modifier les conteneurs ».
 */
export function PortalLoading() {
  const { state, proformas, actions } = usePortal();
  const { t, fmt } = useT();
  const { fshort, num } = fmt;
  const open = proformas.filter((p) => !p.cancelled && !['en_transit', 'arrive'].includes(p.status) && p.status !== 'a_signer');
  const [params, setParams] = useSearchParams();
  const ctnParam = params.get('c');
  // Commandes avec une action de chargement / booking en premier
  const LOAD: ActionKind[] = ['booking', 'bookingProposal', 'loadingDate', 'plan'];
  const todo = [...new Set(actions.filter((a) => LOAD.includes(a.kind)).flatMap((a) => a.pfIds))].filter((id) => open.some((p) => p.id === id));
  const ctnPf = ctnParam ? state.containers.find((c) => c.id === ctnParam)?.allocations[0]?.proformaId : undefined;
  // Puis les bookings en cours (chez le transitaire, en validation)
  const inProgress = open.filter((p) => ['transitaire', 'validation'].includes(bookingStage(p) ?? '')).map((p) => p.id);
  const [initialPf] = useState(ctnPf ?? todo[0] ?? inProgress[0] ?? open[0]?.id);
  const pfId = params.get('pf') ?? initialPf;
  const pf = open.find((p) => p.id === pfId);
  const stage = pf ? bookingStage(pf) : undefined;
  const [editFor, setEditFor] = useState<string | null>(null);
  // L'éditeur est ouvert d'office sauf quand une demande de booking attend le fournisseur (on vérifie d'abord le plan)
  const editing = !!pf && (editFor === pf.id || !!ctnParam || !['fournisseur', 'validation'].includes(stage ?? ''));
  const done = proformas.filter((p) => p.booking?.answeredAt).sort((x, y) => y.booking!.answeredAt!.localeCompare(x.booking!.answeredAt!));
  const choose = (id: string) => {
    setParams({ pf: id });
    setEditFor(null);
  };
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('ld.title')}</h1>
          <span className="page-sub">{t('ld.sub')}</span>
        </div>
      </div>
      <div className="ld-pick mb">
        <label className="small muted" htmlFor="ld-pf">
          {t('loading.proforma')}
        </label>
        <select id="ld-pf" className="input" value={pfId ?? ''} onChange={(e) => choose(e.target.value)}>
          {open.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id}
              {p.piNumber ? ` · ${p.piNumber}` : ''} · {p.title}
              {todo.includes(p.id) ? ` · ${t('ld.yourTurn')}` : ''}
            </option>
          ))}
        </select>
        {todo
          .filter((id) => id !== pfId)
          .map((id) => (
            <button key={id} type="button" className="pill orange ld-chip" onClick={() => choose(id)}>
              {id} · {t('ld.yourTurn')}
            </button>
          ))}
      </div>
      {!pf ? (
        <div className="card empty">{t('loading.none')}</div>
      ) : (
        <>
          <div className="ld-head card pad mb">
            <div>
              <h2>
                {pf.id}
                {pf.booking ? ` · ${pf.booking.containers} × 40HC` : ''}
              </h2>
              <div className="muted">
                {pf.title} · {num(pf.lines.reduce((n, l) => n + l.qty, 0))} pcs
              </div>
            </div>
            <ol className="ld-steps" aria-label={t('ld.steps')}>
              {[
                { k: 'asked', done: !!pf.booking, date: pf.booking?.requestedAt.slice(0, 10) },
                { k: 'confirm', done: !!pf.booking?.ackAt, now: stage === 'fournisseur', date: pf.booking?.ackAt?.slice(0, 10) },
                // « À vous » seulement si la proposition attend encore l'accord du fournisseur ; sinon : qui doit agir
                { k: 'offer', done: !!pf.booking?.answeredAt, now: stage === 'validation' && !pf.booking?.proposal?.supplierOk, who: pf.booking?.forwarder },
                { k: 'loading', done: false, date: pf.booking?.loadingDate ?? pf.booking?.readyDate ?? pf.booking?.dateWanted },
                { k: 'departure', done: false, date: pf.booking?.etd ?? pf.etd },
              ].map((x) => (
                <li key={x.k} className={x.done ? 'done' : x.now ? 'now' : ''}>
                  <b>{t(`ld.step.${x.k}` as Key)}</b>
                  <span>{x.now ? t('ld.yourTurnShort') : x.who ? x.who : x.date ? fshort(x.date) : '—'}</span>
                </li>
              ))}
            </ol>
          </div>
          {stage === 'fournisseur' && <BookingAck pf={pf} onEdit={() => setEditFor(pf.id)} />}
          {stage === 'validation' && (
            <div className="card pad mb pb-answer pb-val">
              <div className="pb-answer-head">
                <span className="pb-alert green">
                  <Ship size={22} />
                </span>
                <div className="grow">
                  <h2>
                    {pf.id} · {t('pb.toValidate')}
                  </h2>
                  <small>
                    {t('be.ready', { date: fmt.fdate(pf.booking!.readyDate) })} · {pf.booking!.containers} × 40HC
                  </small>
                </div>
              </div>
              <BookingReview pf={pf} />
            </div>
          )}
          {stage === 'transitaire' && <AtForwarder pf={pf} />}
          {editing ? (
            <section aria-label={t('ld.editor')}>
              <LogisticsTab pf={pf} portal />
            </section>
          ) : (
            <button type="button" className="btn mb" onClick={() => setEditFor(pf.id)}>
              {t('ld.edit')}
            </button>
          )}
        </>
      )}
      {done.length > 0 && (
        <details className="card pad mt">
          <summary className="card-title">
            <Check size={18} className="green" /> {t('pb.history')} ({done.length})
          </summary>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{t('pb.proforma')}</th>
                  <th className="num">40HC</th>
                  <th>{t('pb.fwdCol')}</th>
                  <th>{t('pb.loading')}</th>
                  <th>{t('pb.etd')}</th>
                  <th>{t('pb.bookingNo')}</th>
                </tr>
              </thead>
              <tbody>
                {done.map((p) => (
                  <tr key={p.id}>
                    <td className="bold">{p.id}</td>
                    <td className="num">{p.booking!.containers}</td>
                    <td>{p.booking!.forwarder ?? '—'}</td>
                    <td>{fshort(p.booking!.loadingDate)}</td>
                    <td>{fshort(p.booking!.etd)}</td>
                    <td>{p.booking!.bookingNo ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}

type CtnGroup = 'late' | 'soon' | 'sea' | 'planned' | 'arrived';
export function PortalContainers() {
  const { containers, REQUIRED_DOCS } = usePortal();
  const { t, fmt } = useT();
  const { fshort } = fmt;
  // Ouvert depuis « Mes commandes » ou l'accueil : seulement les conteneurs de cette commande / ce conteneur
  const [params, setParams] = useSearchParams();
  const pfId = params.get('pf');
  const ctnId = params.get('c');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [allArrived, setAllArrived] = useState(false);
  // Tri ou filtre posé sur une colonne : il porte sur tous les conteneurs arrivés, on les affiche donc tous
  useEffect(() => {
    const all = () => setAllArrived(true);
    document.addEventListener(TT_ACTIVE, all);
    return () => document.removeEventListener(TT_ACTIVE, all);
  }, []);
  const addRef = useRef<AddFiles | null>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const target = useRef<{ id: string; docs: string[] } | null>(null);
  const k = q.trim().toUpperCase();
  const shown = containers.filter(
    (c) =>
      (!pfId || c.allocations.some((a) => a.proformaId === pfId)) &&
      (!ctnId || c.id === ctnId) &&
      (!k || [c.id, c.number, c.bookingNo, ...containerProformas(c)].some((x) => x?.toUpperCase().includes(k))),
  );
  // Retards d'abord, puis les départs proches (Invoice et Packing List avant le départ, BL après), puis en mer, à booker, arrivés
  const groupOf = (c: (typeof containers)[number]): CtnGroup => {
    const d = docsDue(c);
    if (d) return d.due < TODAY ? 'late' : 'soon';
    if (c.status === 'arrive') return 'arrived';
    if (ctnShipped(c)) return 'sea';
    return 'planned';
  };
  const GROUPS: CtnGroup[] = ['late', 'soon', 'sea', 'planned', 'arrived'];
  const lateN = shown.filter((c) => groupOf(c) === 'late').length;
  const soonN = shown.filter((c) => groupOf(c) === 'soon').length;
  const has = (c: (typeof containers)[number], d: string) => !!c.docFiles?.[d] || c.documents.includes(d);
  const upload = (c: (typeof containers)[number], docs: string[]) => {
    target.current = { id: c.id, docs };
    pickRef.current?.click();
  };
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{lateN ? t('ctn.h.late', { n: lateN }) : soonN ? t('ctn.h.soon', { n: soonN }) : t('containers.title')}</h1>
          <span className="page-sub">{t('ctn.sub')}</span>
        </div>
      </div>
      <div className="row wrap mb ctn-tools">
        <input className="input" type="search" placeholder={t('ctn.search')} aria-label={t('ctn.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        {(pfId || ctnId) && (
          <>
            <Pill color="green">{pfId ?? shown[0]?.number ?? ctnId}</Pill>
            <button type="button" className="btn sm" onClick={() => setParams({})}>
              {t('containers.all')}
            </button>
          </>
        )}
      </div>
      <input
        ref={pickRef}
        type="file"
        multiple
        hidden
        aria-label={t('ctn.pick')}
        onChange={(e) => {
          const fs = [...(e.target.files ?? [])];
          if (fs.length && target.current) {
            addRef.current?.(fs, target.current.id, target.current.docs);
            document.querySelector('.bulk-docs')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
          }
          e.target.value = '';
        }}
      />
      <BulkDocs addRef={addRef} />
      {GROUPS.map((g) => {
        let list = shown.filter((c) => groupOf(c) === g).sort((a, b) => (docsDue(a)?.due ?? ctnEtd(a)).localeCompare(docsDue(b)?.due ?? ctnEtd(b)));
        if (g === 'arrived') list = list.reverse();
        if (!list.length) return null;
        const more = g === 'arrived' && !allArrived && list.length > 10 ? list.length - 10 : 0;
        if (more) list = list.slice(0, 10);
        return (
          <section key={g} className={`card tbl-wrap mb ctn-group ${g}`} aria-label={t(`ctn.g.${g}` as Key)}>
            <div className="card-title pad">
              {t(`ctn.g.${g}` as Key)} <span className="muted">· {list.length + more}</span>
            </div>
            <table className="tbl ctn-tbl">
              <thead>
                <tr>
                  <th>{t('col.container')}</th>
                  <th>{t('ctn.col.order')}</th>
                  <th>{t('ctn.col.departure')}</th>
                  <th>{t('col.status')}</th>
                  <th>{t('col.documents')}</th>
                  <th className="right">{t('ctn.col.action')}</th>
                </tr>
              </thead>
              <tbody>
                {list.flatMap((c) => {
                  const due = docsDue(c);
                  const etd = ctnEtd(c);
                  const days = due && due.due < TODAY ? Math.round((Date.parse(TODAY) - Date.parse(due.due)) / 864e5) : 0;
                  const pfs = containerProformas(c);
                  const files = REQUIRED_DOCS.filter((d) => c.docFiles?.[d]);
                  const row = (
                    <tr key={c.id} data-ctn={c.id} className={g === 'late' ? 'late' : ''}>
                      <th scope="row" className="bold">
                        {c.number ?? c.id}
                        {c.number && c.bookingNo && <div className="xs muted">{c.bookingNo}</div>}
                      </th>
                      <td className="small">{pfs.length ? pfs.join(', ') : <span className="muted">{t('ctn.noOrder')}</span>}</td>
                      <td className="small nowrap">{fshort(etd)}</td>
                      <td>
                        {days > 0 ? (
                          <Pill color="red">{t('home.chip.daysLate', { n: days })}</Pill>
                        ) : (
                          /* Jamais « en transit » avant le départ */
                          <ContainerStatusPill status={c.status === 'en_transit' && !ctnShipped(c) ? 'booke' : c.status} />
                        )}
                      </td>
                      <td>
                        <div className="ctn-docs">
                          {REQUIRED_DOCS.map((d) => {
                            const name = t(`ctn.doc.${d.split('.')[0].replace(' ', '')}` as Key);
                            if (has(c, d))
                              return (
                                <Pill key={d} color="green" icon={<Check size={11} />}>
                                  {name}
                                </Pill>
                              );
                            if (due?.docs.includes(d))
                              return (
                                <Pill key={d} color={g === 'late' ? 'red' : 'orange'}>
                                  {t('ctn.missing', { doc: name })}
                                </Pill>
                              );
                            if (d === 'BL.pdf' && ['booke', 'en_transit'].includes(c.status) && etd > TODAY)
                              return (
                                <span key={d} className="xs muted">
                                  {t('containers.blAfter')}
                                </span>
                              );
                            return null;
                          })}
                          {!['booke', 'en_transit', 'arrive'].includes(c.status) && <span className="xs muted">{t('containers.afterBooking')}</span>}
                        </div>
                      </td>
                      <td className="right">
                        {due ? (
                          <button type="button" className={`btn${g === 'late' ? ' primary' : ''}`} onClick={() => upload(c, due.docs)}>
                            <Upload size={15} /> {t('ctn.upload', { n: due.docs.length })}
                          </button>
                        ) : files.length ? (
                          <button type="button" className="btn" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
                            {t('ctn.viewFiles')}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                  if (open !== c.id || !files.length) return [row];
                  return [
                    row,
                    <tr key={`${c.id}-files`} className="ctn-files">
                      <td colSpan={6}>
                        <div className="row wrap" style={{ gap: 12 }}>
                          {files.map((d) => (
                            <span key={d} className="row" style={{ gap: 4 }}>
                              <ContainerDocLink c={c} doc={d} /> {c.docFiles![d].name}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>,
                  ];
                })}
              </tbody>
            </table>
            {more > 0 && (
              <div className="pad">
                <button type="button" className="btn sm" onClick={() => setAllArrived(true)}>
                  {t('ctn.showAll', { n: more })}
                </button>
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------------
export function PortalFinance() {
  const { state, supplier, proformas, dispatch } = usePortal();
  const { t, fmt } = useT();
  const { fdate } = fmt;
  // Acomptes : comme avant ; soldes : une échéance par conteneur (date réelle du BL + délai), « en retard » si échue et non payée
  // PI non signées : dans aucun total
  const signed = (id: string) => !!state.proformas.find((x) => x.id === id && signedVersion(x));
  const deposits = payments(state)
    .filter((p) => p.supplierId === supplier!.id && p.kind === 'Acompte' && (signed(p.proformaId) || state.proformas.find((x) => x.id === p.proformaId)?.status !== 'a_signer'))
    .map((p) => {
      const pf = state.proformas.find((x) => x.id === p.proformaId)!;
      return {
        key: `${p.proformaId}-dep`,
        pf,
        kind: 'deposit' as const,
        label: t('pay.depositShort'),
        ctn: '',
        amountCur: p.amountCur,
        currency: p.currency,
        due: p.due,
        real: true,
        paid: p.paid,
        overdue: !p.paid && p.due < TODAY,
      };
    });
  const balances = proformas
    .filter((pf) => !pf.cancelled && pf.status !== 'a_signer' && !pf.order?.draft)
    .flatMap((pf) =>
      balanceSchedule(state, pf).map((b, i) => ({
        key: `${pf.id}-bal-${i}`,
        pf,
        kind: 'balance' as const,
        label: t('pay.balanceShort'),
        ctn: b.number ?? (b.containerId ? b.containerId : t('pay.notLoaded')),
        amountCur: b.amountCur,
        currency: b.currency,
        due: b.due,
        real: b.real,
        paid: b.paid,
        overdue: b.overdue,
      })),
    );
  const rows = [...deposits, ...balances].sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(a.paid) - Number(b.paid) || cmpDate(a.due, b.due));
  const sum = (list: typeof rows) => sumByCurrency(list.map((r) => ({ cur: r.currency, v: r.amountCur })));
  return (
    <>
      <div className="page-head">
        <h1>{t('finance.title')}</h1>
      </div>
      <div className="kpis mb">
        <Kpi icon={<Check size={18} />} value={sum(rows.filter((r) => r.paid))} label={t('finance.received')} />
        <Kpi icon={<Euro size={18} />} value={sum(rows.filter((r) => !r.paid && !r.overdue))} label={t('finance.open')} color="orange" />
        <Kpi icon={<Calendar size={18} />} value={sum(rows.filter((r) => !r.paid && !r.overdue && !!r.due && r.due <= addDays(TODAY, 7)))} label={t('finance.week')} color="orange" />
        <Kpi icon={<AlertTriangle size={18} />} value={sum(rows.filter((r) => r.overdue))} label={t('finance.overdue')} color="red" />
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>{t('pb.proforma')}</th>
              <th>{t('col.type')}</th>
              <th>{t('col.container')}</th>
              <th className="num">{t('col.amount')}</th>
              <th>{t('col.due')}</th>
              <th>{t('col.status')}</th>
              <th>{t('pay.proof')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const proof = r.kind === 'deposit' ? r.pf.depositProof : r.pf.balanceProof;
              return (
                <tr key={r.key} className={r.overdue ? 'pay-overdue' : ''}>
                  <td className="bold">{r.pf.id}</td>
                  <td>{r.label}</td>
                  <td className="small">{r.ctn || '—'}</td>
                  <td className="num">{amount(r.amountCur, r.currency)}</td>
                  <td>
                    {r.due ? fdate(r.due) : t('pay.afterShipment')}
                    {r.kind === 'balance' && r.due && <div className="xs muted">{r.real ? t('pay.fromBl') : t('pay.fromPlanned')}</div>}
                  </td>
                  <td>
                    {r.paid ? (
                      <Pill color="green">{t('finance.paid')}</Pill>
                    ) : r.overdue ? (
                      <Pill color="red">{t('finance.overdueOne')}</Pill>
                    ) : r.due && r.due <= addDays(TODAY, 7) ? (
                      <Pill color="orange">{t('finance.weekOne')}</Pill>
                    ) : (
                      <Pill color="grey">{t('finance.upcoming')}</Pill>
                    )}
                  </td>
                  <td>
                    {proof ? (
                      <button
                        type="button"
                        className="btn sm"
                        onClick={async () => {
                          if (!(await downloadPaymentProof(r.pf, r.kind))) toast(t('pay.notFound'));
                        }}
                      >
                        <Download size={13} /> {proof.name}
                      </button>
                    ) : r.paid ? (
                      r.pf.proofRequests?.some((x) => x.kind === r.kind) ? (
                        <span className="xs muted">{t('pay.proofAsked')}</span>
                      ) : (
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => {
                            dispatch({ type: 'requestPaymentProof', id: r.pf.id, kind: r.kind });
                            toast(t('pay.proofAskedToast'));
                          }}
                        >
                          {t('pay.askProof')}
                        </button>
                      )
                    ) : (
                      <span className="xs muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
/** Ancienne page Bookings : même page que le plan de chargement (lot 6) */
export function PortalBooking() {
  return <PortalLoading />;
}

/** Boîtes demandées au transitaire : attente de son booking, ou saisie par le fournisseur pour lui */
function AtForwarder({ pf }: { pf: Proforma }) {
  const { t, fmt } = useT();
  const [open, setOpen] = useState(false);
  const b = pf.booking!;
  const fwd = b.forwarder ?? '';
  return (
    <div className="card pad mb pb-answer pb-fwd">
      <div className="pb-answer-head">
        <span className="pb-alert violet">
          <Ship size={22} />
        </span>
        <div className="grow">
          <h2>{t('pb.waitFwd', { pf: pf.id, fwd, date: fmt.fdate(b.ackAt!.slice(0, 10)) })}</h2>
          <small>{t('pb.waitFwdSub', { ready: fmt.fdate(b.readyDate), n: b.containers, fwd })}</small>
          {shortNoticePending(pf) && <p className="pb-short">{t('fw.shortWait')}</p>}
          <LastRejection pf={pf} />
        </div>
        {!open && (
          <button type="button" className="btn" onClick={() => setOpen(true)}>
            <Pencil size={15} /> {t('pb.enterFor', { fwd })}
          </button>
        )}
      </div>
      {open && <BookingEntry pf={pf} onCancel={() => setOpen(false)} onDone={() => setOpen(false)} />}
    </div>
  );
}

function BookingAck({ pf, onEdit }: { pf: Proforma; onEdit?: () => void }) {
  const { state, dispatch } = usePortal();
  const { t, fmt } = useT();
  const { fdate, num, dec } = fmt;
  const b = pf.booking!;
  const cs = pfContainers(state, pf.id);
  const remaining = pf.lines.reduce((sum, l) => sum + Math.max(0, l.qty - allocatedQty(state, pf.id, l.productId)), 0);
  const [ready, setReady] = useState(b.dateWanted);
  const fwd = b.forwarder ?? defaultForwarder(state, pf.supplierId);
  const [note, setNote] = useState('');
  const id = pf.id.replace(/\W/g, '');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cs.length) return toast(t('pb.needPlan'));
    dispatch({ type: 'ackPfBooking', proformaId: pf.id, readyDate: ready, note: note.trim() || undefined });
    toast(t('pb.ackToast', { fwd }));
  };
  return (
    <form className="card pad mb pb-answer" onSubmit={submit} aria-label={t('pb.ask', { pf: pf.id })}>
      <div className="pb-answer-head">
        <span className="pb-alert">
          <Calendar size={22} />
        </span>
        <div>
          <h2>{t('pb.ask', { pf: pf.id })}</h2>
          <b className="orange">{t('pb.wanted', { n: b.containers, date: fdate(b.dateWanted) })}</b>
          <small>
            {pf.title} · {t('pb.sent', { date: fdate(b.requestedAt.slice(0, 10)) })}
            {b.reminders.length ? ` · ${t('pb.reminders', { n: b.reminders.length })}` : ''}
          </small>
          {b.note && <p className="pb-quote">« {b.note} »</p>}
        </div>
      </div>

      <h3 className="pb-sec">{t('pb.plan')}</h3>
      {cs.length ? (
        <div className="pb-plan">
          {cs.map((c) => {
            const fill = containerCbm(state, c) / containerCapacity(c);
            return (
              <div key={c.id} className="pb-c">
                <b>{c.id}</b>
                <span>
                  {num(containerQty(c))} pcs · {dec(containerCbm(state, c), 1)} m³
                </span>
                <span className={`ct-bar ${fill > 1 ? 'over' : ''}`}>
                  <span style={{ width: `${Math.min(100, fill * 100)}%` }} />
                </span>
                <small>{Math.round(fill * 100)} %</small>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="small muted">{t('pb.noPlan')}</p>
      )}
      <div className="row wrap" style={{ gap: 8 }}>
        {remaining > 0 && <span className="pill orange">{t('pb.remaining', { qty: num(remaining) })}</span>}
        {cs.length > 0 && cs.length !== b.containers && <span className="pill violet">{t('pb.mismatch', { x: cs.length, n: b.containers })}</span>}
        <div className="grow" />
        {remaining > 0 && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              dispatch({ type: 'autoLoad', proformaId: pf.id });
              toast(t('pb.autoToast'));
            }}
          >
            <Package size={16} /> {t('pb.autoPlan')}
          </button>
        )}
        {onEdit ? (
          <button type="button" className="btn" onClick={onEdit}>
            {t('ld.edit')}
          </button>
        ) : (
          <Link className="btn" to={`/portail/chargement?pf=${pf.id}`}>
            {t('pb.adjust')}
          </Link>
        )}
      </div>

      <h3 className="pb-sec">{t('pb.readySec')}</h3>
      <div className="pb-dates">
        <label htmlFor={`pb-ready-${id}`}>
          {t('pb.ready')}
          <input id={`pb-ready-${id}`} className="input" type="date" required value={ready} onChange={(e) => setReady(e.target.value)} />
        </label>
        <div className="pb-fwd-chosen">
          <span>{t('pb.forwarder')}</span>
          <b>{t('pb.fwdChosen', { fwd })}</b>
        </div>
        <label htmlFor={`pb-note-${id}`}>
          <span>
            {t('pb.note')} <em>({t('pb.optional')})</em>
          </span>
          <input id={`pb-note-${id}`} className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      {ready && ready < addDays(TODAY, 21) && <p className="pb-short">{t('ld.short', { n: Math.max(0, Math.round((Date.parse(ready) - Date.parse(TODAY)) / 864e5)) })}</p>}
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button type="submit" className="btn primary" disabled={!cs.length} title={cs.length ? undefined : t('pb.needPlan')}>
          <Send size={16} /> {t('pb.ackSend')}
        </button>
      </div>
    </form>
  );
}

export function PortalConformite() {
  const { products } = usePortal();
  return <ComplianceList products={products} />;
}
