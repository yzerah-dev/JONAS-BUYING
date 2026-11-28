// Fonction serveur Vercel : visuels produit créés automatiquement à partir de la photo principale.
//  - « fond blanc » : produit détouré, centré sur fond blanc, ombre douce ;
//  - « ambiance » : le même produit (inchangé) placé dans une scène générée selon son rayon.
// Services (le premier dont la clé est présente dans les variables d'environnement Vercel, jamais dans le navigateur) :
//  Consignes (prompts) : rédigées à l'avance par l'équipe dans JONAS BUYING (Paramètres → Visuels automatiques, et par
//  marque), envoyées avec la demande ; à défaut, textes par défaut ci-dessous. La consigne « ne pas modifier le produit »
//  est toujours ajoutée.
//  1. OpenAI (création d'images de ChatGPT, modifications d'image) : OPENAI_API_KEY — fond blanc, ambiance,
//     et mockup du produit habillé dans la charte graphique de sa marque (références : charte et packs de l'espace marque)
//     — modèle OPENAI_IMAGE_MODEL (défaut gpt-image-1), qualité OPENAI_IMAGE_QUALITY (low | medium | high, défaut medium) ;
//     fidélité à la photo d'origine au maximum, consigne de ne rien changer au produit (forme, couleurs, logo, texte).
//  2. Photoroom (API Image Editing v2) : PHOTOROOM_API_KEY — garde le produit tel quel, ne génère que le décor
//     (fond blanc et ambiance seulement : pas de mockup de marque).
// Réservée aux utilisateurs connectés à JONAS BUYING (jeton Supabase vérifié).

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'https://ulwsixiywyikyjanbidk.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? 'sb_publishable_b0v4s7AH4nQ31AmeigQ6hA_NaHA3ZHC';
const PHOTOROOM_URL = 'https://image-api.photoroom.com/v2/edit';
const OPENAI_URL = 'https://api.openai.com/v1/images/edits';

/** Consigne commune : le produit de la photo ne doit pas être modifié */
const KEEP =
  'Keep the product from the input photo exactly identical: same shape, proportions, colours, pattern, materials, logo, printed text and packaging. Do not redraw, restyle, add or remove anything on the product itself. No added text, no watermark.';

