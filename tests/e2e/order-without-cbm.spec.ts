// Commande sans m³/carton (CBM inconnu du fournisseur au départ) : création possible, alerte « CBM manquant »,
// demande au fournisseur (e-mail FR/EN/ZH), saisie des dimensions carton par le fournisseur dans son espace.
import { expect, go, loginAs, resetApp, setUser, test, toast } from './fixtures';
import type { Page } from '@playwright/test';
import { cartonAlertOn, isAllowed, load, missingCarton, reducer, signChecks, type State } from '../../src/data/store';
import { toImport } from '../../src/lib/editLines';
import { detectMailEvents } from '../../src/lib/mail/outbox';
import { mailHtml, mailSubject, type MailData } from '../../src/lib/mail/templates';

const asUser = (s: State, role: string) => ({ ...s, currentUserId: s.users.find((u) => u.role === role && u.active)!.id });
const newLine = { newProduct: { name: 'Coussin CRAVATE test', pcb: 12, cbmCarton: 0 }, qty: 120, price: 2 };

test('règle : un nouveau produit sans m³/carton est accepté (vide = 0), jamais un m³ négatif ; pcs/carton reste obligatoire', () => {
  const base = { productId: 'new', qty: '120', price: '2', name: 'Coussin', pcb: '12' };
  expect(toImport([{ ...base, cbm: '' }])?.[0].newProduct?.cbmCarton).toBe(0);
  expect(toImport([{ ...base }])?.[0].newProduct?.cbmCarton).toBe(0);
  expect(toImport([{ ...base, cbm: '0,045' }])?.[0].newProduct?.cbmCarton).toBe(0.045);
  expect(toImport([{ ...base, cbm: '-1' }])).toBeNull();
  expect(toImport([{ ...base, pcb: '' }])).toBeNull();
  // Même règle dans le magasin (création refusée sinon)
  const s = asUser(load(), 'acheteur');
  const sup = s.suppliers[0].id;
  const act = (cbmCarton: number) => ({
    type: 'createProforma' as const,
    id: 'PF-T-1',
    supplierId: sup,
    title: 'Test',
    etd: '2027-03-02',
    eta: '2027-04-06',
    lines: [{ ...newLine, newProduct: { ...newLine.newProduct, cbmCarton } }],
    order: { source: 'excel' as const },
  });
  expect(isAllowed(s, act(0))).toBe(true);
  expect(isAllowed(s, act(-0.1))).toBe(false);
});

