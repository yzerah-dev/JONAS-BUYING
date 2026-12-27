// Tous les tableaux : tri au clic sur l'en-tête et filtre (entonnoir) sur chaque colonne, posés par components/tableTools.ts
import { dateKey, kindOf, numKey } from '../../src/components/tableTools';
import { expect, go, resetApp, setUser, test } from './fixtures';
import type { Page } from '@playwright/test';

test('lecture des valeurs : nombres, montants, dates, nature de la colonne', () => {
  expect(numKey('3 024 USD', true)).toBe(3024);
  expect(numKey('1 042 752,50 €', true)).toBe(1042752.5);
  expect(numKey('1,5', true)).toBe(1.5);
  expect(numKey('1,234', false)).toBe(1234);
  expect(numKey('USD 12,000.50', false)).toBe(12000.5);
  expect(numKey('32 % 22,0 / 69 m³', true)).toBe(32);
  expect(numKey('-12', true)).toBe(-12);
  expect(numKey('PF-2026-0185', true)).toBeNull();
  expect(dateKey('18/11/2026 Dans 4 j')).toBe(20261118);
  expect(dateKey('lun. 28/12/2026')).toBe(20261228);
  expect(dateKey('2026-12-31')).toBe(20261231);
  expect(dateKey('2026年12月31日')).toBe(20261231);
  expect(dateKey('14 Nov 2026')).toBe(20261114);
  expect(dateKey('PF-2026-0185')).toBeNull();
  expect(kindOf(['18/11/2026', '—', '02/12/2026'])).toBe('date');
  expect(kindOf(['3 024 USD', '40 000 €', ''])).toBe('num');
  expect(kindOf(['PF-2026-0141', 'PF-2026-0152'])).toBe('text');
});

/** Liste des produits (vue liste) : références dans l'ordre affiché, et marques */
const refs = (page: Page) =>
  page
    .locator('main table.tbl tbody tr:not([data-tt-hide])')
    .evaluateAll((rows) => rows.map((r) => ([...r.children] as HTMLElement[]).map((td) => td.innerText.replace(/\s+/g, ' ').trim()).find(Boolean) ?? ''));
const col = (page: Page, i: number) =>
  page.locator('main table.tbl tbody tr:not([data-tt-hide])').evaluateAll((rows, n) => rows.map((r) => (r.children[n] as HTMLElement).innerText.replace(/\s+/g, ' ').trim()), i);

test('écran interne : tri au clic (sens, inverse, retour à l’ordre d’origine) et filtre par valeurs, sur toute la liste', async ({ page }) => {
  await resetApp(page, 'produits');
  await page.getByRole('group', { name: 'Présentation' }).getByRole('button', { name: 'Liste' }).click();
  const table = page.locator('main table.tbl');
  await expect(table.locator('tbody tr')).toHaveCount(60);
  const before = await refs(page);
  const head = table.locator('thead th', { hasText: 'Marque' });
  const brandIdx = await table.locator('thead th').evaluateAll((ths) => ths.findIndex((t) => t.textContent!.trim() === 'Marque'));

  // 1er clic : A → Z, et toute la liste s'affiche (plus de « Afficher plus »)
  await head.click();
  await expect(head).toHaveAttribute('aria-sort', 'ascending');
  await expect.poll(async () => (await table.locator('tbody tr').count()) > 60).toBe(true);
  const asc = await col(page, brandIdx);
  const coll = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
  expect(asc).toEqual([...asc].sort((a, b) => coll.compare(a, b)));
  // 2e clic : Z → A ; 3e clic : ordre d'origine
  await head.click();
  await expect(head).toHaveAttribute('aria-sort', 'descending');
  const desc = await col(page, brandIdx);
  expect(desc).toEqual([...desc].sort((a, b) => coll.compare(b, a)));
  await head.click();
  await expect(head).toHaveAttribute('aria-sort', 'none');
  expect((await refs(page)).slice(0, 60)).toEqual(before);

  // Entonnoir « Fournisseur » : une case par fournisseur ; décocher tout sauf un
  await table.getByRole('button', { name: 'Filtre de colonne : Fournisseur' }).click();
  const pop = page.getByRole('dialog', { name: 'Filtrer : Fournisseur' });
  const boxes = pop.locator('.tt-vals input[type=checkbox]');
  const n = await boxes.count();
  expect(n).toBeGreaterThan(1);
  const keep = (await pop.locator('.tt-vals label span').first().textContent())!.trim();
  for (let i = 1; i < n; i++) await boxes.nth(i).uncheck();
  const supIdx = await table.locator('thead th').evaluateAll((ths) => ths.findIndex((t) => t.textContent!.trim() === 'Fournisseur'));
  const sups = await col(page, supIdx);
  expect(sups.length).toBeGreaterThan(0);
  expect(new Set(sups)).toEqual(new Set([keep]));
  await expect(pop.locator('.tt-foot')).toContainText(`${sups.length} / `);
  await expect(table.getByRole('button', { name: 'Filtre de colonne : Fournisseur' })).toHaveAttribute('aria-pressed', 'true');
  // Texte « contient »
  await pop.getByRole('button', { name: 'Effacer' }).click();
  await pop.getByLabel('Contient…').fill(keep.slice(0, 4));
  expect((await col(page, supIdx)).every((v) => v.toLowerCase().includes(keep.slice(0, 4).toLowerCase()))).toBe(true);
  await pop.getByRole('button', { name: 'Effacer' }).click();
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(table.locator('tbody tr[data-tt-hide]')).toHaveCount(0);
});

