import type { Page } from '@playwright/test';
import { containerCarrier, containerTracking, isValidContainerNumber, normalizeContainerNumber } from '../../src/lib/containerTracking';
import { expect, go, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

type Ctn = { id: string; number?: string; carrier?: string };

/** Modifie un conteneur dans les données locales (démo) puis recharge la page */
async function patchContainer(page: Page, id: string, patch: Partial<Ctn>) {
  await page.evaluate(
    ([key, cid, p]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      s.containers = s.containers.map((c: Ctn) => (c.id === cid ? { ...c, ...p } : c));
      localStorage.setItem(key, JSON.stringify(s));
    },
    [STORAGE_KEY, id, patch] as const,
  );
  await page.reload();
}

test('n° de conteneur : chiffre de contrôle ISO 6346 (détecte les fautes de frappe)', () => {
  // Numéros réels relevés sur des BL
  for (const n of ['EMCU0178941', 'SEGU5732169', 'CMAU6407981', 'MSDU7415035', 'TGBU4371936', 'MRKU5051961']) expect(isValidContainerNumber(n), n).toBe(true);
  // Une lettre ou un chiffre changé : refusé
  expect(isValidContainerNumber('RMCU0178941')).toBe(false);
  expect(isValidContainerNumber('EMCU0178942')).toBe(false);
  // Pas un n° de conteneur (camion, n° à venir)
  expect(isValidContainerNumber('CAMI0000001')).toBe(false);
  expect(containerTracking('CAMI000001', 'Camion')).toBeNull();
  expect(containerTracking(undefined)).toBeNull();
  // Saisie avec espaces et tiret
  expect(normalizeContainerNumber(' msdu 741503-5 ')).toBe('MSDU7415035');
});

test('compagnie : préfixe du propriétaire d’abord, sinon la compagnie saisie, sinon page générique', () => {
  // Conteneur Evergreen même si la fiche indique CMA CGM (navire partagé de l'alliance)
  expect(containerCarrier('EGSU9275936', 'CMA CGM')).toBe('Evergreen');
  expect(containerCarrier('CMAU6407981')).toBe('CMA CGM');
  expect(containerCarrier('MSBU7331153')).toBe('MSC');
  // Conteneur de loueur : la compagnie saisie
  expect(containerCarrier('SEGU5732169', 'CMA CGM')).toBe('CMA CGM');
  expect(containerCarrier('TGBU4371936', 'Hapag Lloyd')).toBe('Hapag-Lloyd');
  expect(containerCarrier('TGBU4371936', 'GSL')).toBeNull();

  const cma = containerTracking('SEGU5732169', 'CMA CGM')!;
  expect(cma.url).toBe('https://www.cma-cgm.com/ebusiness/tracking/search?SearchBy=Container&Reference=SEGU5732169');
  expect(cma.needsPaste).toBe(false);
  // Evergreen : page à formulaire (numéro à coller)
  const egl = containerTracking('EMCU0178941')!;
  expect(egl.carrier).toBe('Evergreen');
  expect(egl.needsPaste).toBe(true);
  expect(egl.url).not.toContain('EMCU0178941');
  // Compagnie inconnue : page de suivi toutes compagnies
  const any = containerTracking('TGBU4371936', '')!;
  expect(any.carrier).toBeNull();
  expect(any.url).toBe('https://www.track-trace.com/container');
  expect(any.label).toBe('Suivre (toutes compagnies)');
});

test('bouton « Suivre » sur la carte et la fiche du conteneur, numéro copié, alerte si n° douteux', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await resetApp(page);
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await patchContainer(page, 'PLAN-031', { number: 'SEGU5732169', carrier: 'CMA CGM' });
  await go(page, 'conteneurs?c=PLAN-031');

  // Fiche ouverte : lien vers la page CMA CGM du conteneur, dans un nouvel onglet
  const detail = page.locator('.card.pad', { has: page.locator('.ctp') }).last();
  const link = detail.getByRole('link', { name: 'Suivre sur CMA CGM : SEGU5732169' });
  await expect(link).toHaveAttribute('href', 'https://www.cma-cgm.com/ebusiness/tracking/search?SearchBy=Container&Reference=SEGU5732169');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener/);
  await expect(detail.getByText('N° à vérifier')).toHaveCount(0);

  // Clic : la page de la compagnie s'ouvre dans un onglet (non chargée en test) et le numéro est copié
  await context.route('https://www.cma-cgm.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>suivi</p>' }));
  const [tab] = await Promise.all([context.waitForEvent('page'), link.click()]);
  await tab.close();
  await expect(toast(page)).toContainText('Suivi de SEGU5732169 ouvert sur CMA CGM');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('SEGU5732169');

  // Carte de la liste : lien court « Suivre », sans ouvrir la fiche d'un autre conteneur
  const card = page.locator('.ct-card', { hasText: 'SEGU5732169' });
  await expect(card.getByRole('link', { name: 'Suivre sur CMA CGM : SEGU5732169' })).toHaveText('Suivre');

  // N° avec une faute de frappe : alerte sur la fiche, lien vers Evergreen (numéro à coller)
  await patchContainer(page, 'PLAN-031', { number: 'EMCU0178942', carrier: 'CMA CGM' });
  await go(page, 'conteneurs?c=PLAN-031');
  const detail2 = page.locator('.card.pad', { has: page.locator('.ctp') }).last();
  await expect(detail2.getByText('N° à vérifier')).toBeVisible();
  await expect(detail2.getByRole('link', { name: 'Suivre sur Evergreen : EMCU0178942' })).toHaveAttribute('href', 'https://ct.shipmentlink.com/servlet/TDB1_CargoTracking.do');
});

test('pas de bouton « Suivre » sans numéro de conteneur', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await patchContainer(page, 'PLAN-031', { number: undefined });
  await go(page, 'conteneurs?c=PLAN-031');
  const detail = page.locator('.card.pad', { has: page.locator('.ctp') }).last();
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('link', { name: /^Suivre/ })).toHaveCount(0);
});
