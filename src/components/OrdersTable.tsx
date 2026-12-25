// Tableau de bord › Commandes en cours : une ligne par commande (étape, dates, booking, conteneurs partis, montant et acompte pour la Finance)
// Lignes : orderRows (lib/dashboardLists).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { BOOKING_STAGE_LABEL, ORDER_STAGE_LABEL, type OrderRow } from '../lib/dashboardLists';
import { amount, fdate } from '../lib/format';
import type { PfStage } from '../portal/supplierActions';
import { dayLabel, FilterChips, relDays, type ChipDef } from './dashParts';

const STAGE_PILL: Record<PfStage, string> = {
  toUpload: 'orange',
  toSign: 'orange',
  development: 'violet',
  production: 'blue',
  late: 'red',
  booked: 'green',
  partial: 'yellow',
  atSea: 'blue',
  arrived: 'green',
};

export default function OrdersTable({ rows, finance }: { rows: OrderRow[]; finance: boolean }) {
  const [show, setShow] = useState('tous');
  const stage = (label: string, k: string, stages: PfStage[], tone?: ChipDef<OrderRow>['tone']): ChipDef<OrderRow> => ({ k, label, test: (r) => stages.includes(r.stage), tone });
  const defs: ChipDef<OrderRow>[] = [
    { k: 'tous', label: 'Toutes', test: () => true },
    { k: 'retard', label: 'Départ dépassé', test: (r) => r.late, tone: 'red' },
    stage('PI à déposer ou à signer', 'signer', ['toUpload', 'toSign'], 'orange'),
    stage('En développement', 'dev', ['development']),
    stage('En production', 'prod', ['production']),
    stage('Bookées', 'booke', ['booked'], 'green'),
    stage('Partiellement parties', 'partiel', ['partial']),
    stage('En mer', 'mer', ['atSea']),
    {
      k: 'sansbooking',
      label: 'Départ sous 21 jours sans booking',
      test: (r) => !r.booking && r.etdInDays >= 0 && r.etdInDays <= 21 && ['development', 'production'].includes(r.stage),
      tone: 'orange',
    },
    ...(finance ? [{ k: 'acompte', label: 'Acompte à payer', test: (r: OrderRow) => r.deposit === 'a_payer' || r.deposit === 'en_retard', tone: 'orange' as const }] : []),
  ];
  const f = defs.find((x) => x.k === show) ?? defs[0];
  const list = rows.filter(f.test);
  return (
    <>
      <FilterChips rows={rows} defs={defs} value={f.k} onChange={setShow} />
      {list.length === 0 ? (
        <div className="empty pad">Aucune commande dans ce filtre.</div>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl db-tbl dep-tbl" aria-label="Commandes en cours">
            <thead>
              <tr>
                <th>Commande</th>
                <th>Fournisseur</th>
                <th>Étape</th>
                <th>Commandée le</th>
                <th>Départ prévu (ETD)</th>
                <th>Booking</th>
                <th>Conteneurs</th>
                <th>Arrivée prévue</th>
                {finance && <th className="right">Montant</th>}
                {finance && <th>Acompte</th>}
                <th className="right">Action</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} data-id={r.id} className={r.late ? 'late' : ''}>
                  <th scope="row">
                    <Link to={`/proformas/${r.id}`}>{r.id}</Link>
                    {r.title && (
                      <div className="xs muted dep-name" title={r.title}>
                        {r.title}
                      </div>
                    )}
                    {r.piNumber && <div className="xs muted">PI {r.piNumber}</div>}
                  </th>
                  <td>
                    <b>{r.supplier}</b>
                  </td>
                  <td>
                    <span className={`pill ${STAGE_PILL[r.stage]}`}>{ORDER_STAGE_LABEL[r.stage]}</span>
                  </td>
                  <td className="nowrap">{fdate(r.date)}</td>
                  <td>
                    <b className="nowrap">{dayLabel(r.etd)}</b>
                    <div className={`xs ${r.late ? 'dep-bad' : 'muted'}`}>{r.late ? `Dépassé de ${-r.etdInDays} j` : relDays(r.etdInDays)}</div>
                  </td>
                  <td>
                    {r.booking ? (
                      <span className={r.booking === 'booke' ? 'dep-ok' : 'dep-warn-t'}>{BOOKING_STAGE_LABEL[r.booking]}</span>
                    ) : (
                      <span className="muted">Pas demandé</span>
                    )}
                  </td>
                  <td className="nowrap">{r.containers.total ? `${r.containers.shipped} / ${r.containers.total} parti(s)` : <span className="muted">Aucun</span>}</td>
                  <td className="nowrap">{fdate(r.eta)}</td>
                  {finance && <td className="right nowrap">{amount(r.amountCur, r.currency)}</td>}
                  {finance && (
                    <td>
                      {r.deposit === 'aucun' ? (
                        <span className="muted">Pas d'acompte</span>
                      ) : r.deposit === 'paye' ? (
                        <span className="dep-ok">Payé</span>
                      ) : r.deposit === 'en_retard' ? (
                        <span className="dep-bad">En retard{r.depositDue ? ` (dû le ${fdate(r.depositDue)})` : ''}</span>
                      ) : (
                        <span className="dep-warn-t">À payer{r.depositDue ? ` le ${fdate(r.depositDue)}` : ' à la signature'}</span>
                      )}
                      {r.balancePaid && <div className="xs dep-ok">Soldée</div>}
                    </td>
                  )}
                  <td className="right">
                    <Link to={`/proformas/${r.id}`} className={`btn sm${r.late ? ' primary' : ''}`} aria-label={`Ouvrir la commande ${r.id}`}>
                      Ouvrir <ArrowRight size={13} />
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
