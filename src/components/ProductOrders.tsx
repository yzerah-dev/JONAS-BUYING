import { Link } from 'react-router-dom';
import { currentUser, pfNumbers, productOrderRows, useStore } from '../data/store';
import { canSee } from '../data/permissions';
import { usePricesHidden } from '../data/usePricesHidden';
import type { Product } from '../data/types';
import { cur0 } from '../lib/curr';
import { num, weekLabel } from '../lib/format';
import { Pill, ProformaStatusPill } from './ui';

/** Nombre de commandes (non annulées) qui contiennent le produit : libellé de l'onglet « Commandes (N) » */
export const productOrderCount = (rows: ReturnType<typeof productOrderRows>) => rows.filter((r) => !r.cancelled).length;

/**
 * Développement › fenêtre produit › onglet « Commandes » : les commandes (proformas) rattachées au produit.
 * N° JONAS (lien vers la proforma si l'utilisateur a accès aux proformas), n° de proforma fournisseur, statut, quantité, départ → arrivée ;
 * montant seulement pour qui voit les prix.
 */
export default function ProductOrders({ p }: { p: Product }) {
  const { state } = useStore();
  const me = currentUser(state);
  const noPrices = usePricesHidden();
  const canOpen = canSee(me, 'proformas');
  const rows = productOrderRows(state, p.id);
  const openQty = rows.filter((r) => r.open).reduce((t, r) => t + r.qty, 0);
  if (!rows.length) return <div className="empty small">Aucune commande pour ce produit pour l’instant.</div>;
  return (
    <div className="col">
      <div className="small muted">
        {productOrderCount(rows)} commande(s){openQty ? ` · ${num(openQty)} pcs en cours (pas encore arrivées)` : ''}
      </div>
      <div className="tbl-wrap">
        <table className="tbl pd-orders" aria-label={`Commandes de ${p.ref}`}>
          <thead>
            <tr>
              <th>Commande</th>
              <th>N° proforma</th>
              <th>Statut</th>
              <th className="num">Qté</th>
              <th>Départ → arrivée</th>
              {!noPrices && <th className="num">Montant</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ pf, qty, amount, cancelled }) => (
              <tr key={pf.id} className={cancelled ? 'muted' : ''}>
                <td>
                  {canOpen ? (
                    <Link className="green bold" to={`/proformas/${pf.id}`} title="Ouvrir la proforma">
                      {pf.id}
                    </Link>
                  ) : (
                    <b>{pf.id}</b>
                  )}
                  {pf.title && <div className="small muted">{pf.title}</div>}
                </td>
                <td>{pfNumbers(pf).pi || <span className="muted">—</span>}</td>
                <td>{cancelled ? <Pill color="grey">Annulée</Pill> : <ProformaStatusPill status={pf.status} />}</td>
                <td className="num">{num(qty)}</td>
                <td>
                  {weekLabel(pf.etd)} → {weekLabel(pf.eta)}
                </td>
                {!noPrices && <td className="num">{cur0(amount, pf.currency ?? 'EUR')}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
