// BL déposé : infos lues (n° de conteneur, plomb, BL, colis, poids, volume, agent) comparées à la fiche puis appliquées
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { expect, go, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

async function blPdf(num: string) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const lines = [
    'BILL OF LADING',
    'Delivery Agent KUEHNE + NAGEL',
    'B/L No. 1078575393',
    'Port of Loading QINGDAO',
    'Port of Discharge DUNKIRK',
    `${num}`,
    'SEAL: M7558051',
    "1 40' HC CONTAINER SAID TO CONTAIN 1290 CARTON(S)",
    '11610.000 65.790',
    'FREIGHT COLLECT',
  ];
  lines.forEach((l, i) => page.drawText(l, { x: 40, y: 780 - i * 22, size: 11, font }));
  return Buffer.from(await pdf.save());
}

test('BL déposé : la fiche du conteneur est complétée avec les infos du BL', async ({ page }) => {
  await resetApp(page);
  const num = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).containers.find((c: { id: string }) => c.id === 'PLAN-031').number as string, STORAGE_KEY);
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await go(page, 'conteneurs?c=PLAN-031');
  await page
    .locator('.ctp-round', { hasText: 'BL' })
    .first()
    .locator('input[type=file]')
    .setInputFiles({ name: 'BL.pdf', mimeType: 'application/pdf', buffer: await blPdf(num) });
  const dlg = page.getByRole('dialog', { name: 'Infos du BL' });
  await expect(dlg).toContainText('M7558051');
  await expect(dlg).toContainText('1078575393');
  await expect(dlg).toContainText('Kuehne + Nagel');
  await dlg.getByRole('button', { name: /^Appliquer/ }).click();
  await expect(toast(page)).toContainText('Infos du BL appliquées');
  const c = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).containers.find((x: { id: string }) => x.id === 'PLAN-031'), STORAGE_KEY);
  expect(c.seal).toBe('M7558051');
  expect(c.forwarder).toBe('Kuehne + Nagel');
  expect(c.bl).toMatchObject({ number: '1078575393', packages: 1290, grossKg: 11610, cbm: 65.79 });
});
