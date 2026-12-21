/**
 * Photo principale choisie d'après le nom du fichier (même règle que la V1, src/lib/productPhotos.ts, 21/12/2026).
 * Convention des photos JONAS : « 34039.jpg », « 34039$1.jpg » … « 34039$9.jpg », « 34039$all.jpg » (tous les coloris).
 * Utilisée par le serveur (dépôt d'un média) et par l'écran (annonce avant le dépôt).
 */

const key = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Identifiants d'un article : réf. JONAS, EAN, réf. TCI (V1), réf. fournisseur(s) */
export type ProductIds = (string | null | undefined)[];

/** 2 = tous les coloris (« RÉF$all »), 1 = nom exact de l'article, 0 = autre photo */
export function mainPhotoRank(name: string, ids: ProductIds): number {
  const stem = name.replace(/\.[^.]+$/, '').trim();
  const set = new Set(ids.filter((x): x is string => !!x && !!key(x)).map(key));
  const all = /^(.*?)[\s_$-]+all$/i.exec(stem);
  if (all && set.has(key(all[1]))) return 2;
  return set.has(key(stem)) ? 1 : 0;
}

/** Parmi des photos déposées ensemble, celle qui devient la principale (meilleur rang, la première à égalité) ; aucune si aucun nom ne s'y prête */
export function pickMainPhoto<T>(items: T[], nameOf: (x: T) => string, ids: ProductIds): T | undefined {
  let best: T | undefined;
  let rank = 0;
  for (const x of items) {
    const r = mainPhotoRank(nameOf(x), ids);
    if (r > rank) [best, rank] = [x, r];
  }
  return best;
}

/**
 * Une photo déposée sur un article devient-elle la principale ?
 * - demandée explicitement : oui ;
 * - l'article n'a pas encore de visuel principal : oui ;
 * - sinon, seulement si son nom désigne mieux l'article que celui du visuel principal actuel (« RÉF$all » > « RÉF » > autre).
 */
export function becomesMainPhoto(o: { asked: boolean; name: string; currentMainName: string | null; ids: ProductIds }): { main: boolean; byName: boolean } {
  if (o.asked) return { main: true, byName: false };
  if (o.currentMainName == null) return { main: true, byName: mainPhotoRank(o.name, o.ids) > 0 };
  const rank = mainPhotoRank(o.name, o.ids);
  const better = rank > 0 && rank > mainPhotoRank(o.currentMainName, o.ids);
  return { main: better, byName: better };
}
