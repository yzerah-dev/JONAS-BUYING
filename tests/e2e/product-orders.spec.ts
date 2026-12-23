// Développement › fenêtre produit › onglet « Commandes (N) » : les commandes (proformas) rattachées au produit
import { expect, go, loginAs, resetApp, test } from './fixtures';
import type { Page } from '@playwright/test';

/** Commandes de la démo qui contiennent le produit (n° et quantité), d'après les données enregistrées */
const ordersOf = (page: Page, id: string) =>
  page.evaluate((id) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const s = JSON.parse(localStorage.getItem(k)!) as { proformas: { id: string; cancelled?: unknown; lines: { productId: string; qty: number }[] }[] };
    return s.proformas
      .filter((pf) => !pf.cancelled && pf.lines.some((l) => l.productId === id))
      .map((pf) => ({ id: pf.id, qty: pf.lines.filter((l) => l.productId === id).reduce((t, l) => t + l.qty, 0) }));
  }, id);

async function openSheet(page: Page, ref: string) {
  await go(page, 'design');
  await page.getByRole('button', { name: /^Toute l’équipe/ }).click();
  await page.getByPlaceholder(/Réf\., produit, fournisseur/).fill(ref);
  await page.locator('.pk-row', { hasText: ref }).first().click();
  const sheet = page.getByRole('dialog', { name: `Pack ${ref}` });
  await expect(sheet).toBeVisible();
  return sheet;
}

test('acheteur : onglet Commandes (N) avec n°, statut, quantité, montant ; clic = la proforma, Retour = Développement', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  const orders = await ordersOf(page, 'CP-T001');
  expect(orders.length).toBeGreaterThan(1);
  const sheet = await openSheet(page, 'CP-T001');
  await sheet.getByRole('button', { name: `Commandes (${orders.length})` }).click();
  const table = sheet.getByRole('table', { name: 'Commandes de CP-T001' });
  await expect(table.locator('tbody tr')).toHaveCount(orders.length);
  await expect(table.locator('thead')).toContainText('Montant');
  for (const o of orders) {
    const row = table.locator('tbody tr', { has: page.getByRole('link', { name: o.id, exact: true }) });
    await expect(row.locator('td.num').first()).toHaveText(o.qty.toLocaleString('fr-FR'));
    await expect(row.locator('.pill')).toHaveCount(1);
  }
  await table.getByRole('link', { name: orders[0].id, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/proformas/${orders[0].id}$`));
  await page.getByRole('button', { name: 'Retour' }).first().click();
  await expect(page).toHaveURL(/#\/design(\?|$)/);
});

test('designer : la liste sans montant ni lien vers les proformas (pas d’accès aux proformas)', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'ABIR');
  const orders = await ordersOf(page, 'CP-T001');
  const sheet = await openSheet(page, 'CP-T001');
  await sheet.getByRole('button', { name: `Commandes (${orders.length})` }).click();
  const table = sheet.getByRole('table', { name: 'Commandes de CP-T001' });
  await expect(table.locator('tbody tr')).toHaveCount(orders.length);
  await expect(table.locator('thead')).not.toContainText('Montant');
  await expect(table).not.toContainText('€');
  await expect(table.getByRole('link')).toHaveCount(0);
  for (const o of orders) await expect(table).toContainText(o.id);
});

test('produit sans commande : Commandes (0) et message', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  const ref = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const s = JSON.parse(localStorage.getItem(k)!) as { products: { id: string; ref: string }[]; proformas: { lines: { productId: string }[] }[] };
    const used = new Set(s.proformas.flatMap((pf) => pf.lines.map((l) => l.productId)));
    return s.products.find((p) => !used.has(p.id))?.ref ?? '';
  });
  test.skip(!ref, 'tous les produits de la démo ont une commande');
  await go(page, 'design');
  await page.getByRole('button', { name: /^Toute l’équipe/ }).click();
  await page.getByPlaceholder(/Réf\., produit, fournisseur/).fill(ref);
  const row = page.locator('.pk-row', { hasText: ref }).first();
  test.skip((await row.count()) === 0, 'produit sans commande absent du Développement');
  await row.click();
  const sheet = page.getByRole('dialog', { name: `Pack ${ref}` });
  await sheet.getByRole('button', { name: 'Commandes (0)' }).click();
  await expect(sheet).toContainText('Aucune commande pour ce produit pour l’instant.');
});
