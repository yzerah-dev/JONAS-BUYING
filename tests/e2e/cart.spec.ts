// Panier : commander depuis Total – Produits (+ par carton), une commande par fournisseur, demande de proforma au fournisseur
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('panier : + par carton, validation par fournisseur, le fournisseur reçoit la demande de proforma', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits');
  await page.getByPlaceholder('Réf., désignation, EAN…').fill('CP-T001');
  // Un clic sur + = un carton ajouté directement (pièces et volume affichés)
  await page.getByRole('button', { name: 'Ajouter un carton CP-T001' }).click();
  await expect(page.getByLabel('Cartons au panier CP-T001')).toHaveValue('1');
  await page.getByRole('button', { name: 'Ajouter un carton CP-T001' }).click();
  await expect(page.getByLabel('Cartons au panier CP-T001')).toHaveValue('2');
  await expect(page.locator('.cart-qty', { has: page.getByLabel('Cartons au panier CP-T001') })).toContainText('48 pcs');
  await expect(page.locator('.cart-qty', { has: page.getByLabel('Cartons au panier CP-T001') })).toContainText('m³');
  await page.getByPlaceholder('Réf., désignation, EAN…').fill('JO-J205');
  await page.getByRole('button', { name: 'Ajouter un carton JO-J205' }).click();
  // Panier : une section par fournisseur
  await page.getByRole('button', { name: 'Panier (2)' }).click();
  const dlg = page.getByRole('dialog', { name: 'Panier' });
  await expect(dlg.getByRole('region')).toHaveCount(2);
  const tide = dlg.getByRole('region', { name: /Panier Tide Living/ });
  await tide.getByLabel('Cartons CP-T001').fill('21');
  await expect(tide).toContainText('504');
  await tide.getByRole('button', { name: 'Valider · envoyer le bon de commande et demander la proforma' }).click();
  await expect(toast(page)).toContainText('Commande PF-2026-0154 validée');
  await expect(dlg.getByRole('region')).toHaveCount(1);
  const pf = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    return JSON.parse(localStorage.getItem(k)!).proformas.find((p: { id: string }) => p.id === 'PF-2026-0154');
  });
  expect(pf).toMatchObject({ supplierId: 'tide', status: 'a_signer', order: { source: 'panier' }, lines: [{ productId: 'CP-T001', qty: 504 }] });
  // Le reste du panier (autre fournisseur) est gardé
  await dlg.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('button', { name: 'Panier (1)' })).toBeVisible();
  // Le fournisseur : proforma à déposer
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail/proformas');
  await expect(page.locator('.week-head', { hasText: 'PF-2026-0154' })).toContainText('À vous : déposer la proforma');
});

test('panier : vider un fournisseur, puis tout le panier (avec confirmation)', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits');
  const search = page.getByPlaceholder('Réf., désignation, EAN…');
  for (const ref of ['CP-T001', 'JO-J205']) {
    await search.fill(ref);
    await page.getByRole('button', { name: `Ajouter un carton ${ref}` }).click();
  }
  await search.fill('');
  await page.getByRole('button', { name: 'Panier (2)' }).click();
  const dlg = page.getByRole('dialog', { name: 'Panier' });
  await expect(dlg.getByRole('region')).toHaveCount(2);
  // Un fournisseur : 1er clic arme, 2e confirme
  await dlg.getByRole('button', { name: 'Vider Tide Living' }).click();
  await expect(dlg.getByRole('region')).toHaveCount(2);
  await dlg.getByRole('button', { name: 'Vider Tide Living' }).click();
  await expect(toast(page)).toContainText('Panier Tide Living vidé');
  await expect(dlg.getByRole('region')).toHaveCount(1);
  // Tout le panier
  await dlg.getByRole('button', { name: 'Vider les paniers' }).click();
  await dlg.getByRole('button', { name: 'Confirmer : tout vider' }).click();
  await expect(toast(page)).toContainText('Paniers vidés');
  await expect(dlg).toContainText('Paniers vides');
  await dlg.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('button', { name: 'Panier (0)' })).toBeVisible();
});

test('paniers par fournisseur partagés : ajoutés par un acheteur, validés par la Direction depuis Offres de prix', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits');
  await page.getByPlaceholder('Réf., désignation, EAN…').fill('CP-T001');
  await page.getByRole('button', { name: 'Ajouter un carton CP-T001' }).click();
  // La Direction voit le panier en attente dans Offres de prix › Paniers fournisseurs
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'offres?mode=paniers');
  const tide = page.getByRole('region', { name: /Panier Tide Living/ });
  await expect(tide).toContainText('En attente de validation');
  await expect(tide).toContainText('CP-T001');
  await expect(tide).toContainText('par David');
  await tide.getByRole('button', { name: 'Valider · envoyer le bon de commande et demander la proforma' }).click();
  await expect(toast(page)).toContainText('bon de commande envoyé à Tide Living');
  await expect(page).toHaveURL(/proformas\/PF-2026-0154/);
  // Bon de commande préparé pour le fournisseur (e-mail « nouvelle commande »)
  await expect(page.locator('.mo-card', { hasText: 'Tide Living' })).toBeVisible();
  await go(page, 'offres?mode=paniers');
  await expect(page.locator('main')).toContainText('Aucun panier en attente');
});
