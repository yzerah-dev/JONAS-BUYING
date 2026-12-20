// Packing list finale : lue au dépôt, écarts montrés (qté expédiée, carton, poids), appliqués aux fiches et au conteneur ;
// lien « Modifier le contenu » vers l'écran de chargement de la proforma
import * as XLSX from 'xlsx';
import { expect, go, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

test('packing list finale : quantités expédiées, CBM, dimensions et poids mis à jour', async ({ page }) => {
  await resetApp(page);
  const { ref, qty, pid } = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const c = s.containers.find((x: { id: string }) => x.id === 'PLAN-031');
    const a = c.allocations[0];
    const p = s.products.find((x: { id: string }) => x.id === a.productId);
    return { ref: p.ref as string, qty: a.qty as number, pid: p.id as string };
  }, STORAGE_KEY);
  const ws = XLSX.utils.aoa_to_sheet([['PACKING LIST'], [], ['Item No.', 'Description', 'Qty', 'Ctns', 'L', 'W', 'H', 'G.W', 'N.W'], [ref, 'Article', qty - 8, 10, 40.5, 40.5, 52, 15.3, 12.8]]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'PL');
  const buffer = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await go(page, 'conteneurs?c=PLAN-031');
  await page
    .locator('.ctp-round', { hasText: 'Packing List' })
    .locator('input[type=file]')
    .setInputFiles({ name: 'PL.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  const dlg = page.getByRole('dialog', { name: 'Packing list finale' });
  await expect(dlg).toContainText(ref);
  await expect(dlg).toContainText(`qté expédiée ${qty} → ${qty - 8}`);
  await expect(dlg).toContainText('CBM carton');
  await dlg.getByRole('button', { name: /^Appliquer/ }).click();
  await expect(toast(page)).toContainText('Packing list appliquée');
  const after = await page.evaluate(
    ([key, id]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      const p = s.products.find((x: { id: string }) => x.id === id);
      return { cbm: p.cbmCarton, kg: p.cartonKg, l: p.cartonL, qty: s.containers.find((x: { id: string }) => x.id === 'PLAN-031').allocations[0].qty };
    },
    [STORAGE_KEY, pid] as const,
  );
  expect(after).toEqual({ cbm: 0.0853, kg: 15.3, l: 40.5, qty: qty - 8 });
});

test('conteneur : « Modifier le contenu » ouvre le chargement de la proforma, conteneur sélectionné, toutes les proformas', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await go(page, 'conteneurs?c=PLAN-031');
  await page.getByRole('link', { name: 'Modifier le contenu' }).click();
  await expect(page).toHaveURL(/proformas\/[^?]+\?onglet=logistique&c=PLAN-031/);
  await expect(page.getByRole('button', { name: 'Suivi & Logistique' })).toHaveClass(/active/);
  await expect(page.getByRole('button', { name: 'Tous', exact: true }).first()).toHaveClass(/active/);
});

test('chargement : recherche et tri des lignes à ajouter (toutes les proformas)', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await go(page, 'conteneurs?c=PLAN-031');
  await page.getByRole('link', { name: 'Modifier le contenu' }).click();
  const rows = page.locator('.lg-tbl tbody tr');
  await expect(rows.first()).toBeVisible();
  const n = await rows.count();
  const ref = (await rows.last().locator('.ref-tag').first().innerText()).trim();
  await page.getByLabel('Rechercher une réf., un nom, une proforma…').fill(ref);
  await expect(rows.first()).toContainText(ref);
  expect(await rows.count()).toBeLessThanOrEqual(n);
  await page.getByLabel('Rechercher une réf., un nom, une proforma…').fill('');
  await page.getByLabel('Trier').selectOption('ref');
  await expect(rows).toHaveCount(n);
});

test('packing list déposée sans type de fichier (« application/octet-stream ») : lue quand même, type enregistré correct', async ({ page }) => {
  await resetApp(page);
  const { ref, qty } = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const a = s.containers.find((x: { id: string }) => x.id === 'PLAN-031').allocations[0];
    return { ref: s.products.find((x: { id: string }) => x.id === a.productId).ref as string, qty: a.qty as number };
  }, STORAGE_KEY);
  const ws = XLSX.utils.aoa_to_sheet([['PACKING LIST'], [], ['Item No.', 'Description', 'Qty', 'Ctns', 'L', 'W', 'H', 'G.W', 'N.W'], [ref, 'Article', qty - 2, 10, 40, 40, 50, 15, 12]]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'PL');
  const buffer = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await go(page, 'conteneurs?c=PLAN-031');
  await page.locator('.ctp-round', { hasText: 'Packing List' }).locator('input[type=file]').setInputFiles({ name: 'PL.xlsx', mimeType: 'application/octet-stream', buffer });
  await expect(page.getByRole('dialog', { name: 'Packing list finale' })).toContainText(`qté expédiée ${qty} → ${qty - 2}`);
  const type = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).containers.find((x: { id: string }) => x.id === 'PLAN-031').docFiles['Packing List.xlsx'].type, STORAGE_KEY);
  expect(type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});
