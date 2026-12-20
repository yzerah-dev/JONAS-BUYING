import { currentUser, useStore } from './store';
import { pricesHidden } from '../lib/prices';

/** Équipe sans « Voir la finance » : écrans de prix (grille, prix de revient, paiements, offres) masqués */
export function usePricesHidden() {
  const { state } = useStore();
  return pricesHidden(currentUser(state));
}
