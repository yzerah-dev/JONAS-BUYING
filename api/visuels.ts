// Fonction serveur Vercel : visuels produit créés automatiquement à partir de la photo principale.
//  - « fond blanc » : produit détouré, centré sur fond blanc, ombre douce ;
//  - « ambiance » : le même produit (inchangé) placé dans une scène générée selon son rayon.
// Service : Photoroom (API Image Editing v2), qui garde le produit tel quel et ne génère que le décor.
// La clé est lue dans la variable d'environnement PHOTOROOM_API_KEY du projet Vercel (jamais dans le navigateur).
// Réservée aux utilisateurs connectés à JONAS BUYING (jeton Supabase vérifié).

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'https://ulwsixiywyikyjanbidk.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? 'sb_publishable_b0v4s7AH4nQ31AmeigQ6hA_NaHA3ZHC';
const PHOTOROOM_URL = 'https://image-api.photoroom.com/v2/edit';

async function userOf(token: string) {
  if (!token || !SUPABASE_ANON_KEY) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
  return r.ok ? ((await r.json()) as { id?: string }) : null;
}

/** Scène d'ambiance selon le rayon du produit (décor seulement : le produit n'est jamais redessiné) */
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
  const key = process.env.PHOTOROOM_API_KEY;
  if (!key) return Response.json({ error: 'not_configured' }, { status: 503 });
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const user = await userOf(token);
  if (!user?.id) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { photo?: { data?: unknown; type?: unknown }; name?: unknown; rayon?: unknown } | null;
  const data = typeof body?.photo?.data === 'string' ? body.photo.data : '';
  const type = String(body?.photo?.type ?? '');
  if (!data || data.length > 3_000_000 || !/^image\/(jpeg|png|webp)$/.test(type)) return Response.json({ error: 'bad_photo' }, { status: 400 });
  const image = new Blob([Buffer.from(data, 'base64')], { type });
  const name = String(body?.name ?? 'product');
  const rayon = String(body?.rayon ?? '');

  try {
    const common = { outputSize: '1200x1200', padding: '0.12', 'export.format': 'jpg' };
    const [white, mood] = await Promise.all([
      edit(key, image, { ...common, 'background.color': 'FFFFFF', 'shadow.mode': 'ai.soft' }),
      edit(key, image, { ...common, 'background.prompt': scene(rayon, name), 'shadow.mode': 'ai.soft', 'lighting.mode': 'ai.auto' }),
    ]);
    return Response.json({ white, mood });
  } catch (e) {
    return Response.json({ error: 'failed', detail: String((e as Error).message).slice(0, 300) }, { status: 502 });
  }
}
