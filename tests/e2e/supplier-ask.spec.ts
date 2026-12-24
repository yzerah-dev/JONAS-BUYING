// Demande au fournisseur : die cut, photos HD et informations manquantes à mettre à jour dans son espace (e-mail type FR/EN/ZH).
import { hasProductPhoto, isAllowed, load, packDone, packTrack, reducer, supplierAskItems, type State } from '../../src/data/store';
import type { Product } from '../../src/data/types';
import { detectMailEvents, mailRecipients, prepareMail } from '../../src/lib/mail/outbox';
import { askLine, mailHtml, mailSubject, type MailData } from '../../src/lib/mail/templates';
import { expect, go, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

const asUser = (s: State, role: string) => ({ ...s, currentUserId: s.users.find((u) => u.role === role && u.active)!.id });
const kinds = (s: State, p: Product, o?: Parameters<typeof supplierAskItems>[2]) => supplierAskItems(s, p, o).map((i) => i.kind);
/** Article dont le pack est à faire, sans die cut ni photo */
const bare = (s: State) => s.products.find((p) => !p.pack.existing && !packDone(p) && p.pack.dieCut === 'none' && packTrack(p).dieCutMissing && !hasProductPhoto(p))!;
/** Commande dont un article n'a ni die cut ni photo, chez un fournisseur joignable par e-mail */
const demoPf = (s: State) =>
  s.proformas.find(
    (pf) =>
      !pf.cancelled &&
      mailRecipients(s.suppliers.find((x) => x.id === pf.supplierId)!).length > 0 &&
      pf.lines.some((l) => {
        const p = s.products.find((x) => x.id === l.productId)!;
        return p.pack.dieCut === 'none' && kinds(s, p).includes('dieCut') && kinds(s, p).includes('photos');
      }),
  )!;

test('règle : seulement ce qui manque (die cut, photos HD, carton, fiche technique, conformité), rien d’inventé', () => {
  const s = asUser(load(), 'pilote');
  const p = bare(s);
  expect(kinds(s, p)).toEqual(expect.arrayContaining(['dieCut', 'photos']));
  // Pack existant ou pack validé : pas de die cut à demander
  expect(kinds(s, { ...p, pack: { ...p.pack, existing: true } })).not.toContain('dieCut');
  expect(kinds(s, { ...p, pack: { ...p.pack, dieCut: 'received' } })).not.toContain('dieCut');
  // Une photo existe : pas redemandée, sauf « photos HD de tous les articles » ; un visuel créé automatiquement ne compte pas
  const withPhoto = { ...p, photo: { fileId: 'f1', mime: 'image/jpeg' } };
  expect(kinds(s, withPhoto)).not.toContain('photos');
  expect(kinds(s, withPhoto, { photosAll: true })).toContain('photos');
  expect(kinds(s, { ...p, photo: { fileId: 'v1', mime: 'image/jpeg', kind: 'blanc' as const } })).toContain('photos');
  // Sans m³/carton : une ligne « carton », les dimensions ne sont pas répétées dans la fiche technique
  const noCbm = { ...p, cbmCarton: 0, cartonL: undefined, cartonW: undefined, cartonH: undefined };
  const items = supplierAskItems(s, noCbm);
  expect(items.map((i) => i.kind)).toContain('carton');
  expect((items.find((i) => i.kind === 'fields')?.fields ?? []).map((f) => f.fr)).not.toEqual(expect.arrayContaining(['Longueur carton']));
  // Seulement ce qui est coché
  expect(kinds(s, p, { what: ['photos'] })).toEqual(['photos']);
  // Fiche technique : le nombre annoncé = les informations listées
  for (const i of supplierAskItems(s, p).filter((x) => x.kind === 'fields')) expect(i.n).toBe(i.fields!.length);
});

test('droits : équipe JONAS seulement, jamais le fournisseur ni le transitaire', () => {
  const base = load();
  const p = bare(base);
  const act = { type: 'askSupplierInfo' as const, productIds: [p.id], what: ['dieCut' as const, 'photos' as const] };
  for (const role of ['pilote', 'direction', 'acheteur']) expect(isAllowed(asUser(base, role), act), role).toBe(true);
  for (const role of ['fournisseur', 'transitaire', 'finance']) {
    const u = base.users.find((x) => x.role === role && x.active);
    if (u) expect(isAllowed({ ...base, currentUserId: u.id }, act), role).toBe(false);
  }
  const s = asUser(base, 'acheteur');
  expect(isAllowed(s, { ...act, what: [] })).toBe(false);
  expect(isAllowed(s, { ...act, productIds: ['inconnu'] })).toBe(false);
  expect(isAllowed(s, { ...act, pfId: 'PF-INCONNUE' })).toBe(false);
  // Plus rien à demander : refusé
  expect(isAllowed(s, { ...act, productIds: [p.id], what: ['carton'] })).toBe(p.cbmCarton > 0 ? false : true);
});

test('demande : die cut passé « demandé », un seul e-mail par fournisseur et par commande, relance = nouvel e-mail', async () => {
  const s = asUser(load(), 'direction');
  const pf = demoPf(s);
  const ids = pf.lines.map((l) => l.productId);
  const act = {
    type: 'askSupplierInfo' as const,
    productIds: ids,
    what: ['dieCut' as const, 'photos' as const, 'carton' as const, 'fields' as const, 'compliance' as const],
    pfId: pf.id,
  };
  const s2 = reducer(s, act);
  const asked = s2.products.filter((p) => ids.includes(p.id) && p.infoAsked);
  expect(asked.length).toBeGreaterThan(0);
  for (const p of asked) {
    expect(p.infoAsked).toMatchObject({ seq: 1, pfId: pf.id, by: 'Rudy Zerah' });
    expect(p.infoAsked!.what).toEqual(supplierAskItems(s, s.products.find((x) => x.id === p.id)!, act).map((i) => i.kind));
    if (p.infoAsked!.what.includes('dieCut') && p.pack.existing !== true) expect(['requested', 'received']).toContain(p.pack.dieCut);
  }
  const evs = detectMailEvents(s, s2);
  // Le die cut fait partie de la demande : pas d'e-mail « die cut » en plus
  expect(evs.map((e) => e.kind)).toEqual(['infos']);
  expect(evs[0]).toMatchObject({ supplierId: pf.supplierId, proformaId: pf.id });
  expect(evs[0].productIds!.sort()).toEqual(asked.map((p) => p.id).sort());

  // E-mail : chaque article avec ce qui lui manque, lien vers « Mes produits » de la commande
  const m = await prepareMail(s2, evs[0]);
  expect(m.subject).toContain(`${pf.id} – die cut, HD photos and information to update`);
  expect(m.html).toContain(`/#/portail/produits${asked.length === 1 ? `/${asked[0].id}` : `?pf=${pf.id}`}`);
  expect(m.html).toContain('HD product photos');
  expect(m.html).toContain(asked[0].ref);
  expect(m.html).not.toContain('Amount');

  // Relance : n° de demande 2, nouvel e-mail
  const s3 = reducer(s2, act);
  expect(s3.products.find((p) => p.id === asked[0].id)!.infoAsked!.seq).toBe(2);
  expect(detectMailEvents(s2, s3).map((e) => e.kind)).toEqual(['infos']);
  // Journal
  expect(JSON.stringify(s2.journal.slice(0, 3))).toContain('Demandé au fournisseur par e-mail');
});

test('e-mail type en français, anglais et chinois', () => {
  const base: MailData = {
    kind: 'infos',
    supplierName: 'XIAMEN TEST',
    pfId: 'PF-T-9',
    items: [
      {
        ref: 'RX-1 · AMP009',
        name: 'Boxer',
        subs: {
          fr: askLine([{ kind: 'dieCut' }, { kind: 'photos' }], 'fr'),
          en: askLine([{ kind: 'dieCut' }, { kind: 'photos' }], 'en'),
          zh: askLine([{ kind: 'dieCut' }, { kind: 'photos' }], 'zh'),
        },
      },
    ],
    attached: [],
    onPlatform: [],
    link: 'https://jonas-buying.vercel.app/#/portail/produits?pf=PF-T-9',
    company: { name: 'JONAS' },
  };
  expect(mailSubject(base, 'fr')).toBe(
    'Commande PF-T-9 – die cut, photos HD et informations à mettre à jour (1 article(s)) / Order PF-T-9 – die cut, HD photos and information to update (1 item(s))',
  );
  expect(mailSubject(base, 'zh')).toBe('订单 PF-T-9 – 请更新刀模、高清图片和缺失资料（1 个产品） / Order PF-T-9 – die cut, HD photos and information to update (1 item(s))');
  const fr = mailHtml(base, 'fr');
  expect(fr).toContain('Die cut (gabarit de découpe) · Photos HD du produit');
  expect(fr).toContain('Die cut (cutting template) · HD product photos');
  expect(fr).toContain('Mettre à jour mes articles');
  expect(mailHtml(base, 'zh')).toContain('刀模（切割模板） · 高清产品图片');
  // Fiche technique : 4 informations citées, puis « … »
  const names = ['A', 'B', 'C', 'D', 'E'].map((x) => ({ fr: `Champ ${x}`, en: `Field ${x}` }));
  expect(askLine([{ kind: 'fields', n: 5, fields: names }], 'fr')).toBe('Fiche technique : 5 information(s) à compléter (Champ A, Champ B, Champ C, Champ D…)');
  expect(askLine([{ kind: 'compliance', n: 2 }], 'en')).toBe('Compliance: 2 item(s) to provide');
  // Hors commande : pas de n° de commande dans l'objet
  expect(mailSubject({ ...base, pfId: undefined }, 'en')).toBe('die cut, HD photos and information to update (1 item(s))');
});

test('écran : bouton sur la proforma, choix, aperçu de l’e-mail, demande enregistrée', async ({ page }) => {
  const pf = demoPf(load());
  await resetApp(page);
  await setUser(page, 'direction', `proformas/${pf.id}`);
  await go(page, `proformas/${pf.id}`);
  await page.getByRole('button', { name: /^Produits \(/ }).click();
  await page.getByRole('button', { name: 'Demander die cut + photos HD' }).click();
  const dlg = page.getByRole('dialog', { name: 'Demander au fournisseur : die cut, photos HD, informations' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole('checkbox', { name: /^Die cut/ })).toBeChecked();
  await expect(dlg.getByRole('checkbox', { name: /^Photos HD \(/ })).toBeChecked();
  await expect(dlg.getByRole('table', { name: 'Articles et informations demandées' })).toContainText('Die cut (gabarit de découpe)');
  await expect(dlg).toContainText('E-mail à ');
  // Aperçu : l'e-mail exact qui partira
  await expect(dlg.locator('.ska-preview summary')).toContainText(`${pf.id} – die cut, HD photos and information to update`);
  // Seulement les photos
  for (const k of [/^Die cut/, /^m³ et dimensions carton/, /^Fiche technique/, /^Conformité/]) {
    const box = dlg.getByRole('checkbox', { name: k });
    if (await box.isChecked()) await box.uncheck();
  }
  await expect(dlg.getByRole('table', { name: 'Articles et informations demandées' })).not.toContainText('Die cut');
  await dlg.getByRole('button', { name: /^Envoyer la demande/ }).click();
  await expect(toast(page)).toContainText('Demande au fournisseur enregistrée : 1 e-mail(s) préparé(s)');
  await expect(dlg).toHaveCount(0);
  const asked = await page.evaluate(
    ([key, id]) => (JSON.parse(localStorage.getItem(key)!).products as Product[]).filter((p) => p.infoAsked?.pfId === id).map((p) => p.infoAsked!.what),
    [STORAGE_KEY, pf.id] as const,
  );
  expect(asked.length).toBeGreaterThan(0);
  for (const w of asked) expect(w).toEqual(['photos']);
});
