import { expect, go, resetApp, setUser, STORAGE_KEY, test } from './fixtures';

/**
 * En base partagée, un fournisseur ne reçoit que ses propres produits : une ligne de PI ou de conteneur qui pointe vers
 * un produit rattaché à un autre fournisseur ne doit pas faire planter le portail (page blanche).
 */
test.describe('Portail : produit d’un autre fournisseur', () => {
  test.beforeEach(async ({ page }) => {
    await resetApp(page);
  });

  test('une PI avec un produit invisible reste lisible (accueil, proformas, chargement)', async ({ page }) => {
    const pfId = await page.evaluate((key) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      const me = s.users.find((u: { id: string }) => u.id === 'sup-tide');
      const pf = s.proformas.find((p: { supplierId: string; lines: unknown[]; status: string }) => p.supplierId === me.supplierId && p.lines.length > 1 && p.status !== 'arrive');
      const gone = pf.lines[0].productId;
      // Le produit disparaît de ce que voit le fournisseur (rattaché ailleurs) : on le retire de l'état
      s.products = s.products.filter((p: { id: string }) => p.id !== gone);
      localStorage.setItem(key, JSON.stringify(s));
      return pf.id as string;
    }, STORAGE_KEY);

    await setUser(page, 'sup-tide', 'portail');
    await expect(page.locator('main h1').first()).toBeVisible();
    await go(page, 'portail/proformas');
    await expect(page.locator('main')).toContainText(pfId);
    await go(page, `portail/proformas?pf=${pfId}`);
    await expect(page.locator('main')).toContainText(pfId);
    await go(page, `portail/chargement?pf=${pfId}`);
    await expect(page.locator('main h1').first()).toBeVisible();
  });

  test('accès rattaché à une fiche fournisseur introuvable : message, pas de boucle', async ({ page }) => {
    await page.evaluate((key) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      s.users = s.users.map((u: { id: string }) => (u.id === 'sup-tide' ? { ...u, supplierId: 'inconnu' } : u));
      s.currentUserId = 'sup-tide';
      localStorage.setItem(key, JSON.stringify(s));
    }, STORAGE_KEY);
    await page.goto('/?as=sup-tide#/portail');
    await page.reload();
    await expect(page.getByText('Votre accès n’est rattaché à aucune fiche fournisseur')).toBeVisible();
  });
});
