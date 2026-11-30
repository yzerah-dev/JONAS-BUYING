// Proforma au format NINGBO HOMESOURCING : « Item No. » en deux sous-colonnes « buyer » (réf. JONAS) / « ours » (réf. fournisseur),
// « Barcode » = code-barres EAN, « Quantity Outer » = colisage, « CBM » = m³ par carton
import * as XLSX from 'xlsx';
import { expect, test } from './fixtures';
import { readSheet } from '../../src/lib/excelImport';
import { fromExtraction } from '../../src/lib/editLines';

function pi() {
  const rows = [
    ['NINGBO HOMESOURCING IMP. & EXP. CO., LTD'],
    ['PROFORMA INVOICE'],
    ['', 'Barcode', 'Item No.', '', 'Description', 'Item Packing', 'Quantity', '', 'CBM', 'CTN', 'Unit Price', 'Quantity', 'Amount', 'Total', 'Image'],
    ['', '', 'buyer', 'ours', '', '', 'Inner', 'Outer', '', '', 'USD', 'PCS', 'USD', 'CBM', ''],
    [1, '3701571457992', 'BAK025', '19848', 'DUMPLING MOULD 3PK (7,8,10CM)', 'BLISTER CARD', 0, 24, 0.029, 50, 0.29, 1200, 348, 1.45, ''],
    [2, '3701571458005', 'BAK026', '17465', 'ROLLING PIN, 4.0X42CM', 'SHRINKAGE WITH PAPER INSERT', 0, 24, 0.032, 40, 0.49, 960, 470.4, 1.28, ''],
    [3, '3701571459286', 'DSL118', '72240', '28CM SPLATTER SCREEN', 'PAPER INSERT', 0, 24, 0.015, 50, 0.38, 1200, 456, 0.75, ''],
    ['', '', '', '', '', '', '', '', '', 'Total:', 140, '', 3360, 1274.4, 3.48],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'PI');
  return new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })]);
}

test('buyer = réf. JONAS, ours = réf. fournisseur, Barcode = EAN, Outer = colisage', async () => {
  const lines = await readSheet(pi());
  expect(lines.map((l) => [l.jonasRef, l.ref, l.ean, l.qty, l.price, l.pcb, l.cbmCarton])).toEqual([
    ['BAK025', '19848', '3701571457992', 1200, 0.29, 24, 0.029],
    ['BAK026', '17465', '3701571458005', 960, 0.49, 24, 0.032],
    ['DSL118', '72240', '3701571459286', 1200, 0.38, 24, 0.015],
  ]);
  // Nouveaux produits : réf. JONAS et EAN repris du document, réf. fournisseur = « ours »
  const edit = fromExtraction(lines, []);
  expect(edit.map((l) => [l.productId, l.jonasRef, l.ref, l.ean])).toEqual([
    ['new', 'BAK025', '19848', '3701571457992'],
    ['new', 'BAK026', '17465', '3701571458005'],
    ['new', 'DSL118', '72240', '3701571459286'],
  ]);
});
