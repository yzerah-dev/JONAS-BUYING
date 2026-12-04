// CSV au format français : virgule décimale, séparateur de milliers (point ou espace)
import { expect, test } from './fixtures';
import { readSheet } from '../../src/lib/excelImport';

test('CSV français : 1,25 € reste 1,25 ; 1.500 et 2 000 pièces', async () => {
  const csv = 'Ref;Designation;Qte;PU\nA1;Chaise;1.500;1,25\nA2;Table;2 000;2,10\n';
  const lines = await readSheet(new Blob([csv], { type: 'text/csv' }));
  expect(lines.map((l) => [l.ref, l.qty, l.price])).toEqual([
    ['A1', 1500, 1.25],
    ['A2', 2000, 2.1],
  ]);
});
