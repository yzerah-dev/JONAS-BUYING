import { expect, go, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

test('rattrapage : « Marquer arrivé » valide booking, chargement, transit et arrivée d’un coup', async ({ page }) => {
  await resetApp(page);
  const id = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    return s.containers.find((c: { status: string; allocations: unknown[] }) => c.status === 'a_booker' && c.allocations.length).id as string;
  }, STORAGE_KEY);
  await setUser(page, 'yzerah', `conteneurs?c=${id}`);
  await go(page, `conteneurs?c=${id}`);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Marquer arrivé' }).click();
  await expect(toast(page)).toContainText('arrivé');
  const st = await page.evaluate(
    ([key, cid]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      const c = s.containers.find((x: { id: string }) => x.id === cid);
      return { status: c.status, etdReal: c.etdReal, etaReal: c.etaReal, confirmed: !!c.booking?.confirmedAt };
    },
    [STORAGE_KEY, id] as const,
  );
  expect(st.status).toBe('arrive');
  expect(st.confirmed).toBe(true);
  expect(st.etdReal <= st.etaReal).toBe(true);
  await expect(page.getByRole('button', { name: 'Marquer arrivé' })).toHaveCount(0);
});
