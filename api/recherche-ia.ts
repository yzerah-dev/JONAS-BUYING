// Fonction serveur Vercel : « Recherche IA » d'un produit d'après sa photo (et sa fiche) : désignation, code douanier NC,
// droits à l'import en France, antidumping, normes, marquages, documents à demander, points d'attention.
// Réservée aux utilisateurs connectés à JONAS BUYING (jeton Supabase vérifié). Clé : ANTHROPIC_API_KEY (projet Vercel).
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { membre } from './_membre.js';

const IMG = /^image\/(jpeg|png|webp|gif)$/;

const Research = z.object({
  designationFr: z.string(),
  designationEn: z.string(),
  material: z.string(),
  hs: z.string(),
  hsLabel: z.string(),
  dutyFr: z.number(),
  antidumping: z.number(),
  dutyNote: z.string(),
  norms: z.array(z.object({ name: z.string(), why: z.string() })),
  markings: z.array(z.string()),
  documents: z.array(z.string()),
  warnings: z.array(z.string()),
  classification: z.object({ rayon: z.string(), famille: z.string(), sousFamille: z.string(), sousSousFamille: z.string() }),
});

const SYSTEM = `Tu es expert en douane (nomenclature combinée UE, TARIC) et en conformité des produits non alimentaires importés d'Asie et vendus en France.
JONAS INTERNATIONAL (Paris) est l'importateur. À partir de la photo du produit (elle fait foi) et de sa fiche, fais la recherche :
- "designationFr" / "designationEn" : désignation commerciale courte du produit ; "material" : matières visibles ou probables (le dire si incertain).
- "hs" : code NC à 8 chiffres le plus probable (sans espaces) ; "hsLabel" : libellé de la position.
- "dutyFr" : droit de douane erga omnes en % (tarif UE applicable en France, origine Chine par défaut) ; "antidumping" : droit antidumping en % s'il existe une mesure UE connue pour ce produit et cette origine, sinon 0.
- "dutyNote" : 1 à 2 phrases : justification du classement, mesures ou incertitudes (ex. TVA 20 % récupérable, autre position possible).
- "norms" : normes et réglementations applicables (nom + pourquoi), seulement celles qui concernent ce produit (GPSR 2023/988, REACH, EN 71, EN 581 mobilier extérieur, EN 12520, contact alimentaire 1935/2004, DEEE, textile 1007/2011…).
- "markings" : marquages et mentions d'étiquette obligatoires ou recommandés (importateur, origine, CE, Triman, âge, composition…).
- "documents" : documents et tests à demander au fournisseur (rapports de test, déclaration de conformité, certificat d'origine…).
- "warnings" : points d'attention (risque de reclassement, jouet, contrefaçon, antidumping, charge maximale…).
- "classification" : le classement JONAS du produit, choisi UNIQUEMENT dans la liste « Rayon > Famille > Sous-famille > Sous-sous-famille » fournie (copie exacte des libellés, niveau le plus fin possible) ; niveaux vides quand la liste n'en a pas ; tout vide si rien ne convient.
Sois concret et prudent : n'invente pas ce qui n'est pas visible ; signale les incertitudes. Réponds en français.`;

export async function POST(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'not_configured' }, { status: 503 });
  const who = await membre(request, 'equipe');
  if (who instanceof Response) return who;

  const body = (await request.json().catch(() => null)) as { product?: Record<string, unknown>; photo?: { data?: unknown; type?: unknown }; classes?: unknown } | null;
  const classes = Array.isArray(body?.classes) ? body.classes.slice(0, 1500).map((c) => String(c).slice(0, 200)) : [];
  const product = Object.fromEntries(Object.entries(body?.product ?? {}).map(([k, v]) => [k, String(v ?? '').slice(0, 3000)]));
  if (!product.name) return Response.json({ error: 'bad_request' }, { status: 400 });
  const photo =
    body?.photo && typeof body.photo.data === 'string' && IMG.test(String(body.photo.type)) && body.photo.data.length < 2_000_000 ? { data: body.photo.data, type: String(body.photo.type) } : null;

  const client = new Anthropic();
  try {
    const response = await client.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      output_config: { effort: 'medium', format: zodOutputFormat(Research) },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Fiche produit (JSON) :\n${JSON.stringify(product)}\nClassement JONAS (Rayon > Famille > Sous-famille > Sous-sous-famille) :\n${classes.join('\n') || '(aucun)'}\n${photo ? 'Photo du produit ci-dessous.' : 'Pas de photo : recherche d’après la fiche seule (le signaler dans dutyNote).'}`,
            },
            ...(photo ? [{ type: 'image' as const, source: { type: 'base64' as const, media_type: photo.type as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif', data: photo.data } }] : []),
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) return Response.json({ error: 'no_result' }, { status: 502 });
    return Response.json({ research: response.parsed_output, withPhoto: !!photo });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return Response.json({ error: 'rate_limited' }, { status: 429 });
    if (e instanceof Anthropic.AuthenticationError) return Response.json({ error: 'bad_key' }, { status: 503 });
    if (e instanceof Anthropic.APIError) return Response.json({ error: 'api_error', status: e.status }, { status: 502 });
    return Response.json({ error: 'failed' }, { status: 500 });
  }
}
