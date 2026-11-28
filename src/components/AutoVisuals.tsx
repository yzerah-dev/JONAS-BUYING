import { useEffect, useRef } from 'react';
import { allPhotos, canEditProduct, currentUser, useStore } from '../data/store';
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
  // Clé d'essai : produit + photo + date de la demande (« Recréer » relance une création pour la même photo)
  const tryKey = (p: (typeof state.products)[number]) => `${p.id}:${p.visuals?.source}:${p.visuals?.at ?? ''}`;
  const todo = allowed && !off ? state.products.filter((p) => p.visuals?.status === 'pending' && allPhotos(p).some((x) => x.fileId === p.visuals!.source && !x.kind) && !tried.has(tryKey(p))) : [];
  const key = todo.map(tryKey).join(',');

  useEffect(() => {
    if (!key || busy.current) return;
    const p = todo[0];
    const source = p.visuals!.source;
    busy.current = true;
    tried.add(tryKey(p));
    createVisuals(
      p,
      state.brands.find((b) => b.id === p.brandId),
      source,
      state.settings,
    )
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
