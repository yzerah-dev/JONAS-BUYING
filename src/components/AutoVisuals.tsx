import { useEffect, useRef } from 'react';
import { canEditProduct, currentUser, useStore } from '../data/store';
import { createVisuals } from '../lib/visuals';

/** Produits déjà traités pendant cette session (pas de nouvel essai en boucle) */
const tried = new Set<string>();
/** Service non configuré (clé absente) : on arrête d'essayer pour cette session, les demandes restent en attente */
let off = false;

/**
 * Automatisation : dès qu'une nouvelle photo principale est déposée sur un produit, deux visuels sont créés
 * (fond blanc, ambiance) et ajoutés à sa galerie, sans action de l'utilisateur. Un produit à la fois.
 * Tourne pour l'équipe JONAS qui peut modifier les fiches.
 */
export default function AutoVisuals() {
  const { state, dispatch } = useStore();
  const busy = useRef(false);
  const allowed = canEditProduct(currentUser(state));
  const todo = allowed && !off ? state.products.filter((p) => p.visuals?.status === 'pending' && p.photo?.fileId === p.visuals.source && !tried.has(`${p.id}:${p.visuals.source}`)) : [];
  const key = todo.map((p) => `${p.id}:${p.visuals!.source}`).join(',');

  useEffect(() => {
    if (!key || busy.current) return;
    const p = todo[0];
    const source = p.visuals!.source;
    busy.current = true;
    tried.add(`${p.id}:${source}`);
    createVisuals(p)
      .then((res) => {
        if (res === 'not_configured' || res === 'unavailable') {
          off = true;
          return;
        }
        if ('error' in res) {
          dispatch({ type: 'setVisuals', productId: p.id, visuals: { source, status: 'failed', at: new Date().toISOString(), error: res.error } });
          return;
        }
        dispatch({ type: 'setVisuals', productId: p.id, photos: res.photos, visuals: { source, status: 'done', at: new Date().toISOString(), ...(res.demo ? { demo: true } : {}) } });
      })
      .catch(() => dispatch({ type: 'setVisuals', productId: p.id, visuals: { source, status: 'failed', at: new Date().toISOString(), error: 'erreur' } }))
      .finally(() => {
        busy.current = false;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}
