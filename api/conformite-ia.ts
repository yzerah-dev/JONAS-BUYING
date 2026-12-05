// Fonction serveur Vercel : « Remplir par IA » de l'onglet Conformité. Claude estime les composants d'emballage
// (matériaux, poids typiques, classe de recyclabilité) et propose les normes applicables d'après la fiche et la photo.
// Les valeurs estimées restent marquées « à confirmer par le fournisseur ». Clé : ANTHROPIC_API_KEY (projet Vercel).
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { membre } from './_membre.js';

const IMG = /^image\/(jpeg|png|webp|gif)$/;

const Estimate = z.object({
  components: z.array(
    z.object({ level: z.enum(['vente', 'groupe', 'transport', 'ecommerce']), name: z.string(), material: z.string(), weightG: z.number(), grade: z.enum(['A', 'B', 'C', 'D', 'E', '']) }),
  ),
  foodContact: z.boolean(),
  standards: z.array(z.object({ ref: z.string(), title: z.string() })),
  fdsUse: z.string(),
  notes: z.array(z.string()),
});

const SYSTEM = `Tu es expert en conformité des produits non alimentaires importés d'Asie par JONAS (Paris) : emballage (règlement UE 2025/40 PPWR), marquage CE, contact alimentaire, REACH/CLP.
À partir de la fiche (et de la photo si fournie), estime :
- "components" : les composants d'emballage probables pour UNE unité vendue (boîte, carte, film, sachet, calage…) avec un matériau choisi STRICTEMENT dans la liste fournie, un poids typique en grammes (estimation prudente, cohérente avec le poids d'emballage disponible quand il est donné) et la classe de recyclabilité probable (A à E, vide si inconnue). Le carton de transport est déjà connu : ne le répète pas.
- "foodContact" : le produit ou son emballage est-il au contact d'aliments ?
- "standards" : normes harmonisées EN / ISO / IEC réellement applicables à CE produit (vide s'il n'est soumis à aucune directive CE).
- "fdsUse" : usage identifié en une phrase (pour une fiche de données de sécurité).
- "notes" : 1 à 4 remarques utiles (incertitudes, points à faire confirmer).
N'invente pas de résultats d'essai ; ce sont des estimations à faire confirmer par le fournisseur. Réponds en français.`;

export async function POST(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'not_configured' }, { status: 503 });
  const who = await membre(request, 'equipe');
  if (who instanceof Response) return who;
  const body = (await request.json().catch(() => null)) as { product?: Record<string, unknown>; materials?: unknown; photo?: { data?: unknown; type?: unknown } } | null;
  const product = Object.fromEntries(Object.entries(body?.product ?? {}).map(([k, v]) => [k, String(v ?? '').slice(0, 3000)]));
  if (!product.name) return Response.json({ error: 'bad_request' }, { status: 400 });
  const materials = Array.isArray(body?.materials) ? body.materials.slice(0, 40).map((m) => String(m).slice(0, 60)) : [];
  const photo =
    body?.photo && typeof body.photo.data === 'string' && IMG.test(String(body.photo.type)) && body.photo.data.length < 2_000_000 ? { data: body.photo.data, type: String(body.photo.type) } : null;
  const client = new Anthropic();
  try {
    const response = await client.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 6000,
      output_config: { effort: 'medium', format: zodOutputFormat(Estimate) },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: `Matériaux possibles : ${materials.join(' | ')}\nFiche produit (JSON) :\n${JSON.stringify(product)}` },
            ...(photo ? [{ type: 'image' as const, source: { type: 'base64' as const, media_type: photo.type as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif', data: photo.data } }] : []),
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) return Response.json({ error: 'no_result' }, { status: 502 });
    return Response.json({ estimate: response.parsed_output });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return Response.json({ error: 'rate_limited' }, { status: 429 });
    if (e instanceof Anthropic.AuthenticationError) return Response.json({ error: 'bad_key' }, { status: 503 });
    if (e instanceof Anthropic.APIError) return Response.json({ error: 'api_error', status: e.status }, { status: 502 });
    return Response.json({ error: 'failed' }, { status: 500 });
  }
}
