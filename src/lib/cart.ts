import { useEffect } from 'react';
import { canOrder, currentUser, useAuth, useStore, type State } from '../data/store';

/** Panier : produit → quantité en pièces (tous fournisseurs) */
export type Cart = Record<string, number>;

/** Paniers par fournisseur, partagés par l'équipe : vue « produit → pièces » */
export function cartMap(s: State): Cart {
  const out: Cart = {};
  for (const c of s.carts ?? []) for (const l of c.lines) out[l.productId] = l.qty;
  return out;
}

export function useCart(): Cart {
  const { state } = useStore();
  return cartMap(state);
}

/** Ancien panier gardé dans ce navigateur (avant les paniers partagés) : repris une fois dans les paniers fournisseur */
const OLD_KEY = (userId: string) => `jonas-buying-cart-${userId}`;
export function useMigrateOldCart() {
  const { state, dispatch } = useStore();
  const me = currentUser(state);
  const allowed = canOrder(me);
  useEffect(() => {
    if (!allowed) return;
    try {
      const raw = localStorage.getItem(OLD_KEY(me.id));
      if (!raw) return;
      localStorage.removeItem(OLD_KEY(me.id));
      const old = JSON.parse(raw) as Cart;
      for (const [productId, qty] of Object.entries(old)) if (qty > 0 && state.products.some((p) => p.id === productId)) dispatch({ type: 'setCartQty', productId, qty });
    } catch {
      /* rien à reprendre */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.id, allowed]);
}

/** Peut passer commande depuis le catalogue (acheteurs, Direction, Pilote) */
export function useCanOrder() {
  const auth = useAuth();
  return auth.can('proforma.edit') || auth.can('proforma.sign');
}
