import { useState } from 'react';
import SupplierProfileCard from '../components/SupplierProfileCard';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PriceCell, QtyCell } from '../components/OrderLineEdit';
import { matrixView } from '../lib/matrix';
import { AlertTriangle, Calendar, Check, Container as Ctn, Download, Euro, FileText, LayoutGrid, List, Package, Pencil, Scissors, Send, Ship, Truck, Upload } from 'lucide-react';
import {
  allocatedQty,
  byId,
  containerCbm,
  containerEtd,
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
  proformaTotals,
  brandOf,
  hasDeposit,
  useAuth,
  balanceSchedule,
} from '../data/store';
import SupplierPackRounds from './SupplierPackRounds';
import { BrandLogo, ContainerStatusPill, Kpi, PackPill, Pill, ProductPic, ProductThumb, Seg, SupplierLogo, ValidationCircuit } from '../components/ui';
import { SupplierLogoEdit } from '../components/SupplierLogoEdit';
import { toast } from '../components/ui-shared';
import type { Proforma } from '../data/types';
import BookingEntry from '../components/BookingEntry';
import ProformaVersions from '../components/ProformaVersions';
import ShipmentsPanel from '../components/Shipments';
import { NewProformaButton } from '../components/NewProforma';
import BookingReview, { LastRejection } from '../components/BookingReview';
import { LogisticsTab } from '../pages/ProformaDetail';
import { TODAY, addDays, weekStart } from '../lib/format';
import { useT } from '../i18n';
import { usePortal } from './usePortal';
import { LateBox, RequestChange } from './OrderChanges';
import { ctnShipped, docsDue, pfStage } from './supplierActions';
import BulkDocs from './BulkDocs';
import { groupActions, type ActionKind, type SupplierAction } from './supplierActions';
import type { Key } from '../i18n/dict';
import { productSize } from '../lib/productSize';
import { downloadPaymentProof } from '../lib/paymentProof';
import { ContainerDocLink, ContainerDocUpload } from '../components/ContainerDoc';
import { proformaDocPdf } from '../lib/proformaPdf';
import { saveBlob } from '../lib/files';
export { PortalProducts, PortalProductDetail } from './PortalProduct';
import SupplierDisplay from './SupplierDisplay';
import { PortalCompliance as ComplianceList } from './SupplierCompliance';
import PackDecision, { LastPackRejection } from './PackDecision';
import { amount, money } from '../lib/format';

/** Montants par devise (jamais convertis) : « 12 000,00 USD + 3 000,00 € » */
function sumByCurrency(items: { cur: string; v: number }[]) {
  const by = new Map<string, number>();
  for (const x of items) by.set(x.cur, (by.get(x.cur) ?? 0) + x.v);
  if (!by.size) return money(0, 'EUR');
  return [...by].map(([c, v]) => money(Math.round(v), c).replace(/,00(?=\s|$)/, '')).join(' + ');
}

