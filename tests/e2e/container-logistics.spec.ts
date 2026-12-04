// Proforma › Suivi & Logistique › conteneur : réf. fournisseur et JONAS / client, client destinataire, ports,
// date de chargement, transitaire, n° de conteneur, BL / Packing List / Invoice, demande de booking
import { expect, go, LANG_STORAGE_KEY, loginAs, resetApp, setUser, test, toast } from './fixtures';

test('infos du conteneur saisies sur la proforma, date de chargement, booking', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'proformas/PF-2026-0148');
  await page.getByRole('button', { name: /^Suivi & Logistique/ }).click();
  await page.locator('.ccard', { hasText: 'PLAN-042' }).click();
  const box = page.getByRole('region', { name: 'Infos conteneur PLAN-042' });

  // Références, client destinataire, ports
  await box.getByLabel('Réf. conteneur fournisseur PLAN-042').fill('HZ-0148-A');
  await box.getByLabel('Réf. JONAS / client PLAN-042').fill('RAV-S50-01');
  await box.getByLabel('Client destinataire PLAN-042').fill('ravate');
  await box.getByLabel('Port de chargement PLAN-042').selectOption('Ningbo');
  await box.getByLabel('Port de destination PLAN-042').selectOption('Fos-sur-Mer');
  await box.getByRole('button', { name: 'Enregistrer' }).first().click();
  await expect(toast(page)).toContainText('mis à jour');
  await expect(page.locator('.ccard', { hasText: 'PLAN-042' })).toContainText('RAVATE · HZ-0148-A');
  await expect(box.getByLabel('Port de destination PLAN-042')).toHaveValue('Fos-sur-Mer');

  // Transitaire
  await box.getByLabel('Transitaire PLAN-042').selectOption('Kuehne + Nagel');
  await expect(toast(page)).toContainText('Kuehne + Nagel');

  // Date de chargement modifiée par JONAS : enregistrée directement (pas de proposition au fournisseur)
  await box.getByLabel('Date de chargement PLAN-042').fill('2026-12-10');
  await box.getByRole('button', { name: 'Enregistrer la date' }).click();
  await expect(toast(page)).toContainText('Date de chargement enregistrée : 10/12/2026');
  await expect(box).toContainText('validée (10/12/2026)');
  await expect(box.getByRole('button', { name: 'Demander le booking' })).toBeEnabled();

  // N° de conteneur, documents : présents dans le bloc
  await expect(box.getByLabel('N° de conteneur')).toBeVisible();
  await expect(box).toContainText('Packing List');

  // Le fournisseur valide la date (son portail), puis la Direction demande le booking depuis la proforma
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const s = JSON.parse(localStorage.getItem(k)!);
    const c = s.containers.find((x: { id: string }) => x.id === 'PLAN-042');
    c.loading.status = 'validated';
    localStorage.setItem(k, JSON.stringify(s));
  });
  await page.reload();
  await page.getByRole('button', { name: /^Suivi & Logistique/ }).click();
  await page.locator('.ccard', { hasText: 'PLAN-042' }).click();
  await expect(box).toContainText('validée (10/12/2026)');
  await box.getByRole('button', { name: 'Demander le booking' }).click();
  await expect(toast(page)).toContainText('Demande de booking envoyée à Kuehne + Nagel');
  await expect(box).toContainText('Booking demandé');
});

test('fournisseur : peut saisir sa réf. de conteneur, pas le client ni les ports', async ({ page }) => {
  await resetApp(page);
  // Portail fournisseur › Plan de chargement de la proforma
  await setUser(page, 'sup-horizon', 'portail/chargement?pf=PF-2026-0148');
  const box = page.getByRole('region', { name: /Infos conteneur PLAN-04/ }).first();
  await expect(box).toBeVisible();
  await expect(box.getByLabel(/Réf. conteneur fournisseur/)).toBeEnabled();
  await expect(box.getByLabel(/Client destinataire/)).toBeDisabled();
  await expect(box.getByLabel(/Port de destination/)).toBeDisabled();
  await expect(box.getByRole('button', { name: 'Demander le booking' })).toHaveCount(0);
});

test('portail fournisseur : bloc conteneur dans la langue du fournisseur (中文, English)', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'sup-horizon', 'portail/chargement?pf=PF-2026-0148');
  for (const [lang, texts] of [
    ['zh', ['供应商集装箱编号', '收货客户', '装货港', '集装箱号', '提单', '装箱单', '发票']],
    ['en', ['Supplier container ref.', 'Consignee (customer)', 'Port of loading', 'Container no.', 'B/L', 'Invoice', 'To upload']],
  ] as const) {
    await page.evaluate(([k, l]) => localStorage.setItem(k, l), [LANG_STORAGE_KEY, lang]);
    await page.reload();
    const box = page.locator('section.cl').first();
    for (const t of texts) await expect(box).toContainText(t);
    await expect(box).not.toContainText('Date de chargement');
  }
});

test('carte du conteneur : nom modifiable sur place, dates de chargement et d’arrivée', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'proformas/PF-2026-0148');
  await page.getByRole('button', { name: /^Suivi & Logistique/ }).click();
  const card = page.locator('.ccard', { hasText: 'PLAN-042' });
  await expect(card).toContainText('Chargement');
  await expect(card).toContainText('Arrivée');
  await card.getByRole('button', { name: 'Renommer le conteneur PLAN-042' }).click();
  const input = page.getByLabel('Nom du conteneur PLAN-042').first();
  await input.fill('Jardin 1 – RAVATE');
  await input.press('Enter');
  await expect(toast(page)).toContainText('PLAN-042 → Jardin 1 – RAVATE');
  const renamed = page.locator('.ccard', { hasText: 'Jardin 1 – RAVATE' });
  await expect(renamed).toContainText('PLAN-042');
  // La date de chargement proposée s'affiche sur la carte
  await renamed.click();
  const box = page.getByRole('region', { name: 'Infos conteneur PLAN-042' });
  await box.getByLabel('Date de chargement PLAN-042').fill('2026-12-10');
  await box.getByRole('button', { name: 'Enregistrer la date' }).click();
  await expect(renamed.locator('.ccard-dates')).toContainText('10/12/2026');
});
