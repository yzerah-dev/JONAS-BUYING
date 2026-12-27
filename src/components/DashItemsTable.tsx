// Tableau de bord › À décider / Retards / Données à corriger : une ligne par point, avec son type, le fournisseur, la date et le délai,
// qui doit agir et le bouton qui y mène ; filtres par type. Lignes : dashboard (lib/dashboard).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { DashItem } from '../lib/dashboard';
import { curSumLabel } from '../lib/curr';
import { diffDays, TODAY } from '../lib/format';
import { dayLabel, FilterChips, relDays, type ChipDef } from './dashParts';

export default function DashItemsTable({ items, label, tone, finance = false }: { items: DashItem[]; label: string; tone: string; finance?: boolean }) {
  const valued = finance && items.some((i) => i.goods);
  const [show, setShow] = useState('tous');
  // Un filtre par type, du plus fréquent au moins fréquent
  const kinds = [...new Set(items.map((i) => i.kind ?? 'Autre'))].sort(
    (a, b) => items.filter((i) => (i.kind ?? 'Autre') === b).length - items.filter((i) => (i.kind ?? 'Autre') === a).length,
  );
  const defs: ChipDef<DashItem>[] = [
    { k: 'tous', label: 'Tous', test: () => true },
    ...kinds.map((k) => ({
      k,
      label: k,
      test: (i: DashItem) => (i.kind ?? 'Autre') === k,
      tone: tone === 'red' ? ('red' as const) : tone === 'orange' ? ('orange' as const) : undefined,
    })),
  ];
  const f = defs.find((x) => x.k === show) ?? defs[0];
  const list = items.filter(f.test);
  return (
    <>
      {kinds.length > 1 && <FilterChips rows={items} defs={defs} value={f.k} onChange={setShow} />}
      <div className="tbl-wrap">
        <table className="tbl db-tbl dep-tbl" aria-label={label}>
          <thead>
            <tr>
              <th>N°</th>
              <th>Type</th>
              <th>Fournisseur</th>
              <th>Détail</th>
              <th>Date</th>
              <th>Retard / délai</th>
              <th>Qui agit</th>
              {valued && <th className="right">Valeur</th>}
              <th className="right">Action</th>
            </tr>
          </thead>
          <tbody>
            {list.map((i) => {
              const n = i.date ? diffDays(i.date, TODAY) : null;
              return (
                <tr key={i.id} data-id={i.id} className={i.late ? 'late' : ''}>
                  <th scope="row">{i.label}</th>
                  <td>
                    <b>{i.kind ?? '—'}</b>
                  </td>
                  <td>{i.supplier ?? <span className="muted">—</span>}</td>
                  <td>{i.detail}</td>
                  <td className="nowrap">{i.date ? dayLabel(i.date) : <span className="muted">—</span>}</td>
                  <td className="nowrap">
                    {i.late ? <span className="pill red">{i.late} j de retard</span> : n !== null ? <span className="muted">{relDays(n)}</span> : <span className="muted">—</span>}
                  </td>
                  <td className="nowrap">{i.who}</td>
                  {valued && (
                    <td className="right nowrap">{i.value && Object.keys(i.value).length ? curSumLabel(i.value) : <span className="muted">—</span>}</td>
                  )}
                  <td className="right">
                    <Link to={i.to} className={`btn sm${i.late ? ' primary' : ''}`}>
                      {i.action} <ArrowRight size={13} />
                    </Link>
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