export function PortalHome() {
  const { state, supplier, user, actions } = usePortal();
  const { t: tr, fmt } = useT();
  const { fdate, fshort, weekLabel } = fmt;
  // Accueil : les actions de la fonction unique supplierActions, regroupées par type, les plus urgentes d'abord
  const ICON: Record<ActionKind, React.ReactNode> = {
    late: <AlertTriangle size={26} />,
    pfUpload: <FileText size={26} />,
    split: <Truck size={26} />,
    booking: <Calendar size={26} />,
    bookingProposal: <Calendar size={26} />,
    loadingDate: <Calendar size={26} />,
    plan: <Truck size={26} />,
    docs: <Ctn size={26} />,
    pack: <Package size={26} />,
    dieCut: <Scissors size={26} />,
    fields: <Pencil size={26} />,
    compliance: <AlertTriangle size={26} />,
    rfq: <FileText size={26} />,
    offer: <Euro size={26} />,
    message: <FileText size={26} />,
  };
  const label = (a: SupplierAction) => {
    const c = a.containerId ? state.containers.find((x) => x.id === a.containerId) : undefined;
    const p = a.productIds.length === 1 ? state.products.find((x) => x.id === a.productIds[0]) : undefined;
    const what =
      a.kind === 'fields'
        ? `${a.pfIds[0]} · ${tr('home.item.products', { n: a.n })}`
        : a.kind === 'docs'
          ? `${c?.number ?? c?.id} · ${(a.docs ?? []).map((d) => d.split('.')[0]).join(', ')}`
          : c
            ? (c.number ?? c.id)
            : p
              ? p.ref
              : (a.pfIds[0] ?? a.id.replace(/^(rfq|of)-/, ''));
    return `${what}${a.due ? ` · ${a.urgency === 'late' ? tr('home.item.lateSince', { date: fshort(a.due) }) : tr('home.item.due', { date: fshort(a.due) })}` : ''}`;
  };
  const todo = groupActions(actions).map((g) => ({ ...g, icon: ICON[g.kind], text: tr(`home.todo.k.${g.kind}` as Key) }));

  return (
    <>
      <div className="page-head">
        <SupplierLogo supplier={supplier!} size={56} />
        <div>
          <h1>{tr('home.welcome', { name: user.name })}</h1>
          <div className="page-sub">{tr('home.sub', { supplier: supplier!.name, date: fdate(TODAY), week: weekLabel(TODAY) })}</div>
        </div>
      </div>
      <h2 className="ph-title">{tr('home.todo.title')}</h2>
      {todo.length ? (
        <div className="ph-todo">
          {todo.map((x) => (
            <div key={x.kind} className={`ph-card ${x.urgency}`} data-kind={x.kind}>
              <span className="ph-ic">{x.icon}</span>
              <span className="ph-n">{x.n}</span>
              <span className="ph-txt">{x.text}</span>
              <ul className="ph-items">
                {x.items.slice(0, 4).map((a) => (
                  <li key={a.id} className={a.urgency}>
                    <Link to={a.to}>{label(a)} ›</Link>
                  </li>
                ))}
                {x.items.length > 4 && <li className="muted">+ {x.items.length - 4}</li>}
              </ul>
              <Link to={x.to} className="btn primary ph-go">
                {tr('home.open')} ›
              </Link>
            </div>
          ))}
        </div>
      ) : (
        <div className="card pad ph-done">{tr('home.allDone')}</div>
      )}
      {/* Conditions & usine : seulement tant que l'incoterm ou le port ne sont pas renseignés */}
      {(!supplier!.incoterm || !supplier!.port) && <SupplierProfileCard key={`sp-${supplier!.id}`} supplier={supplier!} />}
      <div className="card pad mt">
        <SupplierLogoEdit supplier={supplier!} size={supplier!.logo ? 64 : undefined} />
      </div>
    </>
  );
}

