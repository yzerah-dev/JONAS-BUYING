import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { NewProformaButton } from '../components/NewProforma';
import { Check, Search } from 'lucide-react';
import { useT } from '../i18n';
import type { Key } from '../i18n/dict';
import { usePortal } from './usePortal';
import { pfStage, type PfStage, type SupplierAction } from './supplierActions';

type Filter = 'mine' | 'jonas' | 'sea' | 'done' | 'all';
const COLOR: Record<PfStage, string> = {
  toUpload: 'orange',
  toSign: 'violet',
  development: 'blue',
  production: 'blue',
  late: 'red',
  booked: 'green',
  partial: 'blue',
  atSea: 'blue',
  arrived: 'grey',
};

/**
 * « Mes commandes » : une seule liste, avec recherche et filtres (À moi / Chez JONAS / En mer / Terminé).
 * Le statut vient des conteneurs (« 3/5 conteneurs partis », jamais « en mer » avant le départ) ;
 * la prochaine action vient de la fonction unique supplierActions.
 */
export default function PortalOrders() {
  const { state, proformas, actions } = usePortal();
  const { t, fmt } = useT();
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const rows = proformas.map((pf) => {
    const st = pfStage(state, pf);
    const mine = actions.filter((a) => a.pfIds.includes(pf.id));
    return { pf, st, mine };
  });
  const filterOf = (r: (typeof rows)[number]): Exclude<Filter, 'all'> =>
    r.mine.length ? 'mine' : r.st.stage === 'arrived' ? 'done' : r.st.stage === 'atSea' || r.st.stage === 'partial' ? 'sea' : 'jonas';
  const count = (f: Filter) => rows.filter((r) => f === 'all' || filterOf(r) === f).length;
  const [filter, setFilter] = useState<Filter>(() => (count('mine') ? 'mine' : 'all'));
  const needle = q.trim().toLowerCase();
  const list = rows
    .filter((r) => filter === 'all' || filterOf(r) === filter)
    .filter((r) => {
      if (!needle) return true;
      const refs = r.pf.lines.map((l) => state.products.find((p) => p.id === l.productId)?.ref ?? '').join(' ');
      const ctns = state.containers
        .filter((c) => c.allocations.some((a) => a.proformaId === r.pf.id))
        .map((c) => `${c.number ?? ''} ${c.bookingNo ?? ''}`)
        .join(' ');
      return `${r.pf.id} ${r.pf.title ?? ''} ${r.pf.piNumber ?? ''} ${refs} ${ctns}`.toLowerCase().includes(needle);
    })
    .sort((a, b) => Number(!!b.mine.length) - Number(!!a.mine.length) || Number(b.st.stage === 'late') - Number(a.st.stage === 'late') || a.pf.etd.localeCompare(b.pf.etd));
  const stageText = (r: (typeof rows)[number]) => (r.st.stage === 'partial' ? t('orders.st.partial', { n: r.st.shipped, total: r.st.total }) : t(`orders.st.${r.st.stage}` as Key));
  const actText = (a: SupplierAction) => t(`home.todo.k.${a.kind}` as Key);
  return (
    <>
      <div className="page-head">
        <h1>{t('nav.orders')}</h1>
        <div className="grow" />
        <NewProformaButton className="btn" onCreated={(id) => navigate(`/portail/proformas?pf=${id}`)} />
      </div>
      <div className="row wrap mb" style={{ gap: 10 }}>
        <div className="seg po-filters" role="group" aria-label={t('orders.filter')}>
          {(['mine', 'jonas', 'sea', 'done', 'all'] as Filter[]).map((f) => (
            <button key={f} type="button" className={filter === f ? 'active' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(`orders.f.${f}` as Key)} ({count(f)})
            </button>
          ))}
        </div>
        <label className="pp-search grow">
          <Search size={16} />
          <input className="input" type="search" value={q} placeholder={t('orders.search')} aria-label={t('orders.search')} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {!list.length && <div className="card pad empty">{t('flow.none')}</div>}
      {/* Tableau compact (lot 6) : n° à gauche, une seule action à droite, une douzaine de commandes par écran */}
      {list.length > 0 && (
        <div className="card tbl-wrap">
          <table className="tbl po-tbl">
            <thead>
              <tr>
                <th>{t('ctn.col.order')}</th>
                <th>{t('orders.col.title')}</th>
                <th className="num">{t('orders.col.products')}</th>
                <th>{t('ctn.col.departure')}</th>
                <th>{t('col.status')}</th>
                <th className="right">{t('orders.col.todo')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => {
                const next = r.mine[0];
                return (
                  <tr key={r.pf.id} className={`po-tr ${next ? 'you' : ''} ${r.st.stage === 'late' ? 'late' : ''}`} data-pf={r.pf.id}>
                    <th scope="row">
                      <Link to={`/portail/proformas?pf=${r.pf.id}`} className="po-id">
                        <b>{r.pf.id}</b>
                        {r.pf.piNumber && <span className="po-sub">PI {r.pf.piNumber}</span>}
                      </Link>
                    </th>
                    <td className="po-title">{r.pf.title}</td>
                    <td className="num">{r.pf.lines.length}</td>
                    <td className="nowrap">
                      {fmt.fshort(r.pf.etd)} <span className="xs muted">· {fmt.weekLabel(r.pf.etd)}</span>
                    </td>
                    <td>
                      <span className={`pill ${COLOR[r.st.stage]}`}>{stageText(r)}</span>
                    </td>
                    <td className="right">
                      {next ? (
                        <>
                          {r.mine.length > 1 && <span className="xs muted">{t('orders.more', { n: r.mine.length - 1 })} · </span>}
                          <Link to={next.to} title={actText(next)} className={`btn sm po-go${next.urgency === 'late' ? ' primary' : ''}`}>
                            {t(`home.btn.${next.kind}` as Key)}
                          </Link>
                        </>
                      ) : (
                        <span className="po-ok">
                          <Check size={16} /> {t('orders.nothing')}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
