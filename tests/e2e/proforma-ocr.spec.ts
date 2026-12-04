// Nouvelle commande : proforma déposée → lue entièrement (Claude simulé) : fournisseur, n° de PI, date d'expédition, lignes, conditions
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import { matchSupplier } from '../../src/lib/supplierMatch';
import type { Supplier } from '../../src/data/types';

test('fournisseur reconnu à son nom lu sur la proforma', () => {
  const sup = (id: string, name: string) => ({ id, name, shortName: name }) as Supplier;
  const list = [sup('ningbohome', 'NINGBO HOME SOURCING'), sup('ningboatb', 'ningbo atb'), sup('ningbofutur', 'ningbo futur'), sup('nova', 'Shenzhen Nova Beauty')];
  expect(matchSupplier(list, 'NINGBO HOMESOURCING IMP. & EXP. CO., LTD')?.id).toBe('ningbohome');
  expect(matchSupplier(list, 'SHENZHEN NOVA BEAUTY CO., LTD')?.id).toBe('nova');
  expect(matchSupplier(list, 'NINGBO SUNRISE CO., LTD')).toBeUndefined();
});

test('dépôt d’une proforma : tout ce qui est lu remplit la commande', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { claude: unknown }).claude = {
      use: async (n: string) =>
        n !== 'sample'
          ? null
          : {
              json: async (input: string) =>
                input.includes('"header"')
                  ? {
                      currency: 'USD',
                      header: {
                        supplierName: 'SHENZHEN NOVA BEAUTY CO., LTD',
                        piNumber: 'NB-2611',
                        piDate: '2026-11-20',
                        orderNumber: 'PO-77',
                        shipDate: '2027-02-20',
                        deliveryTerms: '',
                        incoterm: 'FOB',
                        portFrom: 'Yantian',
                        portTo: 'Le Havre',
                        depositPct: 30,
                        balanceDays: 60,
                        paymentTerms: '30% deposit, 70% 60 days after B/L',
                        total: 2400,
                      },
                      lines: [{ ref: 'NB-501', jonasRef: '', name: 'BODY MIST VANILLA 250ML', ean: '', qty: 2400, price: 1, pcb: 48, cbmCarton: 0.035 }],
                    }
                  : null,
            },
    };
  });
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'proformas');
  await page.getByRole('button', { name: 'Nouvelle commande' }).click();
  const dlg = page.getByRole('dialog');
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]).drawText('PROFORMA INVOICE SHENZHEN NOVA BEAUTY NB-2611', { x: 40, y: 790, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
  await dlg.getByLabel(/Proforma du fournisseur/).setInputFiles({ name: 'PI-NB-2611.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) });
  await expect(toast(page)).toContainText('rempli : fournisseur, n° de PI, date d’expédition');
  // Fournisseur, intitulé, dates
  await expect(page.locator('#np-sup')).toHaveValue(/Nova Beauty/);
  await expect(page.locator('#np-title')).toHaveValue('PI NB-2611 · commande PO-77');
  await expect(dlg.locator('input[type=date]').first()).toHaveValue('2027-02-20');
  // Ligne lue
  await expect(dlg.getByLabel('Quantité 1')).toHaveValue('2400');
  // Récapitulatif + écarts avec la fiche fournisseur
  const sum = dlg.getByRole('status', { name: 'Lu sur la proforma' });
  await expect(sum).toContainText('n° NB-2611');
  await expect(sum).toContainText('FOB Yantian → Le Havre');
  await expect(sum).toContainText('Différent de la fiche');
});
