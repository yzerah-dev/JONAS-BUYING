// Consignes (prompts) de la création d'images ChatGPT : rédigées à l'avance dans Paramètres, complétées par marque.
// Champs automatiques remplacés pour chaque produit : {produit} {marque} {rayon} {pack} {decor}
import type { Brand, Product, Settings } from '../data/types';

export type PromptKind = 'blanc' | 'ambiance' | 'mockup';

export const PROMPT_FIELDS: { field: string; label: string }[] = [
  { field: '{produit}', label: 'désignation du produit' },
  { field: '{marque}', label: 'nom de la marque' },
  { field: '{rayon}', label: 'rayon' },
  { field: '{pack}', label: 'type de pack' },
  { field: '{decor}', label: 'décor proposé selon le rayon' },
];

export const DEFAULT_PROMPTS: Record<PromptKind, string> = {
  blanc: 'Photo e-commerce du produit {produit} seul, centré sur un fond blanc pur (#FFFFFF), ombre douce sous le produit, éclairage studio, produit entier visible avec des marges.',
  ambiance: 'Photo lifestyle professionnelle du produit {produit} {decor}. Rendu réaliste, haute qualité, faible profondeur de champ, lumière naturelle.',
  mockup:
    'Mockup photoréaliste du produit {produit} avec son pack ({pack}), dans l’identité visuelle de la marque {marque} : applique fidèlement la charte fournie (logo exact, couleurs, typographies, éléments graphiques) pour que le pack ressemble à un produit officiel de la marque. Vue de trois-quarts, lumière studio, fond neutre clair, rendu e-commerce haut de gamme. N’invente ni autre marque, ni logo, ni slogan.',
};

export const PROMPT_LABEL: Record<PromptKind, string> = { blanc: 'Fond blanc', ambiance: 'Ambiance', mockup: 'Mockup marque' };

/** Décor proposé pour l'ambiance, selon le rayon */
export function decorFor(rayon: string) {
  const r = rayon.toLowerCase();
  if (/chaussure|sandale|tong/.test(r)) return 'posé sur un parquet en chêne clair près d’une fenêtre lumineuse, lumière du matin, ambiance été';
  if (/jardin|outdoor|plage/.test(r)) return 'sur une terrasse ensoleillée avec des plantes, lumière chaude, ambiance été';
  if (/beaut|parfum|cosm|hygi|bain/.test(r)) return 'sur une étagère de salle de bain en marbre blanc avec une serviette et une plante verte, lumière douce';
  if (/cuisine|vaisselle|table/.test(r)) return 'sur un plan de travail de cuisine moderne, ingrédients frais en arrière-plan, lumière chaude';
  if (/bagag|voyage|sac/.test(r)) return 'dans une chambre d’hôtel lumineuse près d’une fenêtre, ambiance voyage';
  if (/linge|textile|d[ée]co|maison/.test(r)) return 'dans un salon scandinave cosy, tons neutres, lumière naturelle';
  return 'sur une table en bois clair dans une pièce lumineuse et minimaliste';
}

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(produit|marque|rayon|pack|decor)\}/g, (_, k: string) => vars[k] ?? '');

/** Consignes prêtes à envoyer pour un produit (consigne de la marque ajoutée au mockup) */
export function promptsFor(p: Product, settings: Settings, brand?: Brand): Record<PromptKind, string> {
  const pack = p.pack.type && !/d[ée]finir/i.test(p.pack.type) ? p.pack.type : 'pack adapté au produit';
  const vars = { produit: p.name, marque: brand?.name ?? '', rayon: p.rayon, pack, decor: decorFor(p.rayon) };
  const tpl = (k: PromptKind) => settings.visualPrompts?.[k]?.trim() || DEFAULT_PROMPTS[k];
  const extra = brand?.mockupPrompt?.trim();
  return {
    blanc: fill(tpl('blanc'), vars),
    ambiance: fill(tpl('ambiance'), vars),
    mockup: fill(tpl('mockup'), vars) + (extra ? `\nConsignes de la marque ${brand!.name} : ${fill(extra, vars)}` : ''),
  };
}
