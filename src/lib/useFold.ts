// Carte repliable (« Masquer » / « Afficher ») : le choix est gardé sur cet appareil, par carte
import { useState } from 'react';

export function useFold(key: string, initial = false): [boolean, () => void] {
  const k = `jb-fold-${key}`;
  const [hidden, setHidden] = useState(() => {
    try {
      const v = localStorage.getItem(k);
      return v === null ? initial : v === '1';
    } catch {
      return initial;
    }
  });
  const toggle = () =>
    setHidden((h) => {
      try {
        localStorage.setItem(k, h ? '0' : '1');
      } catch {
        /* stockage indisponible : le choix vaut pour cette page */
      }
      return !h;
    });
  return [hidden, toggle];
}
