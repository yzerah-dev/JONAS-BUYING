// Nouvelle version mise en ligne pendant qu'une fenêtre est ouverte : les fichiers de l'ancienne version n'existent plus.
// La page suivante se recharge seule (une fois) au lieu d'afficher « Cette page n'a pas pu s'afficher ».
import { expect, resetApp, setUser, test } from './fixtures';
import { isNewVersionError } from '../../src/lib/newVersion';

test('messages des navigateurs reconnus (Chrome, Firefox, Safari, CSS) ; une vraie erreur de donnée ne l’est pas', () => {
  expect(isNewVersionError(new TypeError('Failed to fetch dynamically imported module: https://jonas-buying.vercel.app/assets/Quotations-BQX2NWhM.js'))).toBe(true);
  expect(isNewVersionError(new TypeError('error loading dynamically imported module: https://x/assets/a.js'))).toBe(true);
  expect(isNewVersionError(new TypeError('Importing a module script failed.'))).toBe(true);
  expect(isNewVersionError(new Error('Unable to preload CSS for /assets/Quotations-abc.css'))).toBe(true);
  expect(isNewVersionError(new TypeError("Cannot read properties of undefined (reading 'localeCompare')"))).toBe(false);
  expect(isNewVersionError(null)).toBe(false);
});

test('page dont le fichier a disparu : l’application se recharge une fois et la page s’affiche', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'direction', 'proformas');
  let refused = 0;
  await page.route(/\/assets\/Quotations-[^/]+\.js$/, (route) => {
    // Premier essai : fichier de l'ancienne version introuvable ; après le rechargement, la nouvelle version répond
    if (refused++ === 0) return route.abort();
    return route.continue();
  });
  let loads = 0;
  page.on('load', () => loads++);
  await page.locator('.sidebar').getByRole('link', { name: 'Offres de prix' }).click();
  await expect(page).toHaveURL(/#\/offres$/);
  await expect(page.locator('.page-error')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Offres de prix/ })).toBeVisible();
  expect(loads).toBe(1);
  // Redemandé après le rechargement (le navigateur peut aussi le précharger : nombre exact sans importance)
  expect(refused).toBeGreaterThan(1);
});

test('fichier toujours introuvable après le rechargement : message « Nouvelle version » et bouton « Recharger la page », pas de boucle', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'direction', 'proformas');
  let refused = 0;
  await page.route(/\/assets\/Quotations-[^/]+\.js$/, (route) => {
    refused++;
    return route.abort();
  });
  let loads = 0;
  page.on('load', () => loads++);
  await page.locator('.sidebar').getByRole('link', { name: 'Offres de prix' }).click();
  const box = page.getByRole('alert', { name: 'Nouvelle version de JONAS BUYING' });
  await expect(box).toBeVisible();
  await expect(box).toContainText('Une nouvelle version a été mise en ligne');
  await expect(box.getByRole('button', { name: 'Recharger la page' })).toBeVisible();
  await expect(box.getByRole('button', { name: 'Réessayer' })).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(loads).toBe(1);
  // Redemandé après le rechargement (le navigateur peut aussi le précharger : nombre exact sans importance)
  expect(refused).toBeGreaterThan(1);
  // Une autre page (déjà disponible) s'ouvre normalement
  await page.locator('.sidebar').getByRole('link', { name: 'Proformas' }).click();
  await expect(page.locator('.page-error')).toHaveCount(0);
});
