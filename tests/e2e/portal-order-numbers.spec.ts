// Portail › commande : le n° du fournisseur en premier et en gros, puis le nôtre (« MAA2604 // 1000051825 »)
import { pfTitleNumbers } from '../../src/data/store';
import { expect, resetApp, setUser, STORAGE_KEY, test } from './fixtures';

test('règle : n° du fournisseur (sa proforma, sinon sa commande) puis le nôtre (commande TCI, sinon n° JONAS)', () => {
  const base = { id: 'PF-2026-0185', title: 'Claquettes', poNumber: 'PO-JONAS-27328' };
  expect(pfTitleNumbers({ ...base, piNumber: 'MAA2604', tciOrder: '1000051825' })).toEqual({ supplier: 'MAA2604', ours: '1000051825' });
  expect(pfTitleNumbers({ ...base, piNumber: 'MAA2604' })).toEqual({ supplier: 'MAA2604', ours: 'PF-2026-0185' });
  expect(pfTitleNumbers({ ...base, supplierOrder: 'SO-778' })).toEqual({ supplier: 'SO-778', ours: 'PF-2026-0185' });
  // Commande reprise de TCI (n° JONAS = n° TCI), proforma du fournisseur pas encore reçue : seulement le nôtre
  expect(pfTitleNumbers({ id: '1000051037', poNumber: '1000051037' })).toEqual({ supplier: '', ours: '1000051037' });
  // Le n° de bon de commande JONAS (PO-JONAS-…) n'est pas celui du fournisseur
  expect(pfTitleNumbers(base).supplier).toBe('');
});

test('écran : titre de la commande « n° fournisseur // n° JONAS », le n° fournisseur en plus gros', async ({ page }) => {
  await resetApp(page);
  await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    s.proformas = s.proformas.map((p: { id: string }) => (p.id === 'PF-2026-0141' ? { ...p, piNumber: 'TL-PI-2604', tciOrder: '1000051825' } : p));
    localStorage.setItem(key, JSON.stringify(s));
  }, STORAGE_KEY);
  await setUser(page, 'sup-tide', 'portail/proformas?pf=PF-2026-0141');
  const h1 = page.locator('h1.pf-title');
  await expect(h1).toHaveText('TL-PI-2604 // 1000051825');
  const big = await h1.locator('.pf-no-sup').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const small = await h1.locator('.pf-no-ours').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(big).toBeGreaterThan(small * 1.5);
  // En-tête de la commande : le n° fournisseur, puis « JONAS 1000051825 · PF-2026-0141 · date »
  const head = page.locator('.week-head').first();
  await expect(head).toContainText('TL-PI-2604');
  await expect(head).toContainText('JONAS 1000051825 · PF-2026-0141 ·');
  // Sans n° fournisseur : seulement le nôtre
  await page.goto('/#/portail/proformas?pf=PF-2026-0152');
  await expect(page.locator('h1.pf-title')).toHaveText('PF-2026-0152');
});
