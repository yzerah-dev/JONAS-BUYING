// Tableau de bord › Conteneurs en mer / Arrivées sous 7 jours : une ligne par conteneur avec tout ce qu'il faut voir
// (transitaire, compagnie, navire, BL, trajet, départ réel, arrivée, dédouanement, livraison, documents, remplissage). Lignes : seaRows (lib/dashboardLists).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Check, X } from 'lucide-react';
import { CUSTOMS_LABEL, FOB_SALE } from '../data/types';
import { ETA_KIND_LABEL, type SeaRow } from '../lib/dashboardLists';
import { curSumLabel } from '../lib/curr';
import { dec, fdate } from '../lib/format';
import ContainerTrack from './ContainerTrack';
import { CtnCell, dayLabel, FilterChips, relDays, SupplierOrdersCell, type ChipDef } from './dashParts';

const has = (r: SeaRow, k: SeaRow['alerts'][number]['k']) => r.alerts.some((a) => a.k === k);

export default function SeaTable({ rows, scope, label, finance = false }: { rows: SeaRow[]; scope: 'mer' | 'arrivees'; label: string; finance?: boolean }) {
  const [show, setShow] = useState('tous');
  const defs: ChipDef<SeaRow>[] = [
    { k: 'tous', label: 'Tous', test: () => true },
    { k: 'depassee', label: 'Arrivée dépassée', test: (r) => r.inDays < 0, tone: 'red' },
    ...(scope === 'mer' ? [{ k: 'semaine', label: 'Arrivent sous 7 jours', test: (r: SeaRow) => r.inDays >= 0 && r.inDays <= 7, tone: 'green' as const }] : []),
    { k: 'docs', label: 'Documents manquants', test: (r) => has(r, 'docs'), tone: 'orange' },
    { k: 'livraison', label: 'Sans rendez-vous de livraison', test: (r) => !r.deliveryDate, tone: 'orange' },
    { k: 'dedouane', label: 'Dédouanés', test: (r) => r.customs === 'dedouane', tone: 'green' },
  ];
  const f = defs.find((x) => x.k === show) ?? defs[0];
  const list = rows.filter(f.test);
  return (
    <>
      <FilterChips rows={rows} defs={defs} value={f.k} onChange={setShow} />
      {list.length === 0 ? (
        <div className="empty pad">Aucun conteneur dans ce filtre.</div>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl db-tbl dep-tbl" aria-label={label}>
            <thead>
              <tr>
                <th>Conteneur</th>
                <th>Fournisseur · commandes</th>
                <th>Transitaire</th>
                <th>Compagnie · navire</th>
                <th>Trajet · départ</th>
                <th>Arrivée (ETA)</th>
                <th>Dédouanement</th>
                <th>Livraison entrepôt</th>
                <th>Documents</th>
                <th className="right">Remplissage</th>
                {finance && <th className="right">Valeur</th>}
                <th className="right">Action</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} data-id={r.id} className={r.inDays < 0 ? 'late' : ''}>
                  <CtnCell id={r.id} name={r.name} type={r.type} number={r.number} />
                  <SupplierOrdersCell supplier={r.supplier} orders={r.orders} />
                  <td>{r.forwarder ? r.forwarder === FOB_SALE ? <span className="pill grey">Vente FOB</span> : <b>{r.forwarder}</b> : <span className="muted">—</span>}</td>
                  <td>
                    {r.carrier ?? <span className="muted">—</span>}
                    {r.vessel && <div className="xs muted">{r.vessel}</div>}
                    {r.blNumber && <div className="xs">BL {r.blNumber}</div>}
                  </td>
                  <td>
                    <span className="nowrap">
                      {r.portFrom} → {r.portTo}
                    </span>
                    <div className="xs muted">
                      {r.etdReal ? 'parti le' : 'départ prévu le'} {fdate(r.etd)}
                    </div>
                  </td>
                  <td>
                    <b className="nowrap">{dayLabel(r.eta)}</b>
                    <div className={`xs ${r.inDays < 0 ? 'dep-bad' : r.inDays <= 2 ? 'dep-warn-t' : 'muted'}`}>
                      {r.inDays < 0 ? `Dépassée de ${-r.inDays} j` : relDays(r.inDays)} · {ETA_KIND_LABEL[r.etaKind]}
                    </div>
                  </td>
                  <td>
                    {r.customs ? (
                      <span className={`pill ${r.customs === 'dedouane' ? 'green' : 'orange'}`}>{CUSTOMS_LABEL[r.customs]}</span>
                    ) : (
                      <span className="muted">Pas commencé</span>
                    )}
                  </td>
                  <td>
                    {r.deliveryDate ? (
                      <b className="nowrap">{dayLabel(r.deliveryDate)}</b>
                    ) : (
                      <span className={`pill ${r.inDays <= 7 ? 'orange' : 'grey'}`}>Pas de rendez-vous</span>
                    )}
                    <div className="xs muted">{r.warehouse}</div>
                  </td>
                  <td>
                    <div className="sea-docs">
                      {r.docs.map((d) => (
                        <span key={d.label} className={d.ok ? 'dep-ok' : 'dep-bad'} title={d.ok ? `${d.label} reçu` : `${d.label} manquant`}>
                          {d.ok ? <Check size={12} /> : <X size={12} />} {d.label}
                        </span>
                      ))}
                    </div>
                    {has(r, 'orders') && (
                      <div className="xs dep-bad">
                        <AlertTriangle size={11} /> Contenu à renseigner
                      </div>
                    )}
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
                    <div className="sea-act">
                      <ContainerTrack number={r.number} carrier={r.carrier} compact />
                      <Link to={`/conteneurs?c=${r.id}`} className={`btn sm${r.inDays < 0 ? ' primary' : ''}`} aria-label={`Voir le conteneur ${r.id}`}>
                        Voir <ArrowRight size={13} />
                      </Link>
                    </div>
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
