// Display (présentoir) en plus du pack : même circuit (die cut, fichier fini, validations) ; produit fini quand pack ET display sont validés
import type { Page } from '@playwright/test';
import type { State } from '../../src/data/store';
import { expect, go, loginAs, resetApp, STORAGE_KEY, test, toast } from './fixtures';

const state = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), STORAGE_KEY) as Promise<State>;

test('display : ajout, die cut, display fini, circuit Direction → Moinard → fournisseur ; produit terminé quand les deux sont validés', async ({ page }) => {
  await resetApp(page);
  // Produit dont le pack est déjà validé par tout le circuit
  const s0 = await state(page);
  const p = s0.products.find((x) => x.pack.validations.fournisseur.state === 'done' && x.pack.validations.direction.state === 'done')!;
  expect(p).toBeTruthy();
  await loginAs(page, 'David');
  await go(page, `produits/${p.id}`);
  await page.locator('.tabs').getByRole('button', { name: 'Design & Pack' }).click();
  const pane = page.locator('.dsp');
  await expect(pane).toContainText('Pas de display pour ce produit');
  await pane.getByLabel('Type de display').selectOption('Présentoir de sol');
  await pane.getByLabel('Nombre de displays').fill('20');
  await pane.getByLabel('Pièces par display').fill('48');
  await pane.getByRole('button', { name: 'Ajouter un display' }).click();
  await expect(toast(page)).toContainText('display ajouté');
  await expect(pane).toContainText('Display · Présentoir de sol × 20');
  // Le pack validé ne suffit plus : le produit attend son display
  let pp = (await state(page)).products.find((x) => x.id === p.id)!;
  expect(pp.display?.validations.direction.state).toBe('todo');

  // Die cut demandé au fournisseur (équipe pack), puis déposé par le fournisseur dans son portail
  await loginAs(page, 'Yoni Zerah');
  await go(page, `produits/${p.id}`);
  await page.locator('.tabs').getByRole('button', { name: 'Design & Pack' }).click();
  await pane.getByRole('button', { name: 'Demander au fournisseur' }).click();
  await expect(toast(page)).toContainText('Die cut du display demandé');
  await loginAs(page, s0.users.find((u) => u.role === 'fournisseur' && u.supplierId === p.supplierId)!.name);
  await go(page, `portail/produits/${p.id}`);
  const sd = page.getByRole('region', { name: 'Display' });
  await expect(sd).toBeVisible();
  await sd.getByLabel(/Die cut display \(/).setInputFiles({ name: 'display-diecut.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
  await expect(sd).toContainText('1');

  // Le designer dépose le display fini (V1) : part en validation chez la Direction
  const designer = s0.users.find((u) => u.role === 'designer' && u.designerName === p.pack.designer);
  await loginAs(page, designer ? designer.name : 'Yoni Zerah');
  await go(page, `produits/${p.id}`);
  await page.locator('.tabs').getByRole('button', { name: 'Design & Pack' }).click();
  await pane.getByLabel('Déposer : Display fini').setInputFiles({ name: 'display_v1.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
  await expect(toast(page)).toContainText('Display V1 envoyé en validation');
  await expect(pane.getByRole('button', { name: 'Voir display_v1.pdf' })).toBeVisible();

  // Direction refuse avec un motif, le designer redépose, la Direction valide
  await loginAs(page, 'Rudy Zerah');
  await go(page, `produits/${p.id}`);
  await page.locator('.tabs').getByRole('button', { name: 'Design & Pack' }).click();
  page.once('dialog', (d) => d.accept('Logo plus grand sur le fronton'));
  await pane.getByRole('button', { name: 'Refuser le display' }).click();
  await expect(pane).toContainText('Logo plus grand sur le fronton');
  await loginAs(page, designer ? designer.name : 'Yoni Zerah');
  await go(page, `produits/${p.id}`);
  await page.locator('.tabs').getByRole('button', { name: 'Design & Pack' }).click();
  await pane.getByLabel('Déposer : Display fini').setInputFiles({ name: 'display_v2.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
  await expect(toast(page)).toContainText('Display V2 envoyé en validation');
  await loginAs(page, 'Rudy Zerah');
  await go(page, `produits/${p.id}`);
  await page.locator('.tabs').getByRole('button', { name: 'Design & Pack' }).click();
  await pane.getByRole('button', { name: /Valider le display \(Direction\)/ }).click();
  pp = (await state(page)).products.find((x) => x.id === p.id)!;
  expect(pp.display?.validations.direction.state).toBe('done');
  expect(pp.display?.validations.moinard.state).toBe('pending');

  // Moinard valide → le display part chez le fournisseur, qui le valide dans son portail
  await loginAs(page, 'Moinard');
  await go(page, `produits/${p.id}`);
  await page.locator('.tabs').getByRole('button', { name: 'Design & Pack' }).click();
  await pane.getByRole('button', { name: /Valider le display \(Moinard\)/ }).click();
  await loginAs(page, s0.users.find((u) => u.role === 'fournisseur' && u.supplierId === p.supplierId)!.name);
  await go(page, 'portail/packs');
  const card = page.locator('.sr-card', { hasText: p.ref });
  await card
    .getByRole('region', { name: 'Display' })
    .getByRole('button', { name: /Valider le display|Approve display|确认陈列架/ })
    .click();
  pp = (await state(page)).products.find((x) => x.id === p.id)!;
  expect(pp.display?.validations.fournisseur.state).toBe('done');
});

test('display (PLV) : ajouté, modifié et retiré depuis « Développement & pack » des informations produit', async ({ page }) => {
  await resetApp(page);
  const p = (await state(page)).products.find((x) => !x.display)!;
  await loginAs(page, 'David');
  await go(page, `produits/${p.id}`);
  await page.locator('.tabs').getByRole('button', { name: 'Informations produit' }).click();
  const f = page.getByLabel('Display (PLV)', { exact: true });
  await f.getByRole('button', { name: 'Ajouter un display (PLV)' }).click();
  await f.getByLabel('Type de display').selectOption('Box display (PDV)');
  await f.getByLabel('Nombre de displays').fill('12');
  await f.getByLabel('Pièces par display').fill('24');
  await f.getByRole('button', { name: 'Ajouter un display' }).click();
  await expect(toast(page)).toContainText('display ajouté');
  await expect(f).toContainText('Box display (PDV) × 12');
  await expect(f).toContainText('24 pcs / display');
  await f.getByRole('button', { name: 'Modifier' }).click();
  await f.getByLabel('Nombre de displays').fill('15');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f).toContainText('Box display (PDV) × 15');
  expect((await state(page)).products.find((x) => x.id === p.id)!.display?.qty).toBe(15);
  // Le même display apparaît dans « Design & Pack »
  await page.locator('.tabs').getByRole('button', { name: 'Design & Pack' }).click();
  await expect(page.locator('.dsp')).toContainText('Display · Box display (PDV) × 15');
  await page.locator('.tabs').getByRole('button', { name: 'Informations produit' }).click();
  page.once('dialog', (d) => d.accept());
  await f.getByRole('button', { name: 'Retirer le display' }).click();
  await expect(f.getByRole('button', { name: 'Ajouter un display (PLV)' })).toBeVisible();
  expect((await state(page)).products.find((x) => x.id === p.id)!.display).toBeUndefined();
});
