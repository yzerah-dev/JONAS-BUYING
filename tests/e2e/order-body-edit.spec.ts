// Corps de la commande (onglet Produits, liste) : prix, quantité (arrondie au colis), marque et designer modifiables
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('commande : prix, quantité, marque et designer modifiables dans le tableau des produits', async ({ page }) => {
  await resetApp(page);
  await go(page, 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: 'Liste' }).click();
  const row = page.locator('tr', { hasText: 'CP-B110' });

  // Quantité : arrondie au colis supérieur (PCB 48), sans quitter la page
  const qty = row.getByLabel('Quantité CP-B110');
  await qty.fill('1000');
  await qty.press('Enter');
  await expect(toast(page)).toContainText('1 008 pcs (arrondi au colis de 48)');
  await expect(qty).toHaveValue('1008');
  await expect(page).toHaveURL(/proformas\/PF-2026-0146/);

  // Prix d'achat (virgule acceptée) → montant de la ligne
  const price = row.getByLabel('Prix d’achat CP-B110');
  await price.fill('70,5');
  await price.press('Tab');
  await expect(price).toHaveValue('70.5');
  await expect(row).toContainText('71 064,00');

  // Échap annule la saisie
  await qty.fill('5');
  await qty.press('Escape');
  await expect(qty).toHaveValue('1008');

  // Marque et designer
  const brand = row.getByLabel('Marque CP-B110');
  const before = await brand.inputValue();
  const other = await brand.locator('option').evaluateAll((os, b) => (os as HTMLOptionElement[]).map((o) => o.value).find((v) => v !== b)!, before);
  await brand.selectOption(other);
  await expect(toast(page)).toContainText('CP-B110 : marque');
  await expect(brand).toHaveValue(other);
  const designer = row.getByLabel('Designer CP-B110');
  await designer.selectOption('ROLAND');
  await expect(toast(page)).toContainText('pack affecté à ROLAND');
  await expect(designer).toHaveValue('ROLAND');

  // Journal de la proforma
  await page.getByRole('button', { name: /Historique/ }).click();
  await expect(page.getByText(/Produit CP-B110 modifié : qté \d+ → 1008 pcs/)).toBeVisible();

  // Commande signée, pas encore partie : prix et quantités verrouillés, changement par avenant accepté par le fournisseur
  await go(page, 'proformas/PF-2026-0148');
  await page.getByRole('button', { name: /^Produits/ }).click();
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.getByText(/Commande signée : prix et quantités verrouillés/)).toBeVisible();
  await expect(page.getByLabel('Quantité JO-J201')).toHaveCount(0);
  const r2 = page.locator('tr', { hasText: 'JO-J201' });
  await r2.getByRole('button', { name: 'Proposer un avenant' }).click();
  const amend = page.getByRole('group', { name: 'Demander une modification JO-J201' });
  await amend.getByLabel('Qté JO-J201').fill('2000');
  await amend.getByLabel('Motif JO-J201').fill('Client : quantité augmentée');
  await amend.getByRole('button', { name: 'Envoyer' }).click();
  await expect(toast(page)).toContainText('Avenant envoyé au fournisseur (JO-J201)');
  await expect(r2).toContainText('Avenant en attente du fournisseur');
  await expect(page.getByRole('region', { name: 'Avenants en attente du fournisseur' })).toContainText('Client : quantité augmentée');
  // Le fournisseur accepte l'avenant dans son portail : la quantité est appliquée (arrondie au colis)
  await loginAs(page, 'Wang Lei');
  await go(page, 'portail/proformas?pf=PF-2026-0148');
  const banner = page.getByRole('region', { name: /avenant\(s\) proposé\(s\) par JONAS/ });
  await expect(banner).toContainText('JO-J201');
  await banner.getByRole('button', { name: 'Accepter' }).click();
  await expect(toast(page)).toContainText('Avenant accepté : JO-J201');
  const q2 = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    return JSON.parse(localStorage.getItem(k)!)
      .proformas.find((p: { id: string }) => p.id === 'PF-2026-0148')
      .lines.find((l: { productId: string }) => l.productId === 'JO-J201').qty as number;
  });
  expect(q2).toBeGreaterThanOrEqual(2000);
  await loginAs(page, 'David');

  // Proforma partie : prix et quantités figés
  await go(page, 'proformas/PF-2026-0139');
  await page.getByRole('button', { name: /^Produits/ }).click();
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.getByLabel('Quantité AB-M026')).toHaveCount(0);
  await expect(page.locator('tr', { hasText: 'AB-M026' })).toContainText('40 000');
});
