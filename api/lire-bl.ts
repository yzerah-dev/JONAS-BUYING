// Fonction serveur Vercel : lecture d'un connaissement (BL) par Claude — n° de conteneur, plomb, n° de BL, navire, ports, poids…
// Réservée aux utilisateurs connectés de l'équipe (jeton Supabase vérifié). Clé Claude : variable ANTHROPIC_API_KEY du projet Vercel.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { membre } from './_membre.js';

const Result = z.object({
  blNumber: z.string(),
  bookingNumber: z.string(),
  containers: z.array(z.object({ number: z.string(), seal: z.string(), type: z.string(), packages: z.number(), grossKg: z.number(), cbm: z.number() })),
  vessel: z.string(),
  voyage: z.string(),
  carrier: z.string(),
  portLoading: z.string(),
  portDischarge: z.string(),
  placeDelivery: z.string(),
  deliveryAgent: z.string(),
  shipper: z.string(),
  consignee: z.string(),
  shippedOnBoard: z.string(),
  issueDate: z.string(),
  freight: z.string(),
  goods: z.string(),
});

const PROMPT = `Tu lis un connaissement maritime (Bill of Lading, BL) pour l'importateur JONAS.
Renvoie ("" ou 0 si absent) :
- blNumber : n° du BL (« B/L No. ») ; bookingNumber : n° de booking s'il est écrit à part
- containers : chaque conteneur (« Marks and Numbers », « Container No. ») : number (4 lettres + 7 chiffres, sans espace), seal (« SEAL »), type (« 40' HC » → 40HC, 40' → 40, 20' → 20), packages (nombre de cartons / colis), grossKg (poids brut kg), cbm (volume m³)
- vessel (navire), voyage (n° de voyage), carrier (compagnie maritime : CMA CGM, MSC, MAERSK, COSCO, EVERGREEN, HAPAG-LLOYD, ONE, YANG MING, ZIM… d'après l'en-tête ou « Pre-carriage by »)
- portLoading (port de chargement), portDischarge (port de déchargement), placeDelivery (lieu de livraison)
- deliveryAgent (« Delivery Agent », souvent le transitaire : KUEHNE + NAGEL, LOGFRET…), shipper (expéditeur), consignee (destinataire)
- shippedOnBoard (date « Shipped on board » / « Laden on board », AAAA-MM-JJ), issueDate (date d'émission, AAAA-MM-JJ)
- freight (« FREIGHT COLLECT » / « FREIGHT PREPAID »), goods (description des marchandises, courte)
Lis tout le document, y compris les zones scannées.`;

type Body = { text?: string; file?: { data: string; type: string } };

export async function POST(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'not_configured' }, { status: 503 });
  const who = await membre(request, 'equipe');
  if (who instanceof Response) return who;
  const body = (await request.json().catch(() => null)) as Body | null;
  const content: Anthropic.ContentBlockParam[] = [];
  if (body?.file?.data && body.file.type === 'application/pdf') {
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: body.file.data } });
  } else if (body?.file?.data && (body.file.type === 'image/png' || body.file.type === 'image/jpeg')) {
    content.push({ type: 'image', source: { type: 'base64', media_type: body.file.type, data: body.file.data } });
  } else if (body?.text?.trim()) {
    content.push({ type: 'text', text: `Contenu du BL :\n${body.text.slice(0, 60000)}` });
  } else return Response.json({ error: 'empty' }, { status: 400 });
  content.push({ type: 'text', text: PROMPT });
  const client = new Anthropic();
  try {
    const response = await client.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      output_config: { effort: 'low', format: zodOutputFormat(Result) },
      messages: [{ role: 'user', content }],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) return Response.json({ error: 'no_result' }, { status: 502 });
    return Response.json(response.parsed_output);
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return Response.json({ error: 'rate_limited' }, { status: 429 });
    if (e instanceof Anthropic.APIError) return Response.json({ error: 'api_error', status: e.status }, { status: 502 });
    return Response.json({ error: 'failed' }, { status: 500 });
  }
}
