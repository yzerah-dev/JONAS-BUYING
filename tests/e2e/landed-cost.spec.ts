// Prix de revient : PA converti + fret et frais d'approche au m³ + droits de douane et antidumping sur la valeur CIF
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import { landedCost, load } from '../../src/data/store';

test('calcul : PA 1 USD, 10 pcs / carton de 0,05 m³, droits 6,5 %, antidumping 30 %', () => {
  const s = load();
  const p = { ...s.products[0], id: 'X1', pcb: 10, cbmCarton: 0.05, paSupplier: { price: 1, currency: 'USD' as const }, customs: { duty: 6.5, antidumping: 30 } };
  const st = { ...s, products: [...s.products, p], settings: { ...s.settings, fx: { ...s.settings.fx, USD: 0.93 } } };
  const c = landedCost(st, p);
  // 40HC 69 m³ rempli à 90 % = 62,1 m³ ; 0,005 m³ par pièce
  expect(c.pa).toBeCloseTo(0.93, 6);
  expect(c.freight).toBeCloseTo(((3500 * 0.93) / 62.1) * 0.005, 6);
  expect(c.fees).toBeCloseTo((900 / 62.1) * 0.005, 6);
  expect(c.customsValue).toBeCloseTo(c.pa + c.freight, 6);
  expect(c.duty).toBeCloseTo(c.customsValue * 0.065, 6);
  expect(c.antidumping).toBeCloseTo(c.customsValue * 0.3, 6);
  expect(c.total).toBeCloseTo(1.69965, 4);
});

test('fiche produit : case « Prix de revient », détail, douane et antidumping enregistrés ; hypothèses dans Paramètres', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'produits/CP-T001');
  await expect(page.locator('.kpi', { hasText: 'Prix de revient' })).toBeVisible();
  const card = page.getByRole('region', { name: 'Prix de revient' });
  await expect(card).toContainText('Fret maritime (40HC');
  await expect(card).toContainText('Droits de douane 0,0 %');
  const before = await card.locator('.lc-total').innerText();
  await card.getByLabel('Code SH').fill('6402 20 00');
  await card.getByLabel('Droits de douane (%)').fill('17');
  await card.getByLabel('Antidumping (%)').fill('16,5');
  await card.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('Douane CP-T001 enregistrée');
  await expect(card).toContainText('Droits de douane 17,0 %');
  await expect(card).toContainText('Antidumping 16,5 %');
  await expect(card.locator('.lc-total')).not.toHaveText(before);

  // Paramètres : fret plus cher → prix de revient plus élevé
  const withDuty = await card.locator('.lc-total').innerText();
  await go(page, 'parametres');
  const set = page.getByRole('region', { name: 'Prix de revient' });
  await set.getByLabel('Fret 40HC').fill('9000');
  await set.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('Hypothèses du prix de revient enregistrées');
  await go(page, 'produits/CP-T001');
  await expect(page.getByRole('region', { name: 'Prix de revient' }).locator('.lc-total')).not.toHaveText(withDuty);
});
