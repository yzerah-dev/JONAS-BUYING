// Tableau de bord › Départs sous 7 jours : une ligne par conteneur avec booking, date de chargement, transitaire, navire, trajet, remplissage
import { load, type State } from '../../src/data/store';
import type { Container, Proforma } from '../../src/data/types';
import { containerLoading, dashboard, departureRows } from '../../src/lib/dashboard';
import { expect, go, loginAs, resetApp, STORAGE_KEY, test } from './fixtures';

// Date « aujourd'hui » de la démo : 14/11/2026
const TODAY = '2026-11-14';

/** Trois conteneurs qui partent dans la semaine (booké, pas booké, booking demandé), un qui part après J+7 et un dont l'ETD est passée */
function scenario(s0: State) {
  const [a, b, c, d, e] = s0.containers.filter((x) => x.allocations.length > 0 && x.status !== 'arrive');
  const base = (x: Container): Container => ({ ...x, etdReal: undefined, bl: undefined, loading: undefined, booking: undefined, fwdConfirmedAt: undefined, etaReal: undefined });
  const A: Container = {
    ...base(a),
    status: 'booke',
    bookingNo: 'BK-0001',
    forwarder: 'Logfret',
    carrier: 'MSC',
    booking: { reminders: [], confirmedAt: '2026-11-13T10:00', vessel: 'MSC MARIE GL651W', cutoff: '2026-11-17' },
    loading: { date: '2026-11-16', status: 'validated' },
    etdPlanned: '2026-11-18',
  };
  const B: Container = { ...base(b), status: 'a_booker', bookingNo: undefined, forwarder: undefined, carrier: undefined, etdPlanned: '2026-11-15' };
  const C: Container = {
    ...base(c),
    status: 'booking_demande',
    bookingNo: undefined,
    forwarder: 'Kuehne + Nagel',
    carrier: undefined,
    booking: { reminders: ['2026-11-11T09:00', '2026-11-13T09:00'], requestedAt: '2026-11-10T09:00', cutoff: '2026-11-18' },
    loading: { date: '2026-11-20', status: 'supplier' },
    etdPlanned: '2026-11-19',
  };
  const D: Container = { ...base(d), status: 'booke', etdPlanned: '2026-11-25' };
  const E: Container = { ...base(e), status: 'booke', etdPlanned: '2026-11-13' };
  const mod = [A, B, C, D, E];
  // Commandes de ces conteneurs sans demande de booking : seules les données du conteneur comptent
  const pfIds = new Set(mod.flatMap((x) => x.allocations.map((al) => al.proformaId)));
  const pfs = s0.proformas.filter((p) => pfIds.has(p.id)).map((p) => ({ ...p, booking: undefined }));
  const s: State = { ...s0, containers: s0.containers.map((x) => mod.find((m) => m.id === x.id) ?? x), proformas: s0.proformas.map((p) => pfs.find((x) => x.id === p.id) ?? p) };
  return { s, A, B, C, D, E, pfs };
}

test('règle : départs de J à J+7, état du booking, date de chargement (jamais inventée), points à vérifier', () => {
  const s0 = load();
  expect(departureRows(s0, TODAY)).toHaveLength(0);
  const { s, A, B, C } = scenario(s0);
  const rows = departureRows(s, TODAY);
  // Triés par date de départ ; ni le départ après J+7, ni celui dont l'ETD est passée
  expect(rows.map((r) => r.id)).toEqual([B.id, A.id, C.id]);
  const [rb, ra, rc] = rows;

  expect(ra).toMatchObject({
    booking: 'booke',
    bookingNo: 'BK-0001',
    bookedAt: '2026-11-13',
    forwarder: 'Logfret',
    carrier: 'MSC',
    vessel: 'MSC MARIE GL651W',
    cutoff: '2026-11-17',
    inDays: 4,
  });
  expect(ra.loading).toEqual({ date: '2026-11-16', state: 'validee' });
  expect(ra.alerts).toEqual([]);
  expect(ra.orders.length).toBeGreaterThan(0);

  expect(rb).toMatchObject({ booking: 'a_booker', inDays: 1, forwarder: undefined, loading: undefined });
  expect(rb.alerts.map((x) => x.k)).toEqual(['booking', 'forwarder', 'loading']);
  expect(rb.alerts[0].text).toBe('Pas booké : départ demain');
  expect(rb.alerts[2].text).toBe('Date de chargement non renseignée');

  expect(rc).toMatchObject({ booking: 'demande', requestedAt: '2026-11-10', reminders: 2 });
  expect(rc.loading).toEqual({ date: '2026-11-20', state: 'a_valider' });
  expect(rc.alerts.map((x) => x.k)).toEqual(['booking', 'loading', 'loading_after_etd', 'loading_after_cutoff']);
  expect(rc.alerts[0].text).toBe('Booking demandé, pas encore confirmé (2 relance(s))');

  // Le chiffre du tableau de bord : même liste, et le nombre de départs pas bookés
  const d = dashboard(s, TODAY);
  expect(d.departures.items.map((i) => i.id)).toEqual(rows.map((r) => `d-${r.id}`));
  expect(d.departures.note).toBe('dont 2 pas booké(s)');
  expect(d.departures.tone).toBe('red');

  // Sans date sur le conteneur : celle du booking confirmé de ses commandes, sinon celle proposée, sinon rien
  const pf = s.proformas[0];
  const bk = { requestedAt: '2026-11-01T09:00', requestedBy: 'X', containers: 1, dateWanted: '2026-11-20', reminders: [] };
  const answered: Proforma = { ...pf, booking: { ...bk, answeredAt: '2026-11-05T10:00', loadingDate: '2026-11-16' } };
  const proposed: Proforma = {
    ...pf,
    booking: {
      ...bk,
      proposal: {
        at: '2026-11-04T10:00',
        by: 'Logfret',
        enteredBy: 'transitaire',
        carrier: 'MSC',
        bookingNo: 'X1',
        loadingDate: '2026-11-17',
        etd: '2026-11-19',
        eta: '2026-12-20',
      },
    },
  };
  // Conteneur booké : la date du booking confirmé de sa commande ; pas booké : seulement une date proposée
  const booked = { ...A, loading: undefined };
  const notBooked = { ...B, loading: undefined };
  expect(containerLoading(booked, [answered])).toEqual({ date: '2026-11-16', state: 'booking' });
  expect(containerLoading(notBooked, [answered])).toBeUndefined();
  expect(containerLoading(notBooked, [proposed])).toEqual({ date: '2026-11-17', state: 'proposee' });
  expect(containerLoading(booked, [{ ...pf, booking: undefined }])).toBeUndefined();
});

