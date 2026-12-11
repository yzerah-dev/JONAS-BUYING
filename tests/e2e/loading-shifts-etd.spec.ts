// Date de chargement validée après le départ prévu : l'ETD et l'ETA suivent le chargement (même transit)
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('chargement après le départ prévu : ETD et ETA recalés', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'proformas/PF-2026-0148');
  await page.getByRole('button', { name: /^Suivi & Logistique/ }).click();
  await page.locator('.ccard', { hasText: 'PLAN-042' }).click();
  const box = page.getByRole('region', { name: 'Infos conteneur PLAN-042' });
  const read = () =>
    page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
      const c = JSON.parse(localStorage.getItem(k)!).containers.find((x: { id: string }) => x.id === 'PLAN-042');
      return { etd: c.etdPlanned as string, eta: c.etaPlanned as string, last: c.dateHistory.at(-1).text as string };
    });
  const before = await read();
  await box.getByLabel('Date de chargement PLAN-042').fill('2027-06-01');
  await box.getByRole('button', { name: 'Enregistrer la date' }).click();
  await expect(toast(page)).toContainText('Date de chargement enregistrée : 01/06/2027');
  await expect.poll(async () => (await read()).etd).toBe('2027-06-01');
  const after = await read();
  const days = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400000;
  expect(days(after.eta, after.etd)).toBe(days(before.eta, before.etd));
  expect(after.last).toContain('Départ prévu recalé sur le chargement');
});
