// Fiche conteneur, onglet « Lots » : quels lots de fabrication sont dans ce conteneur, produit par produit.
// Les lots sont ceux du suivi des lots des produits (rattachés à ce conteneur) ; on peut en ajouter directement ici.
import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import type { Container } from '../data/types';
import { canEditProduct, currentUser, useStore } from '../data/store';
import { fdate, num } from '../lib/format';
import { toast } from './ui-shared';

const EMPTY = { productId: '', lot: '', madeOn: '', useBy: '', qty: '' };

export default function ContainerLots({ c }: { c: Container }) {
  const { state, dispatch } = useStore();
  const can = canEditProduct(currentUser(state));
  const [f, setF] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  // Une ligne par produit du conteneur (quantités cumulées si plusieurs commandes)
  const rows = [...new Set(c.allocations.map((a) => a.productId))].map((pid) => {
    const p = state.products.find((x) => x.id === pid);
    const qty = c.allocations.filter((a) => a.productId === pid).reduce((s, a) => s + a.qty, 0);
    const lots = (p?.lots ?? []).filter((l) => l.containerId === c.id);
    return { pid, p, qty, lots, lotQty: lots.reduce((s, l) => s + (l.qty ?? 0), 0) };
  });
  const withLots = rows.filter((r) => r.lots.length).length;
  const set = (k: keyof typeof EMPTY, v: string) => setF((x) => ({ ...x, [k]: v }));

  function add() {
    const p = state.products.find((x) => x.id === f.productId);
    const lot = f.lot.trim();
    if (!p) return toast('Choisissez le produit');
    if (!lot) return toast('Indiquez le n° de lot');
    if (p.lots?.some((l) => l.lot.toLowerCase() === lot.toLowerCase())) return toast(`Le lot ${lot} existe déjà pour ${p.ref}`);
    const qty = f.qty.trim() ? Number(f.qty.replace(/\s/g, '').replace(',', '.')) : undefined;
    if (qty !== undefined && !(qty > 0)) return toast('Quantité invalide');
    dispatch({
      type: 'addLot',
      productId: p.id,
      lot: { lot, madeOn: f.madeOn || undefined, useBy: f.useBy || undefined, qty, containerId: c.id, proformaId: c.allocations.find((a) => a.productId === p.id)?.proformaId },
    });
    toast(`Lot ${lot} enregistré pour ${p.ref}`);
    setF({ ...EMPTY, productId: f.productId });
  }

  return (
    <div className="mt" aria-label="Lots du conteneur" role="region">
      <div className="row wrap gap">
        <span className="small">
          <b>
            {withLots} / {rows.length}
          </b>{' '}
          produit(s) avec un n° de lot
        </span>
        <span className="grow" />
        {can && rows.length > 0 && !open && (
          <button type="button" className="btn sm primary" onClick={() => setOpen(true)}>
            <Plus size={14} /> Ajouter un lot
          </button>
        )}
      </div>
      {open && (
        <div className="lot-form" role="group" aria-label="Ajouter un lot">
          <label className="wide">
            Produit *
            <select className="mx-input" value={f.productId} onChange={(e) => set('productId', e.target.value)}>
              <option value="">Choisir…</option>
              {rows.map((r) => (
                <option key={r.pid} value={r.pid}>
                  {r.p?.ref ?? r.pid} · {r.p?.name ?? ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            N° de lot *
            <input className="mx-input" value={f.lot} onChange={(e) => set('lot', e.target.value)} />
          </label>
          <label>
            Date de fabrication
            <input className="mx-input" type="date" value={f.madeOn} onChange={(e) => set('madeOn', e.target.value)} />
          </label>
          <label>
            Date limite (DLU / DLC)
            <input className="mx-input" type="date" value={f.useBy} onChange={(e) => set('useBy', e.target.value)} />
          </label>
          <label>
            Quantité (pcs)
            <input className="mx-input" inputMode="numeric" value={f.qty} onChange={(e) => set('qty', e.target.value)} />
          </label>
          <div className="row gap wide" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn sm" onClick={() => (setF(EMPTY), setOpen(false))}>
              Fermer
            </button>
            <button type="button" className="btn sm primary" onClick={add}>
              Enregistrer le lot
            </button>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <div className="empty small mt">Aucun produit dans ce conteneur.</div>
      ) : (
        <table className="tbl mt">
          <thead>
            <tr>
              <th>Produit</th>
              <th>N° de lot</th>
              <th>Fabrication</th>
              <th>Date limite</th>
              <th className="num">Qté lot</th>
              <th>Saisi par</th>
              {can && <th />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.pid}>
                {r.lots.length === 0 ? (
                  <tr>
                    <td>
                      <Link to={`/produits/${r.pid}`} className="bold">
                        {r.p?.ref ?? r.pid}
                      </Link>{' '}
                      <span className="xs muted">
                        {r.p?.name} · {num(r.qty)} pcs
                      </span>
                    </td>
                    <td colSpan={can ? 6 : 5} className="amber small">
                      <AlertTriangle size={13} /> Aucun lot renseigné
                    </td>
                  </tr>
                ) : (
                  r.lots.map((l, i) => (
                    <tr key={l.id}>
                      <td>
                        {i === 0 && (
                          <>
                            <Link to={`/produits/${r.pid}`} className="bold">
                              {r.p?.ref ?? r.pid}
                            </Link>{' '}
                            <span className="xs muted">
                              {r.p?.name} · {num(r.qty)} pcs
                              {r.lotQty > 0 && r.lotQty !== r.qty ? ` · lots : ${num(r.lotQty)} pcs` : ''}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="bold">{l.lot}</td>
                      <td>{l.madeOn ? fdate(l.madeOn) : '—'}</td>
                      <td>{l.useBy ? fdate(l.useBy) : '—'}</td>
                      <td className="num">{l.qty ? num(l.qty) : '—'}</td>
                      <td className="xs muted">{l.by}</td>
                      {can && (
                        <td>
                          <button type="button" className="btn xs ghost" aria-label={`Retirer le lot ${l.lot}`} onClick={() => dispatch({ type: 'removeLot', productId: r.pid, lotId: l.id })}>
                            <Trash2 size={13} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
