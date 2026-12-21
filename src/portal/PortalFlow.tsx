import { useState, type MouseEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { NewProformaButton } from '../components/NewProforma';
import { Calendar, Check, ChevronDown, ChevronRight, ChevronUp, Package, Rows3, Search, X } from 'lucide-react';
import { useT } from '../i18n';
import type { Key } from '../i18n/dict';
import { usePortal } from './usePortal';
import { pfStage, type PfStage, type SupplierAction } from './supplierActions';
import { hasDeposit, packProgress, pfNumbers, proformaDates, proformaTotals, shipmentsOf, type State } from '../data/store';
import { CONTAINER_CAPACITY, type Proforma } from '../data/types';
import { ProductPic } from '../components/ui';
import { TODAY, addDays, isoWeek, weekKey, weekStart } from '../lib/format';
import { cur0, curSumLabel, sumCur } from '../lib/curr';
import { pressable } from '../lib/a11y';

type Filter = 'mine' | 'all' | PfStage;
type View = 'liste' | 'semaine';
type NumKey = 'pi' | 'four' | 'tci';

/** Ordre des statuts (pastilles de filtre), du plus en amont au plus en aval */
const STAGES: PfStage[] = ['toUpload', 'toSign', 'development', 'production', 'late', 'booked', 'partial', 'atSea', 'arrived'];
/** Couleur de la pastille : mêmes teintes que la liste « Proformas » de JONAS */
const STAGE_CLASS: Record<PfStage, string> = {
  toUpload: 'a_signer',
  toSign: 'a_signer',
  development: 'en_dev',
  production: 'en_production',
  late: 'late',
  booked: 'booke',
  partial: 'en_transit',
  atSea: 'en_transit',
  arrived: 'arrive',
};
const VIEW_KEY = 'jonas-buying-portal-orders-view';

type Row = { pf: Proforma; st: ReturnType<typeof pfStage>; mine: SupplierAction[] };

/**
 * « Mes commandes » : même présentation que la liste « Proformas » de JONAS (pastilles de statut, bandeau
 * nombre / m³ / conteneurs / montant, colonnes n° de proforma, de commande, packs, statut, ETD → ETA, montant),
 * avec en plus la prochaine action du fournisseur. Le statut vient des conteneurs (« 3/5 conteneurs partis »,
 * jamais « en mer » avant le départ) ; la prochaine action vient de la fonction unique supplierActions.
 */
export default function PortalOrders() {
  const { state, proformas, actions } = usePortal();
  const { t, fmt } = useT();
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  // Depuis « À faire » (ex. « Mettre à jour les dates ») : seulement les commandes concernées (?pfs=id1,id2…)
  const [params, setParams] = useSearchParams();
  const only = (params.get('pfs') ?? '').split(',').filter(Boolean);
  const focus = only.length ? params.get('k') : null;
  const rows: Row[] = proformas.map((pf) => {
    const mine = actions.filter((a) => a.pfIds.includes(pf.id));
    // La tâche qui a mené ici (ex. dates à mettre à jour) devient l'action de la ligne
    return { pf, st: pfStage(state, pf), mine: focus ? [...mine.filter((a) => a.kind === focus), ...mine.filter((a) => a.kind !== focus)] : mine };
  });
  const matches = (r: Row, f: Filter) => f === 'all' || (f === 'mine' ? r.mine.length > 0 : r.st.stage === f);
  const inScope = (r: Row) => (only.length ? only.includes(r.pf.id) : matches(r, filter));
  const showAll = (f?: Filter) => {
    setParams({}, { replace: true });
    if (f) setFilter(f);
  };
  const count = (f: Filter) => rows.filter((r) => matches(r, f)).length;
  const [filter, setFilter] = useState<Filter>(() => (count('mine') ? 'mine' : 'all'));
  const [view, setViewState] = useState<View>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'semaine' ? 'semaine' : 'liste';
    } catch {
      return 'liste';
    }
  });
  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* choix gardé le temps de la session */
    }
  };
  const [showPast, setShowPast] = useState(false);

  const needle = q.trim().toLowerCase();
  const list = rows
    .filter(inScope)
    .filter((r) => {
      if (!needle) return true;
      const refs = r.pf.lines.map((l) => state.products.find((p) => p.id === l.productId)?.ref ?? '').join(' ');
      const ctns = state.containers
        .filter((c) => c.allocations.some((a) => a.proformaId === r.pf.id))
        .map((c) => `${c.number ?? ''} ${c.bookingNo ?? ''}`)
        .join(' ');
      const n = pfNumbers(r.pf);
      return `${r.pf.id} ${r.pf.title ?? ''} ${r.pf.piNumber ?? ''} ${n.pi} ${n.four} ${n.tci} ${refs} ${ctns}`.toLowerCase().includes(needle);
    })
    .sort((a, b) => Number(!!b.mine.length) - Number(!!a.mine.length) || Number(b.st.stage === 'late') - Number(a.st.stage === 'late') || a.pf.etd.localeCompare(b.pf.etd));

  // Par semaine de départ prévue (comme « Proformas ») ; semaines passées repliées quand on regarde toutes les commandes
  const current = weekKey(TODAY);
  const byWeek = new Map<string, Row[]>();
  for (const r of [...list].sort((a, b) => a.pf.etd.localeCompare(b.pf.etd))) byWeek.set(weekKey(r.pf.etd), [...(byWeek.get(weekKey(r.pf.etd)) ?? []), r]);
  const hidePast = view === 'semaine' && filter === 'all' && !only.length && !showPast;
  const pastWeeks = view === 'semaine' && filter === 'all' && !only.length ? [...byWeek.keys()].filter((k) => k < current).length : 0;
  const groups =
    view === 'liste'
      ? [{ key: 'all', title: only.length ? t('orders.only') : t('orders.allTitle'), sub: t('orders.count', { n: list.length }), items: list }]
      : [...byWeek.entries()]
          .filter(([k]) => !hidePast || k >= current)
          .map(([k, items]) => {
            const from = weekStart(items[0].pf.etd);
            return { key: k, title: t('orders.week', { n: isoWeek(from).week }), sub: `${fmt.fshort(from)} – ${fmt.fshort(addDays(from, 6))}`, items };
          });

  const chips: [Filter, string, number][] = [
    ['mine', t('orders.f.mine'), count('mine')],
    ['all', t('orders.f.all'), rows.length],
    ...STAGES.map((s) => [s, t(s === 'partial' ? 'orders.f.partial' : (`orders.st.${s}` as Key)), count(s)] as [Filter, string, number]),
  ];

  return (
    <div className="pf-page pfx-page po-page">
      <div className="pfx-top">
        <h1 className="pf-title">{t('nav.orders')}</h1>
        <NewProformaButton className="pf-btn primary" onCreated={(id) => navigate(`/portail/proformas?pf=${id}`)} />
      </div>

      <div className="pf-toolbar pfx-toolbar">
        <label className="pf-search">
          <Search size={20} />
          <input type="search" value={q} placeholder={t('orders.search')} aria-label={t('orders.search')} onChange={(e) => setQ(e.target.value)} />
        </label>
        <span className="pfx-seg" role="group" aria-label={t('orders.view')}>
          {(
            [
              ['semaine', t('orders.view.week'), Calendar],
              ['liste', t('orders.view.list'), Rows3],
            ] as const
          ).map(([v, label, Icon]) => (
            <button key={v} type="button" aria-pressed={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
              <Icon size={16} /> {label}
            </button>
          ))}
        </span>
      </div>

      <div className="pfx-chips po-filters-x" role="group" aria-label={t('orders.filter')}>
        {only.length > 0 && (
          <span className="pfx-chip on po-only">
            {t('orders.only')} <b>{list.length}</b>
            <button type="button" className="po-only-x" aria-label={t('orders.showAll')} title={t('orders.showAll')} onClick={() => showAll()}>
              <X size={14} />
            </button>
          </span>
        )}
        {chips
          .filter(([f, , n]) => n > 0 || f === filter || f === 'all' || f === 'mine')
          .map(([f, label, n]) => (
            <button
              key={f}
              type="button"
              aria-pressed={!only.length && filter === f}
              className={`pfx-chip ${f === 'mine' || f === 'all' ? f : STAGE_CLASS[f]} ${!only.length && filter === f ? 'on' : ''}`}
              onClick={() => (only.length ? showAll(f) : setFilter(f))}
            >
              {f !== 'mine' && f !== 'all' && <i />}
              {label} <b>{n}</b>
            </button>
          ))}
      </div>

      {!list.length && <div className="card pad empty">{t('flow.none')}</div>}
      {list.length > 0 && groups.map((g) => <Group key={g.key + view + filter + only.join()} title={g.title} sub={g.sub} rows={g.items} state={state} />)}
      {pastWeeks > 0 && (
        <button type="button" className="pfx-past" onClick={() => setShowPast(!showPast)}>
          {showPast ? t('orders.pastHide') : t('orders.pastShow', { n: pastWeeks })}
        </button>
      )}
    </div>
  );
}

