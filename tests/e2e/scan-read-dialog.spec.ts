// PDF scanné lu page par page (fusion des pages, pages non lues signalées) ; fenêtre de saisie gardée ouverte au clic à côté
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import { httpReadError, mergePages, READ_ERROR_TEXT, type Extraction } from '../../src/lib/proformaExtract';

const line = (ref: string, qty: number) => ({ ref, name: `Article ${ref}`, qty, price: 0.14 });
const page = (lines: ReturnType<typeof line>[], header?: Extraction['header'], currency?: string): { ex: Extraction } => ({ ex: { lines, engine: 'claude', header, currency } });

test('fusion des pages : lignes dans l’ordre, en-tête de la première page qui le porte, rien d’inventé', () => {
  const r = mergePages([
    page([line('CRAV001', 7200), line('CRAV002', 7200)], { supplierName: 'NINGBO HOMESOURCING', piNumber: 'PRIX2636', total: 0 }, 'USD'),
    page([line('CRAV011', 12000)], { piNumber: 'AUTRE', total: 0 }),
    page([], { total: 85000 }),
  ]);
  expect(r.lines.map((l) => l.ref)).toEqual(['CRAV001', 'CRAV002', 'CRAV011']);
  expect(r.header).toEqual({ supplierName: 'NINGBO HOMESOURCING', piNumber: 'PRIX2636', total: 85000 });
  expect(r.currency).toBe('USD');
  expect(r.engine).toBe('claude');
  expect(r.pages).toBe(3);
  expect(r.failedPages).toBeUndefined();
  expect(r.error).toBeUndefined();
});

test('pages non lues signalées avec leur motif ; document entièrement illisible : aucune ligne, motif', () => {
  const r = mergePages([page([line('CRAV001', 7200)]), { error: 'sature' }, page([line('CRAV021', 7200)]), { error: 'echec' }]);
  expect(r.lines.map((l) => l.ref)).toEqual(['CRAV001', 'CRAV021']);
  expect(r.failedPages).toEqual([2, 4]);
  expect(r.error).toBe('sature');
  const none = mergePages([{ error: 'session' }, { error: 'session' }]);
  expect(none.lines).toEqual([]);
  expect(none.engine).toBe('aucun');
  expect(none.failedPages).toEqual([1, 2]);
  expect(READ_ERROR_TEXT[none.error!]).toContain('reconnectez-vous');
});

test('motif lisible selon la réponse du service', () => {
  expect([401, 403, 429, 503, 504, 413, 500, 502].map(httpReadError)).toEqual(['session', 'session', 'sature', 'non_configure', 'trop_long', 'trop_lourd', 'echec', 'echec']);
});

test('nouvelle commande : un clic à côté de la fenêtre ne perd pas la saisie ; sans saisie, il la ferme', async ({ page: p }) => {
  await resetApp(p);
  await loginAs(p, 'David');
  await go(p, 'proformas');
  await p.getByRole('button', { name: 'Nouvelle commande' }).click();
  const dlg = p.getByRole('dialog');
  await expect(dlg).toBeVisible();
  // Sans saisie : un clic à côté ferme
  await p.mouse.click(8, 8);
  await expect(dlg).toHaveCount(0);
  // Avec saisie : la fenêtre reste, la saisie est intacte
  await p.getByRole('button', { name: 'Nouvelle commande' }).click();
  await p.locator('#np-title').fill('Commande produits sur CRAVATE');
  await p.mouse.click(8, 8);
  await expect(toast(p).last()).toContainText('Saisie en cours : la fenêtre reste ouverte');
  await expect(dlg).toBeVisible();
  await expect(p.locator('#np-title')).toHaveValue('Commande produits sur CRAVATE');
  // Fermeture volontaire : ✕
  await dlg.getByRole('button', { name: 'Fermer' }).first().click();
  await expect(dlg).toHaveCount(0);
});
