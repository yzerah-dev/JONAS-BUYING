// Tableau de bord › Paiements en retard / À payer sous 7 jours : une ligne par échéance (acompte d'une commande, solde d'un conteneur)
// Lignes : paymentRows (lib/dashboardLists). Montants dans la devise de la commande, jamais convertis.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { PayRow } from '../lib/dashboardLists';
import { amount } from '../lib/format';
import { dayLabel, FilterChips, relDays, type ChipDef } from './dashParts';

const DEFS: ChipDef<PayRow>[] = [
  { k: 'tous', label: 'Tous', test: () => true },
  { k: 'acompte', label: 'Acomptes', test: (r) => r.kind === 'Acompte' },
  { k: 'solde', label: 'Soldes', test: (r) => r.kind === 'Solde' },
];

export default function PaymentsTable({ rows, label }: { rows: PayRow[]; label: string }) {
  const [show, setShow] = useState('tous');
  const f = DEFS.find((x) => x.k === show) ?? DEFS[0];
  const list = rows.filter(f.test);
  return (
    <>
      <FilterChips rows={rows} defs={DEFS} value={f.k} onChange={setShow} />
      {list.length === 0 ? (
        <div className="empty pad">Aucun paiement dans ce filtre.</div>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl db-tbl dep-tbl" aria-label={label}>
            <thead>
              <tr>
                <th>Commande</th>
                <th>Fournisseur</th>
                <th>Type</th>
                <th>Conteneur</th>
                <th className="right">Montant</th>
                <th>Échéance</th>
                <th>Retard / délai</th>
                <th className="right">Action</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} data-id={r.id} className={r.overdue ? 'late' : ''}>
                  <th scope="row">
                    <Link to={`/proformas/${r.pf.id}`}>{r.pf.id}</Link>
                    {r.title && (
                      <div className="xs muted dep-name" title={r.title}>
                        {r.title}
                      </div>
                    )}
                  </th>
                  <td>
                    <b>{r.supplier}</b>
                  </td>
                  <td>
                    <span className={`pill ${r.kind === 'Acompte' ? 'violet' : 'blue'}`}>{r.kind}</span>
                  </td>
                  <td>
                    {r.containerId ? <Link to={`/conteneurs?c=${r.containerId}`}>{r.ctn}</Link> : <span className="muted">—</span>}
                    {r.kind === 'Solde' && <div className="xs muted">{r.realBl ? 'échéance calculée sur le départ réel' : 'échéance calculée sur le départ prévu'}</div>}
                  </td>
                  <td className="right nowrap">
                    <b>{amount(r.v, r.cur)}</b>
                  </td>
                  <td className="nowrap">{dayLabel(r.due)}</td>
                  <td>
                    {r.overdue ? <span className="pill red">{-r.inDays} j de retard</span> : <span className={r.inDays <= 2 ? 'dep-warn-t' : 'muted'}>{relDays(r.inDays)}</span>}
                  </td>
                  <td className="right">
                    <Link to="/finance" className={`btn sm${r.overdue ? ' primary' : ''}`} aria-label={`Voir les paiements ${r.pf.id}`}>
                      Paiements <ArrowRight size={13} />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
