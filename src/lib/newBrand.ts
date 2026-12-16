// « + Nouvelle marque… » dans les listes de marques : demande le nom, crée la marque si elle n'existe pas, renvoie son id
import type { Action, State } from '../data/store';
import { brandFor } from './productSheet';

export const NEW_BRAND = '__new_brand__';

export function askNewBrand(state: State, dispatch: (a: Action) => void): { id: string; name: string } | undefined {
  const name = window.prompt('Nom de la nouvelle marque')?.trim();
  if (!name) return undefined;
  const b = brandFor(state.brands, name);
  const existing = state.brands.find((x) => x.id === b.id || x.name.trim().toLowerCase() === name.toLowerCase());
  if (existing) return { id: existing.id, name: existing.name };
  dispatch({ type: 'setBrands', brands: [...state.brands, { ...b, tagline: '' }] });
  return { id: b.id, name: b.name };
}