test('commande envoyée sans CBM : alerte, demande dans l’e-mail de commande, relance par e-mail dédié, contrôle non bloquant', () => {
  let s = asUser(load(), 'acheteur');
  const sup = s.suppliers.find((x) => x.active)!;
  s = reducer(s, {
    type: 'createProforma',
    id: 'PF-T-2',
    supplierId: sup.id,
    title: 'CRAVATE',
    etd: '2027-03-02',
    eta: '2027-04-06',
    lines: [newLine],
    order: { source: 'excel' },
  });
  const pf = s.proformas.find((p) => p.id === 'PF-T-2')!;
  const miss = missingCarton(s, pf);
  expect(miss.map((p) => p.name)).toEqual(['Coussin CRAVATE test']);
  expect(miss[0].cbmCarton).toBe(0);
  expect(cartonAlertOn(pf)).toBe(true);
  // Demande partie avec la commande : notée, pas d'e-mail en double
  expect(pf.cartonAsked).toMatchObject({ n: 1, withOrder: true });
  const before = load();
  const evs = detectMailEvents({ ...before, currentUserId: s.currentUserId }, s);
  expect(evs.filter((e) => e.proformaId === 'PF-T-2').map((e) => e.kind)).toEqual(['order']);
  // Contrôle avant signature : signalé, non bloquant
  const chk = signChecks(s, pf).find((c) => c.code === 'cbm');
  expect(chk).toMatchObject({ block: false });
  expect(chk?.text).toContain('1 produit(s) sans m³/carton');
  // Relance : e-mail « carton » avec les articles concernés ; journal
  expect(isAllowed(s, { type: 'askCarton', id: 'PF-T-2' })).toBe(true);
  const s2 = reducer(s, { type: 'askCarton', id: 'PF-T-2' });
  const ev = detectMailEvents(s, s2).find((e) => e.kind === 'carton');
  expect(ev).toMatchObject({ proformaId: 'PF-T-2', productIds: [miss[0].id] });
  expect(s2.proformas.find((p) => p.id === 'PF-T-2')!.history.at(-1)?.text).toContain('m³/carton et dimensions carton demandés au fournisseur (1 article(s))');
  // Ni le fournisseur, ni un designer ne relancent ; un brouillon non plus (la demande partira avec la commande)
  expect(isAllowed(asUser(s, 'designer'), { type: 'askCarton', id: 'PF-T-2' })).toBe(false);
  const draft = reducer(s, {
    type: 'createProforma',
    id: 'PF-T-3',
    supplierId: sup.id,
    title: 'Brouillon',
    etd: '2027-03-02',
    eta: '2027-04-06',
    lines: [{ ...newLine, newProduct: { ...newLine.newProduct, name: 'Plaid test' } }],
    order: { source: 'excel', draft: true },
  });
  expect(draft.proformas.find((p) => p.id === 'PF-T-3')!.cartonAsked).toBeUndefined();
  expect(isAllowed(draft, { type: 'askCarton', id: 'PF-T-3' })).toBe(false);
  // Dimensions saisies (fiche technique) : m³ calculé, plus d'alerte
  const s3 = reducer(s2, { type: 'setMatrix', productId: miss[0].id, values: { CT03: '40', CT04: '30', CT05: '25' } });
  expect(s3.products.find((p) => p.id === miss[0].id)!.cbmCarton).toBe(0.03);
  expect(missingCarton(s3, s3.proformas.find((p) => p.id === 'PF-T-2')!)).toEqual([]);
});

test('e-mails fournisseur : demande du m³ et des dimensions carton en français, anglais et chinois', () => {
  const base: MailData = {
    kind: 'order',
    supplierName: 'Ningbo',
    pfId: 'PF-T-2',
    items: [{ ref: 'CRAV001', name: 'Glue' }],
    cartonItems: [{ ref: 'CRAV001', name: 'Glue' }],
    attached: [],
    onPlatform: [],
    link: 'https://example.test',
    company: { name: 'JONAS INTERNATIONAL' },
  };
  const fr = mailHtml(base, 'fr');
  expect(fr).toContain('le volume d’un carton (m³) et les dimensions du carton (L × l × H en cm)');
  expect(fr).toContain('the volume of one carton (m³) and the carton dimensions (L × W × H in cm)');
  expect(mailHtml(base, 'zh')).toContain('单箱体积（立方米）和外箱尺寸');
  // Sans article manquant : pas de bloc
  expect(mailHtml({ ...base, cartonItems: undefined }, 'fr')).not.toContain('dimensions du carton');
  const relance = { ...base, kind: 'carton' as const, cartonItems: undefined };
  expect(mailSubject(relance, 'zh')).toBe('订单 PF-T-2 – 请提供外箱体积和尺寸（1 个产品） / Order PF-T-2 – carton volume and dimensions needed (1 item(s))');
  expect(mailSubject(relance, 'fr')).toContain('m³ et dimensions carton à nous communiquer');
});

/** Dernier produit d'une commande du fournisseur Tide passé sans m³/carton (données de démo modifiées dans le navigateur) */
async function dropCbm(page: Page) {
  return page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const st = JSON.parse(localStorage.getItem(k)!);
    const pf = st.proformas.find(
      (p: { supplierId: string; status: string; cancelled?: unknown; order?: { draft?: boolean } }) =>
        p.supplierId === 'tide' && !['arrive'].includes(p.status) && !p.cancelled && !p.order?.draft,
    );
    const id = pf.lines[0].productId;
    const p = st.products.find((x: { id: string }) => x.id === id);
    p.cbmCarton = 0;
    delete p.cartonL;
    delete p.cartonW;
    delete p.cartonH;
    localStorage.setItem(k, JSON.stringify(st));
    return { pf: pf.id as string, ref: p.ref as string, id: id as string };
  });
}

