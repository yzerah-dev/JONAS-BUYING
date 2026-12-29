// Fonction serveur Vercel : traduction des messages de la discussion produit (JONAS ↔ fournisseur) par Claude.
// Réservée aux utilisateurs connectés (jeton Supabase vérifié). Clé : ANTHROPIC_API_KEY (projet Vercel).
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { membre } from './_membre.js';

const LANGS: Record<string, string> = { fr: 'français', en: 'anglais', zh: 'chinois simplifié' };
const Out = z.object({ texts: z.array(z.string()) });

export async function POST(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'not_configured' }, { status: 503 });
  const who = await membre(request, 'equipe+fournisseur');
  if (who instanceof Response) return who;
  const body = (await request.json().catch(() => null)) as { texts?: unknown[]; to?: unknown; kind?: unknown; text?: unknown; en?: unknown } | null;
  if (body?.kind === 'designation') return designation(String(body.text ?? '').slice(0, 300), String(body.en ?? '').slice(0, 400));
  const to = String(body?.to ?? '');
  const texts = (Array.isArray(body?.texts) ? body.texts : []).map((t) => String(t ?? '').slice(0, 4000)).slice(0, 30);
  if (!LANGS[to] || !texts.length) return Response.json({ error: 'bad_request' }, { status: 400 });
  const client = new Anthropic();
  try {
    const r = await client.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      output_config: { effort: 'low', format: zodOutputFormat(Out) },
      system: `Tu traduis des messages professionnels entre JONAS INTERNATIONAL (importateur français : achats, packaging, qualité) et ses fournisseurs d'Asie, à propos d'un produit.
Traduis chaque message en ${LANGS[to]}, fidèlement, ton courtois et naturel, sans rien ajouter ni retirer. Garde tels quels les références, codes, chiffres, unités, noms propres et e-mails.
Si un message est déjà en ${LANGS[to]}, renvoie-le tel quel. Renvoie {"texts": [...]} dans le même ordre.`,
      messages: [{ role: 'user', content: JSON.stringify(texts) }],
    });
    const out = r.parsed_output?.texts;
    if (!out || out.length !== texts.length) return Response.json({ error: 'no_result' }, { status: 502 });
    return Response.json({ texts: out });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return Response.json({ error: 'bad_key' }, { status: 503 });
    return Response.json({ error: 'failed' }, { status: 502 });
  }
}

// Désignation d'un produit traduite pour ses packs : anglais, néerlandais, allemand, espagnol, italien, polonais, portugais, roumain, estonien, arabe ;
// complète et courte (étiquette, ticket de caisse : 30 caractères maximum), la courte aussi en français
const SHORT_MAX = 30;
const Langs = { en: z.string(), nl: z.string(), de: z.string(), es: z.string(), it: z.string(), pl: z.string(), pt: z.string(), ro: z.string(), et: z.string(), ar: z.string() };
const PackOut = z.object({ full: z.object(Langs), short: z.object({ fr: z.string(), ...Langs }) });

async function designation(name: string, en: string): Promise<Response> {
  if (!name.trim()) return Response.json({ error: 'bad_request' }, { status: 400 });
  const client = new Anthropic();
  try {
    const r = await client.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      output_config: { effort: 'low', format: zodOutputFormat(PackOut) },
      system: `Tu traduis la désignation d'un produit de grande distribution (bazar, cuisine, maison, beauté, textile…) importé par JONAS INTERNATIONAL, pour l'imprimer sur son pack.
Traduis la désignation française en anglais (en), néerlandais (nl), allemand (de), espagnol (es), italien (it), polonais (pl), portugais (pt), roumain (ro), estonien (et) et arabe (ar).
Pour chaque langue, deux désignations, naturelles, comme sur un emballage vendu dans ce pays (pas de mot à mot) :
- full : la désignation complète (produit, matière, dimensions, quantité, coloris…) ;
- short : ${SHORT_MAX} caractères maximum, espaces compris, pour l'étiquette et le ticket de caisse (l'essentiel, abréviations courantes du pays permises) ; donne aussi la courte en français (fr).
Garde tels quels chiffres, dimensions, unités (cm, ml, pcs…), marques et références. L'arabe en écriture arabe.
Le texte anglais du fournisseur, s'il est donné, sert seulement à comprendre le produit.`,
      messages: [{ role: 'user', content: `Désignation française : ${name}${en ? `\nTexte anglais du fournisseur : ${en}` : ''}` }],
    });
    if (r.stop_reason === 'refusal' || !r.parsed_output) return Response.json({ error: 'no_result' }, { status: 502 });
    return Response.json({ texts: r.parsed_output.full, short: r.parsed_output.short });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return Response.json({ error: 'bad_key' }, { status: 503 });
    return Response.json({ error: 'failed' }, { status: 502 });
  }
}
