// Plan de chargement d'une proforma : seulement ses conteneurs ; ceux des autres proformas du fournisseur pour consolider
import { expect, go, loginAs, resetApp, test } from './fixtures';

test('plan de chargement : les conteneurs des autres proformas du fournisseur n’apparaissent qu’en consolidation', async ({ page }) => {
  await resetApp(page);
  // Deux proformas à signer du même fournisseur, chacune avec son conteneur à booker
  const ids = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const s = JSON.parse(localStorage.getItem(k)!);
    const a = s.proformas.find((p: { id: string }) => p.id === 'PF-2026-0146');
    const b = JSON.parse(JSON.stringify(a));
    b.id = 'PF-2026-0999';
    b.title = 'Autre commande';
    s.proformas.push(b);
    const base = s.containers[0];
    const ctn = (id: string, pf: string) => ({
      ...JSON.parse(JSON.stringify(base)),
      id,
      number: undefined,
      supplierId: a.supplierId,
      status: 'a_booker',
      planValidated: false,
      allocations: [{ proformaId: pf, productId: a.lines[0].productId, qty: 480 }],
    });
    s.containers = s.containers.filter((c: { allocations: { proformaId: string }[] }) => !c.allocations.some((x) => x.proformaId === a.id));
    s.containers.push(ctn('PLAN-A1', a.id), ctn('PLAN-B1', b.id));
    localStorage.setItem(k, JSON.stringify(s));
    return { a: a.id as string };
  });
  await page.reload();
  await loginAs(page, 'David');
  await go(page, `proformas/${ids.a}`);
  await page.getByRole('button', { name: /^Suivi & Logistique/ }).click();
  const grid = page.locator('.cgrid');
  await expect(grid).toContainText('PLAN-A1');
  await expect(grid).not.toContainText('PLAN-B1');
  await expect(page.locator('main')).toContainText('Plan de chargement – 1 conteneur');
  // Consolidation avec les autres proformas : les conteneurs ouverts du fournisseur apparaissent
  await page.getByRole('button', { name: /^Autres proformas/ }).click();
  await expect(grid).toContainText('PLAN-B1');
});
