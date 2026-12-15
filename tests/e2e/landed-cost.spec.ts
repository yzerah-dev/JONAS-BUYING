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

test('incoterm et origine : Pologne en DDU = PA seul ; Chine en CIF = sans fret ; DDP = tout compris', () => {
  const s = load();
  const base = { ...s.products[0], id: 'X2', pcb: 4, cbmCarton: 0.06, paSupplier: { price: 2, currency: 'EUR' as const }, customs: { duty: 6.5, antidumping: 0 } };
  const run = (country: string, incoterm?: string) => {
    const sup = { ...s.suppliers.find((x) => x.id === base.supplierId)!, country, incoterm };
    return landedCost({ ...s, suppliers: s.suppliers.map((x) => (x.id === sup.id ? sup : x)), products: [...s.products, base] }, base);
  };
  const pl = run('Pologne', 'DDU');
  expect(pl.total).toBeCloseTo(2, 6);
  expect(pl.duty).toBe(0);
  expect(pl.eu).toBe(true);
  // Pologne sans incoterm (FOB par défaut) : ni fret maritime ni douane, seulement le transport / frais d'approche
  const plFob = run('Pologne');
  expect(plFob.freight).toBe(0);
  expect(plFob.duty).toBe(0);
  const cif = run('Chine', 'CIF');
  expect(cif.freight).toBe(0);
  expect(cif.fees).toBeGreaterThan(0);
  expect(cif.duty).toBeCloseTo(2 * 0.065, 6);
  const ddp = run('Chine', 'DDP');
  expect(ddp.total).toBeCloseTo(2, 6);
  const fob = run('Chine', 'FOB');
  expect(fob.freight).toBeGreaterThan(0);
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

test('fiche produit : cartes Prix de revient et Assortiment repliables, total toujours visible', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'produits/CP-T001');
  const card = page.getByRole('region', { name: 'Prix de revient' });
  await card.getByRole('button', { name: 'Masquer' }).click();
  await expect(card.locator('.lc-tbl')).toHaveCount(0);
  await expect(card.locator('.lc-total')).toBeVisible();
  await card.getByRole('button', { name: 'Afficher' }).click();
  await expect(card.locator('.lc-tbl')).toBeVisible();
});
