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
  classification: { rayon: 'Jardin', famille: 'Mobilier de jardin', sousFamille: 'Fauteuils relax' },
};

test('recherche IA : bouton en haut, résultat douane et normes, code NC repris dans le prix de revient', async ({ page }) => {
  await page.addInitScript((r) => {
    (window as unknown as { claude: unknown }).claude = {
      use: async (name: string) =>
        name !== 'sample'
          ? null
          : { json: async (input: string) => (input.includes('nomenclature combinée') && input.includes('Jardin > Mobilier de jardin > Fauteuils relax') ? { ...r, dutyFr: '2,7' } : null) },
    };
  }, R);
  await resetApp(page);
  await loginAs(page, 'David');
  // Arborescence de classement (Paramètres)
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const st = JSON.parse(localStorage.getItem(k)!);
    st.settings.classTree = { Jardin: { 'Mobilier de jardin': ['Fauteuils relax', 'Tables'] } };
    localStorage.setItem(k, JSON.stringify(st));
  });
  await page.reload();
  await go(page, 'produits/CP-B110');
  await page.getByRole('button', { name: 'Recherche IA' }).click();
  await expect(toast(page)).toContainText('code NC 9401 71 00, droits 2.7 %');
  const card = page.getByRole('region', { name: 'Analyse de la photo · douane et normes' });
  await expect(card).toContainText('Fauteuil relax pliant');
  await expect(card).toContainText('EN 581-1/2');
  await expect(card).toContainText('Vérifier la charge maximale');
  await expect(page.getByRole('button', { name: 'Refaire la recherche IA' })).toBeVisible();
  // Classement proposé dans l'arborescence, appliqué d'un clic
  await expect(card).toContainText('Jardin › Mobilier de jardin › Fauteuils relax');
  await card.getByRole('button', { name: 'Appliquer ce classement' }).click();
  await expect(toast(page)).toContainText('CP-B110 classé');
  await expect(card).toContainText('déjà appliqué');
  // Prix de revient : code NC et droits complétés
  await expect(page.getByLabel(/Code SH/)).toHaveValue('94017100');
  await expect(page.getByLabel(/Droits de douane/)).toHaveValue('2,7');
});

test('recherche IA : la référence est cherchée dans l’ERP (connecteur stock) — connue ou nouvelle', async ({ page }) => {
  await page.addInitScript((r) => {
    const w = window as unknown as { claude: unknown; __erpAsked: string[] };
    w.__erpAsked = [];
    w.claude = {
      use: async (name: string) =>
        name === 'sample'
          ? { json: async () => r }
          : name === 'mcp'
            ? {
                callTool: async (_s: string, tool: string, input: { references: string }) => {
                  w.__erpAsked.push(`${tool}:${input.references}`);
                  return {
                    payload: {
                      stock_arrete_au: '27 octobre 2026 à 14:34',
                      produits: input.references.includes('CP-B110')
                        ? [{ reference: 'CP-B110', designation: 'Fauteuil relax', ean: 'Non renseigné', rayon: 'JARDIN', stock_reel: 420, stock_dispo: 380 }]
                        : input.references.split(', ').map((x) => ({ reference: x, statut: 'Référence inconnue ou non disponible à la vente' })),
                    },
                  };
                },
              }
            : null,
    };
  }, R);
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-B110');
  await page.getByRole('button', { name: 'Recherche IA' }).click();
  await expect(toast(page)).toContainText('existe dans l’ERP (CP-B110)');
  const erp = page.getByRole('status', { name: 'Recherche dans l’ERP' });
  await expect(erp).toContainText('Déjà dans l’ERP');
  await expect(erp).toContainText('stock réel 420 · dispo 380');
  expect(await page.evaluate(() => (window as unknown as { __erpAsked: string[] }).__erpAsked[0])).toMatch(/^disponibilite_reference:CP-B110/);

  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Recherche IA' }).click();
  await expect(page.getByRole('status', { name: 'Recherche dans l’ERP' })).toContainText('Inconnu dans l’ERP');
});