test('l’écran change sa liste pendant un tri : retour exact à son ordre à lui', async ({ page }) => {
  await resetApp(page, 'produits');
  await page.getByRole('group', { name: 'Présentation' }).getByRole('button', { name: 'Liste' }).click();
  const table = page.locator('main table.tbl');
  const search = page.getByPlaceholder('Réf., désignation, EAN…');
  const head = table.locator('thead th', { hasText: 'Marque' });
  // Un premier tri fait afficher toute la liste (plus de limite à 60) ; 3 clics = retour sans tri
  for (let i = 0; i < 3; i++) await head.click();
  await expect(head).toHaveAttribute('aria-sort', 'none');
  // Ordre de l'écran pour la recherche « CP- », sans tri
  await search.fill('CP-');
  await expect.poll(async () => (await refs(page)).every((r) => r.includes('CP-'))).toBe(true);
  const natural = await refs(page);
  expect(natural.length).toBeGreaterThan(2);
  // Tri par marque, puis l'écran change sa liste (recherche) pendant que le tri est posé
  await search.fill('');
  await head.click();
  await search.fill('CP-');
  await expect.poll(async () => (await refs(page)).every((r) => r.includes('CP-'))).toBe(true);
  await head.click();
  await head.click();
  await expect(head).toHaveAttribute('aria-sort', 'none');
  expect(await refs(page)).toEqual(natural);
});

test('portail fournisseur : entonnoir et tri aussi sur « Mes commandes », en anglais', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'sup-tide', 'portail/commandes');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  const table = page.locator('main table.po-pfx').first();
  await expect(table.getByRole('button', { name: 'Column filter: Status' })).toBeVisible();
  const amount = table.locator('thead th', { hasText: 'Amount' });
  await amount.click();
  // Montants : du plus grand au plus petit d'abord
  await expect(amount).toHaveAttribute('aria-sort', 'descending');
  const vals = await table.locator('tbody tr').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-pf')));
  expect(vals).toEqual(['PF-2026-0141', 'PF-2026-0152']);
  await amount.click();
  expect(await table.locator('tbody tr').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-pf')))).toEqual(['PF-2026-0152', 'PF-2026-0141']);
  // Le tableau de bord fournisseur a les mêmes outils
  await go(page, 'portail?vue=products');
  await expect(page.getByRole('region', { name: 'Products to complete' }).getByRole('button', { name: 'Column filter: Value' })).toBeVisible();
  // Colonne de boutons « Action » : ni tri ni filtre
  await expect(page.getByRole('region', { name: 'Products to complete' }).locator('th', { hasText: 'Action' })).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Products to complete' }).locator('th', { hasText: 'Action' }).locator('.tt-ctl')).toHaveCount(0);
});
