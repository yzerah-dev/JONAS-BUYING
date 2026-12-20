// Lecture de secours d'une packing list / facture PDF (texte) : n° de cartons « 1-50 » ignoré, réf. JONAS puis réf. fournisseur
import { expect, test } from '@playwright/test';
import { parseTextLines } from '../../src/lib/proformaExtract';
import { fileMime } from '../../src/lib/files';

test('texte de packing list : réf. JONAS et réf. fournisseur, sans le n° de cartons', () => {
  const l = parseTextLines(['1-50 | LAYAH010 | MB1542 | MARBLE SALT & PEPPER SET | 600 | SET | 12 | 0.020 | 50 | 590.00 | 615.00 | 1.008']);
  expect(l).toHaveLength(1);
  expect(l[0]).toMatchObject({ jonasRef: 'LAYAH010', ref: 'MB1542', qty: 600 });
});

test('type de fichier absent : déduit de l’extension', () => {
  expect(fileMime('application/octet-stream', '26JJS114-IN+PL.pdf')).toBe('application/pdf');
  expect(fileMime('', 'pl.XLS')).toBe('application/vnd.ms-excel');
  expect(fileMime('image/png', 'x.pdf')).toBe('image/png');
});