test('écran : liste détaillée des départs (booking, chargement, transitaire, navire), filtres par état et recherche', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  const { A, B, C, D, E, pfs } = scenario(load());
  await page.evaluate(
    ([key, mod, pfs]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      s.containers = s.containers.map((x: { id: string }) => mod.find((m) => m.id === x.id) ?? x);
      s.proformas = s.proformas.map((x: { id: string }) => pfs.find((p) => p.id === x.id) ?? x);
      localStorage.setItem(key, JSON.stringify(s));
    },
    [STORAGE_KEY, [A, B, C, D, E], pfs] as const,
  );
  await page.reload();
  await go(page, 'tableau-de-bord');
  const tile = page.getByRole('tab', { name: /Départs sous 7 jours/ });
  await expect(tile.locator('.db-n')).toHaveText('3');
  await expect(tile).toContainText('dont 2 pas booké(s)');
  await tile.click();

  const table = page.getByRole('table', { name: 'Départs sous 7 jours' });
  await expect(table.locator('thead')).toContainText('Booking');
  for (const h of ['Conteneur', 'Fournisseur · commandes', 'Transitaire', 'Chargement', 'Départ (ETD)', 'Compagnie · navire', 'Trajet · arrivée', 'Remplissage'])
    await expect(table.locator('thead')).toContainText(h);
  await expect(table.locator('tbody tr')).toHaveCount(3);
  const row = (id: string) => table.locator(`tbody tr[data-id="${id}"]`);

  await expect(row(A.id)).toContainText('Booké');
  await expect(row(A.id)).toContainText('N° BK-0001');
  await expect(row(A.id)).toContainText('confirmé le 13/11/2026');
  await expect(row(A.id)).toContainText('Logfret');
  await expect(row(A.id)).toContainText('16/11/2026');
  await expect(row(A.id)).toContainText('validée');
  await expect(row(A.id)).toContainText('18/11/2026');
  await expect(row(A.id)).toContainText('Dans 4 jours');
  await expect(row(A.id)).toContainText('MSC MARIE GL651W');
  await expect(row(A.id)).toContainText('cut-off 17/11/2026');

  await expect(row(B.id)).toContainText('Pas booké');
  await expect(row(B.id)).toContainText('À choisir');
  await expect(row(B.id)).toContainText('Non renseignée');
  await expect(row(B.id)).toContainText('Demain');
  await expect(row(B.id)).toHaveClass(/late/);

  await expect(row(C.id)).toContainText('Booking demandé');
  await expect(row(C.id)).toContainText('demandé le 10/11/2026 · 2 relance(s)');
  await expect(row(C.id)).toContainText('du fournisseur, à valider');
  await expect(row(C.id)).toContainText('Chargement prévu après le départ');
  await expect(row(C.id)).toContainText('Chargement prévu après le cut-off');

  // Filtres par état
  const chips = page.getByRole('group', { name: 'Afficher' });
  await chips.getByRole('button', { name: /Pas bookés/ }).click();
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(row(B.id)).toBeVisible();
  await chips.getByRole('button', { name: /Chargement non confirmé/ }).click();
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await chips.getByRole('button', { name: /^Tous/ }).click();
  await expect(table.locator('tbody tr')).toHaveCount(3);

  // Recherche : navire, transitaire, n° de booking
  await page.getByLabel('Filtrer la liste').fill('MSC MARIE');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(row(A.id)).toBeVisible();
  await page.getByLabel('Filtrer la liste').fill('Kuehne');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(row(C.id)).toBeVisible();

  // Le lien ouvre le conteneur
  await page.getByLabel('Filtrer la liste').fill('');
  await row(A.id)
    .getByRole('link', { name: `Voir le conteneur ${A.id}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`conteneurs\\?c=${A.id}`));
});
