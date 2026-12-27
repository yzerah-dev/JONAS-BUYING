// Tableau de bord › Départs sous 7 jours : une ligne par conteneur avec tout ce qu'il faut voir d'un coup d'œil
// (booking, date de chargement, transitaire, compagnie et navire, trajet, remplissage). Les lignes viennent de departureRows (lib/dashboard).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { FOB_SALE } from '../data/types';
import { LOADING_LABEL, type DepartAlertKey, type DepartureRow } from '../lib/dashboard';
import { curSumLabel } from '../lib/curr';
import { dec, fdate } from '../lib/format';

type Show = 'tous' | 'a_booker' | 'demande' | 'booke' | 'chargement' | 'verifier';
const loadingOpen = (r: DepartureRow) => !r.loading || r.loading.state === 'proposee' || r.loading.state === 'a_valider';
const SHOW: { k: Show; label: string; test: (r: DepartureRow) => boolean; tone?: string }[] = [
  { k: 'tous', label: 'Tous', test: () => true },
  { k: 'a_booker', label: 'Pas bookés', test: (r) => r.booking === 'a_booker', tone: 'red' },
  { k: 'demande', label: 'Booking demandé', test: (r) => r.booking === 'demande', tone: 'orange' },
  { k: 'booke', label: 'Bookés', test: (r) => r.booking === 'booke', tone: 'green' },
  { k: 'chargement', label: 'Chargement non confirmé', test: loadingOpen, tone: 'orange' },
  { k: 'verifier', label: 'Avec un point à vérifier', test: (r) => r.alerts.length > 0, tone: 'orange' },
];

/** « lun. 28/12/2026 » */
const day = (d: string) => `${new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'UTC' })} ${fdate(d)}`;
const when = (n: number) => (n <= 0 ? "Aujourd'hui" : n === 1 ? 'Demain' : `Dans ${n} jours`);
const has = (r: DepartureRow, k: DepartAlertKey) => r.alerts.find((a) => a.k === k);

export default function DeparturesTable({ rows, finance = false }: { rows: DepartureRow[]; finance?: boolean }) {
  const [show, setShow] = useState<Show>('tous');
  const f = SHOW.find((x) => x.k === show)!;
  const list = rows.filter(f.test);
  return (
    <>
      <div className="dep-chips" role="group" aria-label="Afficher">
        {SHOW.map((x) => {
          const n = rows.filter(x.test).length;
          if (x.k !== 'tous' && !n) return null;
          return (
            <button key={x.k} type="button" className={`dep-chip ${x.tone ?? ''} ${show === x.k ? 'on' : ''}`} aria-pressed={show === x.k} onClick={() => setShow(x.k)}>
              {x.label} <b>{n}</b>
            </button>
          );
        })}
      </div>
      {list.length === 0 ? (
        <div className="empty pad">Aucun départ dans ce filtre.</div>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl db-tbl dep-tbl" aria-label="Départs sous 7 jours">
            <thead>
              <tr>
                <th>Conteneur</th>
                <th>Fournisseur · commandes</th>
                <th>Booking</th>
                <th>Transitaire</th>
                <th>Chargement</th>
                <th>Départ (ETD)</th>
                <th>Compagnie · navire</th>
                <th>Trajet · arrivée</th>
                <th className="right">Remplissage</th>
                {finance && <th className="right">Valeur</th>}
                <th className="right">Action</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} data-id={r.id} className={r.booking === 'a_booker' ? 'late' : r.booking === 'demande' ? 'dep-warn' : ''}>
                  <th scope="row">
                    <Link to={`/conteneurs?c=${r.id}`}>{r.id}</Link>
                    {r.name && (
                      <div className="xs muted dep-name" title={r.name}>
                        {r.name}
                      </div>
                    )}
                    <div className="xs muted">
                      {r.type}
                      {r.number ? ` · ${r.number}` : ''}
                    </div>
                  </th>
                  <td>
                    <b>{r.supplier}</b>
                    {r.orders.length ? (
                      <div className="xs dep-orders">
                        {r.orders.map((o) => (
                          <Link key={o.id} to={`/proformas/${o.id}`} title={o.title}>
                            {o.id}
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <div className="xs dep-bad">Aucune commande liée</div>
                    )}
                  </td>
                  <td className="dep-bk">
                    {r.booking === 'booke' ? (
                      <span className="pill green">
                        <CheckCircle2 size={13} /> Booké
                      </span>
                    ) : r.booking === 'demande' ? (
                      <span className="pill orange">
                        <Clock size={13} /> Booking demandé
                      </span>
                    ) : (
                      <span className="pill red">
                        <XCircle size={13} /> Pas booké
                      </span>
                    )}
                    {r.bookingNo && <div className="xs">N° {r.bookingNo}</div>}
                    {r.booking === 'booke' && r.bookedAt && <div className="xs muted">confirmé le {fdate(r.bookedAt)}</div>}
                    {r.booking !== 'booke' && r.requestedAt && (
                      <div className="xs muted">
                        demandé le {fdate(r.requestedAt)}
                        {r.reminders ? ` · ${r.reminders} relance(s)` : ''}
                      </div>
                    )}
                  </td>
                  <td>
                    {r.forwarder ? r.forwarder === FOB_SALE ? <span className="pill grey">Vente FOB</span> : <b>{r.forwarder}</b> : <span className="pill red">À choisir</span>}
                  </td>
                  <td>
                    {r.loading ? (
                      <>
                        <b className="nowrap">{day(r.loading.date)}</b>
                        <div className={`xs ${r.loading.state === 'validee' || r.loading.state === 'booking' ? 'dep-ok' : 'dep-warn-t'}`}>{LOADING_LABEL[r.loading.state]}</div>
                      </>
                    ) : (
                      <span className="pill orange">Non renseignée</span>
                    )}
                    {r.readyDate && <div className="xs muted">marchandise prête le {fdate(r.readyDate)}</div>}
                    {(['loading_after_etd', 'loading_after_cutoff'] as const).map((k) => {
                      const a = has(r, k);
                      return a ? (
                        <div key={k} className="xs dep-bad">
                          <AlertTriangle size={11} /> {a.text}
                        </div>
                      ) : null;
                    })}
                  </td>
                  <td>
                    <b className="nowrap">{day(r.etd)}</b>
                    <div className={`xs ${r.booking === 'a_booker' ? 'dep-bad' : 'muted'}`}>
                      {when(r.inDays)}
                      {r.etdReal ? ' · réel' : ''}
                    </div>
                  </td>
                  <td>
                    {r.carrier ?? <span className="muted">—</span>}
                    {r.vessel && <div className="xs muted">{r.vessel}</div>}
                    {r.cutoff && <div className="xs">cut-off {fdate(r.cutoff)}</div>}
                  </td>
                  <td>
                    <span className="nowrap">
                      {r.portFrom} → {r.portTo}
                    </span>
                    <div className="xs muted">arrivée {fdate(r.eta)}</div>
                  </td>
                  <td className="right">
                    {r.cbm > 0 ? (
                      <>
                        {dec(r.cbm, 1)} / {r.capacity} m³
                        <div className="xs muted">{Math.round((100 * r.cbm) / r.capacity)} %</div>
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  {finance && (
                    <td className="right nowrap">{Object.keys(r.value).length ? curSumLabel(r.value) : <span className="muted">—</span>}</td>
                  )}
                  <td className="right">
                    <Link to={`/conteneurs?c=${r.id}`} className={`btn sm${r.booking === 'a_booker' ? ' primary' : ''}`} aria-label={`Voir le conteneur ${r.id}`}>
                      Voir <ArrowRight size={13} />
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
