import { lazy, type ComponentType } from 'react';

/**
 * Nouvelle version mise en ligne pendant qu'une fenêtre est ouverte : les fichiers de l'ancienne version n'existent plus,
 * une page pas encore ouverte ne peut donc plus se charger (« Failed to fetch dynamically imported module »).
 * On recharge alors l'application, une seule fois, après les enregistrements en cours.
 */
const NEW_VERSION_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading (CSS )?chunk \S+ failed/i;

/** Erreur due à une nouvelle version en ligne (Chrome, Edge, Firefox, Safari) */
export function isNewVersionError(e: unknown): boolean {
  const msg = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e ?? '');
  return NEW_VERSION_ERROR.test(msg);
}

/** Pas plus d'un rechargement automatique par minute (si le serveur ne répond vraiment plus, on n'enchaîne pas) */
const RELOAD_KEY = 'jonas-buying-reload-at';
const AGAIN_AFTER_MS = 60_000;
const SAVE_WAIT_MS = 5_000;

type SaveState = () => { pending: Promise<unknown>; unsent: boolean };
let saves: SaveState = () => ({ pending: Promise.resolve(), unsent: false });
/** Enregistrements en cours (base partagée) : attendus avant de recharger ; une modification pas encore partie empêche le rechargement automatique */
export function registerSaves(state: SaveState) {
  saves = state;
}

/** Recharge l'application pour prendre la nouvelle version. false : déjà tenté il y a moins d'une minute, ou un enregistrement n'est pas parti */
export async function reloadForNewVersion(): Promise<boolean> {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOAD_KEY) ?? 0) < AGAIN_AFTER_MS) return false;
    const { pending, unsent } = saves();
    if (unsent) return false;
    const done = await Promise.race([
      pending.then(
        () => true,
        () => true,
      ),
      new Promise<boolean>((r) => setTimeout(() => r(false), SAVE_WAIT_MS)),
    ]);
    if (!done || saves().unsent) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** Comme React.lazy, avec rechargement automatique quand la page n'existe plus parce qu'une nouvelle version est en ligne */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyLoad<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().catch(async (e: unknown) => {
      if (isNewVersionError(e) && (await reloadForNewVersion())) return new Promise<never>(() => {}); // la page se recharge
      throw e;
    }),
  );
}
