// Onglet Conformité : PPWR, RDUE, déclaration UE de conformité (PDF signé), FDS, remplissage automatique,
// demande au fournisseur et réponse dans son portail (reprise dans la fiche).
import type { Page } from '@playwright/test';
import { expect, go, LANG_STORAGE_KEY, loginAs, resetApp, STORAGE_KEY, test, toast } from './fixtures';

type S = {
  products: {
    id: string;
    ref: string;
    supplierId: string;
    ppwr?: { docs?: { docType: string }[]; components?: { name: string; weightG?: number }[] };
    compliance?: Record<string, unknown> & { request?: { items: string[]; answers?: Record<string, unknown> }; docs?: { docType: string; area: string }[] };
  }[];
  users: { name: string; role: string; supplierId?: string }[];
};
const state = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), STORAGE_KEY) as Promise<S>;
const tab = (page: Page, name: string) => page.locator('.tabs').getByRole('button', { name });
const sub = (page: Page, name: RegExp) => page.getByRole('tab', { name });

test('Conformité : remplir par IA, RDUE, DUE-C signée, FDS, demande au fournisseur et réponse dans le portail', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'produits/AB-M040');
  await tab(page, 'Conformité').click();
  await expect(page.getByRole('tablist', { name: 'Volets de conformité' })).toBeVisible();

  // Remplissage automatique d'après la fiche (sans Claude ici)
  await page.getByRole('button', { name: 'Remplir par IA' }).click();
  const dlg = page.getByRole('dialog', { name: 'Remplissage automatique' });
  await expect(dlg).toContainText('Rôle');
  await expect(dlg).toContainText('Carton de transport');
  await expect(dlg).toContainText('Matières concernées');
  await expect(dlg).toContainText('Reste à obtenir du fournisseur');
  await dlg.locator('.rc-foot').getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('radio', { name: /Fabricant/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('Matériau 1')).toHaveValue('Carton / papier');

  // RDUE : cuir (bovins) repéré
  await sub(page, /RDUE/).click();
  await expect(page.getByRole('button', { name: 'Bovins : cuir' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Pays de production').fill('Brésil');
  await page.getByLabel('Pays de production').press('Enter');
  await expect(toast(page)).toContainText('pays de production');

  // Déclaration UE : préremplie, éditée signée et tamponnée, rangée dans les documents PPWR
  await sub(page, /DUE-C/).click();
  await expect(page.getByLabel('Modèle / type / lot')).toHaveValue('AB-M040');
  await expect(page.getByLabel('Signataire')).toHaveValue('Rudy Zerah');
  await expect(page.getByRole('checkbox', { name: 'Emballage (PPWR)' })).toBeChecked();
  await page.getByLabel('Ajouter une norme').fill('EN ISO 17072-1');
  await page.getByLabel('Ajouter une norme').press('Enter');
  await expect(page.locator('.cf-std-row')).toContainText('EN ISO 17072-1');
  await page.getByRole('button', { name: 'Éditer et signer la déclaration' }).click();
  await expect(toast(page)).toContainText('Déclaration UE v1 éditée');
  await expect(page.getByRole('dialog').locator('iframe')).toBeVisible();
  await page.getByRole('dialog').getByLabel('Fermer').first().click();
  let p = (await state(page)).products.find((x) => x.ref === 'AB-M040')!;
  expect(p.ppwr?.docs?.some((d) => d.docType === 'Déclaration UE de conformité')).toBe(true);

  // FDS : non concernée (chaussure), forcée à la main, dangers et PDF
  await sub(page, /FDS/).click();
  await expect(page.locator('.ppwr-hero h2')).toContainText('non concerné');
  await page.getByLabel('Besoin de FDS').selectOption('obligatoire');
  await page.getByRole('button', { name: /^07/ }).click();
  await expect(page.getByRole('button', { name: /^07/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Mention d’avertissement').selectOption('Attention');
  await page.getByRole('button', { name: 'Éditer la FDS (PDF)' }).click();
  await expect(toast(page)).toContainText('FDS v1 éditée');
  await page.getByRole('dialog').getByLabel('Fermer').first().click();

  // Demande au fournisseur : les manquants sont cochés
  await page.getByRole('button', { name: /^Demander au fournisseur/ }).click();
  const rq = page.getByRole('dialog', { name: 'Demander au fournisseur' });
  await expect(rq.getByRole('checkbox', { name: 'Composants d’emballage' })).toBeChecked();
  await expect(rq.getByRole('checkbox', { name: 'Fiche de données de sécurité (FDS / SDS)' })).toBeChecked();
  await rq.getByLabel('Message au fournisseur').fill('Merci avant le départ');
  await rq.getByRole('button', { name: /Envoyer la demande/ }).click();
  await expect(toast(page)).toContainText('Demande envoyée au fournisseur');
  await expect(page.getByRole('region', { name: 'Demande au fournisseur' })).toContainText('0/');

  // Portail fournisseur (en français) : badge, formulaire, réponse
  const s = await state(page);
  p = s.products.find((x) => x.ref === 'AB-M040')!;
  expect(p.compliance?.request?.items).toContain('ppwr.components');
  const supplier = s.users.find((u) => u.role === 'fournisseur' && u.supplierId === p.supplierId)!;
  await page.evaluate(([k, l]) => localStorage.setItem(k, l), [LANG_STORAGE_KEY!, 'fr']);
  await loginAs(page, supplier.name);
  await go(page, 'portail/a-faire');
  await expect(page.locator('.ph-card[data-kind="compliance"] .ph-n')).toHaveText(/\d/);
  await go(page, 'portail/conformite');
  const item = page.getByLabel('Composants d’emballage', { exact: true });
  await expect(page.locator('.scf-note')).toContainText('Merci avant le départ');
  await item.getByLabel('Composant 1').fill('Boîte');
  await item.getByLabel('Matériau 1').selectOption('Carton / papier');
  await item.getByLabel('Poids (g) 1').fill('48');
  await item.getByRole('button', { name: 'Envoyer à JONAS' }).click();
  await expect(toast(page)).toContainText('Réponse envoyée à JONAS');
  const sds = page.getByLabel('Fiche de données de sécurité (FDS / SDS)', { exact: true });
  await sds.getByLabel('N° ONU (transport)').fill('UN3082');
  await sds.getByLabel(/^Joindre des fichiers/).setInputFiles({ name: 'SDS.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
  await sds.getByRole('button', { name: 'Envoyer à JONAS' }).click();
  await expect(sds.locator('.pill')).toContainText('Envoyé le');

  // Repris dans la fiche : composants (poids du fournisseur), FDS du fabricant, n° ONU
  p = (await state(page)).products.find((x) => x.ref === 'AB-M040')!;
  expect(p.compliance?.request?.answers?.['ppwr.components']).toBeTruthy();
  expect(p.compliance?.docs?.some((d) => d.docType === 'FDS du fabricant' && d.area === 'fds')).toBe(true);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'produits/AB-M040');
  await tab(page, 'Conformité').click();
  await expect(page.getByRole('region', { name: 'Demande au fournisseur' })).toContainText('Boîte · Carton / papier · 48 g');
  await sub(page, /FDS/).click();
  await expect(page.getByLabel('N° ONU', { exact: true })).toHaveValue('UN3082');
  await page.getByRole('button', { name: 'Clore la demande' }).click();
  await expect(page.getByRole('region', { name: 'Demande au fournisseur' })).toContainText('close le');
});

test('Conformité : lecture seule pour un designer', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'ABIR');
  await go(page, 'produits/AB-M040');
  await tab(page, 'Conformité').click();
  await expect(page.getByRole('button', { name: 'Remplir par IA' })).toHaveCount(0);
  await sub(page, /DUE-C/).click();
  await expect(page.getByLabel('Modèle / type / lot')).toBeDisabled();
});
