// Proforma › plan de chargement global : tous les conteneurs dans un seul Excel (récapitulatif + une feuille par conteneur),
// téléchargé ou envoyé au fournisseur en un seul e-mail
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('plan de chargement global de la proforma : Excel récapitulatif + 1 feuille par conteneur, envoyé au fournisseur', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'proformas/PF-2026-0148');
  await page.getByRole('button', { name: /^Suivi & Logistique/ }).click();

  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Plan global \(2 conteneurs\)/ }).click()]);
  expect(dl.suggestedFilename()).toBe('Plan de chargement global PF-2026-0148.xlsx');
  const wb = XLSX.read(readFileSync(await dl.path()));
  expect(wb.SheetNames).toEqual(['Récapitulatif', 'C1 PLAN-042', 'C2 PLAN-043']);
  const recap = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Récapitulatif'], { header: 1 });
  expect(recap.some((r) => r[1] === 'PLAN-042')).toBe(true);
  expect(recap.some((r) => r[1] === 'PLAN-043')).toBe(true);
  expect(recap.find((r) => r[0] === 'TOTAL')).toBeTruthy();

  await page.getByRole('button', { name: 'Envoyer le plan global au fournisseur' }).click();
  await expect(toast(page)).toContainText('Plan de chargement global (2 conteneurs) envoyé');
  const card = page.locator('.mo-card').first();
  await card.getByRole('button', { name: /Voir l’e-mail/ }).click();
  const mail = page.getByRole('dialog', { name: 'Aperçu de l’e-mail' });
  await expect(mail.locator('h2')).toContainText('PF-2026-0148 · 2 × 40HC');
  await expect(mail.locator('.mo-file').first()).toContainText('Plan de chargement global PF-2026-0148.xlsx');
});
