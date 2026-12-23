// Recherche par mots-clés : une seule règle pour les listes et la recherche rapide.

/** Texte comparable : minuscules, sans accents */
export const normText = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const compact = (v: string) => v.replace(/[^a-z0-9]/g, '');

/**
 * Chaque mot de la recherche doit se trouver dans le texte, dans n'importe quel ordre, sans tenir compte des majuscules ni des accents.
 * Les numéros se comparent aussi sans séparateurs : « PRIX-26141 », « prix 26141 » et « PRIX26141 » se valent.
 * Le texte peut être découpé en champs (une ligne par champ) : la comparaison sans séparateurs reste dans un même champ.
 */
export function matchesKeywords(text: string, query: string): boolean {
  const q = normText(query).trim();
  if (!q) return true;
  const hay = normText(text);
  const fields = hay.split('\n').map(compact);
  const inField = (x: string) => !!x && fields.some((f) => f.includes(x));
  if (inField(compact(q))) return true;
  return q.split(/\s+/).every((w) => hay.includes(w) || inField(compact(w)));
}
