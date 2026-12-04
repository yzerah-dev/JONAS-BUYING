// Prix de la proforma du fournisseur différents de la commande JONAS : JONAS valide ou refuse chaque prix
import { Check, X } from 'lucide-react';
import { useAuth, useStore } from '../data/store';
import type { Proforma } from '../data/types';
import { money } from '../lib/format';
import { toast } from './ui-shared';

export default function PriceReview({ pf }: { pf: Proforma }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const list = pf.priceReview ?? [];
  if (!list.length) return null;
  const cur = pf.currency ?? 'EUR';
  const ids = list.map((r) => r.productId);
  const can = auth.allowed({ type: 'reviewPrice', id: pf.id, productIds: ids, accept: true });
  const act = (productIds: string[], accept: boolean) => {
    dispatch({ type: 'reviewPrice', id: pf.id, productIds, accept });
    toast(
      accept
        ? `${productIds.length} prix validé(s) : appliqué(s) à la commande et aux fiches`
        : `${productIds.length} prix refusé(s) : prix de la commande gardé · demandez une nouvelle proforma au fournisseur`,
    );
  };
  return (
    <div className="card pad mb prv" role="region" aria-label="Prix proposés par le fournisseur">
      <div className="row wrap" style={{ gap: 8 }}>
        <b>Prix proposés par le fournisseur à valider ({list.length})</b>
        <span className="small muted">Sa proforma n’a pas les prix de votre commande. Rien n’est appliqué tant que vous n’avez pas validé ; la signature attend.</span>
        <div className="grow" />
        {can && list.length > 1 && (
          <>
            <button type="button" className="btn sm primary" onClick={() => act(ids, true)}>
              <Check size={13} /> Tout valider
            </button>
            <button type="button" className="btn sm" onClick={() => act(ids, false)}>
              <X size={13} /> Tout refuser
            </button>
          </>
        )}
      </div>
      <table className="tbl mt">
        <thead>
          <tr>
            <th>Produit</th>
            <th className="num">Prix commandé</th>
            <th className="num">Prix proforma</th>
            <th className="num">Écart</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((r) => {
            const p = state.products.find((x) => x.id === r.productId);
            const pct = r.ordered ? ((r.proposed - r.ordered) / r.ordered) * 100 : 0;
            return (
              <tr key={r.productId}>
                <td>
                  <span className="ref-tag">{p?.ref ?? r.productId}</span> <span className="small">{p?.name}</span>
                </td>
                <td className="num">{money(r.ordered, cur)}</td>
                <td className="num bold">{money(r.proposed, cur)}</td>
                <td className={`num bold ${pct > 0 ? 'red' : 'green'}`}>
                  {pct > 0 ? '+' : ''}
                  {pct.toFixed(1)} %
                </td>
                <td>
                  {can && (
                    <div className="row" style={{ gap: 6, flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                      <button type="button" className="btn sm primary" aria-label={`Valider le prix ${p?.ref ?? r.productId}`} onClick={() => act([r.productId], true)}>
                        <Check size={13} /> Valider
                      </button>
                      <button type="button" className="btn sm" aria-label={`Refuser le prix ${p?.ref ?? r.productId}`} onClick={() => act([r.productId], false)}>
                        <X size={13} /> Refuser
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