/** Un groupe (toutes les commandes, ou une semaine) : bandeau repliable avec les totaux, puis le tableau */
function Group({ title, sub, rows, state }: { title: string; sub: string; rows: Row[]; state: State }) {
  const { t, fmt } = useT();
  const [open, setOpen] = useState(true);
  // Tri par n° de proforma, votre n° de commande ou n° de commande JONAS (clic : croissant, puis décroissant, puis ordre normal)
  const [sort, setSort] = useState<{ k: NumKey; dir: 1 | -1 } | null>(null);
  const sorted = sort
    ? [...rows].sort((a, b) => {
        const x = pfNumbers(a.pf)[sort.k];
        const y = pfNumbers(b.pf)[sort.k];
        if (!x !== !y) return x ? -1 : 1;
        return sort.dir * x.localeCompare(y, 'fr', { numeric: true });
      })
    : rows;
  const sortTh = (k: NumKey, label: string) => (
    <th className="po-num3 po-sm-hide" aria-sort={sort?.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="pfx-sort" onClick={() => setSort(sort?.k === k ? (sort.dir === 1 ? { k, dir: -1 } : null) : { k, dir: 1 })}>
        {label} {sort?.k === k ? (sort.dir === 1 ? '▲' : '▼') : '↕'}
      </button>
    </th>
  );
  const totals = rows.map((r) => proformaTotals(state, r.pf));
  const cbm = totals.reduce((s, x) => s + x.cbm, 0);
  const amount = sumCur(totals.map((x) => ({ currency: x.currency, v: x.amountCur })));
  return (
    <section className={`pf-week ${open ? 'open' : ''}`}>
      <header className="pf-week-head" {...pressable(() => setOpen(!open), t('orders.fold', { title }))} aria-expanded={open}>
        <Calendar className="pf-week-cal" size={34} strokeWidth={1.8} />
        <div className="pf-week-title">
          <h2>{title}</h2>
          <span>{sub}</span>
        </div>
        <div className="pfx-metrics">
          <span className="pfx-count">{t('orders.count', { n: rows.length })}</span>
          <span>{fmt.dec(cbm)} m³</span>
          <span>{t('orders.ctn', { n: fmt.dec(cbm / CONTAINER_CAPACITY['40HC']) })}</span>
          <b>{curSumLabel(amount)}</b>
        </div>
        <span className="pf-chevron">{open ? <ChevronUp size={24} /> : <ChevronDown size={24} />}</span>
      </header>
      {open && (
        <div className="pf-body">
          <table className="pfx po-pfx">
            <thead>
              <tr>
                <th>{t('ctn.col.order')}</th>
                {sortTh('pi', t('orders.col.pi'))}
                {sortTh('four', t('orders.col.four'))}
                {sortTh('tci', t('orders.col.jonas'))}
                <th className="po-nums po-sm-hide">{t('orders.col.numbers')}</th>
                <th className="c po-sm-hide po-lg-hide">{t('orders.col.packs')}</th>
                <th>{t('col.status')}</th>
                <th className="c po-sm-hide">
                  {t('col.etd')} → {t('col.eta')}
                </th>
                <th className="r po-sm-hide po-md-hide">{t('col.amount')}</th>
                <th className="r">{t('orders.col.todo')}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <OrderRow key={r.pf.id} r={r} state={state} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function OrderRow({ r, state }: { r: Row; state: State }) {
  const { t, fmt } = useT();
  const navigate = useNavigate();
  const { pf, st, mine } = r;
  const open = `/portail/proformas?pf=${pf.id}`;
  const tot = proformaTotals(state, pf);
  const n = pfNumbers(pf);
  const first = pf.lines.map((l) => state.products.find((p) => p.id === l.productId)).find(Boolean);
  const parts = shipmentsOf(state, pf).length;
  const title = pf.title ?? first?.name ?? pf.id;
  const stageText = st.stage === 'partial' ? t('orders.st.partial', { n: st.shipped, total: st.total }) : t(`orders.st.${st.stage}` as Key);
  const next = mine[0];
  const g = packProgress(state, pf);
  const d = proformaDates(state, pf);
  const stop = (e: MouseEvent) => e.stopPropagation();
  return (
    <tr {...pressable(() => navigate(open), `${pf.id} · ${title}`)} className={`po-tr ${next ? 'you' : ''} ${st.stage === 'late' ? 'po-late' : ''}`} data-pf={pf.id}>
      <td>
        <div className="pfx-cmd">
          <span className="pfx-logo">
            <span className="po-pic" style={{ background: first?.tint }}>
              {first ? <ProductPic product={first} /> : <Package size={22} />}
            </span>
          </span>
          <div>
            <div className="pfx-line1">
              <b title={title}>{title}</b>
            </div>
            <small>
              <Link to={open} className="po-id po-num" onClick={stop}>
                {pf.id}
              </Link>
              {parts > 1 && <> · {t('sp.part', { n: pf.split?.part ?? 1, total: parts })}</>}
              {pf.lines.length > 0 && (
                <>
                  {' '}
                  · {pf.lines.length} {t('orders.products')}
                </>
              )}
              <span className="po-xs-only">
                {' '}
                · {t('col.etd')} {fmt.weekLabel(d.etd)}
              </span>
            </small>
          </div>
        </div>
      </td>
      {(['pi', 'four', 'tci'] as const).map((k) => (
        <td key={k} className="pfx-num po-num3 po-sm-hide">
          {n[k] || <span className="muted">—</span>}
        </td>
      ))}
      {/* Écran moins large : les trois numéros dans une seule colonne */}
      <td className="pfx-num po-nums po-sm-hide">
        {n.pi || n.four || n.tci ? (
          (
            [
              ['PI', n.pi],
              [t('orders.num.four'), n.four],
              ['JONAS', n.tci],
            ] as const
          )
            .filter(([, v]) => v)
            .map(([l, v]) => (
              <span key={l}>
                <small>{l}</small> {v}
              </span>
            ))
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td className="c po-sm-hide po-lg-hide">
        {g.total === 0 ? (
          <span className="muted">—</span>
        ) : g.valid === g.total ? (
          <span className="pfx-ok">
            <Check size={22} strokeWidth={3} /> {t('orders.pk.ok')}
          </span>
        ) : (
          <span className="pf-steps" aria-label={t('orders.col.packs')}>
            {(
              [
                ['orders.pk.dieCut', g.dieCut],
                ['orders.pk.made', g.made],
                ['orders.pk.valid', g.valid],
              ] as const
            ).map(([k, v]) => (
              <span key={k} className={v === g.total ? 'ok' : v ? 'part' : 'none'} title={`${t(k)} : ${v}/${g.total}`}>
                <small>{t(k)}</small>
                <b>
                  {v === g.total ? <Check size={14} strokeWidth={3} /> : null}
                  {v}/{g.total}
                </b>
              </span>
            ))}
          </span>
        )}
      </td>
      <td>
        <span className={`pfx-st ${STAGE_CLASS[st.stage]}`}>
          <i /> {stageText}
        </span>
      </td>
      <td className="c po-sm-hide">
        <span className="pfx-dates">
          <span className={`pfx-date ${d.etdReal ? 'real' : ''}`}>
            <small>{t('col.etd')}</small>
            <b>{fmt.weekLabel(d.etd)}</b>
            <em>{fmt.fshort(d.etd)}</em>
          </span>
          <span className="pfx-arrow">→</span>
          <span className={`pfx-date ${d.arrived ? 'real' : d.etaChanged ? 'late' : ''}`}>
            <small>{t('col.eta')}</small>
            <b>{fmt.weekLabel(d.eta)}</b>
            <em>{fmt.fshort(d.eta)}</em>
          </span>
        </span>
      </td>
      <td className="r po-sm-hide po-md-hide">
        <div className="pfx-amount">
          <b>{cur0(tot.amountCur, tot.currency)}</b>
          {pf.status !== 'a_signer' && hasDeposit(pf) && !pf.depositPaid && <small>{t('pay.chip', { pct: pf.depositPct, state: t('finance.upcoming') })}</small>}
        </div>
      </td>
      <td className="pfx-act">
        {next ? (
          <span className="po-act">
            <Link to={next.to} title={t(`home.todo.k.${next.kind}` as Key)} className={`btn sm po-go${next.urgency === 'late' ? ' primary' : ''}`} onClick={stop}>
              {t(`home.btn.${next.kind}` as Key)}
            </Link>
            {mine.length > 1 && <span className="xs muted">{t('orders.more', { n: mine.length - 1 })}</span>}
          </span>
        ) : (
          <span className="pfx-act-row">
            <span className="po-ok">
              <Check size={16} /> {t('orders.nothing')}
            </span>
            <ChevronRight size={20} />
          </span>
        )}
      </td>
    </tr>
  );
}
