import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Minus, Plus, ShoppingCart, Trash2, X } from 'lucide-react';
import { byId, cartId, etaFromEtd, nextProformaId, purchasePrice, supplierTerms, useStore } from '../data/store';
import { takenProformaIds } from '../data/supabaseSync';
import type { Product } from '../data/types';
import { useCart, useMigrateOldCart } from '../lib/cart';
import { TODAY, addDays, dec, fdate, money, num } from '../lib/format';
import { ProductThumb } from './ui';
import { toast, backdrop } from './ui-shared';

/** Commande directe en cartons : gros bouton « + 1 carton », puis − [cartons] + ; pièces et volume affichés */
export function CartQty({ p }: { p: Product }) {
  const { dispatch } = useStore();
  const cart = useCart();
  const pcb = Math.max(1, p.pcb || 1);
  const pcs = cart[p.id] ?? 0;
  const ctn = Math.ceil(pcs / pcb);
  const setCtn = (n: number) => dispatch({ type: 'setCartQty', productId: p.id, qty: Math.max(0, n) * pcb });
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  if (!ctn)
    return (
      <div className="cart-qty" onClick={stop} onKeyDown={stop}>
        <button type="button" className="cq-add" aria-label={`Ajouter un carton ${p.ref}`} onClick={() => setCtn(1)}>
          <Plus size={18} strokeWidth={3} /> 1 carton
        </button>
        <div className="cq-info muted">
          {num(pcb)} pcs · {dec(p.cbmCarton, 3)} m³ / ctn
        </div>
      </div>
    );
  return (
    <div className="cart-qty on" onClick={stop} onKeyDown={stop}>
      <div className="cq-row">
        <button type="button" className="cq-btn" aria-label={`Retirer un carton ${p.ref}`} onClick={() => setCtn(ctn - 1)}>
          <Minus size={18} strokeWidth={3} />
        </button>
        <label className="cq-field">
          <input className="cq-input" inputMode="numeric" aria-label={`Cartons au panier ${p.ref}`} value={ctn} onChange={(e) => setCtn(Number(e.target.value.replace(/\D/g, '')) || 0)} />
          <span>ctn</span>
        </label>
        <button type="button" className="cq-btn plus" aria-label={`Ajouter un carton ${p.ref}`} onClick={() => setCtn(ctn + 1)}>
          <Plus size={18} strokeWidth={3} />
        </button>
      </div>
      <div className="cq-info">
        {num(ctn * pcb)} pcs · <b>{dec(ctn * p.cbmCarton, 2)} m³</b>
      </div>
    </div>
  );
}

