/**
 * Logistique : conteneurs et arrivages. Même écran pour l'équipe JONAS, le transitaire (ses dossiers uniquement)
 * et le fournisseur (conteneurs de ses commandes) ; le périmètre est appliqué par le serveur.
 * Libellés FR / EN / ZH pour les partenaires. Modification avec contrôle de version (409 si conflit).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Anchor, CalendarClock, CheckCircle2, Container, MapPin, Package, Pencil, Search, Ship, Truck } from 'lucide-react';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { CONTAINER_STATUS, daysFromToday, fmtDate, fmtDateTime, fmtMoney, fmtNum, relDays } from '../format';
import { Card, Drawer, Empty, ErrorBox, Field, Loading, Missing, Pill, Reserved, Tabs, useApi, useToast } from '../ui';
import { CommentsThread, HistoryList } from './Orders';

// ====================================================================================================
// Libellés (les partenaires lisent l'écran dans leur langue)
// ====================================================================================================
type Lang = 'fr' | 'en' | 'zh';
const DICT = {
  title: { fr: 'Logistique', en: 'Shipments', zh: '物流' },
  subtitle: { fr: 'Conteneurs, bookings et arrivages.', en: 'Containers, bookings and arrivals.', zh: '集装箱、订舱与到港。' },
  subtitleForwarder: { fr: 'Vos dossiers de transport pour JONAS.', en: 'Your shipping files for JONAS.', zh: '您为 JONAS 处理的运输单据。' },
  subtitleSupplier: { fr: 'Conteneurs de vos commandes JONAS.', en: 'Containers for your JONAS orders.', zh: '您 JONAS 订单的集装箱。' },
  table: { fr: 'Tableau', en: 'Table', zh: '列表' },
  arrivals: { fr: 'Arrivages', en: 'Arrivals', zh: '到港计划' },
  atSea: { fr: 'En mer', en: 'At sea', zh: '海运中' },
  next7: { fr: 'Arrivées sous 7 jours', en: 'Arriving within 7 days', zh: '7 天内到港' },
  late: { fr: 'ETA dépassée', en: 'ETA passed', zh: '已过预计到港日' },
  toBook: { fr: 'À booker / planifier', en: 'To book / plan', zh: '待订舱 / 待计划' },
  search: { fr: 'Code, n° de conteneur, booking, navire, commande…', en: 'Code, container no., booking, vessel, order…', zh: '编号、箱号、订舱号、船名、订单…' },
  allStatus: { fr: 'Tous les statuts', en: 'All statuses', zh: '全部状态' },
  allForwarders: { fr: 'Tous les transitaires', en: 'All forwarders', zh: '全部货代' },
  hideDone: { fr: 'Masquer les conteneurs réceptionnés', en: 'Hide received containers', zh: '隐藏已收货的集装箱' },
  clear: { fr: 'Effacer les filtres', en: 'Clear filters', zh: '清除筛选' },
  none: { fr: 'Aucun conteneur ne correspond à ces critères.', en: 'No container matches these criteria.', zh: '没有符合条件的集装箱。' },
  container: { fr: 'Conteneur', en: 'Container', zh: '集装箱' },
  status: { fr: 'Statut', en: 'Status', zh: '状态' },
  orders: { fr: 'Commandes', en: 'Orders', zh: '订单' },
  booking: { fr: 'Booking · compagnie', en: 'Booking · carrier', zh: '订舱号 · 船公司' },
  route: { fr: 'Trajet', en: 'Route', zh: '航线' },
  loading: { fr: 'Chargement', en: 'Loading', zh: '装柜' },
  qty: { fr: 'Pièces', en: 'Pieces', zh: '件数' },
  warehouse: { fr: 'Entrepôt', en: 'Warehouse', zh: '仓库' },
  numberMissing: { fr: 'N° non communiqué', en: 'No. not provided', zh: '箱号未提供' },
  missing: { fr: 'Manquant', en: 'Missing', zh: '缺失' },
  actual: { fr: 'réel', en: 'actual', zh: '实际' },
  bucketLate: { fr: 'ETA dépassée, pas encore arrivé', en: 'ETA passed, not yet arrived', zh: '已过预计到港日，尚未到港' },
  bucketWeek: { fr: 'Cette semaine (≤ 7 jours)', en: 'This week (≤ 7 days)', zh: '本周（≤ 7 天）' },
  bucketMonth: { fr: 'Dans le mois (8 à 30 jours)', en: 'This month (8–30 days)', zh: '本月（8–30 天）' },
  bucketLater: { fr: 'Plus tard', en: 'Later', zh: '更晚' },
  bucketNoEta: { fr: 'Sans ETA', en: 'No ETA', zh: '无预计到港日' },
  arrivalsNote: { fr: 'Conteneurs non encore livrés, classés par date d’arrivée prévue (ETA réelle si connue).', en: 'Containers not yet delivered, sorted by expected arrival (actual ETA if known).', zh: '尚未交付的集装箱，按预计到港日排序（如有实际日期则以实际为准）。' },
  infos: { fr: 'Informations', en: 'Details', zh: '信息' },
  content: { fr: 'Contenu', en: 'Content', zh: '装箱内容' },
  events: { fr: 'Suivi', en: 'Tracking', zh: '跟踪' },
  exchanges: { fr: 'Échanges', en: 'Messages', zh: '沟通' },
  history: { fr: 'Historique', en: 'History', zh: '历史' },
  number: { fr: 'N° de conteneur', en: 'Container no.', zh: '箱号' },
  size: { fr: 'Taille', en: 'Size', zh: '尺寸' },
  bookingNo: { fr: 'N° de booking', en: 'Booking no.', zh: '订舱号' },
  carrier: { fr: 'Compagnie maritime', en: 'Carrier', zh: '船公司' },
  vessel: { fr: 'Navire', en: 'Vessel', zh: '船名' },
  pol: { fr: 'Port de chargement', en: 'Port of loading', zh: '起运港' },
  pod: { fr: 'Port d’arrivée', en: 'Port of discharge', zh: '目的港' },
  loadingOn: { fr: 'Date de chargement', en: 'Loading date', zh: '装柜日期' },
  etd: { fr: 'ETD prévue', en: 'Planned ETD', zh: '预计开船' },
  eta: { fr: 'ETA prévue', en: 'Planned ETA', zh: '预计到港' },
  etdActual: { fr: 'ETD réelle', en: 'Actual ETD', zh: '实际开船' },
  etaActual: { fr: 'ETA réelle', en: 'Actual ETA', zh: '实际到港' },
  volume: { fr: 'Volume · poids', en: 'Volume · weight', zh: '体积 · 重量' },
  cost: { fr: 'Coût transport (prévu / réel)', en: 'Freight cost (planned / actual)', zh: '运费（预计 / 实际）' },
  edit: { fr: 'Modifier', en: 'Edit', zh: '修改' },
  save: { fr: 'Enregistrer', en: 'Save', zh: '保存' },
  cancel: { fr: 'Annuler', en: 'Cancel', zh: '取消' },
  saved: { fr: 'Conteneur mis à jour.', en: 'Container updated.', zh: '集装箱已更新。' },
  nothing: { fr: 'Aucune modification à enregistrer.', en: 'Nothing to save.', zh: '没有需要保存的修改。' },
  conflict: { fr: 'Quelqu’un a modifié ce conteneur pendant votre saisie. Les données à jour ont été rechargées : vérifiez-les puis recommencez.', en: 'Someone changed this container while you were editing. The latest data has been reloaded: check it and try again.', zh: '您编辑期间他人已修改此集装箱。已重新加载最新数据，请核对后重试。' },
  numberFormat: { fr: '4 lettres + 7 chiffres, ex. TLLU5924359', en: '4 letters + 7 digits, e.g. TLLU5924359', zh: '4 个字母 + 7 位数字，例如 TLLU5924359' },
  receptionInternal: { fr: 'La réception est validée par l’entrepôt JONAS.', en: 'Reception is confirmed by the JONAS warehouse.', zh: '收货由 JONAS 仓库确认。' },
  noLines: { fr: 'Contenu non encore déclaré.', en: 'Content not declared yet.', zh: '尚未申报装箱内容。' },
  noEvents: { fr: 'Aucun événement de suivi.', en: 'No tracking event.', zh: '暂无跟踪记录。' },
  product: { fr: 'Article', en: 'Item', zh: '产品' },
  order: { fr: 'Commande', en: 'Order', zh: '订单' },
  cartons: { fr: 'Cartons', en: 'Cartons', zh: '箱数' },
  total: { fr: 'Total', en: 'Total', zh: '合计' },
  writeMsg: { fr: 'Écrire un message à l’équipe JONAS…', en: 'Write a message to the JONAS team…', zh: '给 JONAS 团队留言…' },
  writeMsgInternal: { fr: 'Écrire un message…', en: 'Write a message…', zh: '留言…' },
  send: { fr: 'Envoyer', en: 'Send', zh: '发送' },
  noMsg: { fr: 'Aucun échange pour l’instant.', en: 'No message yet.', zh: '暂无消息。' },
  shown: { fr: 'conteneur(s) affiché(s)', en: 'container(s) shown', zh: '个集装箱' },
  source: { fr: 'source', en: 'source', zh: '来源' },
} as const;
type DKey = keyof typeof DICT;

const STATUS_I18N: Record<string, { en: string; zh: string }> = {
  a_planifier: { en: 'To plan', zh: '待计划' },
  a_booker: { en: 'To book', zh: '待订舱' },
  booke: { en: 'Booked', zh: '已订舱' },
  charge: { en: 'Loaded', zh: '已装柜' },
  en_transit: { en: 'At sea', zh: '海运中' },
  arrive: { en: 'Arrived at port', zh: '已到港' },
  dedouane: { en: 'Customs cleared', zh: '已清关' },
  livre: { en: 'Delivered', zh: '已送达' },
  receptionne: { en: 'Received', zh: '已收货' },
};
const STATUS_ORDER = ['a_planifier', 'a_booker', 'booke', 'charge', 'en_transit', 'arrive', 'dedouane', 'livre', 'receptionne'];
const ARRIVED = ['arrive', 'dedouane', 'livre', 'receptionne'];
const DONE = ['livre', 'receptionne'];
const LOCALE: Record<Lang, string> = { fr: 'fr-FR', en: 'en-GB', zh: 'zh-CN' };

function useLang() {
  const { me } = useAuth();
  const lang: Lang = me?.external ? (me.locale ?? 'fr') : 'fr';
  const t = (k: DKey) => DICT[k][lang] ?? DICT[k].fr;
  const statusLabel = (s: string) => (lang === 'fr' ? (CONTAINER_STATUS[s]?.label ?? s) : (STATUS_I18N[s]?.[lang] ?? s));
  /** Dates : format court dans la langue du lecteur, fuseau Paris */
  const date = (d?: string | null) => {
    if (!d) return '—';
    if (lang === 'fr') return fmtDate(d);
    const dt = new Date(d.length === 10 ? `${d}T12:00:00` : d);
    return Number.isNaN(dt.getTime()) ? d : new Intl.DateTimeFormat(LOCALE[lang], { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Europe/Paris' }).format(dt);
  };
  const rel = (d?: string | null) => {
    const n = daysFromToday(d);
    if (n == null) return '';
    if (lang === 'fr') return relDays(d);
    if (lang === 'en') return n === 0 ? 'today' : n > 0 ? `in ${n} d` : `${-n} d ago`;
    return n === 0 ? '今天' : n > 0 ? `${n} 天后` : `${-n} 天前`;
  };
  return { lang, t, statusLabel, date, rel, me };
}

// ====================================================================================================
// Types
// ====================================================================================================
interface ContainerRow {
  id: string;
  code: string;
  number: string | null;
  size: string | null;
  status: string;
  booking_no: string | null;
  carrier: string | null;
  vessel: string | null;
  pol: string | null;
  pod: string | null;
  loading_on: string | null;
  etd: string | null;
  eta: string | null;
  etd_actual: string | null;
  eta_actual: string | null;
  warehouse: string | null;
  forwarder: string | null;
  row_version: number;
  orders: string | null;
  qty: number;
}
interface ContainerDetail {
  container: ContainerRow & { cbm: string | null; weight_kg: string | null; cost_planned: string | null; cost_actual: string | null; cost_currency: string | null; final_destination: string | null; is_demo: boolean };
  lines: { qty: number; cartons: number | null; order_code: string; order_id: string; ref: string | null; name: string; product_id: string }[];
  events: { id: string; at: string; code: string | null; label: string; location: string | null; source: string | null }[];
  canEdit: boolean;
}
const effEta = (c: { eta: string | null; eta_actual: string | null }) => c.eta_actual ?? c.eta;

// ====================================================================================================
// Page
// ====================================================================================================
export function LogisticsPage() {
  const { t, statusLabel, me, date } = useLang();
  const [sp, setSp] = useSearchParams();
  const view = sp.get('vue') === 'arrivages' ? 'arrivages' : 'tableau';
  const status = sp.get('statut') ?? '';
  const forwarder = sp.get('transitaire') ?? '';
  const hideDone = sp.get('tous') !== '1';
  const openId = sp.get('c');
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useApi<{ containers: ContainerRow[] }>('/containers');
  const external = !!me?.external;

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(sp);
    if (v) next.set(k, v);
    else next.delete(k);
    setSp(next, { replace: k !== 'c' });
  };

  const all = data?.containers ?? [];
  const forwarders = useMemo(() => [...new Set(all.map((c) => c.forwarder).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'fr')), [all]);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter((c) => {
      if (status && c.status !== status) return false;
      if (!status && hideDone && c.status === 'receptionne') return false;
      if (forwarder && c.forwarder !== forwarder) return false;
      if (!needle) return true;
      return [c.code, c.number, c.booking_no, c.vessel, c.carrier, c.orders, c.pod, c.pol].some((v) => v && v.toLowerCase().includes(needle));
    });
  }, [all, q, status, forwarder, hideDone]);

  const kpi = useMemo(() => {
    let atSea = 0;
    let next7 = 0;
    let late = 0;
    let toBook = 0;
    for (const c of all) {
      if (c.status === 'en_transit') atSea++;
      if (c.status === 'a_booker' || c.status === 'a_planifier') toBook++;
      const n = daysFromToday(effEta(c));
      if (n != null && !ARRIVED.includes(c.status)) {
        if (n < 0) late++;
        else if (n <= 7) next7++;
      }
    }
    return { atSea, next7, late, toBook };
  }, [all]);

  const orderLink = (code: string, id?: string) => {
    if (!id) return code;
    if (!external) return <Link to={`/commandes/${id}`}>{code}</Link>;
    if (me?.supplierId) return <Link to={`/portail/commandes/${id}`}>{code}</Link>;
    return code;
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('title')}</h1>
          <div className="sub">{external ? (me?.forwarderId ? t('subtitleForwarder') : t('subtitleSupplier')) : t('subtitle')}</div>
        </div>
        <div className="actions">
          <div className="seg" role="group" aria-label={t('title')}>
            <button className={view === 'tableau' ? 'on' : ''} aria-pressed={view === 'tableau'} onClick={() => setParam('vue', null)}>
              {t('table')}
            </button>
            <button className={view === 'arrivages' ? 'on' : ''} aria-pressed={view === 'arrivages'} onClick={() => setParam('vue', 'arrivages')}>
              {t('arrivals')}
            </button>
          </div>
        </div>
      </div>

      <div className="grid g4">
        <Kpi label={t('atSea')} value={kpi.atSea} icon={<Ship size={18} />} tone="var(--sky)" on={status === 'en_transit'} onClick={() => setParam('statut', status === 'en_transit' ? null : 'en_transit')} />
        <Kpi label={t('next7')} value={kpi.next7} icon={<CalendarClock size={18} />} tone="var(--primary)" onClick={() => setParam('vue', 'arrivages')} />
        <Kpi label={t('late')} value={kpi.late} icon={<AlertTriangle size={18} />} tone="var(--red)" onClick={() => setParam('vue', 'arrivages')} />
        <Kpi label={t('toBook')} value={kpi.toBook} icon={<Anchor size={18} />} tone="var(--amber)" on={status === 'a_booker'} onClick={() => setParam('statut', status === 'a_booker' ? null : 'a_booker')} />
      </div>

      {view === 'tableau' && (
        <div className="toolbar">
          <div className="row" style={{ position: 'relative', flex: '1 1 260px', maxWidth: 400 }}>
            <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} aria-hidden />
            <input className="input" style={{ paddingLeft: 32 }} placeholder={t('search')} aria-label={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="select" aria-label={t('status')} value={status} onChange={(e) => setParam('statut', e.target.value || null)}>
            <option value="">{t('allStatus')}</option>
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
          {!external && forwarders.length > 1 && (
            <select className="select" aria-label={t('allForwarders')} value={forwarder} onChange={(e) => setParam('transitaire', e.target.value || null)}>
              <option value="">{t('allForwarders')}</option>
              {forwarders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          )}
          {!status && (
            <label className="row small" style={{ gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={hideDone} onChange={(e) => setParam('tous', e.target.checked ? null : '1')} />
              {t('hideDone')}
            </label>
          )}
          {(q || status || forwarder) && (
            <button
              className="btn ghost sm"
              onClick={() => {
                setQ('');
                const next = new URLSearchParams();
                if (openId) next.set('c', openId);
                setSp(next, { replace: true });
              }}
            >
              {t('clear')}
            </button>
          )}
        </div>
      )}

      {error ? (
        <ErrorBox error={error} retry={reload} />
      ) : loading && !data ? (
        <section className="card">
          <Loading rows={6} />
        </section>
      ) : view === 'tableau' ? (
        <>
          <section className="card">
            {!rows.length ? (
              <Empty icon={<Container size={22} />}>{t('none')}</Empty>
            ) : (
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>{t('container')}</th>
                      <th>{t('status')}</th>
                      <th>{t('orders')}</th>
                      <th>{t('booking')}</th>
                      <th>{t('route')}</th>
                      <th>{t('loading')}</th>
                      <th>ETD</th>
                      <th>ETA</th>
                      <th className="num">{t('qty')}</th>
                      {!external && <th>{t('warehouse')}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr key={c.id} className="clickable" onClick={() => setParam('c', c.id)} aria-selected={openId === c.id}>
                        <td>
                          <button className="btn ghost sm strong" style={{ padding: 0, height: 'auto' }} onClick={(e) => {
                              e.stopPropagation();
                              setParam('c', c.id);
                            }}>
                            {c.code}
                          </button>
                          <div className="muted small mono">{c.number ?? t('numberMissing')}</div>
                          {!external && c.forwarder && <div className="muted small">{c.forwarder}</div>}
                        </td>
                        <td>
                          <StatusTag status={c.status} />
                        </td>
                        <td className="small" style={{ maxWidth: 180 }}>
                          {c.orders ?? <span className="muted">—</span>}
                        </td>
                        <td className="small">
                          {c.booking_no ?? <Missing />}
                          <div className="muted">{[c.carrier, c.vessel].filter(Boolean).join(' · ')}</div>
                        </td>
                        <td className="small">{c.pol || c.pod ? `${c.pol ?? '?'} → ${c.pod ?? '?'}` : <span className="muted">—</span>}</td>
                        <td className="small">{date(c.loading_on)}</td>
                        <td className="small">
                          <DateCell planned={c.etd} actual={c.etd_actual} />
                        </td>
                        <td className="small">
                          <DateCell planned={c.eta} actual={c.eta_actual} showRel={!ARRIVED.includes(c.status)} />
                        </td>
                        <td className="num">{fmtNum(c.qty)}</td>
                        {!external && <td className="small">{c.warehouse ?? <span className="muted">—</span>}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <p className="muted small" style={{ margin: 0 }}>
            {rows.length} {t('shown')}
          </p>
        </>
      ) : (
        <ArrivalsView rows={all} onOpen={(id) => setParam('c', id)} />
      )}

      {openId && <ContainerDrawer id={openId} onClose={() => setParam('c', null)} onChanged={reload} orderLink={orderLink} />}
    </div>
  );
}

function Kpi({ label, value, icon, tone, onClick, on }: { label: string; value: number; icon: ReactNode; tone: string; onClick?: () => void; on?: boolean }) {
  return (
    <button className="card kpi" onClick={onClick} aria-pressed={!!on} style={{ textAlign: 'left', cursor: 'pointer', borderColor: on ? 'var(--primary)' : undefined, font: 'inherit', color: 'inherit' }}>
      <div className="kpi-label">
        {label}
        <span className="kpi-icon" style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }}>
          {icon}
        </span>
      </div>
      <div className="kpi-value">{fmtNum(value)}</div>
    </button>
  );
}

function StatusTag({ status }: { status: string }) {
  const { statusLabel } = useLang();
  return <Pill tone={CONTAINER_STATUS[status]?.tone ?? ''}>{statusLabel(status)}</Pill>;
}

function DateCell({ planned, actual, showRel }: { planned: string | null; actual: string | null; showRel?: boolean }) {
  const { t, date, rel } = useLang();
  if (actual)
    return (
      <>
        <span className="strong">{date(actual)}</span> <span className="muted">({t('actual')})</span>
        {planned && planned !== actual && <div className="muted">{date(planned)}</div>}
      </>
    );
  if (!planned) return <span className="muted">—</span>;
  const n = daysFromToday(planned);
  return (
    <>
      {date(planned)}
      {showRel && <div style={{ color: n != null && n < 0 ? 'var(--red)' : 'var(--muted)' }}>{rel(planned)}</div>}
    </>
  );
}

// ---------- Vue arrivages ----------
function ArrivalsView({ rows, onOpen }: { rows: ContainerRow[]; onOpen: (id: string) => void }) {
  const { t, date, rel } = useLang();
  const buckets = useMemo(() => {
    const b: Record<'late' | 'week' | 'month' | 'later' | 'none', ContainerRow[]> = { late: [], week: [], month: [], later: [], none: [] };
    for (const c of rows) {
      if (DONE.includes(c.status)) continue;
      const n = daysFromToday(effEta(c));
      if (n == null) b.none.push(c);
      else if (n < 0) {
        // ETA passée : en retard tant que le conteneur n'est pas arrivé ; arrivé au port / dédouané → « cette semaine » (livraison à suivre)
        if (ARRIVED.includes(c.status)) b.week.push(c);
        else b.late.push(c);
      } else if (n <= 7) b.week.push(c);
      else if (n <= 30) b.month.push(c);
      else b.later.push(c);
    }
    const byEta = (a: ContainerRow, z: ContainerRow) => (effEta(a) ?? '9999').localeCompare(effEta(z) ?? '9999');
    for (const k of Object.keys(b) as (keyof typeof b)[]) b[k].sort(byEta);
    return b;
  }, [rows]);
  const groups: { key: keyof typeof buckets; label: string; tone: string }[] = [
    { key: 'late', label: t('bucketLate'), tone: 'var(--red)' },
    { key: 'week', label: t('bucketWeek'), tone: 'var(--primary)' },
    { key: 'month', label: t('bucketMonth'), tone: 'var(--sky)' },
    { key: 'later', label: t('bucketLater'), tone: 'var(--muted)' },
    { key: 'none', label: t('bucketNoEta'), tone: 'var(--amber)' },
  ];
  const total = groups.reduce((a, g) => a + buckets[g.key].length, 0);
  if (!total)
    return (
      <section className="card">
        <Empty icon={<Ship size={22} />}>{t('none')}</Empty>
      </section>
    );
  return (
    <div className="col" style={{ gap: 16 }}>
      <p className="muted small" style={{ margin: 0 }}>
        {t('arrivalsNote')}
      </p>
      <div className="grid g2">
        {groups
          .filter((g) => buckets[g.key].length)
          .map((g) => (
            <Card
              key={g.key}
              flush
              title={
                <span className="row" style={{ gap: 8 }}>
                  <span style={{ width: 10, height: 10, borderRadius: '50%', background: g.tone, display: 'inline-block' }} aria-hidden />
                  {g.label}
                </span>
              }
              more={<Pill>{buckets[g.key].length}</Pill>}
            >
              <div className="list">
                {buckets[g.key].map((c) => {
                  const eta = effEta(c);
                  return (
                    <button key={c.id} className="list-item" style={{ width: '100%', textAlign: 'left', background: 'transparent', border: 0, borderBottom: '1px solid var(--border)', cursor: 'pointer', font: 'inherit' }} onClick={() => onOpen(c.id)}>
                      <Container size={18} style={{ marginTop: 2, color: 'var(--muted)', flex: 'none' }} aria-hidden />
                      <div className="col" style={{ gap: 2, flex: 1, minWidth: 0 }}>
                        <div className="row wrap" style={{ gap: 6 }}>
                          <span className="title">{c.code}</span>
                          <span className="muted small mono">{c.number ?? t('numberMissing')}</span>
                          <StatusTag status={c.status} />
                        </div>
                        <span className="meta ellipsis">
                          {[c.orders, c.pod && `→ ${c.pod}`, c.vessel].filter(Boolean).join(' · ') || '—'}
                        </span>
                      </div>
                      <div className="col" style={{ gap: 0, alignItems: 'flex-end', flex: 'none' }}>
                        <span className="strong small">{eta ? date(eta) : t('missing')}</span>
                        {eta && <span className="small muted">{rel(eta)}</span>}
                        <span className="small muted">
                          {fmtNum(c.qty)} {t('qty').toLowerCase()}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>
          ))}
      </div>
    </div>
  );
}

// ====================================================================================================
// Fiche conteneur (tiroir)
// ====================================================================================================
type DTab = 'infos' | 'contenu' | 'suivi' | 'echanges' | 'historique';

function ContainerDrawer({ id, onClose, onChanged, orderLink }: { id: string; onClose: () => void; onChanged: () => void; orderLink: (code: string, id?: string) => ReactNode }) {
  const { t, date, me } = useLang();
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<ContainerDetail>(`/containers/${id}`);
  const [tab, setTab] = useState<DTab>('infos');
  const [editing, setEditing] = useState(false);
  const external = !!me?.external;
  useEffect(() => {
    setTab('infos');
    setEditing(false);
  }, [id]);

  const c = data?.container;
  const title = c ? (
    <span className="row" style={{ gap: 8 }}>
      {c.code}
      <StatusTag status={c.status} />
    </span>
  ) : (
    t('container')
  );
  const showCost = !external && (can('logistique.write') || can('finance.read'));

  return (
    <Drawer title={title} onClose={onClose}>
      {error ? (
        <ErrorBox error={error} retry={reload} />
      ) : loading && !data ? (
        <Loading rows={6} />
      ) : !data || !c ? null : (
        <div className="col" style={{ gap: 14 }}>
          {c.is_demo && !external && <Pill tone="amber">Donnée de démonstration</Pill>}
          <Tabs<DTab>
            value={tab}
            onChange={(k) => {
              setTab(k);
              setEditing(false);
            }}
            tabs={[
              { key: 'infos', label: t('infos') },
              { key: 'contenu', label: t('content'), count: data.lines.length },
              { key: 'suivi', label: t('events'), count: data.events.length },
              { key: 'echanges', label: t('exchanges') },
              { key: 'historique', label: t('history'), hidden: external },
            ]}
          />

          {tab === 'infos' &&
            (editing ? (
              <ContainerForm
                detail={data}
                onCancel={() => setEditing(false)}
                onSaved={() => {
                  setEditing(false);
                  reload();
                  onChanged();
                }}
                onConflict={() => {
                  reload();
                  onChanged();
                }}
              />
            ) : (
              <>
                {data.canEdit && (
                  <div className="row">
                    <span className="spacer" />
                    <button className="btn sm" onClick={() => setEditing(true)}>
                      <Pencil size={14} /> {t('edit')}
                    </button>
                  </div>
                )}
                <dl className="kv">
                  <dt>{t('number')}</dt>
                  <dd className="mono">{c.number ?? <MissingL />}</dd>
                  <dt>{t('size')}</dt>
                  <dd>{c.size ?? <MissingL />}</dd>
                  <dt>{t('bookingNo')}</dt>
                  <dd>{c.booking_no ?? <MissingL />}</dd>
                  <dt>{t('carrier')}</dt>
                  <dd>{c.carrier ?? <MissingL />}</dd>
                  <dt>{t('vessel')}</dt>
                  <dd>{c.vessel ?? <MissingL />}</dd>
                  <dt>{t('pol')}</dt>
                  <dd>{c.pol ?? <MissingL />}</dd>
                  <dt>{t('pod')}</dt>
                  <dd>{c.pod ?? <MissingL />}</dd>
                  <dt>{t('loadingOn')}</dt>
                  <dd>{c.loading_on ? date(c.loading_on) : <MissingL />}</dd>
                  <dt>{t('etd')}</dt>
                  <dd>{c.etd ? date(c.etd) : <MissingL />}</dd>
                  <dt>{t('etdActual')}</dt>
                  <dd>{c.etd_actual ? date(c.etd_actual) : <span className="muted">—</span>}</dd>
                  <dt>{t('eta')}</dt>
                  <dd>{c.eta ? date(c.eta) : <MissingL />}</dd>
                  <dt>{t('etaActual')}</dt>
                  <dd>{c.eta_actual ? date(c.eta_actual) : <span className="muted">—</span>}</dd>
                  <dt>{t('volume')}</dt>
                  <dd>
                    {c.cbm != null ? `${fmtNum(c.cbm, 2)} m³` : '—'} · {c.weight_kg != null ? `${fmtNum(c.weight_kg)} kg` : '—'}
                  </dd>
                  {!external && (
                    <>
                      <dt>{t('warehouse')}</dt>
                      <dd>{data.container.warehouse ?? (c.final_destination || <Missing />)}</dd>
                      <dt>{t('cost')}</dt>
                      <dd>
                        {showCost ? (
                          <>
                            {c.cost_planned != null ? fmtMoney(c.cost_planned, c.cost_currency ?? 'USD') : <Missing />} / {c.cost_actual != null ? fmtMoney(c.cost_actual, c.cost_currency ?? 'USD') : <span className="muted">—</span>}
                          </>
                        ) : (
                          <Reserved />
                        )}
                      </dd>
                    </>
                  )}
                </dl>
              </>
            ))}

          {tab === 'contenu' && <ContentList lines={data.lines} orderLink={orderLink} />}

          {tab === 'suivi' &&
            (!data.events.length ? (
              <p className="muted" style={{ margin: 0 }}>
                {t('noEvents')}
              </p>
            ) : (
              <div className="timeline">
                {data.events.map((e, i) => (
                  <div key={e.id} className="tl-item">
                    <span className={`tl-dot ${i === data.events.length - 1 ? 'now' : 'done'}`} aria-hidden>
                      {i === data.events.length - 1 ? <MapPin size={12} /> : <CheckCircle2 size={13} />}
                    </span>
                    <div className="col" style={{ gap: 2, minWidth: 0 }}>
                      <span className="strong">{e.code && STATUS_ORDER.includes(e.code) ? <StatusTag status={e.code} /> : e.label}</span>
                      <span className="muted small">
                        {fmtDateTime(e.at)}
                        {e.location ? ` · ${e.location}` : ''}
                        {e.source ? ` · ${t('source')} : ${e.source}` : ''}
                      </span>
                    </div>
                    <span />
                  </div>
                ))}
              </div>
            ))}

          {tab === 'echanges' && (
            <CommentsThread
              entityType="container"
              entityId={c.id}
              allowPartner
              labels={{ title: t('exchanges'), placeholder: external ? t('writeMsg') : t('writeMsgInternal'), send: t('send'), empty: t('noMsg') }}
            />
          )}
          {tab === 'historique' && !external && <HistoryList entityType="container" entityId={c.id} />}
        </div>
      )}
    </Drawer>
  );
}

function MissingL() {
  const { t } = useLang();
  return <span className="missing">{t('missing')}</span>;
}

function ContentList({ lines, orderLink }: { lines: ContainerDetail['lines']; orderLink: (code: string, id?: string) => ReactNode }) {
  const { t, me } = useLang();
  const { can } = useAuth();
  if (!lines.length)
    return (
      <Empty icon={<Package size={22} />}>
        {t('noLines')}
      </Empty>
    );
  const productLink = !me?.external && can('pim.read');
  return (
    <div className="table-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>{t('product')}</th>
            <th>{t('order')}</th>
            <th className="num">{t('qty')}</th>
            <th className="num">{t('cartons')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={`${l.order_id}-${l.product_id}-${i}`}>
              <td>
                {productLink ? (
                  <Link to={`/catalogue/${l.product_id}`} className="strong">
                    {l.name}
                  </Link>
                ) : (
                  <span className="strong">{l.name}</span>
                )}
                <div className="muted small mono">{l.ref ?? '—'}</div>
              </td>
              <td className="small">{orderLink(l.order_code, l.order_id)}</td>
              <td className="num">{fmtNum(l.qty)}</td>
              <td className="num">{l.cartons == null ? <span className="muted">—</span> : fmtNum(l.cartons)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="strong" colSpan={2}>
              {t('total')}
            </td>
            <td className="num strong">{fmtNum(lines.reduce((a, l) => a + (Number(l.qty) || 0), 0))}</td>
            <td className="num">{lines.some((l) => l.cartons != null) ? fmtNum(lines.reduce((a, l) => a + (Number(l.cartons) || 0), 0)) : '—'}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// ---------- Formulaire de modification (contrôle de version) ----------
const EDIT_FIELDS = ['number', 'booking_no', 'carrier', 'vessel', 'pol', 'pod', 'loading_on', 'etd', 'eta', 'etd_actual', 'eta_actual'] as const;
type EditField = (typeof EDIT_FIELDS)[number];
const DATE_FIELDS: EditField[] = ['loading_on', 'etd', 'eta', 'etd_actual', 'eta_actual'];
const FIELD_LABEL: Record<EditField, DKey> = { number: 'number', booking_no: 'bookingNo', carrier: 'carrier', vessel: 'vessel', pol: 'pol', pod: 'pod', loading_on: 'loadingOn', etd: 'etd', eta: 'eta', etd_actual: 'etdActual', eta_actual: 'etaActual' };

function ContainerForm({ detail, onCancel, onSaved, onConflict }: { detail: ContainerDetail; onCancel: () => void; onSaved: () => void; onConflict: () => void }) {
  const { t, statusLabel, me } = useLang();
  const toast = useToast();
  const c = detail.container;
  const external = !!me?.external;
  const initial = useMemo(() => {
    const v: Record<string, string> = { status: c.status };
    for (const f of EDIT_FIELDS) {
      const x = (c[f] as string | null) ?? '';
      v[f] = DATE_FIELDS.includes(f) ? x.slice(0, 10) : x;
    }
    return v;
  }, [c]);
  const [form, setForm] = useState<Record<string, string>>(initial);
  // Après un conflit (409), les données à jour sont rechargées : le formulaire repart de ces valeurs
  useEffect(() => setForm(initial), [initial]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const numberOk = !form.number || /^[A-Z]{4}\d{7}$/.test(form.number.replace(/\s/g, '').toUpperCase());
  // La réception entrepôt est une décision interne : le statut n'est pas proposé aux partenaires
  const statuses = STATUS_ORDER.filter((s) => !(external && s === 'receptionne' && c.status !== 'receptionne'));

  const save = async () => {
    setErr(null);
    const body: Record<string, unknown> = {};
    for (const k of [...EDIT_FIELDS, 'status'] as const) {
      const now = form[k].trim();
      if (now !== (initial[k] ?? '')) body[k] = k === 'status' ? now : now === '' ? null : k === 'number' ? now.replace(/\s/g, '').toUpperCase() : now;
    }
    if (!Object.keys(body).length) {
      toast(t('nothing'), 'info');
      return onCancel();
    }
    setBusy(true);
    try {
      await api.patch<{ ok: boolean; row_version: number }>(`/containers/${c.id}`, { row_version: c.row_version, ...body });
      toast(t('saved'), 'ok');
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setErr(t('conflict'));
        onConflict();
      } else setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="form-grid">
        <Field label={t('status')} hint={external ? t('receptionInternal') : undefined}>
          <select className="select" value={form.status} onChange={(e) => set('status', e.target.value)} disabled={external && c.status === 'receptionne'}>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </Field>
        {EDIT_FIELDS.map((f) => (
          <Field key={f} label={t(FIELD_LABEL[f])} hint={f === 'number' ? t('numberFormat') : undefined}>
            <input
              className="input"
              type={DATE_FIELDS.includes(f) ? 'date' : 'text'}
              value={form[f]}
              maxLength={f === 'number' ? 20 : 80}
              aria-invalid={f === 'number' && !numberOk}
              onChange={(e) => set(f, e.target.value)}
              style={f === 'number' ? { textTransform: 'uppercase', fontFamily: 'var(--mono, monospace)' } : undefined}
            />
          </Field>
        ))}
      </div>
      {!numberOk && (
        <span className="small" style={{ color: 'var(--red)' }}>
          {t('numberFormat')}
        </span>
      )}
      {err && (
        <div className="alert red" role="alert">
          <AlertTriangle size={18} />
          <span>{err}</span>
        </div>
      )}
      <div className="row">
        <span className="spacer" />
        <button className="btn" onClick={onCancel} disabled={busy}>
          {t('cancel')}
        </button>
        <button className="btn primary" onClick={save} disabled={busy || !numberOk}>
          <Truck size={14} /> {t('save')}
        </button>
      </div>
    </div>
  );
}
