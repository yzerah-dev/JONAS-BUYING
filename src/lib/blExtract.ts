// Lecture d'un connaissement (BL) déposé sur un conteneur : Claude (Artifact ou fonction serveur /api/lire-bl),
// sinon lecture du texte du PDF (repli). On en tire tout ce qui complète la fiche du conteneur.
import { pdfLines, sampleCap } from './proformaExtract';

export interface BlContainer {
  number: string;
  seal: string;
  type: string;
  packages: number;
  grossKg: number;
  cbm: number;
}
export interface BlInfo {
  blNumber: string;
  bookingNumber: string;
  containers: BlContainer[];
  vessel: string;
  voyage: string;
  carrier: string;
  portLoading: string;
  portDischarge: string;
  placeDelivery: string;
  deliveryAgent: string;
  shipper: string;
  consignee: string;
  shippedOnBoard: string;
  issueDate: string;
  freight: string;
  goods: string;
}

const PROMPT = `Tu lis un connaissement maritime (Bill of Lading, BL). Renvoie UNIQUEMENT un JSON :
{"blNumber","bookingNumber","containers":[{"number":"4 lettres + 7 chiffres","seal","type":"40HC|40|20","packages":0,"grossKg":0,"cbm":0}],"vessel","voyage","carrier","portLoading","portDischarge","placeDelivery","deliveryAgent","shipper","consignee","shippedOnBoard":"AAAA-MM-JJ","issueDate":"AAAA-MM-JJ","freight","goods"} ("" ou 0 si absent).`;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const nb = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0);
const date = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : '');

export function cleanBl(v: unknown): BlInfo | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const containers = (Array.isArray(o.containers) ? (o.containers as Record<string, unknown>[]) : [])
    .map((c) => ({
      number: str(c.number)
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, ''),
      seal: str(c.seal).toUpperCase(),
      type: /20/.test(str(c.type)) ? '20' : /HC|HQ|HIGH/i.test(str(c.type)) ? '40HC' : /40/.test(str(c.type)) ? '40' : '',
      packages: Math.round(nb(c.packages)),
      grossKg: nb(c.grossKg),
      cbm: nb(c.cbm),
    }))
    .filter((c) => /^[A-Z]{4}\d{7}$/.test(c.number));
  const info: BlInfo = {
    blNumber: str(o.blNumber),
    bookingNumber: str(o.bookingNumber),
    containers,
    vessel: str(o.vessel),
    voyage: str(o.voyage),
    carrier: str(o.carrier),
    portLoading: str(o.portLoading),
    portDischarge: str(o.portDischarge),
    placeDelivery: str(o.placeDelivery),
    deliveryAgent: str(o.deliveryAgent),
    shipper: str(o.shipper),
    consignee: str(o.consignee),
    shippedOnBoard: date(o.shippedOnBoard),
    issueDate: date(o.issueDate),
    freight: str(o.freight),
    goods: str(o.goods),
  };
  return info.blNumber || containers.length ? info : null;
}

/** N° de BL : premier code de 8 à 16 caractères après « B/L No. » (même s'il est quelques lignes plus bas), hors n° de conteneur */
function blNo(t: string) {
  const i = t.search(/B\/L\s*No/i);
  if (i < 0) return '';
  const near = t.slice(i + 6, i + 400);
  return near.match(/\b(?![A-Z]{4}\d{7}\b)([A-Z]{0,5}\d{8,14})\b/)?.[1] ?? '';
}

/** Repli sans Claude : texte du PDF (BL « digital copy ») */
export function parseBlText(text: string): BlInfo | null {
  const t = text.replace(/\r/g, '');
  const after = (re: RegExp) => t.match(re)?.[1]?.trim() ?? '';
  const numbers = [...new Set([...t.matchAll(/\b([A-Z]{4}\d{7})\b/g)].map((m) => m[1]))];
  const seal = after(/SEAL\s*(?:NO\.?)?\s*[:：]?\s*([A-Z0-9]{5,15})/i);
  const kg = Number(after(/(\d[\d,]*\.\d{3})\s+\d+[.,]\d{2,3}\s*$/m).replace(/,/g, '')) || 0;
  const m3 = Number(after(/\d[\d,]*\.\d{3}\s+(\d+[.,]\d{2,3})\s*$/m).replace(',', '.')) || 0;
  const pk = Number(after(/(\d+)\s+CARTON\(?S?\)?/i)) || 0;
  return cleanBl({
    blNumber: blNo(t),
    containers: numbers.map((n) => ({ number: n, seal, type: /40'?\s*H[CQ]/i.test(t) ? '40HC' : /20'/.test(t) ? '20' : '40', packages: pk, grossKg: kg, cbm: m3 })),
    vessel: '',
    freight: /FREIGHT COLLECT/i.test(t) ? 'FREIGHT COLLECT' : /FREIGHT PREPAID/i.test(t) ? 'FREIGHT PREPAID' : '',
    deliveryAgent: /KUEHNE/i.test(t) ? 'KUEHNE + NAGEL' : /LOGFRET/i.test(t) ? 'LOGFRET' : '',
    carrier: (t.match(/\b(CMA CGM|MSC|MAERSK|COSCO|EVERGREEN|HAPAG|ONE|YANG MING|ZIM|OOCL|HMM)\b/i)?.[1] ?? '').toUpperCase(),
  });
}

async function toB64(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Lit le BL : Claude d'abord, sinon le texte du PDF */
export async function readBl(file: Blob, type: string): Promise<BlInfo | null> {
  const isPdf = type === 'application/pdf' || file.type === 'application/pdf';
  let text = '';
  if (isPdf) {
    try {
      text = (await pdfLines(await file.arrayBuffer())).join('\n');
    } catch {
      text = '';
    }
  }
  const sample = await sampleCap();
  if (sample) {
    try {
      const r = text
        ? cleanBl(await sample.json(`${PROMPT}\n\nTexte du BL :\n${text.slice(0, 30000)}`, { modelTier: 'default' }))
        : cleanBl(await sample.json(PROMPT, { images: [file], modelTier: 'default' }));
      if (r) return r;
    } catch {
      /* repli : texte */
    }
  } else {
    try {
      const { remoteEnabled } = await import('../data/remote');
      if (remoteEnabled()) {
        const { supabase } = await import('../data/supabaseSync');
        const token = (await supabase().auth.getSession()).data.session?.access_token;
        if (token) {
          const payload = file.size <= 3_000_000 ? { file: { data: await toB64(file), type: isPdf ? 'application/pdf' : file.type } } : { text };
          const res = await fetch('/api/lire-bl', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) });
          if (res.ok) {
            const r = cleanBl(await res.json());
            if (r) return r;
          }
        }
      }
    } catch {
      /* repli : texte */
    }
  }
  return text ? parseBlText(text) : null;
}
