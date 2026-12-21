// Palettisation (cartons par couche, couches par palette, hauteur et poids palette) : remplie par l'entrepôt JONAS,
// plus demandée au fournisseur. Le fournisseur garde les cartons par conteneur (20', 40', 40' HC).
import { expect, go, loginAs, resetApp, test } from './fixtures';
import { isAllowed, load } from '../../src/data/store';
import { MATRIX_FIELDS, matrixView } from '../../src/lib/matrix';

const PALLET = ['PA02', 'PA03', 'PA05', 'PA06'];
const CONTAINER = ['PA07', 'PA08', 'PA09'];

test('règle : la palette est un champ JONAS ; le fournisseur ne peut pas l’écrire, ni être relancé dessus', () => {
  const who = Object.fromEntries(MATRIX_FIELDS.filter((f) => f.bloc === 9).map((f) => [f.code, f.who]));
  for (const c of ['PA01', ...PALLET]) expect(who[c], c).toBe('j');
  for (const c of CONTAINER) expect(who[c], c).toBe('f');

  const s = load();
  const sup = s.users.find((u) => u.name === 'Mr. Chen')!;
  const p = s.products.find((x) => x.id === 'CP-T001')!;
  expect(p.supplierId).toBe(sup.supplierId);
  const buyer = s.users.find((u) => u.role === 'acheteur' && u.active)!;
  const as = (id: string) => ({ ...s, currentUserId: id });
  const write = (code: string, uid: string) => isAllowed(as(uid), { type: 'setMatrix', productId: p.id, values: { [code]: '5' } });
  for (const c of PALLET) {
    expect(write(c, sup.id), `fournisseur ${c}`).toBe(false);
    expect(write(c, buyer.id), `acheteur ${c}`).toBe(true);
  }
  for (const c of CONTAINER) expect(write(c, sup.id), `fournisseur ${c}`).toBe(true);

  // Une palette vide ne compte pas dans ce qu'il reste au fournisseur ; elle compte pour JONAS
  const supplier = s.suppliers.find((x) => x.id === p.supplierId);
  const empty = matrixView({ ...p, matrix: { ...p.matrix, values: { ...(p.matrix?.values ?? {}), PA02: '', PA03: '' } } } as typeof p, supplier);
  const full = matrixView({ ...p, matrix: { ...p.matrix, values: { ...(p.matrix?.values ?? {}), PA02: '6', PA03: '5' } } } as typeof p, supplier);
  expect(empty.missingBy.f).toBe(full.missingBy.f);
  expect(empty.missingBy.j).toBe(full.missingBy.j + 2);
});

test('portail : plus de questions palette, l’étape s’appelle « Conteneur » (FR, EN, 中文)', async ({ page }) => {
  await resetApp(page);
  await page.evaluate(() => localStorage.setItem('jonas-buying-lang', 'fr'));
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail/produits/CP-T001');
  const sup = page.locator('section.mxp');
  const steps = sup.locator('.mxs-steps');
  await expect(steps).not.toContainText('Palette');
  await steps.getByRole('button', { name: /^\d\. Conteneur/ }).click();
  for (const c of PALLET) await expect(sup.getByLabel(new RegExp(`^${c} `))).toHaveCount(0);
  await expect(sup.getByLabel(/^PA09 /)).toBeVisible();
  await expect(sup.locator('.mxp-block h4')).toHaveText(['Conteneur']);
  await expect(sup).not.toContainText(/palett/i);

  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(steps.getByRole('button', { name: /^\d\. Container/ })).toBeVisible();
  await expect(sup.locator('.mxp-block h4')).toHaveText(['Container']);
  await expect(sup).not.toContainText(/pallet/i);

  await page.getByRole('button', { name: '中文', exact: true }).click();
  await expect(steps.getByRole('button', { name: /^\d\. 集装箱/ })).toBeVisible();
  await expect(steps).not.toContainText('托盘');
  await expect(sup.locator('.mxp-block h4')).toHaveText(['集装箱']);
});

test('fiche produit JONAS : la palette reste à remplir par JONAS (vert) dans Logistique', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.locator('.tabs').getByRole('button', { name: 'Logistique & Conteneurs' }).click();
  const log = page.getByRole('region', { name: 'Inner, carton & palettisation' });
  for (const c of PALLET) await expect(log.locator('.mx-q.who-j', { has: page.getByLabel(new RegExp(`^${c} `)) }), c).toHaveCount(1);
  await expect(log.locator('.mx-q.who-f', { has: page.getByLabel(/^PA09 /) })).toHaveCount(1);
});