test('écran : nouvelle commande sans m³/carton enregistrée, alerte sur la commande et dans la liste', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'proformas');
  await page.getByRole('button', { name: 'Nouvelle commande' }).click();
  const dlg = page.getByRole('dialog');
  await page.locator('#np-sup').fill('tide');
  await page.getByRole('option', { name: /Xiamen Tide Living/ }).click();
  await page.locator('#np-title').fill('Commande produits sur CRAVATE');
  await page.locator('#ln-prod-0').click();
  await page.getByRole('option', { name: /Nouveau produit/ }).click();
  await dlg.getByLabel('Désignation 1').fill('Colle cyanoacrylate 2x3 g');
  await dlg.getByLabel('Pcs/carton 1').fill('48');
  await expect(dlg.getByLabel('m³/carton 1')).toHaveAttribute('placeholder', 'Facultatif : vide = à demander au fournisseur');
  await dlg.getByLabel('Quantité 1').fill('7200');
  await dlg.getByLabel('Prix unitaire 1').fill('0.14');
  await dlg.getByRole('button', { name: 'Enregistrer en brouillon' }).click();
  await expect(toast(page).last()).toContainText('brouillon');
  await expect(page).toHaveURL(/proformas\/PF-2026-\d+$/);
  const banner = page.getByRole('region', { name: 'CBM manquant' });
  await expect(banner).toContainText('CBM manquant : 1 article(s) sans m³/carton');
  await expect(banner).toContainText('Colle cyanoacrylate 2x3 g');
  await expect(banner).toContainText('Sera demandé au fournisseur dans l’e-mail de commande');
  await expect(banner.getByRole('button', { name: /Demander au fournisseur/ })).toHaveCount(0);
  const id = page.url().split('/').pop()!;
  await go(page, 'proformas');
  await page.getByPlaceholder(/Rechercher une commande/).fill(id);
  await page
    .getByRole('button', { name: /: déplier$/ })
    .first()
    .click();
  await expect(page.locator('tr, .pfg-card', { hasText: id }).locator('.cbm-tag').first()).toContainText('CBM manquant · 1');
});

test('écran : relance du fournisseur depuis la commande, puis saisie des dimensions dans l’espace fournisseur', async ({ page }) => {
  await resetApp(page);
  const t = await dropCbm(page);
  await setUser(page, 'david', `proformas/${t.pf}`);
  const banner = page.getByRole('region', { name: 'CBM manquant' });
  await expect(banner).toContainText(t.ref);
  await expect(banner).toContainText('Pas encore demandé au fournisseur.');
  await banner.getByRole('button', { name: 'Demander au fournisseur' }).click();
  await expect(toast(page).last()).toContainText('CBM et dimensions carton demandés au fournisseur (1 article(s))');
  await expect(banner).toContainText('Demandé au fournisseur le');
  await expect(banner.getByRole('button', { name: 'Relancer le fournisseur' })).toBeVisible();

  // Le fournisseur renseigne les dimensions d'un carton : le m³ est calculé, la demande disparaît
  await setUser(page, 'sup-tide', `portail/proformas?pf=${t.pf}`);
  const form = page.getByRole('region', { name: 'JONAS a besoin du volume et des dimensions carton' });
  await form.getByLabel(`L (cm) ${t.ref}`, { exact: true }).fill('40');
  await form.getByLabel(`l (cm) ${t.ref}`, { exact: true }).fill('30');
  await form.getByLabel(`H (cm) ${t.ref}`, { exact: true }).fill('25');
  await form.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page).last()).toContainText(`${t.ref} : carton enregistré (0.03 m³)`);
  await expect(form).toHaveCount(0);
  const cbm = await page.evaluate((id) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    return JSON.parse(localStorage.getItem(k)!).products.find((p: { id: string }) => p.id === id).cbmCarton;
  }, t.id);
  expect(cbm).toBe(0.03);
});
