// Fournisseurs : recherche, filtre et tri par pays, vue liste en plus des cartes
import { expect, go, loginAs, resetApp, test } from './fixtures';
import type { Page } from '@playwright/test';

type Sup = { id: string; name: string; country: string; city: string; contact: { name: string; email: string } };
const suppliersOf = (page: Page) =>
  page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    return JSON.parse(localStorage.getItem(k)!).suppliers as Sup[];
  });

test('recherche par nom, ville ou e-mail du contact ; compteur filtré ; effacer', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  const sups = await suppliersOf(page);
  await go(page, 'fournisseurs');
  const total = sups.length;
  await expect(page.locator('.page-head .pill')).toHaveText(`${total} fournisseurs`);
  const one = sups.find((s) => s.contact?.email)!;
  const search = page.getByLabel('Rechercher un fournisseur');
  // E-mail du contact
  await search.fill(one.contact.email);
  await expect(page.locator('main .pcard')).toHaveCount(sups.filter((s) => s.contact?.email === one.contact.email).length);
  await expect(page.locator('main .pcard').first()).toContainText(one.name);
  // Ville sans accent ni majuscule
  const city = sups.find((s) => s.city)!.city;
  await search.fill(
    city
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase(),
  );
  const n = sups.filter((s) => s.city === city).length;
  await expect(page.locator('main .pcard')).toHaveCount(n);
  await expect(page.locator('.page-head .pill')).toHaveText(`${n} / ${total} fournisseurs`);
  // Rien trouvé
  await search.fill('zzzz-introuvable');
  await expect(page.locator('main')).toContainText('Aucun fournisseur ne correspond à cette recherche.');
  await page.getByRole('button', { name: 'Effacer les filtres' }).click();
  await expect(page.locator('main .pcard')).toHaveCount(total);
});

test('pays : filtre avec nombre par pays ; tri par pays avec un titre par pays, « À préciser » à la fin', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  const sups = await suppliersOf(page);
  await go(page, 'fournisseurs');
  const byCountry = new Map<string, number>();
  for (const s of sups) byCountry.set(s.country || 'À préciser', (byCountry.get(s.country || 'À préciser') ?? 0) + 1);
  const [country, n] = [...byCountry].sort((a, b) => b[1] - a[1])[0];
  await page.getByRole('button', { name: 'Pays', exact: true }).click();
  await page
    .getByRole('listbox', { name: 'Pays' })
    .getByRole('option', { name: new RegExp(`${country}.*${n} fournisseur`) })
    .click();
  await expect(page.locator('main .pcard')).toHaveCount(n);
  await expect(page).toHaveURL(new RegExp(`pays=${encodeURIComponent(country)}`));
  await page.getByRole('button', { name: `Retirer le filtre Pays` }).click();
  await expect(page.locator('main .pcard')).toHaveCount(sups.length);
  // Tri par pays : un titre par pays, dans l'ordre alphabétique
  await page.getByRole('button', { name: 'Trier', exact: true }).click();
  await page.getByRole('option', { name: 'Tri : pays' }).click();
  const expected = [...byCountry.keys()].filter((c) => c !== 'À préciser').sort((a, b) => a.localeCompare(b, 'fr'));
  if (byCountry.has('À préciser')) expected.push('À préciser');
  await expect(page.locator('h3.sup-group')).toHaveCount(expected.length);
  const titles = await page.locator('h3.sup-group').allInnerTexts();
  expected.forEach((c, i) => expect(titles[i]).toContain(`${c} · ${byCountry.get(c)}`));
});

test('vue liste : mêmes fournisseurs, colonnes, clic = fiche ; Retour garde la vue et la recherche ; vue retenue', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  const sups = await suppliersOf(page);
  await go(page, 'fournisseurs');
  await page.getByRole('button', { name: 'Liste', exact: true }).click();
  const table = page.getByRole('table', { name: 'Liste des fournisseurs' });
  await expect(table.locator('tbody tr')).toHaveCount(sups.length);
  await expect(table.locator('thead')).toContainText('Montant commandes');
  for (const h of ['Fournisseur', 'Pays – ville', 'Contact', 'Produits', 'Proformas', 'Conteneurs', 'CBM', 'Statut']) await expect(table.locator('thead')).toContainText(h);
  // Tri par nom (par défaut) : ordre alphabétique
  const names = await table.locator('tbody tr td:first-child b').allInnerTexts();
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })));
  const target = sups[0];
  await page.getByLabel('Rechercher un fournisseur').fill(target.name);
  await table.locator('tbody tr', { hasText: target.name }).first().click();
  await expect(page).toHaveURL(new RegExp(`#/fournisseurs/${target.id}$`));
  await page.goBack();
  await expect(page.getByLabel('Rechercher un fournisseur')).toHaveValue(target.name);
  await expect(page.getByRole('table', { name: 'Liste des fournisseurs' })).toBeVisible();
  // Depuis le menu : la vue liste est retenue
  await go(page, 'proformas');
  await go(page, 'fournisseurs');
  await expect(page.getByRole('table', { name: 'Liste des fournisseurs' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Liste', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('sans droit « Voir la finance » (Logistique) : pas de montant, ni dans les cartes ni dans la liste, ni en tri', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Logistique');
  await go(page, 'fournisseurs');
  await expect(page.locator('main .pcard').first()).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Montant commandes');
  await page.getByRole('button', { name: 'Trier', exact: true }).click();
  await expect(page.getByRole('option', { name: 'Tri : montant commandes' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Liste', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Liste des fournisseurs' }).locator('thead')).not.toContainText('Montant');
});
