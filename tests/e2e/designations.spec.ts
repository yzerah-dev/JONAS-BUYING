// Désignation produit traduite pour les packs (EN NL DE ES IT PL PT RO ET AR), complète et courte : automatique (Claude simulé), corrigeable, copiable
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

const T = {
  en: 'Women glitter flip-flops',
  nl: 'Dames teenslippers glitter',
  de: 'Flip-Flops Damen Glitzer',
  es: 'Chanclas mujer purpurina',
  it: 'Infradito donna glitter',
  pl: 'Japonki damskie z brokatem',
  pt: 'Chinelos de dedo mulher brilhantes',
  ro: 'Șlapi damă cu sclipici',
  et: 'Naiste plätud sädelusega',
  ar: 'شبشب نسائي لامع',
};
const SHORT = {
  fr: 'Tongs femme paillettes',
  en: 'Women flip-flops',
  nl: 'Teenslippers dames',
  de: 'Flip-Flops Damen',
  es: 'Chanclas mujer',
  it: 'Infradito donna',
  pl: 'Japonki damskie',
  pt: 'Chinelos mulher',
  ro: 'Șlapi damă',
  et: 'Naiste plätud',
  ar: 'شبشب نسائي',
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (t) => {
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
    },
    { full: T, short: SHORT },
  );
});

test('Design & Pack : désignation traduite automatiquement dans les 10 langues, complète et courte (FR compris), correction à la main, arabe de droite à gauche', async ({
  page,
}) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: /Design & Pack/ }).click();
  const card = page.getByRole('region', { name: 'Désignation produit – traductions' });
  for (const v of Object.values(T)) await expect(card).toContainText(v);
  for (const l of ['FR', 'EN', 'NL', 'DE', 'ES', 'IT', 'PL', 'PT', 'RO', 'ET', 'AR']) await expect(card.locator('.dsg-lang', { hasText: new RegExp(`^${l}$`) })).toHaveCount(1);
  // Courte dans chaque langue, français compris, avec sa longueur
  for (const [l, v] of Object.entries(SHORT)) await expect(card.getByTestId(`dsg-short-${l}`)).toContainText(v);
  await expect(card.getByTestId('dsg-short-fr')).toContainText(`(${SHORT.fr.length} car.)`);
  await expect(card.locator('[lang="ar"]').first()).toHaveAttribute('dir', 'rtl');
  expect(await page.evaluate(() => (window as unknown as { __dsg: number }).__dsg)).toBe(1);

  // Correction à la main (gardée), puis la traduction n'est pas refaite en rouvrant
  await card.getByRole('button', { name: 'Modifier PL' }).click();
  await card.getByLabel('Désignation Polonais', { exact: true }).fill('Klapki damskie brokatowe');
  await card.getByRole('button', { name: 'OK' }).click();
  await expect(toast(page)).toContainText('Désignation PL enregistrée');
  await expect(card).toContainText('Klapki damskie brokatowe');
  await expect(card).toContainText('corrigé');
  // Courte en français, plus de 30 caractères : signalée
  await card.getByRole('button', { name: 'Modifier FR' }).click();
  await expect(card.getByLabel('Désignation Français', { exact: true })).toHaveCount(0);
  await card.getByLabel('Désignation courte Français').fill('Tongs femme à paillettes dorées brillantes');
  await card.getByRole('button', { name: 'OK' }).click();
  await expect(card.getByTestId('dsg-short-fr')).toContainText('plus de 30');
  await expect(card.getByTestId('dsg-short-fr')).toContainText('corrigé');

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

test('traduction en échec (service indisponible un temps) ou ancienne (sans EN, NL ni courtes) : relancée automatiquement à l’ouverture', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  const card = page.getByRole('region', { name: 'Désignation produit – traductions' });
  const setDsg = (d: object) =>
    page.evaluate((dsg) => {
      const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
      const s = JSON.parse(localStorage.getItem(k)!);
      const p = s.products.find((x: { id: string }) => x.id === 'CP-T001');
      p.designations = { source: p.name.trim(), ...dsg };
      localStorage.setItem(k, JSON.stringify(s));
    }, d);
  // Échec du 24/12 : relancée
  await go(page, 'produits/CP-T001');
  await setDsg({ texts: {}, status: 'failed', at: '2026-12-24T09:00:00.000Z', error: 'Traduction impossible pour le moment.' });
  await page.reload();
  await page.getByRole('button', { name: /Design & Pack/ }).click();
  await expect(card).toContainText(T.en);
  await expect(card).not.toContainText('Traduction impossible');
  await expect(card.getByTestId('dsg-short-nl')).toContainText(SHORT.nl);
  // Ancienne traduction (8 langues, pas de courtes) : complétée, les corrections à la main gardées
  await setDsg({
    texts: { de: 'Alt korrigiert', es: 'Viejo', it: 'Vecchio', pl: 'Stary', pt: 'Velho', ro: 'Vechi', et: 'Vana', ar: 'قديم' },
    edited: ['de'],
    status: 'done',
    at: '2026-12-01T09:00:00.000Z',
  });
  await page.reload();
  await page.getByRole('button', { name: /Design & Pack/ }).click();
  await expect(card).toContainText(T.nl);
  await expect(card).toContainText('Alt korrigiert');
  await expect(card).toContainText(T.es);
  await expect(card.getByTestId('dsg-short-fr')).toContainText(SHORT.fr);
});
