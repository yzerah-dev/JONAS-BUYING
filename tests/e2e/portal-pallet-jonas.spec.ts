// Palettisation (cartons par couche, couches par palette, hauteur et poids palette) : remplie par l'entrepôt JONAS,
// plus demandée au fournisseur. Le fournisseur garde les cartons par conteneur (20', 40', 40' HC).
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import { ROLE_DEFS } from '../../src/data/permissions';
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

test('droit « Remplir la palette » : la Logistique (entrepôt) remplit la palette et rien d’autre de la fiche', () => {
  const s = load();
  const p = s.products.find((x) => x.id === 'CP-T001')!;
  const log = s.users.find((u) => u.role === 'logistique' && u.active)!;
  const as = (id: string) => ({ ...s, currentUserId: id });
  const write = (values: Record<string, string>, uid = log.id) => isAllowed(as(uid), { type: 'setMatrix', productId: p.id, values });
  expect(write({ PA01: 'EUR 80×120', PA02: '6', PA03: '5', PA05: '160', PA06: '420' })).toBe(true);
  // Le reste de la fiche : non (cartons par conteneur, carton, champs JONAS hors palette), même mêlé à la palette
  for (const c of ['PA07', 'PA09', 'CT03', 'PR13', 'GE02']) expect(write({ [c]: '5' }), c).toBe(false);
  expect(write({ PA02: '6', CT03: '60' })).toBe(false);
  // Sans le droit : refusé (désactivé, ou rôle qui ne l'a pas)
  const off = { ...as(log.id), users: s.users.map((u) => (u.id === log.id ? { ...u, active: false } : u)) };
  expect(isAllowed(off, { type: 'setMatrix', productId: p.id, values: { PA02: '6' } })).toBe(false);
  for (const role of ['designer', 'validateur', 'finance'] as const) {
    expect(ROLE_DEFS[role].perms, role).not.toContain('product.pallet');
    const u = s.users.find((x) => x.role === role && x.active);
    if (u) expect(write({ PA02: '6' }, u.id), role).toBe(false);
  }
  for (const role of ['pilote', 'direction', 'acheteur', 'logistique'] as const) expect(ROLE_DEFS[role].perms, role).toContain('product.pallet');
});

test('écran : ERIC JALLON (Logistique) remplit la palette dans « Logistique & Conteneurs », le carton reste en lecture', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'ERIC JALLON');
  await go(page, 'produits/CP-T001');
  await page.locator('.tabs').getByRole('button', { name: 'Logistique & Conteneurs' }).click();
  const log = page.getByRole('region', { name: 'Inner, carton & palettisation' });
  await expect(log.locator('.mx-ro[aria-label^="CT03 "]')).toBeVisible();
  await expect(log.locator('.mx-ro[aria-label^="PA09 "]')).toBeVisible();
  await log.getByLabel(/^PA02 /).fill('6');
  await log.getByLabel(/^PA03 /).fill('5');
  await log.getByLabel(/^PA05 /).fill('160');
  await log.getByLabel(/^PA06 /).fill('420');
  await log.locator('.mxp-foot').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('Référencement');
  await expect(log.getByLabel(/^PA04 /)).toHaveText('30');
  // Enregistré : toujours là après rechargement, et visible par JONAS
  await page.reload();
  await page.locator('.tabs').getByRole('button', { name: 'Logistique & Conteneurs' }).click();
  await expect(page.getByRole('region', { name: 'Inner, carton & palettisation' }).getByLabel(/^PA02 /)).toHaveValue('6');
});
