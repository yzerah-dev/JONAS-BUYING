import { landedCost, type State } from '../data/store';
import type { Product } from '../data/types';
import { computePriceGrid, priceParams } from './priceGrid';

/** Grille d'un produit : PR arrivage importé, sinon prix de revient calculé de la fiche ; paramètres de l'appli */
export const gridOf = (s: State, p: Product) => computePriceGrid(p.priceGrid ?? {}, landedCost(s, p).total, priceParams(s.settings.priceParams));
