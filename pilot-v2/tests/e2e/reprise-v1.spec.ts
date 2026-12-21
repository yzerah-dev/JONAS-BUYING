/**
 * Changements de la V1 du 21/12/2026 repris dans la V2 (aperçu, données fictives) :
 * 1. Portail › Mes commandes : présentée comme la liste interne (pastilles avec compteurs, numéros, photo dans sa vignette),
 *    lien d'une action groupée → seulement les commandes concernées, « Tout afficher ».
 * 2. Palette : la Logistique la remplit (et seulement elle) ; le fournisseur ne la voit pas.
 * 3. Photo principale choisie d'après le nom du fichier lors d'un dépôt de plusieurs photos.
 * Aucun test ne clique sur un envoi de commande ou de conteneur au fournisseur.
 */
import { expect, test, type Page } from '@playwright/test';

async function login(page: Page, who: RegExp) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.getByRole('button', { name: who }).first().click({ timeout: 60_000 });
  await expect(page.locator('.topbar')).toBeVisible();
  return errors;
}
const go = (page: Page, path: string) => page.goto(`./#${path}`);
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64',
);

test('portail (chinois) : Mes commandes comme la liste interne, commandes concernées, Tout afficher', async ({ page }) => {
  const errors = await login(page, /Wang Lei/);
  await go(page, '/portail/commandes');
  const row = page.locator('tr', { hasText: 'DEMO-PF-0001' });
  await expect(row).toBeVisible();
  // Pastilles de filtre avec compteurs ; écran de portable : les 3 numéros regroupés sous la commande, sans défilement horizontal
  await expect(page.locator('th', { hasText: '下一步' })).toBeVisible();
  await expect(page.locator('th', { hasText: '形式发票号' })).toBeHidden();
  await expect(row.locator('.po-nums-inline')).toBeVisible();
  const wrap = page.locator('.po-page .table-wrap');
  await expect.poll(() => wrap.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  // Écran de 1200 px : pas de défilement horizontal non plus (colonne Production masquée, comme en V1)
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(page.locator('th.po-prod')).toBeHidden();
  await expect.poll(() => wrap.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  // Grand écran : une colonne par numéro
  await page.setViewportSize({ width: 1600, height: 900 });
  for (const h of ['形式发票号', '贵方订单号', 'JONAS 订单号', '下一步']) await expect(page.locator('th', { hasText: h })).toBeVisible();
  await expect(row.locator('.po-nums-inline')).toBeHidden();
  await page.setViewportSize({ width: 1360, height: 860 });
  await expect(page.locator('.chip', { hasText: '待我处理' })).toBeVisible();
  await expect(page.locator('.chip.on')).toContainText('进行中');
  // Photo du premier article : gardée dans sa vignette (pas de grande image qui recouvre la page)
  const pic = row.locator('.po-pic');
  await expect(pic).toBeVisible();
  const box = await pic.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(48);
  expect(box!.height).toBeLessThanOrEqual(48);
  // Montant de SA commande dans sa devise (USD), jamais converti en € ; acompte déjà payé → pas de rappel dans la liste
  await expect(row.locator('.po-amount')).toContainText('12 760');
  await expect(row.locator('.po-amount')).toContainText('$');
  await expect(row.locator('.po-deposit')).toHaveCount(0);
  await expect(page.locator('.po-total')).toContainText('12 760');
  expect(await page.locator('main').innerText()).not.toMatch(/€/);

  // Lien d'une action groupée : seulement les commandes concernées
  const href = await row.getByRole('link', { name: 'DEMO-PF-0001' }).getAttribute('href');
  const id = href!.split('/').pop()!;
  await go(page, `/portail/commandes?ids=${id}&k=dates`);
  await expect(page.locator('.po-only')).toContainText('相关订单');
  await expect(page.locator('.po-only .n')).toHaveText('1');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: '显示全部' }).click();
  await expect(page.locator('.po-only')).toHaveCount(0);
  await expect(page).not.toHaveURL(/ids=/);
  await expect(page.locator('tr', { hasText: 'DEMO-PF-0001' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('logistique : remplit la palette d’un article, et seulement la palette', async ({ page }) => {
  const errors = await login(page, /Karim Haddad/);
  await go(page, '/catalogue');
  await page.getByText('Poêle 28 cm revêtement pierre', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Poêle 28 cm revêtement pierre' })).toBeVisible();
  await page.getByRole('tab', { name: /Conditionnements/ }).click();
  // Un seul crayon : la palette
  await expect(page.getByRole('button', { name: /Modifier le niveau/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Modifier le niveau Palette' }).click();
  await page.getByLabel('Colis par couche').fill('8');
  await page.getByLabel('Nombre de couches').fill('5');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Conditionnement enregistré.')).toBeVisible();
  await expect(page.locator('tr', { hasText: 'Palette' })).toContainText('8 / couche × 5 couches');
  expect(errors).toEqual([]);
});

test('médias : plusieurs photos déposées ensemble, la principale suit le nom du fichier', async ({ page }) => {
  const errors = await login(page, /Léa Petit/);
  await go(page, '/catalogue');
  await page.getByText('Poêle 28 cm revêtement pierre', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Poêle 28 cm revêtement pierre' })).toBeVisible();
  const ref = (await page.locator('main').innerText()).match(/DEMO-\d{4}/)![0];
  await page.getByRole('tab', { name: /Médias/ }).click();
  await page.getByRole('button', { name: 'Ajouter un média' }).click();
  await page.getByLabel('Fichiers').setInputFiles([
    { name: `${ref}$1.jpg`, mimeType: 'image/jpeg', buffer: Buffer.concat([JPEG, Buffer.from([1])]) },
    { name: `${ref}$all.jpg`, mimeType: 'image/jpeg', buffer: Buffer.concat([JPEG, Buffer.from([2])]) },
  ]);
  // Annoncée avant le dépôt
  await expect(page.locator('.media-files li', { hasText: `${ref}$all.jpg` })).toContainText('photo principale');
  await expect(page.locator('.media-files li', { hasText: `${ref}$1.jpg` })).not.toContainText('photo principale');
  await page.getByRole('button', { name: 'Déposer 2 fichiers' }).click();
  await expect(page.getByText(`2 médias ajoutés. · photo principale : ${ref}$all.jpg`)).toBeVisible();
  expect(errors).toEqual([]);
});

test('portail (anglais) : acompte à venir dans la liste, payé ou à venir sur la commande', async ({ page }) => {
  const errors = await login(page, /Ana Costa/);
  await go(page, '/portail/commandes');
  const row = page.locator('tr', { hasText: 'DEMO-PF-0004' });
  await expect(row.locator('.po-deposit')).toHaveText('Deposit 30 %: upcoming');
  // Commande en EUR : montant en EUR (devise de la commande)
  await expect(row.locator('.po-amount')).toContainText('€');
  await row.getByRole('link', { name: 'DEMO-PF-0004' }).click();
  await expect(page.locator('.po-amount-head')).toContainText('Amount');
  await expect(page.locator('.pill', { hasText: 'Deposit 30 %: upcoming' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('portail (chinois) : acompte payé affiché sur la commande', async ({ page }) => {
  await login(page, /Wang Lei/);
  await go(page, '/portail/commandes');
  await page.locator('tr', { hasText: 'DEMO-PF-0001' }).getByRole('link', { name: 'DEMO-PF-0001' }).click();
  await expect(page.locator('.po-amount-head')).toContainText('12 760');
  await expect(page.locator('.pill', { hasText: '定金 30%：已付' })).toBeVisible();
  expect(await page.locator('main').innerText()).not.toMatch(/€/);
});
