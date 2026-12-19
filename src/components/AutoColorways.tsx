import { useEffect, useRef, useState } from 'react';
import { COLORWAY_MAX_TRIES, canEditProduct, currentUser, useStore } from '../data/store';
import type { Product } from '../data/types';
import { createColorwayImages } from '../lib/colorways';

const tried = new Set<string>();
/** Service non configuré (clé absente) : on arrête d'essayer pour cette session */
let off = false;
const STALE_MS = 10 * 60 * 1000;

// 3 essais au plus (compteur partagé par tous les postes), puis arrêt
const due = (p: Product) =>
  !!p.photo &&
  !!p.marketing &&
  (p.marketing.imagesTries ?? 0) < COLORWAY_MAX_TRIES &&
  (p.marketing.images === 'pending' || (p.marketing.images === 'running' && Date.now() - Date.parse(p.marketing.imagesAt ?? '') > STALE_MS));

/**
 * Automatisation : après chaque conseil du directeur marketing, l'image du produit dans chaque coloris conseillé
 * est créée, sans action de l'utilisateur. Un produit à la fois ; le poste qui commence marque la création
 * « en cours » (état partagé) pour que les autres ne la relancent pas.
 */
export default function AutoColorways() {
  const { state, dispatch } = useStore();
  const busy = useRef(false);
  const [tick, setTick] = useState(0);
  const allowed = canEditProduct(currentUser(state));
  const tryKey = (p: Product) => `${p.id}:${p.marketing?.at}:${p.marketing?.imagesAt ?? ''}`;
  const todo = allowed && !off ? state.products.filter((p) => due(p) && !tried.has(tryKey(p))) : [];
  const key = todo.map(tryKey).join(',');

  useEffect(() => {
    if (!key || busy.current) return;
    const p = todo[0];
    const at = p.marketing!.at;
    busy.current = true;
    tried.add(tryKey(p));
    dispatch({ type: 'setColorwayImages', productId: p.id, at, images: [], status: 'running' });
    createColorwayImages(p)
      .then((res) => {
        if (res === 'not_configured' || res === 'unavailable') {
          off = true;
          // Rendue en attente : sera traitée quand le service sera configuré
          dispatch({ type: 'setColorwayImages', productId: p.id, at, images: [], status: 'pending' });
          return;
        }
        if ('error' in res) return dispatch({ type: 'setColorwayImages', productId: p.id, at, images: [], status: 'failed' });
        dispatch({ type: 'setColorwayImages', productId: p.id, at, images: res.images, status: res.images.some(Boolean) ? 'done' : 'failed', ...(res.demo ? { demo: true } : {}) });
      })
      .catch(() => dispatch({ type: 'setColorwayImages', productId: p.id, at, images: [], status: 'failed' }))
      .finally(() => {
        busy.current = false;
        setTick((t) => t + 1);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  return null;
}
