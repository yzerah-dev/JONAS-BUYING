// « Recherche IA » en haut de la fiche produit : douane (code NC, droits) et normes ; reprise dans le prix de revient
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

const R = {
  designationFr: 'Fauteuil relax pliant',
  designationEn: 'Folding zero-gravity chair',
  material: 'Acier, textilène',
  hs: '94017100',
  hsLabel: 'Sièges transformables en lits / sièges rembourrés à bâti en métal',
  dutyFr: 0,
  antidumping: 0,
  dutyNote: 'Sièges à bâti métallique : droit conventionnel nul.',
  norms: [{ name: 'EN 581-1/2', why: 'Mobilier d’extérieur : sécurité et résistance' }],
  markings: ['Nom et adresse de l’importateur', 'Charge maximale'],
  documents: ['Rapport de test EN 581'],
  warnings: ['Vérifier la charge maximale indiquée'],
};

test('recherche IA : bouton en haut, résultat douane et normes, code NC repris dans le prix de revient', async ({ page }) => {
  await page.addInitScript((r) => {
    (window as unknown as { claude: unknown }).claude = {
      use: async (name: string) => (name !== 'sample' ? null : { json: async (input: string) => (input.includes('nomenclature combinée') ? { ...r, dutyFr: '2,7' } : null) }),
    };
  }, R);
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-B110');
  await page.getByRole('button', { name: 'Recherche IA' }).click();
  await expect(toast(page)).toContainText('code NC 9401 71 00, droits 2.7 %');
  const card = page.getByRole('region', { name: 'Analyse de la photo · douane et normes' });
  await expect(card).toContainText('Fauteuil relax pliant');
  await expect(card).toContainText('EN 581-1/2');
  await expect(card).toContainText('Vérifier la charge maximale');
  await expect(page.getByRole('button', { name: 'Refaire la recherche IA' })).toBeVisible();
  // Prix de revient : code NC et droits complétés
  await expect(page.getByLabel(/Code SH/)).toHaveValue('94017100');
  await expect(page.getByLabel(/Droits de douane/)).toHaveValue('2,7');
});
