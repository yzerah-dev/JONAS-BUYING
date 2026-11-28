import { useEffect, useRef, useState } from 'react';
import { allPhotos, canEditProduct, currentUser, useStore } from '../data/store';
import type { Product } from '../data/types';
import { createVisuals } from '../lib/visuals';

/** Produits déjà traités pendant cette session (pas de nouvel essai en boucle) */
const tried = new Set<string>();
/** Service non configuré (clé absente) : on arrête d'essayer pour cette session, les demandes restent en attente */
let off = false;
/** Une prise en charge abandonnée (onglet fermé) peut être reprise par un autre poste après ce délai */
const STALE_MS = 10 * 60 * 1000;

/** À créer : demande en attente, ou prise en charge abandonnée ; la photo source est une photo déposée (pas un visuel) */
const due = (p: Product) =>
  !!p.visuals &&
  (p.visuals.status === 'pending' || (p.visuals.status === 'running' && Date.now() - Date.parse(p.visuals.at ?? '') > STALE_MS)) &&
  allPhotos(p).some((x) => x.fileId === p.visuals!.source && !x.kind);

/**
 * Automatisation : dès qu'une nouvelle photo principale est déposée sur un produit, les visuels sont créés
 * (fond blanc, ambiance, mockup marque) et ajoutés à sa galerie, sans action de l'utilisateur. Un produit à la fois.
 * Tourne pour l'équipe JONAS qui peut modifier les fiches ; le poste qui commence marque la création « en cours »
 * (état partagé) : les autres postes ne la relancent pas.
 */
export default function AutoVisuals() {
  const { state, dispatch } = useStore();
  const busy = useRef(false);
  // Relance la file à la fin de chaque création (un résultat ignoré ne change pas la file)
  const [tick, setTick] = useState(0);
  const allowed = canEditProduct(currentUser(state));
  // Clé d'essai : produit + photo + date de la demande (« Recréer » relance une création pour la même photo)
  const tryKey = (p: Product) => `${p.id}:${p.visuals?.source}:${p.visuals?.at ?? ''}`;
  const todo = allowed && !off ? state.products.filter((p) => due(p) && !tried.has(tryKey(p))) : [];
  const key = todo.map(tryKey).join(',');

  useEffect(() => {
    if (!key || busy.current) return;
    const p = todo[0];
    const source = p.visuals!.source;
    busy.current = true;
    tried.add(tryKey(p));
    // Prise en charge partagée : les autres postes ne lancent pas la même création
    const claimed = new Date().toISOString();
    tried.add(`${p.id}:${source}:${claimed}`);
    dispatch({ type: 'setVisuals', productId: p.id, visuals: { source, status: 'running', at: claimed } });
    createVisuals(
      p,
      state.brands.find((b) => b.id === p.brandId),
      source,
      state.settings,
    )
      .then((res) => {
        if (res === 'not_configured' || res === 'unavailable') {
          off = true;
          // Rendue en attente : sera traitée quand le service sera configuré
          dispatch({ type: 'setVisuals', productId: p.id, visuals: { source, status: 'pending', at: p.visuals?.at } });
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
        setTick((t) => t + 1);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  return null;
}
