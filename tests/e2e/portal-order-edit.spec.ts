import { expect, go, loginAs, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

test('portail : commande en production — pas de dépôt de PI ni de paiements, commande signée : quantité par demande de modification (acceptée par JONAS), infos à compléter par produit', async ({
  page,
}) => {
  await resetApp(page);
  const { pfId, ref, qty, pcb } = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const me = s.users.find((u: { id: string }) => u.id === 'sup-tide');
    const pf = s.proformas.find((p: { supplierId: string; status: string; lines: unknown[] }) => p.supplierId === me.supplierId && p.status === 'en_production' && p.lines.length);
    const p = s.products.find((x: { id: string }) => x.id === pf.lines[0].productId);
    return { pfId: pf.id as string, ref: p.ref as string, qty: pf.lines[0].qty as number, pcb: p.pcb as number };
  }, STORAGE_KEY);
  await loginAs(page, 'Mr. Chen');
  await go(page, `portail/proformas?pf=${pfId}`);
  await expect(page.locator('main')).toContainText(ref);
  await expect(page.getByLabel('Déposer la proforma')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Paiements de JONAS' })).toHaveCount(0);
  // Commande signée : quantité en lecture seule, le fournisseur passe par « Demander une modification » (motif obligatoire)
  const row = page.locator('main tbody tr', { hasText: ref });
  await expect(row.locator('input')).toHaveCount(0);
  await row.getByRole('button', { name: 'Demander une modification' }).click();
  const form = page.getByRole('group', { name: `Demander une modification ${ref}` });
  await form.getByLabel(`Qté ${ref}`).fill(String(qty + 1000));
  await form.getByLabel(`Motif ${ref}`).fill('Minimum de production usine');
  await form.getByRole('button', { name: 'Envoyer' }).click();
  await expect(toast(page)).toContainText(`Demande de modification envoyée à JONAS (${ref})`);
  await expect(row).toContainText('Modification demandée · en attente de JONAS');
  // La ligne n'est pas modifiée tant que JONAS n'a pas accepté
  const lineQty = () => page.evaluate(([key, id]) => JSON.parse(localStorage.getItem(key)!).proformas.find((p: { id: string }) => p.id === id).lines[0].qty as number, [STORAGE_KEY, pfId]);
  expect(await lineQty()).toBe(qty);
  // Lien vers la fiche produit : infos à fournir
  await expect(row.getByRole('link', { name: /à compléter|Complet/ })).toBeVisible();
  // JONAS : notification « demande de modification fournisseur à traiter », ancienne → nouvelle valeur et motif, puis acceptée
  await setUser(page, 'yzerah', 'proformas');
  await page.getByRole('button', { name: 'Notifications' }).click();
  await expect(page.locator('.notif-row', { hasText: 'demande(s) de modification fournisseur à traiter' })).toContainText(pfId);
  await go(page, `proformas/${pfId}`);
  const banner = page.getByRole('region', { name: 'Demandes de modification du fournisseur' });
  await expect(banner).toContainText(ref);
  await expect(banner).toContainText('Qté');
  await expect(banner).toContainText('Minimum de production usine');
  await banner.getByRole('button', { name: 'Accepter' }).click();
  await expect(toast(page)).toContainText(`Modification acceptée : ${ref}`);
  await expect(banner).toHaveCount(0);
  // Appliquée comme une modification JONAS : arrondie au carton complet (PCB)
  const after = await lineQty();
  expect(after % pcb).toBe(0);
  expect(after).toBeGreaterThanOrEqual(qty + 1000);
  expect(after).toBeLessThan(qty + 1000 + pcb);
});
