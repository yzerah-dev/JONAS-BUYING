import { expect, go, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

test('conteneurs : deux fiches au même n° → proposition de fusion ; la fusion réunit les lignes et garde la plus avancée', async ({ page }) => {
  await resetApp(page);
  // Copie « vide » de PLAN-031 avec le même n° (comme une fiche créée deux fois) et une ligne en plus sur l'autre
  const { num, total } = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const c = s.containers.find((x: { id: string }) => x.id === 'PLAN-031');
    const dup = { ...JSON.parse(JSON.stringify(c)), id: 'PLAN-DUP', status: 'a_booker', bookingNo: undefined, docFiles: undefined, documents: [], dateHistory: [] };
    dup.allocations = c.allocations.slice(0, 1).map((a: { qty: number }) => ({ ...a, qty: 10 }));
    s.containers.push(dup);
    localStorage.setItem(key, JSON.stringify(s));
    const total = c.allocations.reduce((n: number, a: { qty: number }) => n + a.qty, 0) + 10;
    return { num: c.number as string, total };
  }, STORAGE_KEY);
  await setUser(page, 'yzerah', 'conteneurs');
  await go(page, 'conteneurs');
  const box = page.getByRole('region', { name: 'Conteneurs en double' });
  await expect(box).toContainText(num);
  await box.getByRole('button', { name: /^Fusionner dans PLAN-031/ }).click();
  await expect(toast(page)).toContainText('Conteneurs fusionnés dans PLAN-031');
  await expect(box).toHaveCount(0);
  const after = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const c = s.containers.find((x: { id: string }) => x.id === 'PLAN-031');
    return { dup: s.containers.some((x: { id: string }) => x.id === 'PLAN-DUP'), qty: c.allocations.reduce((n: number, a: { qty: number }) => n + a.qty, 0), status: c.status };
  }, STORAGE_KEY);
  expect(after).toEqual({ dup: false, qty: total, status: 'arrive' });
});
