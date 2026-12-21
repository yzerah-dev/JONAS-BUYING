/**
 * Suivi des commandes : liste (filtres, avancement, retards) et fiche commande (validation, rétroplanning, lignes,
 * conteneurs, paiements avec séparation des responsabilités, documents, échanges, historique).
 * Les montants ne s'affichent que si l'API les renvoie (sinon « Réservé ») ; une donnée absente s'affiche « Manquant ».
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardCheck, Clock, Container, ExternalLink, FileText, History, Lock, MessageSquare, Package, Pencil, Search, Send, ShieldCheck, Wallet } from 'lucide-react';
import { api, fileUrl } from '../api';
import { useAuth } from '../auth';
import {
  CONTAINER_STATUS,
  DOC_STATUS,
  ORDER_STATUS,
  PAYMENT_STATUS,
  STEP_STATUS,
  daysFromToday,
  fmtDate,
  fmtDateTime,
  fmtMoney,
  fmtNum,
  relDays,
  timeAgo,
  todayParis,
} from '../format';
import { ROLES } from '../../shared/permissions';
import { ApiImage, Bar, Card, Empty, ErrorBox, Field, Loading, Missing, Modal, Money, Pill, Reserved, StatusPill, Tabs, V, useAction, useApi, useToast } from '../ui';

// ====================================================================================================
// Types (formes exactes renvoyées par server/routes/orders.ts)
// ====================================================================================================
interface OrderRow {
  id: string;
  code: string;
  title: string | null;
  status: string;
  status_label?: string;
  currency: string;
  incoterm: string | null;
  order_date: string | null;
  etd: string | null;
  eta: string | null;
  pi_number: string | null;
  is_demo: boolean;
  supplier_id: string;
  supplier_name: string;
  supplier_country: string | null;
  buyer_name: string | null;
  qty_ordered: number;
  qty_produced: number;
  qty_shipped: number;
  qty_received: number;
  lines: number;
  amount: number | null;
  amount_eur: number | null;
  /** Présent uniquement quand la personne voit les montants */
  amount_incomplete?: boolean | null;
  next_step: { label: string; planned_on: string | null } | null;
  late_steps: string[];
  progress: number | null;
}
interface Line {
  id: string;
  product_id: string;
  ref: string | null;
  ean: string | null;
  name: string;
  qty_ordered: number;
  qty_produced: number;
  qty_shipped: number;
  qty_received: number;
  cbm: string | number | null;
  unit_price?: number | null;
  photo_file_id: string | null;
}
interface Step {
  id: string;
  code: string;
  label: string;
  planned_on: string | null;
  actual_on: string | null;
  status: string;
  delay_reason: string | null;
  owner_role: string | null;
  owner_name: string | null;
}
interface Payment {
  id: string;
  kind: string;
  amount: string | number;
  currency: string;
  due_on: string | null;
  status: string;
  requested_at: string | null;
  approved_at: string | null;
  paid_at: string | null;
  requested_by_name: string | null;
  approved_by_name: string | null;
  confirmed_by_name: string | null;
}
interface OrderDetail {
  order: Record<string, any> & { id: string; code: string; status: string; currency: string };
  supplier: { id: string; code: string; name: string; country: string | null; currency: string; incoterm: string | null; payment_terms: string | null } | undefined;
  lines: Line[];
  steps: Step[];
  containers: { id: string; code: string; number: string | null; size: string | null; status: string; etd: string | null; eta: string | null; pod: string | null; booking_no: string | null; carrier: string | null }[];
  payments: Payment[];
  totals: { amount: number | null; currency: string; amount_eur: number | null; deposit: number | null } | null;
  perms: { validate: boolean; planning: boolean; requestPayment: boolean; approvePayment: boolean; confirmPayment: boolean };
}
interface DocRow {
  id: string;
  title: string;
  type_label: string;
  status: string;
  confidentiality: string;
  current_version: number;
  expires_on: string | null;
  is_example: boolean;
  file_id: string;
  original_name: string;
  scan_status: string;
}

const PAYMENT_KIND: Record<string, string> = { acompte: 'Acompte', solde: 'Solde', autre: 'Autre' };
const ACTIVE_STATUSES = ['valide', 'envoye', 'confirme', 'en_production', 'pret', 'charge', 'en_transit', 'arrive'];