type PfFilter = 'all' | 'wait' | 'dev' | 'ok' | 'shipped';
/** Où en est la proforma, vu du fournisseur */
const filterOf = (pf: Proforma): Exclude<PfFilter, 'all'> =>
  pf.status === 'a_signer' ? 'wait' : pf.status === 'en_dev' ? 'dev' : pf.status === 'en_production' || pf.status === 'booke' ? 'ok' : 'shipped';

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
  const filter = (params.get('etat') as PfFilter | null) ?? 'all';
  const pickFilter = (f: PfFilter) => {
    const next = new URLSearchParams(params);
    if (f === 'all') next.delete('etat');
    else next.set('etat', f);
    setParams(next);
  };
  const [sort, setSort] = useState<'week' | 'recent'>('week');
  const count = (f: PfFilter) => proformas.filter((p) => filterOf(p) === f).length;
  const shown = proformas.filter((p) => filter === 'all' || filterOf(p) === filter);
  const groups: { key: string; title?: string; items: Proforma[] }[] = [];
  if (sort === 'recent') groups.push({ key: 'all', items: [...shown].sort((x, y) => y.date.localeCompare(x.date)) });
  else
    for (const pf of [...shown].sort((x, y) => x.etd.localeCompare(y.etd))) {
      const ws = weekStart(pf.etd);
      let g = groups.find((x) => x.key === ws);
      if (!g) {
        g = { key: ws, title: tr('pfl.week', { week: weekLabel(pf.etd), from: fshort(ws), to: fshort(addDays(ws, 6)) }), items: [] };
        groups.push(g);
      }
      g.items.push(pf);
    }
  return (
    <>
      <div className="page-head">
        <h1>{tr('proformas.title', { n: proformas.length })}</h1>
        <div className="grow" />
        <NewProformaButton
          className="btn primary"
          onCreated={(id) =>
            setParams((prev) => {
              const next = new URLSearchParams(prev);
              next.set('pf', id);
              return next;
            })
          }
        />
      </div>
      <div className="row wrap mb pfl-bar">
        <Seg
          value={filter}
          onChange={pickFilter}
          options={[
            { id: 'all', label: tr('pfl.f.all', { n: proformas.length }) },
            { id: 'wait', label: tr('pfl.f.wait', { n: count('wait') }) },
            { id: 'dev', label: tr('pfl.f.dev', { n: count('dev') }) },
            { id: 'ok', label: tr('pfl.f.ok', { n: count('ok') }) },
            { id: 'shipped', label: tr('pfl.f.shipped', { n: count('shipped') }) },
          ]}
        />
        <div className="grow" />
        <Seg
          value={sort}
          onChange={setSort}
          options={[
            { id: 'week', label: tr('pfl.sort.week') },
            { id: 'recent', label: tr('pfl.sort.recent') },
          ]}
        />
      </div>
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
            const open = openId === pf.id;
            return (
              <div key={pf.id} className="card week">
                <div
                  className={`week-head ${open ? 'open' : ''}`}
                  onClick={() => {
                    const next = new URLSearchParams(params);
                    if (open) next.delete('pf');
                    else next.set('pf', pf.id);
                    setParams(next);
                  }}
                >
                  <div className="cal-icon">
                    <FileText size={22} />
                  </div>
                  <div style={{ minWidth: 170 }}>
                    <div style={{ fontSize: 18, fontWeight: 800 }}>{pf.id}</div>
                    <div className="muted small">
                      {pf.poNumber} · {fdate(pf.date)}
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
                      {money(t.amountCur, t.currency)}
                    </div>
                  </div>
                </div>
                {open && (
                  <div style={{ padding: 16 }}>
                    <LateBox pf={pf} />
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
                                  <div className="v">{money(l.qty * l.price, t.currency)}</div>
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
                                    <td className="num">{money(l.qty * l.price, t.currency)}</td>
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
                                  <td className="num">{money(l.qty * l.price, t.currency)}</td>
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
export function PortalLoading() {
  const { proformas, bookingsToDo } = usePortal();
  const open = proformas.filter((p) => !['en_transit', 'arrive'].includes(p.status));
  const [params, setParams] = useSearchParams();
  // Proforma affichée par défaut figée à l'ouverture
  const [initialPf] = useState(bookingsToDo[0]?.id ?? open[0]?.id);
  const pfId = params.get('pf') ?? initialPf;
  const pf = open.find((p) => p.id === pfId);
  const { t } = useT();
  return (
    <>
      <div className="page-head">
        <h1>{t('loading.title')}</h1>
        <span className="page-sub">{t('loading.sub')}</span>
      </div>
      {bookingsToDo.length > 0 && (
        <Link to="/portail/booking" className="card pad mb row wrap" style={{ borderColor: 'var(--orange)' }}>
          <AlertTriangle className="orange" />
          <b>{t('loading.bookingAlert')}</b>
          {bookingsToDo.map((p) => (
            <Pill key={p.id} color="orange">
              {p.id} · {p.booking!.containers} × 40HC
            </Pill>
          ))}
        </Link>
      )}
      <div className="row wrap mb">
        <span className="small muted">{t('loading.proforma')}</span>
        <Seg value={pfId ?? ''} onChange={(v) => setParams({ pf: v })} options={open.map((p) => ({ id: p.id, label: p.id }))} />
      </div>
      {pf ? <LogisticsTab pf={pf} portal /> : <div className="card empty">{t('loading.none')}</div>}
    </>
  );
}

// ---------------------------------------------------------------------------
export function PortalContainers() {
  const { containers, REQUIRED_DOCS } = usePortal();
  const { t, fmt } = useT();
  const { fshort, weekLabel } = fmt;
  // Ouvert depuis « Mes commandes » ou l'accueil : seulement les conteneurs de cette commande / ce conteneur
  const [params, setParams] = useSearchParams();
  const pfId = params.get('pf');
  const ctnId = params.get('c');
  const shown = containers.filter((c) => (!pfId || c.allocations.some((a) => a.proformaId === pfId)) && (!ctnId || c.id === ctnId));
  // Documents demandés : Invoice et Packing List avant le départ, BL seulement après l'ETD ; tri : en retard, cette semaine, à venir
  const week = addDays(TODAY, 7);
  const groupOf = (c: (typeof containers)[number]) => {
    const d = docsDue(c);
    return !d ? 'ok' : d.due < TODAY ? 'late' : d.due <= week ? 'week' : 'soon';
  };
  const GROUPS = ['late', 'week', 'soon', 'ok'] as const;
  return (
    <>
      <div className="page-head">
        <h1>{t('containers.title')}</h1>
        <span className="page-sub">{t('containers.sub')}</span>
      </div>
      {(pfId || ctnId) && (
        <div className="row mb" style={{ gap: 10 }}>
          <Pill color="green">{pfId ?? shown[0]?.number ?? ctnId}</Pill>
          <button type="button" className="btn sm" onClick={() => setParams({})}>
            {t('containers.all')}
          </button>
        </div>
      )}
      <BulkDocs />
      {GROUPS.map((g) => {
        const list = shown.filter((c) => groupOf(c) === g).sort((a, b) => (docsDue(a)?.due ?? containerEtd(b)).localeCompare(docsDue(b)?.due ?? containerEtd(a)));
        if (!list.length) return null;
        return (
          <section key={g} className={`card tbl-wrap mb ctn-group ${g}`} aria-label={t(`containers.g.${g}` as Key)}>
            <div className="card-title pad">
              {t(`containers.g.${g}` as Key)} ({list.length})
            </div>
            <table className="tbl">
              <thead>
                <tr>
                  <th>{t('col.container')}</th>
                  <th>{t('col.proformas')}</th>
                  <th>{t('col.etd')}</th>
                  <th>{t('col.status')}</th>
                  <th>{t('col.documents')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => {
                  const due = docsDue(c);
                  const etdPassed = containerEtd(c) <= TODAY;
                  return (
                    <tr key={c.id} data-ctn={c.id}>
                      <td className="bold">{c.number ?? c.id}</td>
                      <td className="small">{containerProformas(c).join(', ')}</td>
                      <td className="small">
                        {weekLabel(containerEtd(c))} – {fshort(containerEtd(c))}
                        {due && <div className={`xs ${g === 'late' ? 'red bold' : 'muted'}`}>{t('containers.dueBy', { date: fshort(due.due) })}</div>}
                      </td>
                      <td>
                        {/* Jamais « en transit » avant le départ */}
                        <ContainerStatusPill status={c.status === 'en_transit' && !ctnShipped(c) ? 'booke' : c.status} />
                      </td>
                      <td>
                        <div className="row wrap" style={{ gap: 4 }}>
                          {REQUIRED_DOCS.map((d) =>
                            c.docFiles?.[d] ? (
                              <span key={d} className="row" style={{ gap: 2 }}>
                                <Pill color="green" icon={<Check size={11} />}>
                                  {d.split('.')[0]}
                                </Pill>
                                <ContainerDocLink c={c} doc={d} />
                              </span>
                            ) : c.documents.includes(d) ? (
                              <Pill key={d} color="green" icon={<Check size={11} />}>
                                {d.split('.')[0]}
                              </Pill>
                            ) : due?.docs.includes(d) ? (
                              <ContainerDocUpload key={d} c={c} doc={d} className="btn sm primary" done={t('containers.uploaded', { doc: d })}>
                                <Upload size={12} /> {d.split('.')[0]}
                              </ContainerDocUpload>
                            ) : d === 'BL.pdf' && ['booke', 'en_transit'].includes(c.status) && !etdPassed ? (
                              <span key={d} className="xs muted">
                                {t('containers.blAfter')}
                              </span>
                            ) : null,
                          )}
                          {!['booke', 'en_transit', 'arrive'].includes(c.status) && <span className="xs muted">{t('containers.afterBooking')}</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
  const rows = [...deposits, ...balances].sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(a.paid) - Number(b.paid) || a.due.localeCompare(b.due));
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
/**
 * Demandes de booking : le fournisseur prend en compte (plan, marchandise prête, boîtes demandées au transitaire),
 * puis le transitaire fait le booking. S'il ne passe pas par l'application, le fournisseur le saisit pour lui.
 */
export function PortalBooking() {
  const { proformas, bookingsToDo, bookingsAtForwarder, bookingsInValidation } = usePortal();
  const { t, fmt } = useT();
  const { fshort } = fmt;
  const done = proformas.filter((p) => p.booking?.answeredAt).sort((a, b) => b.booking!.answeredAt!.localeCompare(a.booking!.answeredAt!));
  return (
    <>
      <div className="page-head">
        <h1>{t('pb.title')}</h1>
        <span className="page-sub">{t('pb.sub')}</span>
      </div>
      <h3 className="pb-group">
        {t('pb.toAck')} <span className="pill orange">{bookingsToDo.length}</span>
      </h3>
      {bookingsToDo.length ? bookingsToDo.map((pf) => <BookingAck key={pf.id} pf={pf} />) : <div className="card empty mb">{t('pb.none')}</div>}
      {bookingsInValidation.length > 0 && (
        <>
          <h3 className="pb-group">
            {t('pb.toValidate')} <span className="pill green">{bookingsInValidation.length}</span>
          </h3>
          {bookingsInValidation.map((pf) => (
            <div key={pf.id} className="card pad mb pb-answer pb-val">
              <div className="pb-answer-head">
                <span className="pb-alert green">
                  <Ship size={22} />
                </span>
                <div className="grow">
                  <h2>
                    {pf.id} · {pf.title}
                  </h2>
                  <small>
                    {t('be.ready', { date: fmt.fdate(pf.booking!.readyDate) })} · {pf.booking!.containers} × 40HC
                  </small>
                </div>
              </div>
              <BookingReview pf={pf} />
            </div>
          ))}
        </>
      )}
      {bookingsAtForwarder.length > 0 && (
        <>
          <h3 className="pb-group">
            {t('pb.atFwd')} <span className="pill violet">{bookingsAtForwarder.length}</span>
          </h3>
          {bookingsAtForwarder.map((pf) => (
            <AtForwarder key={pf.id} pf={pf} />
          ))}
        </>
      )}
      {done.length > 0 && (
        <div className="card pad">
          <div className="card-title">
            <Check size={18} className="green" /> {t('pb.history')}
          </div>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{t('pb.proforma')}</th>
                  <th className="num">40HC</th>
                  <th>{t('pb.fwdCol')}</th>
                  <th>{t('pb.loading')}</th>
                  <th>{t('pb.etd')}</th>
                  <th>{t('pb.eta')}</th>
                  <th>{t('pb.bookingNo')}</th>
                  <th>{t('pb.byCol')}</th>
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
                    <td>{fshort(p.booking!.eta)}</td>
                    <td>{p.booking!.bookingNo ?? '—'}</td>
                    <td>{p.booking!.bookedBy === 'fournisseur' ? t('pb.bySup') : t('pb.byFwd')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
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

function BookingAck({ pf }: { pf: Proforma }) {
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
        <Link className="btn ghost" to={`/portail/chargement?pf=${pf.id}`}>
          {t('pb.adjust')}
        </Link>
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
