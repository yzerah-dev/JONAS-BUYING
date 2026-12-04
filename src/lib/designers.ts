import { UNASSIGNED, useStore } from '../data/store';

/** Designers proposés : l'équipe design active, plus ceux déjà présents sur des packs */
export function useDesigners() {
  const { state } = useStore();
  return [...new Set([...state.users.filter((u) => u.role === 'designer' && u.active && u.designerName).map((u) => u.designerName!), ...state.products.map((p) => p.pack.designer)])]
    .filter((d) => d && d !== UNASSIGNED)
    .sort();
}
