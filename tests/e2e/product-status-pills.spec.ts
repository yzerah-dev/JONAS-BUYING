// Fiche produit : pastilles « Développement » et « Commandes » parlantes (où en est le produit, quelles commandes) et cliquables
import { expect, go, resetApp, test } from './fixtures';

test('pastille commandes : n° / nombre de commandes et pièces, clic = onglet Commandes', async ({ page }) => {
  await resetApp(page);
  await go(page, 'produits/JO-J201');
  const btn = page.getByRole('button', { name: 'Voir les commandes de ce produit' });
  await expect(btn).toContainText(/En commande · (PF-\d{4}-\d{4} \(.+\)|\d+ commandes) · [\d\s  ]+ pcs/);
  await btn.click();
  await expect(page.locator('main .tabs button.active')).toContainText('Commandes');
});

test('pastille développement : étape ou ce qui manque, clic = onglet Développement', async ({ page }) => {
  await resetApp(page);
  await go(page, 'produits/JO-J201');
  const btn = page.getByRole('button', { name: /: ouvrir l’onglet Développement$/ });
  await expect(btn).toContainText(/^(✅\s*)?Développé|En développement · /);
  await btn.click();
  await expect(page.locator('main .tabs button.active')).toContainText('Développement');
});

test('règle : texte de la pastille développement selon pack et commande signée', async () => {
  const { devSummary, packDone, openOrdersOf } = await import('../../src/data/store');
  const seed = await import('../../src/data/seed');
  const base = seed.products.find((p) => !packDone(p))!;
  const packOk = seed.products.find((p) => packDone(p))!;
  const pf = seed.proformas.find((x) => !x.cancelled && x.status !== 'a_signer' && x.status !== 'arrive')!;
  const st = (products: typeof seed.products, proformas: typeof seed.proformas) => ({ products, proformas }) as unknown as Parameters<typeof devSummary>[0];
  const signedPf = (id: string) => ({ ...pf, lines: [{ ...pf.lines[0], productId: id, qty: 120 }] });

  const enDev = { ...base, developed: false, devForced: false, devStage: 2 };
  expect(devSummary(st([enDev], []), enDev).text).toBe('En développement · Échantillon (3/7)');
  expect(devSummary(st([enDev], [signedPf(enDev.id)]), enDev).text).toBe('En développement · reste le pack à valider');
  const packFait = { ...packOk, developed: false, devForced: false, devStage: 1 };
  expect(devSummary(st([packFait], []), packFait).text).toBe('En développement · reste la commande à signer');
  const fait = { ...enDev, developed: true, devForced: true };
  expect(devSummary(st([fait], []), fait)).toMatchObject({ done: true, text: 'Développé', why: 'Marqué « Développé » à la main' });

  // Commandes en cours : annulées et arrivées exclues, quantité de la réf. seulement
  const s = st([enDev], [signedPf(enDev.id), { ...signedPf(enDev.id), id: 'PF-X-ANNULEE', cancelled: true }, { ...signedPf(enDev.id), id: 'PF-X-ARRIVEE', status: 'arrive' }]);
  expect(openOrdersOf(s, enDev.id)).toEqual([{ id: pf.id, status: pf.status, qty: 120 }]);
});
