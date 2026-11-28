// Fonction serveur Vercel : conseil du « directeur marketing » de la marque (Claude) sur un produit —
// coloris à commander, répartition, assortiment par carton, cible, tendances, à éviter.
// D'après la photo du produit, sa fiche, et la charte graphique de la marque (images jointes, consigne de la marque).
// Réservée aux utilisateurs connectés à JONAS BUYING (jeton Supabase vérifié). Clé : ANTHROPIC_API_KEY (projet Vercel).
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'https://ulwsixiywyikyjanbidk.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? 'sb_publishable_b0v4s7AH4nQ31AmeigQ6hA_NaHA3ZHC';
const IMG = /^image\/(jpeg|png|webp|gif)$/;

const Advice = z.object({
  summary: z.string(),
  target: z.string(),
  colorways: z.array(z.object({ name: z.string(), hex: z.string(), share: z.number(), perCarton: z.number(), why: z.string() })),
  assortment: z.string(),
  trends: z.array(z.string()),
  avoid: z.array(z.string()),
});

const system = (
  brand: string,
) => `Tu es le directeur marketing de la marque ${brand || 'du produit'} chez JONAS, importateur français (bazar, maison, accessoires, beauté) qui vend à la grande distribution et aux enseignes en France.
Ton rôle : conseiller l'acheteur sur les coloris et l'assortiment à commander pour ce produit.
- Appuie-toi sur la photo du produit (coloris existants, matière, style), sa fiche (rayon, collection, cible, conditionnement) et la charte graphique de la marque (images jointes) : les coloris doivent être cohérents avec l'univers de la marque.
- Propose 3 à 6 coloris : nom commercial français court, code couleur hexadécimal, part de la commande en % (total 100), nombre de pièces par carton (total exactement égal au colisage indiqué), et pourquoi (tendance, best-seller, complément de gamme…).
- "assortment" : comment composer la commande (carton mixte ou par coloris, nombre de modèles, coloris à tester en petite quantité…).
- "target" : client cible et positionnement prix / enseigne, en une ou deux phrases.
- "trends" : 2 à 4 tendances couleur ou marché utiles pour ce produit et cette saison.
- "avoid" : 1 à 3 erreurs à éviter (coloris qui se vendent mal dans ce rayon, trop de références…).
- "summary" : ton avis en 2 ou 3 phrases, concret, comme à un acheteur.
Écris en français, de façon directe et professionnelle. N'invente pas de chiffres de ventes.`;

async function userOf(token: string) {
  if (!token || !SUPABASE_ANON_KEY) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
  return r.ok ? ((await r.json()) as { id?: string }) : null;
}

type Img = { data: string; type: string };
const image = (v: unknown): Img | null => {
  const o = v as { data?: unknown; type?: unknown } | null;
  return o && typeof o.data === 'string' && IMG.test(String(o.type)) && o.data.length < 2_000_000 ? { data: o.data, type: String(o.type) } : null;
};

export async function POST(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'not_configured' }, { status: 503 });
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const user = await userOf(token);
  if (!user?.id) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { product?: Record<string, unknown>; photo?: unknown; charte?: unknown[] } | null;
  const product = Object.fromEntries(Object.entries(body?.product ?? {}).map(([k, v]) => [k, String(v ?? '').slice(0, 3000)]));
  if (!product.name) return Response.json({ error: 'bad_request' }, { status: 400 });
  const photo = image(body?.photo);
  const charte = (Array.isArray(body?.charte) ? body.charte : [])
    .map(image)
    .filter((x): x is Img => !!x)
    .slice(0, 3);
  const pic = (i: Img) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.type as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif', data: i.data } });

  const client = new Anthropic();
  try {
    const response = await client.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 6000,
      output_config: { effort: 'medium', format: zodOutputFormat(Advice) },
      system: system(product.brand ?? ''),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: `Fiche produit (JSON) :\n${JSON.stringify(product)}\n${photo ? 'Photo du produit :' : 'Pas de photo : conseil d’après la fiche seule.'}` },
            ...(photo ? [pic(photo)] : []),
            ...(charte.length ? [{ type: 'text' as const, text: `Charte graphique de la marque ${product.brand ?? ''} :` }, ...charte.map(pic)] : []),
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) return Response.json({ error: 'no_result' }, { status: 502 });
    return Response.json({ advice: response.parsed_output, withPhoto: !!photo });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return Response.json({ error: 'rate_limited' }, { status: 429 });
    if (e instanceof Anthropic.AuthenticationError) return Response.json({ error: 'bad_key' }, { status: 503 });
    if (e instanceof Anthropic.APIError) return Response.json({ error: 'api_error', status: e.status }, { status: 502 });
    return Response.json({ error: 'failed' }, { status: 500 });
  }
}
