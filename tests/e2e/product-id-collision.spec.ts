// Une fiche dont la réf. JONAS a été changée garde son identifiant : un nouveau produit ne doit jamais le reprendre (écrasement)
import { expect, test } from './fixtures';
import { freeProductId, load, nextJonasCodes } from '../../src/data/store';

test('réf. changée (JO-N044 → BAK025) : le code suivant ne réutilise pas l’identifiant JO-N044', () => {
  const s = load();
  const sup = s.suppliers[0].id;
  const [code] = nextJonasCodes(s, sup, 1);
  // La dernière fiche de la série change de réf. : son identifiant reste pris
  const p = { ...s.products[0], id: code.ref, ref: 'BAK025', supplierId: sup };
  const s2 = { ...s, products: [...s.products, p] };
  const [next] = nextJonasCodes(s2, sup, 1);
  expect(next.ref).not.toBe(code.ref);
  expect(s2.products.some((x) => x.id === next.ref || x.ref === next.ref)).toBe(false);
  // Garde-fou : identifiant déjà pris → suffixe
  expect(freeProductId(s2.products, code.ref)).toBe(`${code.ref}-2`);
  expect(freeProductId(s2.products, 'ZZ-NEW1')).toBe('ZZ-NEW1');
});
