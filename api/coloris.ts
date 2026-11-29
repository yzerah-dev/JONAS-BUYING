// Fonction serveur Vercel : image du produit dans chaque coloris conseillé par le directeur marketing de la marque.
// Création d'images OpenAI (ChatGPT, modifications d'image) à partir de la photo du produit : seule la couleur change.
// Clé : OPENAI_API_KEY (projet Vercel, jamais dans le navigateur) ; modèle OPENAI_IMAGE_MODEL (défaut gpt-image-1),
// qualité OPENAI_IMAGE_QUALITY (défaut medium). Réservée aux utilisateurs connectés (jeton Supabase vérifié).
import { membre } from './_membre.js';

const OPENAI_URL = 'https://api.openai.com/v1/images/edits';

async function recolor(key: string, image: Blob, product: string, color: { name: string; hex: string }) {
  const form = new FormData();
  form.append('model', process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1');
  form.append('image', image, 'photo.jpg');
  form.append(
    'prompt',
    `E-commerce packshot of the same product (${product}) in the colourway "${color.name}" (${color.hex}). Change only the main colour of the product to ${color.name} ${color.hex}. Keep exactly the same product: shape, proportions, materials, texture, details, pattern layout, logo and printed text. Product alone, centred on a pure white (#FFFFFF) background, soft shadow, studio lighting. No added text, no watermark.`,
  );
  form.append('size', '1024x1024');
  form.append('quality', process.env.OPENAI_IMAGE_QUALITY || 'medium');
  form.append('input_fidelity', 'high');
  form.append('output_format', 'jpeg');
  // JPEG compressé : 6 coloris restent sous la limite Vercel de 4,5 Mo par réponse
  form.append('output_compression', '75');
  const r = await fetch(OPENAI_URL, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  if (!r.ok) throw new Error(`openai ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { data?: { b64_json?: string }[] };
  const data = j.data?.[0]?.b64_json;
  if (!data) throw new Error('openai : pas d’image');
  return { data, type: 'image/jpeg' };
}

export async function POST(request: Request): Promise<Response> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return Response.json({ error: 'not_configured' }, { status: 503 });
  const who = await membre(request, 'equipe');
  if (who instanceof Response) return who;

  const body = (await request.json().catch(() => null)) as { photo?: { data?: unknown; type?: unknown }; name?: unknown; colors?: { name?: unknown; hex?: unknown }[] } | null;
  const data = typeof body?.photo?.data === 'string' ? body.photo.data : '';
  const type = String(body?.photo?.type ?? '');
  if (!data || data.length > 3_000_000 || !/^image\/(jpeg|png|webp)$/.test(type)) return Response.json({ error: 'bad_photo' }, { status: 400 });
  const colors = (Array.isArray(body?.colors) ? body.colors : [])
    .map((c) => ({ name: String(c?.name ?? '').slice(0, 60), hex: String(c?.hex ?? '').slice(0, 9) }))
    .filter((c) => c.name)
    .slice(0, 6);
  if (!colors.length) return Response.json({ images: [] });
  const image = new Blob([Buffer.from(data, 'base64')], { type });
  const name = String(body?.name ?? 'product').slice(0, 80);
  // Un coloris en échec n'empêche pas les autres
  const images = await Promise.all(
    colors.map((c) =>
      recolor(key, image, name, c).catch((e) => {
        console.error('coloris', (e as Error).message);
        return null;
      }),
    ),
  );
  if (images.every((x) => !x)) return Response.json({ error: 'failed' }, { status: 502 });
  return Response.json({ images });
}
