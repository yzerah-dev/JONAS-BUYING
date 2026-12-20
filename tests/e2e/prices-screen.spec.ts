// Prix réservés à l'écran : sans « Voir la finance » (Logistique, Designer, Validateur), aucun prix ni montant
import { expect, resetApp, setUser, test } from './fixtures';
import { load } from '../../src/data/store';

const s0 = load();
const idOf = (role: string) => s0.users.find((u) => u.role === role)!.id;
const pf = s0.proformas.find((p) => p.lines.length > 0 && p.lines.every((l) => l.price > 0))!;
const sup = s0.suppliers.find((x) => s0.proformas.some((p) => p.supplierId === x.id))!;
const MONEY = /\d\s?(€|\b(EUR|USD|CNY)\b)|(€|US\$)\s?\d/;

test('Logistique : commande sans colonne PA ni montant, fiche fournisseur sans finance, pas d’offres de prix', async ({ page }) => {
  await resetApp(page);
  await setUser(page, idOf('logistique'), `proformas/${pf.id}`);
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.locator('main table.tbl').first()).toBeVisible();
  await expect(page.locator('main thead th', { hasText: /^PA$/ })).toHaveCount(0);
  await expect(page.locator('main thead th', { hasText: /^Montant$/ })).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Montant total');
  expect(await page.locator('main').innerText()).not.toMatch(MONEY);
  // Menu : pas d'« Offres de prix », et l'adresse directe est refusée
  await expect(page.locator('nav.sidebar a', { hasText: 'Offres de prix' })).toHaveCount(0);
  await setUser(page, idOf('logistique'), 'offres');
  await expect(page.locator('main')).toContainText('Accès non autorisé');
  // Fiche fournisseur : ni bloc « Finances », ni onglet factures & finance
  await setUser(page, idOf('logistique'), `fournisseurs/${sup.id}`);
  await expect(page.locator('main .card-title', { hasText: /^Finances$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Mes factures & finance/ })).toHaveCount(0);
  expect(await page.locator('main').innerText()).not.toMatch(MONEY);
});

test('Designer : fiche produit sans PA, prix de revient ni grille de prix', async ({ page }) => {
  const p = s0.products.find((x) => (x.pa ?? 0) > 0)!;
  await resetApp(page);
  await setUser(page, idOf('designer'), `produits/${p.id}`);
  await expect(page.locator('main')).toContainText(p.ref);
  await expect(page.locator('main')).not.toContainText('Prix de revient');
  expect(await page.locator('main').innerText()).not.toMatch(MONEY);
});

test('Acheteur et Pilote : les prix restent visibles', async ({ page }) => {
  await resetApp(page);
  for (const role of ['acheteur', 'pilote']) {
    await setUser(page, idOf(role), `proformas/${pf.id}`);
    await page.getByRole('button', { name: 'Liste' }).click();
    await expect(page.locator('main thead th', { hasText: /^PA$/ }).first(), role).toBeVisible();
    await expect(page.locator('main').getByText('Montant total').first(), role).toBeVisible();
  }
  await expect(page.locator('nav.sidebar a', { hasText: 'Offres de prix' })).toHaveCount(1);
});
