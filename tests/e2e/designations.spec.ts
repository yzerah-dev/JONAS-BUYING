// Désignation produit traduite pour les packs (DE ES IT PL PT RO ET AR) : automatique (Claude simulé), corrigeable, copiable
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

const T = {
  de: 'Flip-Flops Damen Glitzer',
  es: 'Chanclas mujer purpurina',
  it: 'Infradito donna glitter',
  pl: 'Japonki damskie z brokatem',
  pt: 'Chinelos de dedo mulher brilhantes',
  ro: 'Șlapi damă cu sclipici',
  et: 'Naiste plätud sädelusega',
  ar: 'شبشب نسائي لامع',
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript((t) => {
    const w = window as unknown as { claude: unknown; __dsg: number };
    w.__dsg = 0;
    w.claude = {
      use: async (name: string) =>
        name !== 'sample'
          ? null
          : {
              json: async (input: string) => {
                if (!input.includes('imprimer sur son pack')) return null;
                w.__dsg++;
                return t;
              },
            },
    };
  }, T);
});

test('Design & Pack : désignation traduite automatiquement dans les 8 langues, correction à la main, arabe de droite à gauche', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: /Design & Pack/ }).click();
  const card = page.getByRole('region', { name: 'Désignation produit – traductions' });
  for (const v of Object.values(T)) await expect(card).toContainText(v);
  for (const l of ['DE', 'ES', 'IT', 'PL', 'PT', 'RO', 'ET', 'AR']) await expect(card.locator('.dsg-lang', { hasText: new RegExp(`^${l}$`) })).toHaveCount(1);
  await expect(card.locator('[lang="ar"]')).toHaveAttribute('dir', 'rtl');
  expect(await page.evaluate(() => (window as unknown as { __dsg: number }).__dsg)).toBe(1);

  // Correction à la main (gardée), puis la traduction n'est pas refaite en rouvrant
  await card.getByRole('button', { name: 'Modifier PL' }).click();
  await card.getByLabel('Désignation Polonais').fill('Klapki damskie brokatowe');
  await card.getByRole('button', { name: 'OK' }).click();
  await expect(toast(page)).toContainText('Désignation PL enregistrée');
  await expect(card).toContainText('Klapki damskie brokatowe');
  await expect(card).toContainText('corrigé');

  // Développement : même bloc dans le panneau du pack
  await go(page, 'design');
  await page.getByPlaceholder('Réf., produit, fournisseur, marque…').fill('CP-T001');
  await page.locator('.pk-row', { hasText: 'CP-T001' }).first().click();
  const panel = page.getByRole('region', { name: 'Désignation produit – traductions' });
  await expect(panel).toContainText('Klapki damskie brokatowe');
  await expect(panel).toContainText(T.de);
});

test('désignation française modifiée : traductions refaites automatiquement', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: /Design & Pack/ }).click();
  const card = page.getByRole('region', { name: 'Désignation produit – traductions' });
  await expect(card).toContainText(T.de);
  // La désignation change (ex. texte français retravaillé) : nouvelle traduction
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const s = JSON.parse(localStorage.getItem(k)!);
    s.products.find((x: { id: string }) => x.id === 'CP-T001').name = 'Tongs femme pailletées dorées';
    localStorage.setItem(k, JSON.stringify(s));
  });
  await page.reload();
  await page.getByRole('button', { name: /Design & Pack/ }).click();
  await expect(card).toContainText('Tongs femme pailletées dorées');
  await expect(card).toContainText(T.it);
  expect(await page.evaluate(() => (window as unknown as { __dsg: number }).__dsg)).toBe(1);
});
