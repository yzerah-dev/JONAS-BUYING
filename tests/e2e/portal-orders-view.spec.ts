import { expect, expectNoHorizontalOverflow, go, resetApp, setUser, test } from './fixtures';

/** « Mes commandes » du portail : même présentation que la liste « Proformas » de JONAS, limitée aux commandes du fournisseur */
test.describe('Portail fournisseur : Mes commandes comme la liste Proformas', () => {
  test.beforeEach(async ({ page }) => {
    await resetApp(page);
    await page.evaluate(() => localStorage.setItem('jonas-buying-lang', 'fr'));
    await setUser(page, 'sup-tide', 'portail/commandes');
  });

  test('colonnes, bandeau de totaux, filtres par statut ; uniquement ses commandes', async ({ page }) => {
    const main = page.locator('main');
    await page.getByRole('button', { name: /^Toutes/ }).click();
    const head = main.locator('table.pfx thead');
    for (const col of ['Commande', 'N° proforma', 'Votre n° de commande', 'Commande JONAS', 'Packs', 'Statut', 'ETD → ETA', 'Montant', 'À faire']) await expect(head).toContainText(col);
    // Action de la ligne visible sans faire défiler le tableau
    await expect(main.locator('tr[data-pf] .po-go').first()).toBeInViewport({ ratio: 1 });
    // Photo produit (vraie photo, pas un pictogramme) : reste dans sa vignette, ne recouvre jamais la page
    const pic = await page.evaluate(() => {
      const box = document.querySelector('main .po-pic')!;
      const img = document.createElement('img');
      img.className = 'product-pic';
      img.width = 1200;
      img.height = 900;
      img.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
      box.appendChild(img);
      const r = img.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      return { w: r.width, inside: r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1 };
    });
    expect(pic.inside, 'photo dans sa vignette').toBe(true);
    expect(pic.w).toBeLessThanOrEqual(60);
    // Bandeau : nombre de commandes, m³, conteneurs, montant
    const band = main.locator('.pf-week-head');
    await expect(band).toContainText('Toutes les commandes');
    await expect(band).toContainText('m³');
    await expect(band).toContainText('conteneur(s) 40HC');

    // Seulement les commandes de ce fournisseur (hors brouillons JONAS), toutes affichées
    const own = await page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
      const s = JSON.parse(localStorage.getItem(k)!) as { proformas: { id: string; supplierId: string; order?: { draft?: boolean }; cancelled?: unknown }[] };
      return s.proformas.filter((p) => p.supplierId === 'tide' && !p.order?.draft && !p.cancelled).map((p) => p.id);
    });
    const shown = await main.locator('tr[data-pf]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-pf')));
    expect(shown.sort()).toEqual([...own].sort());
    await expect(band).toContainText(`${own.length} commande(s)`);

    // Pastille « Booké » : seules les commandes bookées restent
    const booked = page.locator('.pfx-chip', { hasText: /^Booké/ });
    await booked.click();
    const rows = main.locator('tr[data-pf]');
    expect(await rows.count()).toBeGreaterThan(0);
    for (const r of await rows.all()) await expect(r.locator('.pfx-st')).toHaveText('Booké');

    // La ligne ouvre le détail de la commande
    await page.getByRole('button', { name: /^Toutes/ }).click();
    await main.locator('tr[data-pf="PF-2026-0152"] td').nth(5).click();
    await expect(page).toHaveURL(/portail\/proformas\?pf=PF-2026-0152/);
  });

  test('vue par semaine de départ, choix gardé ; textes en anglais et en chinois', async ({ page }) => {
    const main = page.locator('main');
    await page.getByRole('button', { name: /^Toutes/ }).click();
    await page.getByRole('button', { name: 'Par semaine' }).click();
    await expect(main.locator('.pf-week-head h2').first()).toHaveText(/^Semaine \d+$/);
    await go(page, 'portail/commandes');
    await expect(page.getByRole('button', { name: 'Par semaine' })).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(main.locator('table.pfx thead').first()).toContainText('Proforma no.');
    await expect(main.locator('table.pfx thead').first()).toContainText('JONAS order');
    await page.getByRole('button', { name: '中文', exact: true }).click();
    await expect(main.locator('table.pfx thead').first()).toContainText('形式发票号');
    await expect(main.locator('table.pfx thead').first()).toContainText('JONAS 订单号');
  });

  for (const [w, h] of [
    [1366, 768],
    [390, 844],
  ] as const)
    test(`écran de ${w} px : statut et bouton d’action entièrement visibles, sans défilement latéral`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await go(page, 'portail/commandes');
      const row = page.locator('main tr[data-pf]').first();
      await expect(row.locator('.pfx-st')).toBeInViewport({ ratio: 1 });
      await expect(row.locator('.po-go')).toBeInViewport({ ratio: 1 });
      await expect(row.locator('.pfx-cmd b')).toBeVisible();
      if (w < 820) await expect(row.locator('.pfx-amount')).toBeHidden();
      await expectNoHorizontalOverflow(page);
    });
});