/** Bouton « Panier (n) » et fenêtre de validation des commandes, une par fournisseur */
export function CartButton() {
  const { state } = useStore();
  useMigrateOldCart();
  const cart = useCart();
  const [open, setOpen] = useState(false);
  const n = Object.keys(cart).length;
  let ctn = 0;
  let cbm = 0;
  for (const [id, pcs] of Object.entries(cart)) {
    const p = state.products.find((x) => x.id === id);
    if (!p) continue;
    const c = Math.ceil(pcs / Math.max(1, p.pcb || 1));
    ctn += c;
    cbm += c * p.cbmCarton;
  }
  return (
    <>
      <button type="button" className={`btn ${n ? 'primary' : ''} cart-btn`} onClick={() => setOpen(true)} aria-label={`Panier (${n})`}>
        <ShoppingCart size={16} /> Panier {n > 0 && <b className="cart-count">{n}</b>}
        {n > 0 && (
          <span className="cart-sum">
            {num(ctn)} ctn · {dec(cbm, 1)} m³
          </span>
        )}
      </button>
      {open && <CartDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function CartDialog({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const carts = state.carts ?? [];
  const [armed, setArmed] = useState(false);
  return (
    <div className="palette-back" {...backdrop(onClose)}>
      <div className="card rc-dialog bk-dialog np-dialog" role="dialog" aria-label="Panier" onMouseDown={(e) => e.stopPropagation()}>
        <header className="rc-head">
          <div>
            <h2>Paniers fournisseurs</h2>
            <span className="muted small">Un panier par fournisseur, partagé par l’équipe : en attente jusqu’à sa validation, qui envoie le bon de commande et demande la proforma.</span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            {carts.length > 0 && (
              <button
                type="button"
                className={`btn ${armed ? 'danger' : 'ghost'}`}
                onBlur={() => setArmed(false)}
                onClick={() => {
                  if (!armed) return setArmed(true);
                  carts.forEach((c) => dispatch({ type: 'clearCart', supplierId: c.sup }));
                  setArmed(false);
                  toast('Paniers vidés');
                }}
              >
                <Trash2 size={16} /> {armed ? 'Confirmer : tout vider' : 'Vider les paniers'}
              </button>
            )}
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
              <X size={20} />
            </button>
          </div>
        </header>
        <div className="bk-form" style={{ display: 'grid', gap: 14 }}>
          {!carts.length && <p className="muted">Paniers vides : utilisez « + 1 carton » sur les produits, ou acceptez une offre de prix.</p>}
          {carts.map((c) => (
            <SupplierCartCard key={c.id} supplierId={c.sup} onOrdered={(_, last) => last && onClose()} />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Panier d'un fournisseur (en attente) : produits, cartons, CBM, montant ; « Valider » crée la commande :
 * le fournisseur reçoit le bon de commande (e-mail + portail) et dépose sa proforma.
 */
export function SupplierCartCard({ supplierId, onOrdered }: { supplierId: string; onOrdered?: (proformaId: string, last: boolean) => void }) {
  const { state, dispatch } = useStore();
  const navigate = useNavigate();
  const cart = (state.carts ?? []).find((c) => c.id === cartId(supplierId));
  const [etd, setEtd] = useState(addDays(TODAY, 70));
  const [title, setTitle] = useState('');
  const [armed, setArmed] = useState(false);
  if (!cart) return null;
  const sup = byId(state.suppliers, supplierId);
  const list = cart.lines.map((l) => ({ p: state.products.find((x) => x.id === l.productId), qty: l.qty })).filter((x): x is { p: Product; qty: number } => !!x.p);
  const cur = supplierTerms(state, supplierId).currency;
  const total = list.reduce((t, { p, qty }) => t + qty * purchasePrice(state, p.id).price, 0);
  const cbm = list.reduce((t, { p, qty }) => t + (p.pcb ? Math.ceil(qty / p.pcb) * p.cbmCarton : 0), 0);
  const fid = supplierId.replace(/\W/g, '');
  const setQty = (p: Product, qty: number) => dispatch({ type: 'setCartQty', productId: p.id, qty });
  const order = async (draft = false) => {
    // Numéros déjà pris en base : jamais celui d'une proforma qu'un collègue vient de créer
    const id = nextProformaId(state, await takenProformaIds());
    dispatch({
      type: 'createProforma',
      id,
      supplierId,
      title: (title || `Commande ${sup.shortName} ${fdate(TODAY)}`).trim(),
      etd,
      eta: etaFromEtd(etd),
      lines: list.map(({ p, qty }) => ({ productId: p.id, qty, price: purchasePrice(state, p.id).price })),
      order: { source: 'panier', ...(draft ? { draft: true } : {}) },
    });
    dispatch({ type: 'clearCart', supplierId });
    toast(
      draft
        ? `Commande ${id} enregistrée en brouillon : à travailler, puis « Valider et demander la proforma »`
        : `Commande ${id} validée : bon de commande envoyé à ${sup.shortName}, qui dépose sa proforma`,
    );
    const last = (state.carts ?? []).length <= 1;
    onOrdered?.(id, last);
    if (last) navigate(`/proformas/${id}`);
  };
  return (
    <section className="card pad cart-sup bk-wide" aria-label={`Panier ${sup.shortName}`}>
      <div className="row wrap" style={{ gap: 8 }}>
        <b style={{ fontSize: 16 }}>
          {sup.flag} {sup.name}
        </b>
        <span className="pill orange">En attente de validation</span>
        <span className="pill grey">{list.length} produit(s)</span>
        <div className="grow" />
        <span className="small">
          {dec(cbm, 1)} m³ · <b>{money(total, cur)}</b>
        </span>
        <button
          type="button"
          className={`btn sm ${armed ? 'danger' : 'ghost'}`}
          aria-label={`Vider ${sup.shortName}`}
          onBlur={() => setArmed(false)}
          onClick={() => {
            if (!armed) return setArmed(true);
            dispatch({ type: 'clearCart', supplierId });
            toast(`Panier ${sup.shortName} vidé`);
          }}
        >
          <Trash2 size={14} /> {armed ? 'Confirmer' : 'Vider'}
        </button>
      </div>
      <div className="xs muted">
        Mis à jour le {cart.updatedAt.slice(0, 10).split('-').reverse().join('/')} par {cart.updatedBy}
      </div>
      <table className="tbl mt">
        <thead>
          <tr>
            <th>Produit</th>
            <th className="num">Cartons</th>
            <th className="num">Pièces</th>
            <th className="num">CBM</th>
            <th className="num">PA</th>
            <th className="num">Montant</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map(({ p, qty }) => {
            const pa = purchasePrice(state, p.id);
            const pcb = Math.max(1, p.pcb || 1);
            return (
              <tr key={p.id}>
                <td>
                  <div className="row" style={{ gap: 8 }}>
                    <ProductThumb product={p} size={34} />
                    <div>
                      <span className="ref-tag">{p.ref}</span>
                      <div className="xs">{p.name.slice(0, 60)}</div>
                    </div>
                  </div>
                </td>
                <td className="num">
                  <input
                    className="input alloc-input"
                    inputMode="numeric"
                    aria-label={`Cartons ${p.ref}`}
                    value={Math.ceil(qty / pcb)}
                    onChange={(e) => setQty(p, (Number(e.target.value.replace(/\D/g, '')) || 0) * pcb)}
                  />
                </td>
                <td className="num">
                  {num(qty)}
                  <div className="xs muted">{pcb} pcs/ctn</div>
                </td>
                <td className="num">{dec(Math.ceil(qty / pcb) * p.cbmCarton, 2)}</td>
                <td className="num">{money(pa.price, pa.currency)}</td>
                <td className="num">{money(qty * pa.price, pa.currency)}</td>
                <td>
                  <button type="button" className="icon-btn danger-ico" aria-label={`Retirer ${p.ref} du panier`} onClick={() => setQty(p, 0)}>
                    <Trash2 size={15} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="row wrap mt" style={{ gap: 10, alignItems: 'flex-end' }}>
        <label htmlFor={`ct-t-${fid}`} className="grow">
          Intitulé
          <input id={`ct-t-${fid}`} className="input" placeholder={`Commande ${sup.shortName} ${fdate(TODAY)}`} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label htmlFor={`ct-d-${fid}`}>
          Chargement souhaité
          <input id={`ct-d-${fid}`} className="input" type="date" value={etd} onChange={(e) => setEtd(e.target.value)} />
        </label>
        <button type="button" className="btn" disabled={!list.length} onClick={() => order(true)} title="La commande reste interne : vous la travaillez, puis vous demandez la proforma">
          Enregistrer en brouillon (à travailler)
        </button>
        <button type="button" className="btn primary" disabled={!list.length} onClick={() => order()}>
          Valider · envoyer le bon de commande et demander la proforma
        </button>
      </div>
    </section>
  );
}
