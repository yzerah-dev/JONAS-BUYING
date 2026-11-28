import { useEffect, useRef } from 'react';
import { canEditProduct, currentUser, useStore } from '../data/store';
import { createColorwayImages } from '../lib/colorways';

const tried = new Set<string>();
/** Service non configuré (clé absente) : on arrête d'essayer pour cette session */
let off = false;

/**
 * Automatisation : après chaque conseil du directeur marketing, l'image du produit dans chaque coloris conseillé
 * est créée, sans action de l'utilisateur. Un produit à la fois, pour l'équipe JONAS qui peut modifier les fiches.
 */
export default function AutoColorways() {
  const { state, dispatch } = useStore();
  const busy = useRef(false);
  const allowed = canEditProduct(currentUser(state));
  const todo = allowed && !off ? state.products.filter((p) => p.marketing?.images === 'pending' && p.photo && !tried.has(`${p.id}:${p.marketing.at}`)) : [];
  const key = todo.map((p) => `${p.id}:${p.marketing!.at}`).join(',');

  useEffect(() => {
    if (!key || busy.current) return;
    const p = todo[0];
    const at = p.marketing!.at;
    busy.current = true;
    tried.add(`${p.id}:${at}`);
    createColorwayImages(p)
      .then((res) => {
        if (res === 'not_configured' || res === 'unavailable') {
          off = true;
          return;
        }
        if ('error' in res) return dispatch({ type: 'setColorwayImages', productId: p.id, at, images: [], status: 'failed' });
        dispatch({ type: 'setColorwayImages', productId: p.id, at, images: res.images, status: res.images.some(Boolean) ? 'done' : 'failed', ...(res.demo ? { demo: true } : {}) });
      })
      .catch(() => dispatch({ type: 'setColorwayImages', productId: p.id, at, images: [], status: 'failed' }))
      .finally(() => {
        busy.current = false;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}
