// Même article chez le fournisseur (une réf. fournisseur) vendu sous plusieurs marques JONAS : un produit JONAS par marque.
// Un ajout refusé l'est avec son motif, jamais avec un faux « produit ajouté ».
import { expect, resetApp, setUser, test, toast } from './fixtures';
import { importLinesProblem, isAllowed, load, reducer, type State } from '../../src/data/store';
import { matchProduct } from '../../src/lib/proformaExtract';
import type { ImportLine, Product } from '../../src/data/types';

const PF = 'PF-2026-0146';

/** Démo : un produit de la proforma PF-2026-0146 porte la réf. fournisseur 69072, marque Alessandro Bellami */
function demo(): { s: State; p: Product } {
  const s0 = { ...load(), currentUserId: 'david' };
  const pf = s0.proformas.find((x) => x.id === PF)!;
  const id = pf.lines[0].productId;
  const s = { ...s0, products: s0.products.map((p) => (p.id === id ? { ...p, supplierRef: '69072', brandId: 'bellami' } : p)) };
  return { s, p: s.products.find((p) => p.id === id)! };
}
const line = (brandId?: string, supplierRef = '69072'): ImportLine => ({
  newProduct: { supplierRef, name: 'Foulard 90x180 polyester', pcb: 60, cbmCarton: 0.038, ...(brandId ? { brandId } : {}) },
  qty: 7800,
  price: 1.3538,
});

test('règle : une réf. fournisseur sert à plusieurs marques, jamais deux fois la même marque ; motif lisible', () => {
  const { s, p } = demo();
  const sup = p.supplierId;
  expect(importLinesProblem(s, sup, [line('camille')])).toBeNull();
  expect(importLinesProblem(s, sup, [line('bellami')])).toBe(
    `Réf. fournisseur 69072 : ${p.ref} existe déjà pour la marque ALESSANDRO BELLAMI. Choisissez ce produit au lieu de « Nouveau produit », ou une autre marque.`,
  );
  expect(importLinesProblem(s, sup, [line()])).toContain('choisissez la marque du nouveau produit');
  expect(importLinesProblem(s, sup, [line('camille'), line('camille')])).toContain('saisie deux fois');
  expect(importLinesProblem(s, sup, [line('camille'), line('dorsey')])).toBeNull();
  // Autre fournisseur : la réf. fournisseur ne compte pas
  const other = s.suppliers.find((x) => x.id !== sup)!.id;
  expect(importLinesProblem(s, other, [line('bellami')])).toBeNull();
  expect(importLinesProblem(s, sup, [{ ...line('camille'), qty: 0 }])).toBe('Quantité et prix à compléter sur chaque ligne.');
});

test('ajout à la proforma : le produit de l’autre marque est créé avec la même réf. fournisseur et apparaît sur la proforma', () => {
  const { s, p } = demo();
  const act = { type: 'addProformaLines' as const, id: PF, lines: [line('camille')] };
  expect(isAllowed(s, act)).toBe(true);
  const s2 = reducer(s, act);
  const pf = s2.proformas.find((x) => x.id === PF)!;
  const created = s2.products.find((x) => x.supplierRef === '69072' && x.id !== p.id)!;
  expect(created).toMatchObject({ brandId: 'camille', supplierId: p.supplierId });
  expect(pf.lines.find((l) => l.productId === created.id)).toMatchObject({ price: 1.3538 });
  expect(pf.lines.find((l) => l.productId === p.id)!.qty).toBe(s.proformas.find((x) => x.id === PF)!.lines[0].qty);
  // Même marque : refusé, rien ne change
  expect(isAllowed(s, { ...act, lines: [line('bellami')] })).toBe(false);
});

test('lecture d’une proforma : réf. fournisseur partagée → le gencode ou la marque écrite tranchent, sinon rien n’est deviné', () => {
  const a = { id: 'A', ref: 'ABL012', ean: '3701571471127', supplierRef: '69072', brandId: 'alessandro-bellami', name: 'foulard 90x180' } as Product;
  const b = { id: 'C', ref: 'CAM017', ean: '3701571471134', supplierRef: '69072', brandId: 'camille-paris', name: 'foulard 90x180' } as Product;
  const h = { id: 'H', ref: 'HTL001', ean: '3701571471141', supplierRef: '69072', brandId: 'harrington-london', name: 'foulard 90x180' } as Product;
  const all = [a, b, h];
  expect(matchProduct({ ref: '69072', ean: '3701571471134', name: 'foulard', qty: 7800, price: 1.35 }, all).product?.ref).toBe('CAM017');
  expect(matchProduct({ ref: '69072', name: 'foulard 90x180 HARRINGTON LONDON', qty: 7800, price: 1.35 }, all).product?.ref).toBe('HTL001');
  expect(matchProduct({ ref: '69072', name: 'foulard 90x180 assortis', qty: 7800, price: 1.35 }, all)).toEqual({});
  // Une seule fiche avec cette réf. : comme avant
  expect(matchProduct({ ref: '69072', name: 'x', qty: 1, price: 1 }, [a]).product?.ref).toBe('ABL012');
});

test('écran : ajout refusé = motif affiché et bouton bloqué ; autre marque = produit ajouté et visible', async ({ page }) => {
  await resetApp(page);
  const ref = await page.evaluate((pfId) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const st = JSON.parse(localStorage.getItem(k)!);
    const id = st.proformas.find((x: { id: string }) => x.id === pfId).lines[0].productId;
    const p = st.products.find((x: { id: string }) => x.id === id);
    p.supplierRef = '69072';
    p.brandId = 'bellami';
    localStorage.setItem(k, JSON.stringify(st));
    return p.ref as string;
  }, PF);
  await setUser(page, 'david', `proformas/${PF}`);
  const before = await page
    .locator('main')
    .getByText(/^Produits \(\d+\)/)
    .first()
    .innerText();
  await page.getByRole('button', { name: 'Ajouter des produits' }).click();
  const dlg = page.getByRole('dialog', { name: 'Ajouter des produits' });
  await dlg.locator('#ln-prod-0').click();
  await page.getByRole('option', { name: /Nouveau produit/ }).click();
  await dlg.getByLabel('Réf. fournisseur 1').fill('69072');
  await dlg.getByLabel('Désignation 1').fill('Foulard 90x180 polyester HARRINGTON');
  await dlg.getByLabel('Marque 1').selectOption('bellami');
  await dlg.getByLabel('Pcs/carton 1').fill('60');
  await dlg.getByLabel('Quantité 1').fill('7800');
  await dlg.getByLabel('Prix unitaire 1').fill('1.3538');
  await expect(dlg.getByRole('alert')).toContainText(`Réf. fournisseur 69072 : ${ref} existe déjà pour la marque ALESSANDRO BELLAMI`);
  await expect(dlg.getByRole('button', { name: 'Ajouter à la proforma' })).toBeDisabled();
  // Autre marque : accepté
  await dlg.getByLabel('Marque 1').selectOption('camille');
  await expect(dlg.getByRole('alert')).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Ajouter à la proforma' }).click();
  await expect(toast(page).last()).toContainText(`1 produit(s) ajouté(s) à ${PF}`);
  await expect(page.locator('main')).toContainText('Foulard 90x180 polyester HARRINGTON');
  const n = Number(before.match(/\d+/)![0]);
  await expect(
    page
      .locator('main')
      .getByText(/^Produits \(\d+\)/)
      .first(),
  ).toHaveText(`Produits (${n + 1})`);
});