// ====================================================================================================
// Liste des commandes
// ====================================================================================================
export function OrdersPage() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const status = sp.get('status') ?? '';
  const active = sp.get('actives') === '1';
  const supplier = sp.get('fournisseur') ?? '';
  const payments = sp.get('paiements') === '1';
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [debounced, setDebounced] = useState(q);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);

  const path = useMemo(() => {
    const u = new URLSearchParams();
    if (status) u.set('status', status);
    if (active) u.set('active', '1');
    if (payments) u.set('payments', '1');
    if (debounced) u.set('q', debounced);
    const s = u.toString();
    return `/orders${s ? `?${s}` : ''}`;
  }, [status, active, payments, debounced]);
  const { data, error, loading, reload } = useApi<OrderRow[]>(path);

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(sp);
    if (v) next.set(k, v);
    else next.delete(k);
    setSp(next, { replace: true });
  };

  // Fournisseurs proposés au filtre : ceux des commandes visibles (aucune liste inventée)
  const suppliers = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of data ?? []) m.set(o.supplier_id, o.supplier_name);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
  }, [data]);
  const rows = useMemo(() => (data ?? []).filter((o) => !supplier || o.supplier_id === supplier), [data, supplier]);
  const amountsVisible = rows.length > 0 && rows.some((o) => 'amount_incomplete' in o);

  const kpi = useMemo(() => {
    const act = rows.filter((o) => ACTIVE_STATUSES.includes(o.status));
    return {
      active: act.length,
      late: rows.filter((o) => o.late_steps.length > 0).length,
      toValidate: rows.filter((o) => o.status === 'a_valider').length,
      atSea: rows.filter((o) => o.status === 'en_transit').length,
    };
  }, [rows]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Commandes</h1>
          <div className="sub">Suivi des commandes fournisseurs : avancement de production, retards, expéditions.</div>
        </div>
      </div>

      <div className="grid g4">
        <KpiTile label="Commandes actives" value={kpi.active} icon={<Package size={18} />} tone="var(--primary)" onClick={() => setParam('actives', active ? null : '1')} on={active} />
        <KpiTile label="Avec une étape en retard" value={kpi.late} icon={<AlertTriangle size={18} />} tone="var(--red)" />
        <KpiTile label="À valider" value={kpi.toValidate} icon={<ClipboardCheck size={18} />} tone="var(--amber)" onClick={() => setParam('status', status === 'a_valider' ? null : 'a_valider')} on={status === 'a_valider'} />
        <KpiTile label="En mer" value={kpi.atSea} icon={<Container size={18} />} tone="var(--sky)" onClick={() => setParam('status', status === 'en_transit' ? null : 'en_transit')} on={status === 'en_transit'} />
      </div>

      {payments && (
        <div className="alert blue" style={{ alignItems: 'center' }}>
          <span style={{ flex: 1 }}>Commandes avec un paiement à venir sous 30 jours (prévu, demandé ou validé).</span>
          <button className="btn sm ghost" onClick={() => setParam('paiements', null)}>Retirer le filtre</button>
        </div>
      )}

      <div className="toolbar">
        <div className="row" style={{ position: 'relative', flex: '1 1 260px', maxWidth: 380 }}>
          <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} aria-hidden />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder="Code, titre, n° de proforma, fournisseur…"
            aria-label="Rechercher une commande"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setParam('q', e.target.value.trim() || null);
            }}
          />
        </div>
        <select className="select" aria-label="Filtrer par statut" value={status} onChange={(e) => setParam('status', e.target.value || null)}>
          <option value="">Tous les statuts</option>
          {Object.entries(ORDER_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <select className="select" aria-label="Filtrer par fournisseur" value={supplier} onChange={(e) => setParam('fournisseur', e.target.value || null)}>
          <option value="">Tous les fournisseurs</option>
          {suppliers.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <label className="row small" style={{ gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={active} onChange={(e) => setParam('actives', e.target.checked ? '1' : null)} />
          Actives uniquement
        </label>
        {(status || active || supplier || q) && (
          <button
            className="btn ghost sm"
            onClick={() => {
              setQ('');
              setSp(new URLSearchParams(), { replace: true });
            }}
          >
            Effacer les filtres
          </button>
        )}
      </div>

      <section className="card">
        {error ? (
          <div className="card-body">
            <ErrorBox error={error} retry={reload} />
          </div>
        ) : loading && !data ? (
          <Loading rows={6} />
        ) : !rows.length ? (
          <Empty icon={<Package size={22} />}>Aucune commande ne correspond à ces critères.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Commande</th>
                  <th>Fournisseur</th>
                  <th>Statut</th>
                  <th style={{ minWidth: 190 }}>Avancement</th>
                  <th className="num">Quantités<div className="small" style={{ fontWeight: 400 }}>prod. · exp. · reçues</div></th>
                  <th>ETD</th>
                  <th>ETA</th>
                  <th className="num">Montant</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id} className="clickable" onClick={() => nav(`/commandes/${o.id}`)}>
                    <td>
                      <Link to={`/commandes/${o.id}`} className="strong" onClick={(e) => e.stopPropagation()}>
                        {o.code}
                      </Link>
                      {o.title && <div className="muted small ellipsis" style={{ maxWidth: 240 }}>{o.title}</div>}
                    </td>
                    <td>
                      <div>{o.supplier_name}</div>
                      <div className="muted small">{[o.supplier_country, o.buyer_name && `Acheteur : ${o.buyer_name}`].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td>
                      <StatusPill map={ORDER_STATUS} value={o.status} />
                    </td>
                    <td>
                      {o.progress == null ? (
                        <span className="muted small">Pas de planning</span>
                      ) : (
                        <div className="col" style={{ gap: 4, width: 180 }}>
                          <div className="row" style={{ gap: 8 }}>
                            <div style={{ flex: 1 }}>
                              <Bar value={o.progress} tone={o.late_steps.length ? 'red' : o.progress === 100 ? 'green' : undefined} />
                            </div>
                            <span className="small muted">{o.progress} %</span>
                          </div>
                          {o.late_steps.length > 0 ? (
                            <span title={o.late_steps.join(', ')}>
                              <Pill tone="red">
                                {o.late_steps.length} étape{o.late_steps.length > 1 ? 's' : ''} en retard
                              </Pill>
                            </span>
                          ) : o.next_step ? (
                            <span className="muted small wrap">
                              Prochaine : {o.next_step.label}
                              {o.next_step.planned_on ? ` · ${fmtDate(o.next_step.planned_on, { day: '2-digit', month: 'short' })}` : ''}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </td>
                    <td className="num small">
                      <div>{fmtNum(o.qty_ordered)} cdées</div>
                      <div className="muted" title="produites · expédiées · reçues">
                        {fmtNum(o.qty_produced)} · {fmtNum(o.qty_shipped)} · {fmtNum(o.qty_received)}
                      </div>
                    </td>
                    <td className="small">{fmtDate(o.etd)}</td>
                    <td className="small">
                      {fmtDate(o.eta)}
                      {o.eta && !['arrive', 'receptionne', 'cloture', 'annule'].includes(o.status) && <div className="muted">{relDays(o.eta)}</div>}
                    </td>
                    <td className="num">
                      {!('amount_incomplete' in o) ? (
                        <Reserved />
                      ) : o.amount == null ? (
                        <Missing what="prix" />
                      ) : (
                        <>
                          <div>{fmtMoney(o.amount, o.currency)}</div>
                          {o.currency !== 'EUR' && <div className="muted small">{o.amount_eur == null ? 'taux de change manquant' : `≈ ${fmtMoney(o.amount_eur, 'EUR')}`}</div>}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {data && (
        <p className="muted small">
          {rows.length} commande{rows.length > 1 ? 's' : ''} affichée{rows.length > 1 ? 's' : ''}
          {!amountsVisible && rows.length > 0 ? ' · montants réservés aux profils autorisés' : ''}.
        </p>
      )}
    </div>
  );
}

function KpiTile({ label, value, icon, tone, onClick, on }: { label: string; value: number; icon: ReactNode; tone: string; onClick?: () => void; on?: boolean }) {
  const content = (
    <>
      <div className="kpi-label">
        {label}
        <span className="kpi-icon" style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }}>
          {icon}
        </span>
      </div>
      <div className="kpi-value">{fmtNum(value)}</div>
    </>
  );
  return onClick ? (
    <button className="card kpi" onClick={onClick} aria-pressed={!!on} style={{ textAlign: 'left', cursor: 'pointer', borderColor: on ? 'var(--primary)' : undefined, font: 'inherit', color: 'inherit' }}>
      {content}
    </button>
  ) : (
    <div className="card kpi">{content}</div>
  );
}

// ====================================================================================================
// Fiche commande
// ====================================================================================================
type TabKey = 'suivi' | 'lignes' | 'conteneurs' | 'paiements' | 'documents' | 'echanges' | 'historique';

export function OrderPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<OrderDetail>(id ? `/orders/${id}` : null);
  const [tab, setTab] = useState<TabKey>('suivi');
  const [validateOpen, setValidateOpen] = useState(false);

  if (error)
    return (
      <div className="page">
        <Breadcrumb code={null} />
        <ErrorBox error={error} retry={reload} />
      </div>
    );
  if (loading && !data)
    return (
      <div className="page">
        <Loading rows={8} />
      </div>
    );
  if (!data) return null;
  const o = data.order;
  const showPrices = data.totals != null;
  const canValidate = data.perms.validate && ['brouillon', 'a_valider'].includes(o.status);
  const missingPrices = showPrices ? data.lines.filter((l) => l.unit_price == null).length : 0;
  const paymentsTab = data.perms.requestPayment || data.perms.approvePayment || data.perms.confirmPayment || data.payments.length > 0;
  const steps = data.steps;
  const doneSteps = steps.filter((s) => s.actual_on || s.status === 'fait').length;
  const progress = steps.length ? Math.round((doneSteps / steps.length) * 100) : null;
  const lateCount = steps.filter((s) => isLate(s)).length;
  const sum = (k: 'qty_ordered' | 'qty_produced' | 'qty_shipped' | 'qty_received') => data.lines.reduce((a, l) => a + (Number(l[k]) || 0), 0);

  return (
    <div className="page">
      <div>
        <Breadcrumb code={o.code} />
        <div className="page-head">
          <div>
            <div className="row wrap" style={{ gap: 10 }}>
              <h1>{o.code}</h1>
              <StatusPill map={ORDER_STATUS} value={o.status} />
              {o.is_demo && <Pill tone="amber">Donnée de démonstration</Pill>}
            </div>
            <div className="sub">
              {data.supplier ? (
                can('fournisseurs.read') ? (
                  <Link to={`/fournisseurs/${data.supplier.id}`}>{data.supplier.name}</Link>
                ) : (
                  data.supplier.name
                )
              ) : (
                <Missing what="fournisseur" />
              )}
              {o.title ? ` · ${o.title}` : ''}
            </div>
          </div>
          <div className="actions">
            {canValidate && (
              <button className="btn primary" onClick={() => setValidateOpen(true)}>
                <ShieldCheck size={16} /> Valider la commande
              </button>
            )}
          </div>
        </div>
      </div>

      {canValidate && missingPrices > 0 && (
        <div className="alert amber" role="note">
          <AlertTriangle size={18} />
          <span>
            Prix manquant sur {missingPrices} ligne{missingPrices > 1 ? 's' : ''} : la validation sera refusée tant que tous les prix ne sont pas renseignés.
          </span>
        </div>
      )}

      <div className="grid g4">
        <InfoTile label="Chargement prévu (ETD)" value={o.etd ? fmtDate(o.etd) : null} note={o.etd ? relDays(o.etd) : undefined} icon={<CalendarClock size={18} />} />
        <InfoTile label="Arrivée prévue (ETA)" value={o.eta ? fmtDate(o.eta) : null} note={o.eta ? relDays(o.eta) : undefined} icon={<Container size={18} />} />
        <div className="card kpi">
          <div className="kpi-label">Montant de la commande</div>
          <div className="kpi-value" style={{ fontSize: 22 }}>
            {!showPrices ? <Reserved /> : data.totals!.amount == null ? <Missing what="prix" /> : fmtMoney(data.totals!.amount, data.totals!.currency)}
          </div>
          {showPrices && data.totals!.amount != null && (
            <div className="kpi-note">
              {o.currency !== 'EUR' && (data.totals!.amount_eur == null ? 'Taux de change manquant · ' : `≈ ${fmtMoney(data.totals!.amount_eur, 'EUR')} · `)}
              Acompte : {data.totals!.deposit == null ? 'non défini' : fmtMoney(data.totals!.deposit, o.currency)}
            </div>
          )}
        </div>
        <div className="card kpi">
          <div className="kpi-label">Avancement</div>
          {progress == null ? (
            <div className="kpi-value" style={{ fontSize: 18 }}>
              <span className="muted">Pas de planning</span>
            </div>
          ) : (
            <>
              <div className="kpi-value">{progress} %</div>
              <Bar value={progress} tone={lateCount ? 'red' : progress === 100 ? 'green' : undefined} />
              <div className="kpi-note">{lateCount ? `${lateCount} étape${lateCount > 1 ? 's' : ''} en retard` : `${doneSteps} / ${steps.length} étapes faites`}</div>
            </>
          )}
        </div>
      </div>

      <Tabs<TabKey>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'suivi', label: 'Suivi & planning', count: steps.length || null },
          { key: 'lignes', label: 'Lignes', count: data.lines.length },
          { key: 'conteneurs', label: 'Conteneurs', count: data.containers.length },
          { key: 'paiements', label: 'Paiements', count: data.payments.length, hidden: !paymentsTab },
          { key: 'documents', label: 'Documents' },
          { key: 'echanges', label: 'Échanges' },
          { key: 'historique', label: 'Historique' },
        ]}
      />

      {tab === 'suivi' && (
        <div className="grid g3">
          <div className="span2">
            <PlanningCard orderId={o.id} steps={steps} canEdit={data.perms.planning} onChanged={reload} />
          </div>
          <div className="col" style={{ gap: 16 }}>
            <Card title="Références" icon={<FileText size={16} />}>
              <dl className="kv">
                <dt>N° de commande (PO)</dt>
                <dd>
                  <V v={o.po_number} />
                </dd>
                <dt>N° de proforma (PI)</dt>
                <dd>
                  <V v={o.pi_number} />
                </dd>
                <dt>Commande fournisseur</dt>
                <dd>
                  <V v={o.supplier_order} />
                </dd>
                <dt>Commande TCI</dt>
                <dd>
                  <V v={o.tci_order} />
                </dd>
                <dt>Date de commande</dt>
                <dd>{o.order_date ? fmtDate(o.order_date) : <Missing />}</dd>
                <dt>Devise · incoterm</dt>
                <dd>
                  {o.currency} · {o.incoterm ?? <Missing />}
                </dd>
                <dt>Conditions de paiement</dt>
                <dd>
                  <V v={o.payment_terms ?? data.supplier?.payment_terms} />
                </dd>
                <dt>Validée le</dt>
                <dd>{o.signed_at ? fmtDateTime(o.signed_at) : <span className="muted">Pas encore validée</span>}</dd>
                {o.v1_status && (
                  <>
                    <dt>Statut d'origine (V1)</dt>
                    <dd className="muted">{o.v1_status}</dd>
                  </>
                )}
              </dl>
            </Card>
            <Card title="Quantités" icon={<Package size={16} />}>
              <QtyBars ordered={sum('qty_ordered')} produced={sum('qty_produced')} shipped={sum('qty_shipped')} received={sum('qty_received')} />
            </Card>
          </div>
        </div>
      )}

      {tab === 'lignes' && <LinesCard lines={data.lines} showPrices={showPrices} currency={o.currency} />}

      {tab === 'conteneurs' && (
        <section className="card">
          {!data.containers.length ? (
            <Empty icon={<Container size={22} />}>Aucun conteneur rattaché à cette commande pour l'instant.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Conteneur</th>
                    <th>Statut</th>
                    <th>Taille</th>
                    <th>Booking · compagnie</th>
                    <th>Port d'arrivée</th>
                    <th>ETD</th>
                    <th>ETA</th>
                  </tr>
                </thead>
                <tbody>
                  {data.containers.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link to={`/logistique?c=${c.id}`} className="strong">
                          {c.code}
                        </Link>
                        <div className="muted small mono">{c.number ?? 'N° non communiqué'}</div>
                      </td>
                      <td>
                        <StatusPill map={CONTAINER_STATUS} value={c.status} />
                      </td>
                      <td>
                        <V v={c.size} />
                      </td>
                      <td className="small">{[c.booking_no, c.carrier].filter(Boolean).join(' · ') || <Missing />}</td>
                      <td>
                        <V v={c.pod} />
                      </td>
                      <td className="small">{fmtDate(c.etd)}</td>
                      <td className="small">
                        {fmtDate(c.eta)}
                        {c.eta && <div className="muted">{relDays(c.eta)}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'paiements' && <PaymentsCard detail={data} onChanged={reload} />}
      {tab === 'documents' && <OrderDocuments orderId={o.id} />}
      {tab === 'echanges' && <CommentsThread entityType="order" entityId={o.id} allowPartner />}
      {tab === 'historique' && <HistoryList entityType="order" entityId={o.id} />}

      {validateOpen && <ValidateModal orderId={o.id} code={o.code} onClose={() => setValidateOpen(false)} onDone={reload} />}
    </div>
  );
}

function Breadcrumb({ code }: { code: string | null }) {
  return (
    <nav className="breadcrumb" aria-label="Fil d'Ariane">
      <Link to="/commandes">Commandes</Link>
      {code && (
        <>
          <span aria-hidden>›</span>
          <span>{code}</span>
        </>
      )}
    </nav>
  );
}

function InfoTile({ label, value, note, icon }: { label: string; value: string | null; note?: string; icon: ReactNode }) {
  return (
    <div className="card kpi">
      <div className="kpi-label">
        {label}
        <span className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
          {icon}
        </span>
      </div>
      <div className="kpi-value" style={{ fontSize: 20 }}>
        {value ?? <Missing />}
      </div>
      {note && <div className="kpi-note">{note}</div>}
    </div>
  );
}

function QtyBars({ ordered, produced, shipped, received }: { ordered: number; produced: number; shipped: number; received: number }) {
  const pct = (v: number) => (ordered > 0 ? Math.min(100, (v / ordered) * 100) : 0);
  const rows: [string, number][] = [
    ['Commandées', ordered],
    ['Produites', produced],
    ['Expédiées', shipped],
    ['Reçues', received],
  ];
  return (
    <div className="col" style={{ gap: 10 }}>
      {rows.map(([label, v], i) => (
        <div key={label} className="col" style={{ gap: 4 }}>
          <div className="row small">
            <span>{label}</span>
            <span className="spacer" />
            <span className="strong">{fmtNum(v)}</span>
            {i > 0 && ordered > 0 && <span className="muted">({Math.round(pct(v))} %)</span>}
          </div>
          <Bar value={i === 0 ? 100 : pct(v)} tone={i === 0 ? undefined : pct(v) >= 100 ? 'green' : undefined} />
        </div>
      ))}
    </div>
  );
}

// ---------- Validation ----------
function ValidateModal({ orderId, code, onClose, onDone }: { orderId: string; code: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setErr(null);
    setBusy(true);
    try {
      const r = await api.post<{ ok: boolean; tasks: number; notifications: number }>(`/orders/${orderId}/validate`);
      toast(`Commande validée : ${r.tasks} tâche${r.tasks > 1 ? 's' : ''} créée${r.tasks > 1 ? 's' : ''} pour les équipes.`, 'ok');
      onDone();
      onClose();
    } catch (e) {
      // Message du serveur affiché tel quel (ex. « Prix manquant sur au moins une ligne… »)
      setErr(e instanceof Error ? e.message : 'Validation impossible : réessayez.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Valider la commande ${code}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn primary" onClick={submit} disabled={busy}>
            <ShieldCheck size={16} /> Confirmer la validation
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>La validation est une décision interne. Elle :</p>
      <ul style={{ margin: 0, paddingLeft: 18 }} className="col">
        <li>fige le fournisseur et la devise de la commande (contrôle en base de données) ;</li>
        <li>crée les tâches des équipes : packaging par article, contrôle documentaire, acompte, inspection finale, booking ;</li>
        <li>génère le rétroplanning à partir de la date de chargement prévue ;</li>
        <li>prévient le fournisseur sur son portail qu'une commande est à confirmer.</li>
      </ul>
      {err && (
        <div className="alert red" role="alert">
          <AlertTriangle size={18} />
          <span>{err}</span>
        </div>
      )}
    </Modal>
  );
}

// ---------- Rétroplanning ----------
function isLate(s: Step): boolean {
  if (s.status === 'en_retard') return true;
  if (s.actual_on || s.status === 'fait' || s.status === 'sans_objet') return false;
  return !!s.planned_on && s.planned_on < todayParis();
}

function PlanningCard({ orderId, steps, canEdit, onChanged }: { orderId: string; steps: Step[]; canEdit: boolean; onChanged: () => void }) {
  const [edit, setEdit] = useState<Step | null>(null);
  const firstOpen = steps.findIndex((s) => !(s.actual_on || s.status === 'fait' || s.status === 'sans_objet'));
  return (
    <Card title="Rétroplanning" icon={<Clock size={16} />} more={canEdit ? <span className="muted small">Cliquez sur une étape pour la mettre à jour</span> : undefined}>
      {!steps.length ? (
        <Empty icon={<CalendarClock size={22} />}>Le rétroplanning est créé automatiquement à la validation de la commande.</Empty>
      ) : (
        <div className="timeline">
          {steps.map((s, i) => {
            const done = !!s.actual_on || s.status === 'fait';
            const late = isLate(s);
            const cls = done ? 'done' : late ? 'late' : i === firstOpen ? 'now' : '';
            const delay = !done && s.planned_on ? daysFromToday(s.planned_on) : null;
            return (
              <div key={s.code} className="tl-item">
                <span className={`tl-dot ${cls}`} aria-hidden>
                  {done ? <CheckCircle2 size={14} /> : late ? <AlertTriangle size={13} /> : null}
                </span>
                <div className="col" style={{ gap: 2, minWidth: 0 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <span className="strong">{s.label}</span>
                    {s.status !== 'a_venir' && !(done && s.status === 'fait') && <StatusPill map={STEP_STATUS} value={s.status} />}
                    {late && s.status !== 'en_retard' && <Pill tone="red">En retard</Pill>}
                  </div>
                  <span className="muted small">
                    Prévu {fmtDate(s.planned_on)}
                    {done && s.actual_on ? ` · fait le ${fmtDate(s.actual_on)}` : ''}
                    {!done && delay != null ? ` · ${delay < 0 ? `${-delay} j de retard` : relDays(s.planned_on)}` : ''}
                    {s.owner_name ? ` · ${s.owner_name}` : s.owner_role ? ` · ${ROLES.find((r) => r.code === s.owner_role)?.label ?? s.owner_role}` : ''}
                  </span>
                  {s.delay_reason && <span className="small" style={{ color: 'var(--red)' }}>Motif : {s.delay_reason}</span>}
                </div>
                {canEdit ? (
                  <button className="btn ghost sm" onClick={() => setEdit(s)} aria-label={`Mettre à jour l'étape ${s.label}`}>
                    <Pencil size={14} />
                  </button>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </div>
      )}
      {edit && <StepModal orderId={orderId} step={edit} onClose={() => setEdit(null)} onDone={onChanged} />}
    </Card>
  );
}

function StepModal({ orderId, step, onClose, onDone }: { orderId: string; step: Step; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const [planned, setPlanned] = useState(step.planned_on?.slice(0, 10) ?? '');
  const [actual, setActual] = useState(step.actual_on?.slice(0, 10) ?? '');
  const [status, setStatus] = useState(step.status);
  const [reason, setReason] = useState(step.delay_reason ?? '');
  const needReason = status === 'en_retard' && !reason.trim();
  const save = async () => {
    const body: Record<string, unknown> = {};
    if (planned && planned !== (step.planned_on ?? '').slice(0, 10)) body.planned_on = planned;
    if ((actual || null) !== (step.actual_on?.slice(0, 10) ?? null)) body.actual_on = actual || null;
    if (status !== step.status) body.status = status;
    if ((reason.trim() || null) !== (step.delay_reason ?? null)) body.delay_reason = reason.trim() || null;
    if (status === 'en_retard') body.delay_reason = reason.trim();
    if (!Object.keys(body).length) return onClose();
    const r = await run(() => api.patch(`/orders/${orderId}/steps/${encodeURIComponent(step.code)}`, body), 'Étape mise à jour.');
    if (r) {
      onDone();
      onClose();
    }
  };
  return (
    <Modal
      title={`Étape : ${step.label}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn primary" onClick={save} disabled={busy || needReason}>
            Enregistrer
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Date prévue">
          <input className="input" type="date" value={planned} onChange={(e) => setPlanned(e.target.value)} />
        </Field>
        <Field label="Date réelle" hint="Laisser vide si l'étape n'est pas faite">
          <input
            className="input"
            type="date"
            value={actual}
            onChange={(e) => {
              setActual(e.target.value);
              if (e.target.value && status !== 'fait') setStatus('fait');
            }}
          />
        </Field>
        <Field label="Statut">
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            {Object.entries(STEP_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label={`Motif du retard${status === 'en_retard' ? ' (obligatoire)' : ''}`}>
        <textarea className="textarea" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Ex. matière première en rupture, BAT en attente…" />
      </Field>
      {needReason && <span className="small" style={{ color: 'var(--red)' }}>Indiquez le motif du retard.</span>}
    </Modal>
  );
}

// ---------- Lignes ----------
function LinesCard({ lines, showPrices, currency }: { lines: Line[]; showPrices: boolean; currency: string }) {
  if (!lines.length)
    return (
      <section className="card">
        <Empty icon={<Package size={22} />}>Commande sans ligne.</Empty>
      </section>
    );
  const totalCbm = lines.reduce((a, l) => a + (Number(l.cbm) || 0), 0);
  return (
    <section className="card">
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Article</th>
              <th className="num">Commandée</th>
              <th className="num">Produite</th>
              <th className="num">Expédiée</th>
              <th className="num">Reçue</th>
              <th className="num">Volume</th>
              <th className="num">Prix unitaire</th>
              <th className="num">Montant</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const visible = showPrices && 'unit_price' in l;
              const gap = l.qty_received > 0 && l.qty_received !== l.qty_shipped;
              return (
                <tr key={l.id}>
                  <td>
                    <div className="row" style={{ gap: 10 }}>
                      <ApiImage fileId={l.photo_file_id} alt={l.name} />
                      <div className="col" style={{ gap: 0, minWidth: 0 }}>
                        <Link to={`/catalogue/${l.product_id}`} className="strong ellipsis">
                          {l.name}
                        </Link>
                        <span className="muted small mono">{[l.ref, l.ean].filter(Boolean).join(' · ') || 'Sans référence'}</span>
                      </div>
                    </div>
                  </td>
                  <td className="num strong">{fmtNum(l.qty_ordered)}</td>
                  <td className="num">{fmtNum(l.qty_produced)}</td>
                  <td className="num">{fmtNum(l.qty_shipped)}</td>
                  <td className="num">
                    {fmtNum(l.qty_received)}
                    {gap && (
                      <div className="small" style={{ color: 'var(--red)' }}>
                        écart {fmtNum(l.qty_received - l.qty_shipped)}
                      </div>
                    )}
                  </td>
                  <td className="num">{l.cbm == null ? <Missing /> : `${fmtNum(l.cbm, 2)} m³`}</td>
                  <td className="num">{visible ? <Money value={l.unit_price} currency={currency} digits={2} /> : <Reserved />}</td>
                  <td className="num">{visible ? l.unit_price == null ? <Missing /> : fmtMoney(l.unit_price * l.qty_ordered, currency) : <Reserved />}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="strong">Total</td>
              <td className="num strong">{fmtNum(lines.reduce((a, l) => a + l.qty_ordered, 0))}</td>
              <td className="num">{fmtNum(lines.reduce((a, l) => a + l.qty_produced, 0))}</td>
              <td className="num">{fmtNum(lines.reduce((a, l) => a + l.qty_shipped, 0))}</td>
              <td className="num">{fmtNum(lines.reduce((a, l) => a + l.qty_received, 0))}</td>
              <td className="num">{fmtNum(totalCbm, 2)} m³</td>
              <td />
              <td className="num strong">
                {!showPrices ? <Reserved /> : lines.some((l) => l.unit_price == null) ? <Missing what="prix" /> : fmtMoney(lines.reduce((a, l) => a + (l.unit_price ?? 0) * l.qty_ordered, 0), currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

// ---------- Paiements ----------
function PaymentsCard({ detail, onChanged }: { detail: OrderDetail; onChanged: () => void }) {
  const { me } = useAuth();
  const { run, busy } = useAction();
  const [requestOpen, setRequestOpen] = useState(false);
  const { perms, payments, order } = detail;
  const act = async (id: string, action: 'approve' | 'confirm' | 'cancel', ok: string) => {
    const r = await run(() => api.post(`/payments/${id}/${action}`), ok);
    if (r) onChanged();
  };
  const paid = payments.filter((p) => p.status === 'paye').reduce((a, p) => a + Number(p.amount), 0);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="alert blue" role="note">
        <Lock size={18} />
        <span>
          Séparation des responsabilités, contrôlée par le serveur : la personne qui <strong>demande</strong> un paiement ne peut pas le <strong>valider</strong>, et celle qui le valide ne peut pas
          <strong> confirmer</strong> qu'il est payé. Pilot n'émet aucun virement : la confirmation enregistre un paiement fait par la banque.
        </span>
      </div>
      <Card
        title="Paiements"
        icon={<Wallet size={16} />}
        flush
        more={
          perms.requestPayment && !['annule', 'brouillon'].includes(order.status) ? (
            <button className="btn sm primary" onClick={() => setRequestOpen(true)}>
              <Send size={14} /> Demander un paiement
            </button>
          ) : undefined
        }
      >
        {!payments.length ? (
          <Empty icon={<Wallet size={22} />}>Aucun paiement enregistré pour cette commande.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Type</th>
                  <th className="num">Montant</th>
                  <th>Échéance</th>
                  <th>Statut</th>
                  <th>Circuit</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => {
                  const mineRequest = !!me && p.requested_by_name === me.name;
                  const canCancel = !['paye', 'annule'].includes(p.status) && (perms.approvePayment || mineRequest);
                  return (
                    <tr key={p.id}>
                      <td>{PAYMENT_KIND[p.kind] ?? p.kind}</td>
                      <td className="num strong">{fmtMoney(p.amount, p.currency)}</td>
                      <td className="small">
                        {p.due_on ? fmtDate(p.due_on) : <Missing />}
                        {p.due_on && !['paye', 'annule'].includes(p.status) && <div className="muted">{relDays(p.due_on)}</div>}
                      </td>
                      <td>
                        <StatusPill map={PAYMENT_STATUS} value={p.status} />
                      </td>
                      <td className="small">
                        <div>Demandé : {p.requested_by_name ?? '—'}{p.requested_at ? ` · ${fmtDate(p.requested_at)}` : ''}</div>
                        <div className="muted">Validé : {p.approved_by_name ?? '—'}{p.approved_at ? ` · ${fmtDate(p.approved_at)}` : ''}</div>
                        <div className="muted">Payé : {p.confirmed_by_name ?? '—'}{p.paid_at ? ` · ${fmtDate(p.paid_at)}` : ''}</div>
                      </td>
                      <td>
                        <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                          {perms.approvePayment && p.status === 'demande' && (
                            <button className="btn sm" disabled={busy} onClick={() => act(p.id, 'approve', 'Paiement validé.')}>
                              Valider
                            </button>
                          )}
                          {perms.confirmPayment && p.status === 'valide' && (
                            <button className="btn sm success" disabled={busy} onClick={() => act(p.id, 'confirm', 'Paiement confirmé comme payé.')}>
                              Confirmer le paiement
                            </button>
                          )}
                          {canCancel && (
                            <button className="btn sm danger" disabled={busy} onClick={() => act(p.id, 'cancel', 'Paiement annulé.')}>
                              Annuler
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {payments.length > 0 && (
        <p className="muted small" style={{ margin: 0 }}>
          Total confirmé payé : {fmtMoney(paid, order.currency)}
          {detail.totals?.amount != null ? ` sur ${fmtMoney(detail.totals.amount, detail.totals.currency)} commandés` : ''}.
        </p>
      )}
      {requestOpen && <PaymentRequestModal orderId={order.id} currency={order.currency} onClose={() => setRequestOpen(false)} onDone={onChanged} />}
    </div>
  );
}

function PaymentRequestModal({ orderId, currency, onClose, onDone }: { orderId: string; currency: string; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const [kind, setKind] = useState('acompte');
  const [amount, setAmount] = useState('');
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const value = Number(amount.replace(',', '.'));
  const valid = Number.isFinite(value) && value > 0;
  const submit = async () => {
    const r = await run(() => api.post(`/orders/${orderId}/payments`, { kind, amount: value, ...(due ? { due_on: due } : {}), ...(note.trim() ? { note: note.trim() } : {}) }), 'Demande de paiement enregistrée : elle doit être validée par une autre personne.');
    if (r) {
      onDone();
      onClose();
    }
  };
  return (
    <Modal
      title="Demander un paiement"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn primary" onClick={submit} disabled={busy || !valid}>
            Envoyer la demande
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Type">
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(PAYMENT_KIND).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Montant (${currency})`}>
          <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
        </Field>
        <Field label="Échéance">
          <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
      </div>
      <Field label="Note">
        <textarea className="textarea" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <span className="muted small">La devise est celle de la commande. Vous ne pourrez pas valider vous-même cette demande.</span>
    </Modal>
  );
}

// ---------- Documents liés ----------
function OrderDocuments({ orderId }: { orderId: string }) {
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<DocRow[]>(`/documents?entity_type=order&entity_id=${orderId}`);
  const { run } = useAction();
  const open = (fileId: string) =>
    run(async () => {
      const url = await fileUrl(fileId);
      window.open(url, '_blank', 'noopener');
    });
  if (!can('ged.read'))
    return (
      <section className="card">
        <Empty icon={<Lock size={22} />}>Documents réservés aux profils ayant accès à la GED.</Empty>
      </section>
    );
  return (
    <section className="card">
      {error ? (
        <div className="card-body">
          <ErrorBox error={error} retry={reload} />
        </div>
      ) : loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Empty icon={<FileText size={22} />}>Aucun document rattaché à cette commande.</Empty>
      ) : (
        <div className="list">
          {data.map((d) => {
            const exp = d.expires_on ? daysFromToday(d.expires_on) : null;
            return (
              <div key={d.id} className="list-item">
                <FileText size={18} style={{ marginTop: 2, color: 'var(--muted)' }} aria-hidden />
                <div className="col" style={{ gap: 2, flex: 1, minWidth: 0 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <Link to={`/documents?d=${d.id}`} className="title">
                      {d.title}
                    </Link>
                    <StatusPill map={DOC_STATUS} value={d.status} />
                    {d.is_example && <Pill tone="amber">Exemple</Pill>}
                  </div>
                  <span className="meta">
                    {d.type_label} · version {d.current_version}
                    {d.expires_on ? ` · expire le ${fmtDate(d.expires_on)}` : ''}
                    {exp != null && exp < 0 ? ' (expiré)' : ''}
                  </span>
                </div>
                {d.scan_status === 'infecte' ? (
                  <Pill tone="red">Bloqué par l'antivirus</Pill>
                ) : (
                  <button className="btn sm" onClick={() => open(d.file_id)} aria-label={`Ouvrir ${d.title}`}>
                    <ExternalLink size={14} /> Ouvrir
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ====================================================================================================
// Composants réutilisés par Logistique et Fournisseurs
// ====================================================================================================
interface CommentRow {
  id: string;
  body: string;
  visibility: 'interne' | 'partenaire';
  created_at: string;
  edited_at: string | null;
  author: string;
  author_external: boolean;
  author_org: string;
}

/** Fil d'échanges d'un élément. Les partenaires ne voient et n'écrivent que des messages « partenaire » (règle serveur). */
export function CommentsThread({ entityType, entityId, allowPartner, labels }: { entityType: string; entityId: string; allowPartner?: boolean; labels?: { title: string; placeholder: string; send: string; empty: string } }) {
  const { me } = useAuth();
  const { data, error, loading, reload } = useApi<{ comments: CommentRow[] }>(`/comments?entity_type=${entityType}&entity_id=${entityId}`);
  const { run, busy } = useAction();
  const [body, setBody] = useState('');
  const [visibility, setVisibility] = useState<'interne' | 'partenaire'>('interne');
  const external = !!me?.external;
  const L = labels ?? { title: 'Échanges', placeholder: 'Écrire un message…', send: 'Envoyer', empty: 'Aucun échange pour l’instant.' };
  const send = async () => {
    const text = body.trim();
    if (!text) return;
    const r = await run(() => api.post('/comments', { entity_type: entityType, entity_id: entityId, body: text, visibility: external ? 'partenaire' : visibility }));
    if (r) {
      setBody('');
      reload();
    }
  };
  return (
    <Card title={L.title} icon={<MessageSquare size={16} />}>
      {error ? (
        <ErrorBox error={error} retry={reload} />
      ) : loading && !data ? (
        <Loading rows={2} />
      ) : !data?.comments.length ? (
        <p className="muted" style={{ margin: 0 }}>
          {L.empty}
        </p>
      ) : (
        <div className="col" style={{ gap: 12 }}>
          {data.comments.map((c) => (
            <div key={c.id} className="col" style={{ gap: 4, padding: '10px 12px', borderRadius: 10, background: c.visibility === 'partenaire' ? 'var(--primary-soft)' : 'var(--surface-2)', border: '1px solid var(--border)' }}>
              <div className="row wrap small" style={{ gap: 6 }}>
                <span className="strong">{c.author}</span>
                <span className="muted">{c.author_org}</span>
                {!external && <Pill tone={c.visibility === 'partenaire' ? 'blue' : ''}>{c.visibility === 'partenaire' ? 'Visible du partenaire' : 'Interne'}</Pill>}
                <span className="spacer" />
                <span className="muted" title={fmtDateTime(c.created_at)}>
                  {timeAgo(c.created_at)}
                </span>
              </div>
              <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.body}</div>
            </div>
          ))}
        </div>
      )}
      <div className="col" style={{ gap: 8, marginTop: 14 }}>
        <textarea className="textarea" aria-label={L.placeholder} placeholder={L.placeholder} value={body} maxLength={8000} onChange={(e) => setBody(e.target.value)} />
        <div className="row wrap" style={{ gap: 8 }}>
          {!external && allowPartner && (
            <div className="seg" role="group" aria-label="Visibilité du message">
              <button className={visibility === 'interne' ? 'on' : ''} onClick={() => setVisibility('interne')} aria-pressed={visibility === 'interne'}>
                Interne
              </button>
              <button className={visibility === 'partenaire' ? 'on' : ''} onClick={() => setVisibility('partenaire')} aria-pressed={visibility === 'partenaire'}>
                Visible du partenaire
              </button>
            </div>
          )}
          <span className="spacer" />
          <button className="btn primary sm" onClick={send} disabled={busy || !body.trim()}>
            <Send size={14} /> {L.send}
          </button>
        </div>
      </div>
    </Card>
  );
}

const ACTION_LABEL: Record<string, string> = {
  'commande.validation': 'Validation de la commande',
  'commande.planning': 'Mise à jour du planning',
  'commande.signee': 'Commande signée',
  'paiement.demande': 'Demande de paiement',
  'paiement.approve': 'Paiement validé',
  'paiement.confirm': 'Paiement confirmé',
  'paiement.cancel': 'Paiement annulé',
  'portail.commande_confirmee': 'Confirmée par le fournisseur',
  'portail.production': 'Avancement déclaré par le fournisseur',
  'conteneur.modifie': 'Conteneur modifié',
  commentaire: 'Message',
};

function summarize(changes: Record<string, unknown> | null): string {
  if (!changes) return '';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(changes)) {
    if (v && typeof v === 'object' && 'avant' in (v as object) && 'apres' in (v as object)) {
      const x = v as { avant: unknown; apres: unknown };
      parts.push(`${k} : ${fmtVal(x.avant)} → ${fmtVal(x.apres)}`);
    } else if (v != null && typeof v !== 'object') parts.push(`${k} : ${String(v)}`);
    if (parts.length >= 4) break;
  }
  return parts.join(' · ');
}
const fmtVal = (v: unknown) => (v == null || v === '' ? '∅' : typeof v === 'object' ? '…' : String(v));

/** Historique d'un élément (journal d'audit ; les champs sensibles sont retirés par le serveur selon les droits) */
export function HistoryList({ entityType, entityId }: { entityType: string; entityId: string }) {
  const { data, error, loading, reload } = useApi<{ history: { at: string; user_label: string; action: string; changes: Record<string, unknown> | null }[] }>(`/history?entity_type=${entityType}&entity_id=${entityId}`);
  return (
    <Card title="Historique" icon={<History size={16} />} flush>
      {error ? (
        <div className="card-body">
          <ErrorBox error={error} retry={reload} />
        </div>
      ) : loading && !data ? (
        <Loading />
      ) : !data?.history.length ? (
        <Empty icon={<History size={22} />}>Aucune action enregistrée.</Empty>
      ) : (
        <div className="list">
          {data.history.map((h, i) => (
            <div key={i} className="list-item">
              <div className="col" style={{ gap: 2, minWidth: 0 }}>
                <span className="title">{ACTION_LABEL[h.action] ?? h.action}</span>
                <span className="meta">
                  {h.user_label} · {fmtDateTime(h.at)}
                </span>
                {summarize(h.changes) && <span className="meta" style={{ overflowWrap: 'anywhere' }}>{summarize(h.changes)}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
