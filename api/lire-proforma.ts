// Fonction serveur Vercel : lecture d'une proforma fournisseur (PDF, photo, ou texte extrait) par Claude.
// Réservée aux utilisateurs connectés (jeton Supabase vérifié). Clé Claude : variable ANTHROPIC_API_KEY du projet Vercel.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { membre } from './_membre.js';

// Adresse et clé PUBLIQUE (publishable) de la base, les mêmes que dans .env.supabase : servent seulement à vérifier la connexion

const Result = z.object({
  currency: z.string(),
  header: z.object({
    supplierName: z.string(),
    piNumber: z.string(),
    piDate: z.string(),
    orderNumber: z.string(),
    shipDate: z.string(),
    deliveryTerms: z.string(),
    incoterm: z.string(),
    portFrom: z.string(),
    portTo: z.string(),
    depositPct: z.number(),
    balanceDays: z.number(),
    paymentTerms: z.string(),
    total: z.number(),
  }),
  lines: z.array(
    z.object({
      ref: z.string(),
      jonasRef: z.string(),
      name: z.string(),
      ean: z.string(),
      qty: z.number(),
      price: z.number(),
      pcb: z.number(),
      cbmCarton: z.number(),
      cartonL: z.number(),
      cartonW: z.number(),
      cartonH: z.number(),
      grossKg: z.number(),
      netKg: z.number(),
      brand: z.string(),
    }),
  ),
});

const PROMPT = `Tu lis une proforma d'un fournisseur (Asie) pour l'importateur JONAS.
Extrais une ligne par article commandé (ignore totaux, frais, acomptes) :
- ref : référence article DU FOURNISSEUR (colonne « ours », « Item No. », « Factory no. », « Supplier ref »…), "" si absente
- jonasRef : référence de l'ACHETEUR, c'est-à-dire la référence JONAS (colonne « buyer », « Buyer item no. », « Customer item », « Réf. client »), "" si absente.
  Quand « Item No. » a deux sous-colonnes « buyer » et « ours » : buyer → jonasRef, ours → ref. S'il n'y a qu'une seule référence, mets-la dans ref.
- name : désignation telle qu'écrite
- ean : code-barres EAN (colonne « Barcode », « EAN », « Gencod », « UPC »), chiffres seulement, sinon ""
- qty : nombre de pièces ; price : prix unitaire par pièce
- pcb : pièces par carton (« QTY/CTN », 0 si non indiqué) ; cbmCarton : m³ par carton (« MEAS/CTN », 0 si non indiqué)
- cartonL, cartonW, cartonH : dimensions d'UN carton en cm (« CTN DIMENSION L W H », « Box dim »), 0 si absentes
- grossKg, netKg : poids brut (« G.W. ») et net (« N.W. ») d'UN carton en kg — jamais les totaux de la ligne ; 0 si absents
- brand : marque si elle est écrite (désignation, shipping marks), sinon ""
currency : la devise de la proforma (USD, EUR, CNY…).
header : l'en-tête de la proforma ("" ou 0 si absent) —
  supplierName (vendeur / « Seller » / en-tête de la société qui émet la proforma, PAS l'acheteur JONAS), piNumber (n° de la proforma / « P/I No. »), piDate (date de la proforma, AAAA-MM-JJ),
  orderNumber (n° de commande de l'acheteur / « Order No. »), shipDate (date d'expédition / de chargement / « Delivery date », AAAA-MM-JJ si une date est écrite, sinon ""),
  deliveryTerms (délai écrit tel quel, ex. « 45 days after artwork confirm »), incoterm (FOB, EXW, CIF…), portFrom (port de chargement), portTo (port de destination),
  depositPct (acompte en %, ex. 30 ; 0 si paiement 100 % au B/L), balanceDays (jours de paiement du solde après départ / B/L, ex. 90), paymentTerms (conditions de paiement telles qu'écrites), total (montant total)
Lis tout le document, y compris les zones scannées ou manuscrites (tampons, dates écrites à la main).`;

const PACKING = `ATTENTION : ce document est une PACKING LIST (liste de colisage) de l'envoi FINAL, pas une proforma.
qty = pièces réellement expédiées ; price = 0 ; pcb = pièces par carton ; lis les dimensions et poids d'UN carton aussi dans les « shipping marks » (« Gw », « Nw », « Box dim 40.5x40.5x52cm »).
ref = référence de l'article telle qu'écrite (« ITEM NO. », « REF: ») — souvent la référence JONAS.`;

type Body = { text?: string; file?: { data: string; type: string }; mode?: 'packing' };

export async function POST(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'not_configured' }, { status: 503 });
  const who = await membre(request, 'equipe+fournisseur');
  if (who instanceof Response) return who;
  const body = (await request.json().catch(() => null)) as Body | null;
  const content: Anthropic.ContentBlockParam[] = [];
  if (body?.file?.data && body.file.type === 'application/pdf') {
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: body.file.data } });
  } else if (body?.file?.data && (body.file.type === 'image/png' || body.file.type === 'image/jpeg')) {
    content.push({ type: 'image', source: { type: 'base64', media_type: body.file.type, data: body.file.data } });
  } else if (body?.text?.trim()) {
    content.push({ type: 'text', text: `Contenu de la proforma (cellules séparées par « | ») :\n${body.text.slice(0, 60000)}` });
  } else return Response.json({ error: 'empty' }, { status: 400 });
  content.push({ type: 'text', text: body.mode === 'packing' ? `${PROMPT}\n${PACKING}` : PROMPT });

  const client = new Anthropic();
  try {
    const response = await client.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      output_config: { effort: 'low', format: zodOutputFormat(Result) },
      messages: [{ role: 'user', content }],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) return Response.json({ error: 'no_result' }, { status: 502 });
    return Response.json(response.parsed_output);
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return Response.json({ error: 'rate_limited' }, { status: 429 });
    if (e instanceof Anthropic.AuthenticationError) return Response.json({ error: 'bad_key' }, { status: 503 });
    if (e instanceof Anthropic.APIError) return Response.json({ error: 'api_error', status: e.status }, { status: 502 });
    return Response.json({ error: 'failed' }, { status: 500 });
  }
}