async function openaiEdit(key: string, images: Blob[], prompt: string) {
  const form = new FormData();
  form.append('model', process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1');
  // Plusieurs images : la photo du produit d'abord, puis les références (pack, charte de la marque)
  if (images.length === 1) form.append('image', images[0], 'photo.jpg');
  else images.forEach((im, i) => form.append('image[]', im, i ? `reference-${i}.jpg` : 'photo.jpg'));
  form.append('prompt', `${prompt}\n${KEEP}`);
  form.append('size', '1024x1024');
  form.append('quality', process.env.OPENAI_IMAGE_QUALITY || 'medium');
  form.append('input_fidelity', 'high');
  form.append('output_format', 'jpeg');
  form.append('n', '1');
  const r = await fetch(OPENAI_URL, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  if (!r.ok) throw new Error(`openai ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { data?: { b64_json?: string }[] };
  const data = j.data?.[0]?.b64_json;
  if (!data) throw new Error('openai : pas d’image');
  return { data, type: 'image/jpeg' };
}

async function userOf(token: string) {
  if (!token || !SUPABASE_ANON_KEY) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
  return r.ok ? ((await r.json()) as { id?: string }) : null;
}

/** Scène d'ambiance selon le rayon du produit (décor seulement : le produit reste celui de la photo) */
function scene(rayon: string, name: string) {
  const r = rayon.toLowerCase();
  const base = /chaussure|sandale|tong/.test(r)
    ? 'on a light oak floor next to a bright window, soft morning light, summer lifestyle'
    : /jardin|outdoor|plage/.test(r)
      ? 'on a sunny garden terrace with plants, warm natural daylight, summer lifestyle'
      : /beaut|parfum|cosm|hygi|bain/.test(r)
        ? 'on a white marble bathroom shelf with a towel and green plant, soft natural daylight'
        : /cuisine|vaisselle|table|art de la table/.test(r)
          ? 'on a modern kitchen countertop with fresh ingredients in the background, warm daylight'
          : /bagag|voyage|sac/.test(r)
            ? 'in a bright hotel room near a window, travel lifestyle, soft daylight'
            : /linge|textile|d[ée]co|maison/.test(r)
              ? 'in a cosy Scandinavian living room, soft natural light, neutral tones'
              : 'on a light wooden table in a bright minimalist room, soft natural daylight';
  return `Professional lifestyle product photo of ${name.slice(0, 80)} ${base}, realistic, high quality, shallow depth of field`;
}

async function edit(key: string, image: Blob, fields: Record<string, string>) {
  const form = new FormData();
  form.append('imageFile', image, 'photo.jpg');
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const r = await fetch(PHOTOROOM_URL, { method: 'POST', headers: { 'x-api-key': key, Accept: 'image/png, application/json' }, body: form });
  if (!r.ok) throw new Error(`photoroom ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const buf = Buffer.from(await r.arrayBuffer());
  return { data: buf.toString('base64'), type: r.headers.get('content-type') || 'image/png' };
}

export async function POST(request: Request): Promise<Response> {
  const openai = process.env.OPENAI_API_KEY;
  const key = process.env.PHOTOROOM_API_KEY;
  if (!openai && !key) return Response.json({ error: 'not_configured' }, { status: 503 });
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const user = await userOf(token);
  if (!user?.id) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as {
    photo?: { data?: unknown; type?: unknown };
    name?: unknown;
    rayon?: unknown;
    brand?: unknown;
    packType?: unknown;
    refs?: { data?: unknown; type?: unknown }[];
    /** Consignes rédigées à l'avance dans JONAS BUYING (Paramètres + marque), champs déjà remplacés */
    prompts?: { blanc?: unknown; ambiance?: unknown; mockup?: unknown };
  } | null;
  const data = typeof body?.photo?.data === 'string' ? body.photo.data : '';
  const type = String(body?.photo?.type ?? '');
  if (!data || data.length > 3_000_000 || !/^image\/(jpeg|png|webp)$/.test(type)) return Response.json({ error: 'bad_photo' }, { status: 400 });
  const image = new Blob([Buffer.from(data, 'base64')], { type });
  const name = String(body?.name ?? 'product');
  const rayon = String(body?.rayon ?? '');
  const custom = (k: 'blanc' | 'ambiance' | 'mockup') => {
    const v = body?.prompts?.[k];
    return typeof v === 'string' && v.trim() ? v.trim().slice(0, 4000) : '';
  };
  const brand = String(body?.brand ?? '').slice(0, 60);
  const packType = String(body?.packType ?? '').slice(0, 60);
  // Références du mockup : charte graphique de la marque (images, pages des PDF), puis ses packs (6 au plus, JPEG réduits)
  const refs = (Array.isArray(body?.refs) ? body.refs : [])
    .filter((r) => typeof r?.data === 'string' && (r.data as string).length < 1_500_000 && /^image\/(jpeg|png|webp)$/.test(String(r.type)))
    .slice(0, 6)
    .map((r) => new Blob([Buffer.from(r.data as string, 'base64')], { type: String(r.type) }));

  try {
    if (openai) {
      const pack = packType && !/d[ée]finir/i.test(packType) ? packType : 'retail packaging adapted to the product';
      // Mockup : consigne rédigée à l'avance (sinon texte par défaut) + rôle des images de référence
      const refsNote = refs.length
        ? `\nLes images après la première sont la charte graphique de la marque${brand ? ` ${brand}` : ''} (logo, couleurs, typographies, éléments graphiques) et des exemples de ses packs : à appliquer fidèlement.`
        : '';
      const mockupPrompt = custom('mockup')
        ? custom('mockup') + refsNote
        : [
            `Create a photorealistic packaging mockup for the product shown in the first image${brand ? `, designed in the visual identity of the brand ${brand}` : ''}.`,
            refs.length
              ? `The other images are the brand guidelines (logo, colour palette, typography, graphic elements) and examples of the brand's existing packaging. Apply them faithfully: use the brand logo exactly as shown, the brand colours, fonts and graphic style, so the pack looks like an official product of this brand.`
              : `Use a clean, premium design consistent with the brand name ${brand}.`,
            `Packaging type: ${pack}. Product name on the pack: ${name.slice(0, 60)}.`,
            'Show the finished pack with the product, three-quarter view, soft studio lighting, light neutral background, high-end e-commerce mockup. Do not invent another brand, logo or slogan.',
          ].join(' ');
      const [white, mood, mockup] = await Promise.all([
        openaiEdit(
          openai,
          [image],
          custom('blanc') ||
            `E-commerce packshot of ${name.slice(0, 80)}: the product alone, centred on a pure white (#FFFFFF) seamless background, soft natural shadow under it, studio lighting, the whole product visible with margins.`,
        ),
        openaiEdit(openai, [image], custom('ambiance') || scene(rayon, name)),
        brand ? openaiEdit(openai, [image, ...refs], mockupPrompt) : Promise.resolve(undefined),
      ]);
      return Response.json({ white, mood, ...(mockup ? { mockup } : {}), service: 'openai' });
    }
    const common = { outputSize: '1200x1200', padding: '0.12', 'export.format': 'jpg' };
    const [white, mood] = await Promise.all([
      edit(key!, image, { ...common, 'background.color': 'FFFFFF', 'shadow.mode': 'ai.soft' }),
      edit(key!, image, { ...common, 'background.prompt': custom('ambiance') || scene(rayon, name), 'shadow.mode': 'ai.soft', 'lighting.mode': 'ai.auto' }),
    ]);
    return Response.json({ white, mood, service: 'photoroom' });
  } catch (e) {
    return Response.json({ error: 'failed', detail: String((e as Error).message).slice(0, 300) }, { status: 502 });
  }
}
