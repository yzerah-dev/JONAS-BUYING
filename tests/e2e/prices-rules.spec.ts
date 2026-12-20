// Prix réservés (équipe sans « Voir la finance ») : ce qu'on ne voit pas, ce qu'on ne peut pas changer
import { expect, test } from '@playwright/test';
import { isAllowed, load, reducer, viewState, type State } from '../../src/data/store';
import { moneyText, pricesHidden, redactState, restoreState, stripProforma, stripProduct } from '../../src/lib/prices';

const s0 = load();
const as = (s: State, id: string): State => ({ ...s, currentUserId: id });
const roleId = (role: string) => s0.users.find((u) => u.role === role)!.id;

test('qui voit les prix : Pilote, Direction, Acheteur, Finance oui ; Designer, Validateur, Logistique non ; fournisseur inchangé', () => {
  for (const r of ['pilote', 'direction', 'acheteur', 'finance']) expect(pricesHidden(s0.users.find((u) => u.role === r)), r).toBe(false);
  for (const r of ['designer', 'validateur', 'logistique']) expect(pricesHidden(s0.users.find((u) => u.role === r)), r).toBe(true);
  expect(pricesHidden(s0.users.find((u) => u.role === 'fournisseur'))).toBe(false);
});

test('vue masquée : aucun prix, acompte, offre, paramètre de coût ni journal d’argent', () => {
  const v = redactState(s0);
  expect(v.products.every((p) => p.pa === undefined && p.paSupplier === undefined && p.priceGrid === undefined)).toBe(true);
  expect(v.proformas.every((pf) => pf.lines.every((l) => l.price === undefined) && pf.depositAmount === undefined && pf.payments === undefined)).toBe(true);
  expect(v.proformas.every((pf) => (pf.versions ?? []).every((ver) => (ver.lines ?? []).every((l) => l.price === undefined)))).toBe(true);
  expect(v.quotations).toEqual([]);
  expect(v.settings.landed).toBeUndefined();
  expect((v.journal ?? []).some((e) => moneyText(e.text))).toBe(false);
  // quantités, dates, statuts : inchangés
  expect(v.proformas.map((p) => p.lines.map((l) => l.qty))).toEqual(s0.proformas.map((p) => p.lines.map((l) => l.qty)));
  // écrans : la vue d'un designer est masquée, celle du pilote non
  expect(viewState(as(s0, roleId('designer'))).products[0].pa).toBeUndefined();
  expect(viewState(as(s0, roleId('pilote'))).products[0].pa).toBe(s0.products[0].pa);
});

test('texte d’argent reconnu, texte ordinaire gardé', () => {
  for (const t of ['Prix reçu à 5 USD', 'Acompte payé', 'PA 0,75 € → 0,80 €', 'Total 3 600,00 USD', 'US$3.60', 'FOB Ningbo']) expect(moneyText(t), t).toBe(true);
  for (const t of ['Brumisateur ventilateur 350 ml', 'Conteneur TLLU3087320 ajouté', 'Départ 12/02 → 19/02', 'Pack validé par la Direction']) expect(moneyText(t), t).toBe(false);
});

test('remise des prix : une modification envoyée sans prix (ou avec un autre prix) garde les prix d’avant', () => {
  const pf = s0.proformas.find((p) => p.lines.length > 1 && p.lines.every((l) => l.price > 0))!;
  const stripped = stripProforma(pf);
  const nu = { ...stripped, etd: '2027-01-15', lines: stripped.lines.map((l, i) => (i === 0 ? { ...l, price: 999 } : l)) };
  const next = restoreState(s0, { ...s0, proformas: s0.proformas.map((p) => (p.id === pf.id ? nu : p)) });
  const r = next.proformas.find((p) => p.id === pf.id)!;
  expect(r.etd).toBe('2027-01-15');
  expect(r.lines.map((l) => l.price)).toEqual(pf.lines.map((l) => l.price));
  const p = s0.products.find((x) => x.pa > 0)!;
  const np = { ...stripProduct(p), name: 'Nouveau nom' };
  const n2 = restoreState(s0, { ...s0, products: s0.products.map((x) => (x.id === p.id ? np : x)) }).products.find((x) => x.id === p.id)!;
  expect(n2.name).toBe('Nouveau nom');
  expect(n2.pa).toBe(p.pa);
});

test('réducteur : un designer qui envoie un prix ne le change pas ; le pilote oui', () => {
  const pilote = as(s0, roleId('pilote'));
  const pf = s0.proformas.find((p) => p.lines.length && isAllowed(pilote, { type: 'setProformaLine', id: p.id, productId: p.lines[0].productId, price: 7.5 }))!;
  const l = pf.lines[0];
  const a = { type: 'setProformaLine' as const, id: pf.id, productId: l.productId, price: 7.5 };
  expect(reducer(pilote, a).proformas.find((p) => p.id === pf.id)!.lines[0].price).toBe(7.5);
  // même action, état d'un designer à qui l'action serait permise : le prix ne bouge pas
  const designer = as(s0, roleId('designer'));
  const forced = restoreState(designer, reducer(pilote, a));
  expect(forced.proformas.find((p) => p.id === pf.id)!.lines[0].price).toBe(l.price);
  expect(reducer(designer, a).proformas.find((p) => p.id === pf.id)!.lines[0].price).toBe(l.price);
});
