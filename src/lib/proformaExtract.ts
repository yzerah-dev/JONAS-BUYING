// Lecture d'une proforma déposée : on en tire les lignes (référence, désignation, quantité, prix),
// puis on les rapproche des produits existants du fournisseur. Les lignes inconnues deviennent
// des produits à créer. Deux moteurs :
//  - Claude (capacité « sample » de l'Artifact) : PDF (texte) et photos, n'importe quelle mise en page ;
//  - lecture du texte du PDF ligne à ligne (repli, sans IA) : tableaux simples.
// Proforma en Excel / CSV : colonnes reconnues par leurs en-têtes ; sinon lue par Claude.
import type { Product } from '../data/types';
import { isSheet, readSheet, sheetText } from './excelImport';
import { fileMime } from './files';

export interface ExtractedLine {
  /** Référence lue (celle du fournisseur, sauf si c'est une référence JONAS existante) */
  ref: string;
  /** Référence de l'acheteur (JONAS), quand la proforma a les deux colonnes (« buyer » / « ours ») */
  jonasRef?: string;
  name: string;
  ean?: string;
  qty: number;
  price: number;
  pcb?: number;
  cbmCarton?: number;
  /** Carton : dimensions extérieures (cm), poids brut et net d'UN carton (kg) */
  cartonL?: number;
  cartonW?: number;
  cartonH?: number;
  grossKg?: number;
  netKg?: number;
  /** Marque lue sur la ligne (désignation, « shipping marks ») */
  brand?: string;
  /** Ligne du tableau dans la feuille Excel (0 = première) */
  row?: number;
  /** Photo incrustée sur la ligne (Excel) */
  photo?: Blob;
}

export interface Extraction {
  lines: ExtractedLine[];
  engine: 'claude' | 'texte' | 'excel' | 'aucun';
  currency?: string;
  /** En-tête lu sur la proforma (fournisseur, n°, dates, incoterm, paiement) */
  header?: ExtractedHeader;
  /** PDF scanné lu page par page : nombre de pages lues, pages non lues (1 = première) */
  pages?: number;
  failedPages?: number[];
  /** Lecture par le service impossible : motif à afficher */
  error?: ReadError;
}

/** Motif d'une lecture impossible par le service (plateforme) */
export type ReadError = 'session' | 'sature' | 'trop_long' | 'trop_lourd' | 'non_configure' | 'echec';
export const READ_ERROR_TEXT: Record<ReadError, string> = {
  session: 'session expirée : reconnectez-vous puis déposez à nouveau le fichier',
  sature: 'service de lecture saturé : réessayez dans une minute',
  trop_long: 'lecture trop longue',
  trop_lourd: 'fichier trop lourd (plus de 3 Mo)',
  non_configure: 'lecture automatique non configurée sur la plateforme',
  echec: 'le service de lecture n’a pas répondu',
};

export interface ExtractedHeader {
  supplierName?: string;
  piNumber?: string;
  piDate?: string;
  orderNumber?: string;
  shipDate?: string;
  deliveryTerms?: string;
  incoterm?: string;
  portFrom?: string;
  portTo?: string;
  depositPct?: number;
  balanceDays?: number;
  paymentTerms?: string;
  total?: number;
}

// ---------------------------------------------------------------------------
// Texte d'un PDF (pdf.js, chargé à la demande, sans worker séparé)

type PdfJs = typeof import('pdfjs-dist');
let pdfjs: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= (async () => {
    // Worker exécuté dans la page : un seul fichier, compatible Artifact
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs');
    (globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = worker;
    return import('pdfjs-dist');
  })();
  return pdfjs;
}

/** Pages d'un PDF (ou d'un .ai compatible PDF) en images JPEG pour Claude : base64, côté le plus long ≤ maxSide */
export async function pdfPageImages(data: ArrayBuffer, maxPages = 3, maxSide = 1600): Promise<{ data: string; type: string }[]> {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: new Uint8Array(data), isEvalSupported: false }).promise;
  const out: { data: string; type: string }[] = [];
  for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
    const page = await doc.getPage(p);
    const v1 = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(4, maxSide / Math.max(v1.width, v1.height)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
    const url = canvas.toDataURL('image/jpeg', 0.85);
    out.push({ data: url.slice(url.indexOf(',') + 1), type: 'image/jpeg' });
  }
  return out;
}

/** Lignes de texte d'un PDF, dans l'ordre de lecture (cellules séparées par « | ») */
export async function pdfLines(data: ArrayBuffer, maxPages = 6): Promise<string[]> {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: new Uint8Array(data), isEvalSupported: false }).promise;
  const out: string[] = [];
  for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const rows = new Map<number, { x: number; s: string; w: number }[]>();
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 3) * 3;
      const row = rows.get(y) ?? [];
      row.push({ x: it.transform[4], s: it.str.trim(), w: it.width });
      rows.set(y, row);
    }
    for (const y of [...rows.keys()].sort((a, b) => b - a)) {
      const cells = rows.get(y)!.sort((a, b) => a.x - b.x);
      let line = '';
      let end = -Infinity;
      for (const c of cells) {
        line += line ? (c.x - end > 12 ? ' | ' : ' ') + c.s : c.s;
        end = c.x + c.w;
      }
      out.push(line);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Repli sans IA : une ligne de tableau = référence | désignation | quantité | prix unitaire | montant

const num = (s: string) => {
  // Une cellule avec des lettres (hors devise) n'est pas un nombre : « Storage box 30L » est une désignation
  if (/[a-z]/i.test(s.replace(/\b(USD|EUR|CNY|RMB|US)\b|[$€¥]/gi, ''))) return NaN;
  const t = s.replace(/[\s  ]/g, '').replace(/[^\d.,-]/g, '');
  if (!t) return NaN;
  // « 1,234.50 » / « 1.234,50 » / « 4,5 »
  const lastSep = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
  if (lastSep < 0) return Number(t);
  const decimals = t.length - lastSep - 1;
  if (decimals === 3 && !/[.,].*[.,]/.test(t)) return Number(t.replace(/[.,]/g, '')); // séparateur de milliers seul
  return Number(t.slice(0, lastSep).replace(/[.,]/g, '') + '.' + t.slice(lastSep + 1));
};
const REF = /^[A-Z0-9][A-Z0-9-]{2,15}$/i;

export function parseTextLines(lines: string[]): ExtractedLine[] {
  const out: ExtractedLine[] = [];
  for (const raw of lines) {
    const cells = raw
      .split(' | ')
      .map((c) => c.trim())
      .filter(Boolean);
    // N° de cartons en tête de ligne (« 1-50 » sur les packing lists / factures) : ce n'est pas une référence
    if (/^\d+\s*-\s*\d+$/.test(cells[0] ?? '')) cells.shift();
    if (cells.length < 4) continue;
    let [ref, ...rest] = cells;
    if (!REF.test(ref) || !/\d/.test(ref) || /^(total|subtotal|amount|qty)/i.test(ref)) continue;
    // Deux références à la suite (« LAYAH010 | MB1542 ») : article de l'acheteur, puis référence du fournisseur
    let jonasRef: string | undefined;
    if (rest.length > 3 && REF.test(rest[0]) && /\d/.test(rest[0]) && /[A-Z]/i.test(rest[0]) && /[A-Z]/i.test(ref)) {
      jonasRef = ref.toUpperCase();
      ref = rest.shift()!;
    }
    const nums = rest.map(num);
    // désignation : premières cellules non numériques
    const nameCells: string[] = [];
    let i = 0;
    while (i < rest.length && Number.isNaN(nums[i])) nameCells.push(rest[i++]);
    const values = nums.slice(i).filter((n) => !Number.isNaN(n));
    if (!nameCells.length || values.length < 2) continue;
    const [qty, price] = values;
    if (!(qty > 0) || !(price >= 0)) continue;
    const ean = rest.find((c) => /^\d{12,14}$/.test(c));
    out.push({ ref: ref.toUpperCase(), ...(jonasRef ? { jonasRef } : {}), name: nameCells.join(' '), qty: Math.round(qty), price: Math.round(price * 10000) / 10000, ean });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Claude (Artifact, capacité « sample »)

type Sample = ((input: string, opts?: object) => Promise<{ text: string }>) & {
  json: (input: string, opts?: object) => Promise<unknown>;
  limits?: () => Promise<{ images?: boolean }>;
};
type ClaudeWin = { claude?: { use?: (n: string) => Promise<unknown> } };

export async function sampleCap(): Promise<Sample | null> {
  const host = (window as unknown as ClaudeWin).claude;
  if (!host?.use) return null;
  try {
    return ((await host.use('sample')) as Sample | null) ?? null;
  } catch {
    return null;
  }
}

const BASE_PROMPT = `Tu lis une proforma d'un fournisseur (Asie) pour l'importateur JONAS.
Renvoie UNIQUEMENT un objet JSON : {"currency": "USD|EUR|CNY|…", "lines": [{"ref": "référence article DU FOURNISSEUR (colonne « ours », « Item No. », « Factory no. »)", "jonasRef": "référence de l'ACHETEUR = référence JONAS (colonne « buyer », « Buyer item no. », « Customer item »), sinon vide", "name": "désignation", "ean": "code-barres EAN (colonne « Barcode », « EAN », « Gencod »), chiffres seulement", "qty": nombre de pièces, "price": prix unitaire par pièce, "pcb": pièces par carton si indiqué (« Outer », « PCS/CTN », « QTY/CTN »), "cbmCarton": m³ par carton si indiqué (« MEAS/CTN »), "cartonL", "cartonW", "cartonH": dimensions d'UN carton en cm (« CTN DIMENSION L W H »), "grossKg": poids brut d'UN carton en kg (« G.W. »), "netKg": poids net d'UN carton en kg (« N.W. ») — jamais les totaux de la ligne, "brand": marque si écrite (désignation, shipping marks), sinon ""}]}.
Quand « Item No. » a deux sous-colonnes « buyer » et « ours » : buyer → jonasRef, ours → ref. S'il n'y a qu'une seule référence, mets-la dans ref.
Une ligne par article commandé ; ignore totaux, frais, acomptes. Nombres sans séparateur de milliers (point décimal).
Ajoute "header" : {"supplierName", "piNumber", "piDate", "orderNumber", "shipDate", "deliveryTerms", "incoterm", "portFrom", "portTo", "depositPct", "balanceDays", "paymentTerms", "total"} ("" ou 0 si absent) :
supplierName = la société qui ÉMET la proforma (pas JONAS) ; dates en AAAA-MM-JJ ; shipDate = date d'expédition / de chargement si une date est écrite ; depositPct = acompte en % ; balanceDays = jours du solde après départ / B/L.`;

/** Dimensions (cm) et poids d'un carton (kg) plausibles, sinon absents */
export function dimsAndWeights(l: Partial<ExtractedLine>): Pick<ExtractedLine, 'cartonL' | 'cartonW' | 'cartonH' | 'grossKg' | 'netKg'> {
  const n = (v: unknown, max: number) => {
    const x = Number(v);
    return Number.isFinite(x) && x > 0 && x < max ? Math.round(x * 100) / 100 : undefined;
  };
  const out = { cartonL: n(l.cartonL, 300), cartonW: n(l.cartonW, 300), cartonH: n(l.cartonH, 300), grossKg: n(l.grossKg, 200), netKg: n(l.netKg, 200) };
  // Net plus lourd que le brut : lecture douteuse, on ne garde que le brut
  if (out.netKg && out.grossKg && out.netKg > out.grossKg) out.netKg = undefined;
  return out;
}

function clean(v: unknown): Extraction | null {
  const o = v as { currency?: string; lines?: Partial<ExtractedLine>[] } | null;
  if (!o || !Array.isArray(o.lines)) return null;
  const lines = o.lines
    .map((l) => ({
      ref: String(l.ref ?? '')
        .trim()
        .toUpperCase(),
      jonasRef:
        String(l.jonasRef ?? '')
          .trim()
          .toUpperCase() || undefined,
      name: String(l.name ?? '').trim(),
      ean: l.ean ? String(l.ean).replace(/\D/g, '') || undefined : undefined,
      qty: Math.round(Number(l.qty)),
      price: Number(l.price) || 0,
      pcb: l.pcb ? Math.round(Number(l.pcb)) || undefined : undefined,
      cbmCarton: l.cbmCarton ? Number(l.cbmCarton) || undefined : undefined,
      ...dimsAndWeights(l),
      brand: String(l.brand ?? '').trim() || undefined,
    }))
    .filter((l) => (l.ref || l.jonasRef || l.name) && l.qty > 0 && l.price >= 0);
  const h = (o as { header?: Record<string, unknown> }).header;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const nb = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : undefined);
  const header: ExtractedHeader | undefined = h
    ? {
        supplierName: str(h.supplierName),
        piNumber: str(h.piNumber),
        piDate: date(h.piDate),
        orderNumber: str(h.orderNumber),
        shipDate: date(h.shipDate),
        deliveryTerms: str(h.deliveryTerms),
        incoterm: str(h.incoterm),
        portFrom: str(h.portFrom),
        portTo: str(h.portTo),
        depositPct: typeof h.depositPct === 'number' && h.depositPct >= 0 && h.depositPct <= 100 ? h.depositPct : undefined,
        balanceDays: nb(h.balanceDays),
        paymentTerms: str(h.paymentTerms),
        total: nb(h.total),
      }
    : undefined;
  return { lines, engine: 'claude', currency: o.currency, header };
}

type ServerPayload = { text?: string; file?: { data: string; type: string }; mode?: 'packing' };
/** Plateforme (hors claude.ai) : lecture par Claude via la fonction serveur /api/lire-proforma ; motif si elle échoue */
async function serverCall(payload: ServerPayload): Promise<{ ex?: Extraction; error?: ReadError }> {
  const { remoteEnabled } = await import('../data/remote');
  if (!remoteEnabled()) return {};
  try {
    const { supabase } = await import('../data/supabaseSync');
    const token = (await supabase().auth.getSession()).data.session?.access_token;
    if (!token) return { error: 'session' };
    const r = await fetch('/api/lire-proforma', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) });
    if (!r.ok) return { error: httpReadError(r.status) };
    const out = clean(await r.json());
    return out ? { ex: out } : { error: 'echec' };
  } catch {
    return { error: 'echec' };
  }
}
export const httpReadError = (status: number): ReadError =>
  status === 401 || status === 403 ? 'session' : status === 429 ? 'sature' : status === 503 ? 'non_configure' : status === 504 ? 'trop_long' : status === 413 ? 'trop_lourd' : 'echec';

async function serverRead(body: { text?: string; file?: Blob; mode?: 'packing' }): Promise<{ ex?: Extraction; error?: ReadError }> {
  let payload: ServerPayload = { text: body.text, mode: body.mode };
  if (body.file) {
    if (body.file.size > 3_000_000) return { error: 'trop_lourd' }; // limite d'envoi de la fonction serveur
    const bytes = new Uint8Array(await body.file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    payload = { file: { data: btoa(bin), type: body.file.type }, mode: body.mode };
  }
  return serverCall(payload);
}

/** Pages lues au plus dans un PDF scanné */
export const SCAN_MAX_PAGES = 20;
/**
 * PDF scanné (images, sans texte) : chaque page est rendue en image et lue séparément (plusieurs à la fois).
 * Plus rapide qu'un seul envoi du PDF entier, sans limite de taille du fichier ; une page qui échoue est retentée une fois.
 */
async function readScannedPdf(file: Blob, mode: 'packing' | undefined, onProgress?: (done: number, total: number) => void): Promise<Extraction | null> {
  const { remoteEnabled } = await import('../data/remote');
  if (!remoteEnabled()) return null;
  let pages: { data: string; type: string }[];
  try {
    pages = await pdfPageImages(await file.arrayBuffer(), SCAN_MAX_PAGES, 2000);
  } catch {
    return null;
  }
  if (!pages.length) return null;
  let done = 0;
  onProgress?.(0, pages.length);
  const parts: { ex?: Extraction; error?: ReadError }[] = new Array(pages.length);
  let next = 0;
  const worker = async () => {
    while (next < pages.length) {
      const i = next++;
      let r = await serverCall({ file: pages[i], mode });
      if (!r.ex && r.error !== 'session' && r.error !== 'non_configure') r = await serverCall({ file: pages[i], mode });
      parts[i] = r;
      onProgress?.(++done, pages.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return mergePages(parts);
}

/**
 * Résultats des pages d'un document → une lecture : lignes dans l'ordre des pages, en-tête et devise de la première page
 * qui les porte, pages non lues signalées (jamais de valeur inventée).
 */
export function mergePages(parts: { ex?: Extraction; error?: ReadError }[]): Extraction {
  const lines = parts.flatMap((p) => p.ex?.lines ?? []);
  const header: Record<string, unknown> = {};
  for (const p of parts)
    for (const [k, v] of Object.entries(p.ex?.header ?? {})) if (v !== undefined && v !== '' && v !== 0 && header[k] === undefined) header[k] = v;
  const failedPages = parts.flatMap((p, i) => (p.ex ? [] : [i + 1]));
  return {
    lines,
    engine: lines.length ? 'claude' : 'aucun',
    currency: parts.find((p) => p.ex?.currency)?.ex?.currency,
    header: Object.keys(header).length ? (header as ExtractedHeader) : undefined,
    pages: parts.length,
    ...(failedPages.length ? { failedPages, error: parts.find((p) => p.error)?.error ?? 'echec' } : {}),
  };
}

/** Lit les lignes d'une proforma (PDF, photo, Excel ou CSV) */
/** Packing list finale (au lieu d'une proforma) : quantités réellement expédiées, carton et poids par carton */
export const PACKING_HINT = `ATTENTION : ce document est une PACKING LIST (liste de colisage) de l'envoi FINAL, pas une proforma.
qty = pièces réellement expédiées ; price = 0 ; pcb = pièces par carton ; lis les dimensions et poids d'UN carton aussi dans les « shipping marks » (« Gw », « Nw », « Box dim 40.5x40.5x52cm »).
ref = référence de l'article telle qu'écrite (« ITEM NO. », « REF: ») — souvent la référence JONAS.`;

export async function extractProforma(file: Blob, type: string, name = '', mode?: 'packing', onProgress?: (done: number, total: number) => void): Promise<Extraction> {
  type = fileMime(type || file.type, name);
  if (file.type !== type && type) file = new Blob([file], { type });
  const PROMPT = mode === 'packing' ? `${BASE_PROMPT}\n${PACKING_HINT}` : BASE_PROMPT;
  if (isSheet({ type, name })) {
    const lines = await readSheet(file).catch(() => []);
    // Packing list : les poids et dimensions sont souvent dans les « shipping marks » (texte libre) : Claude d'abord
    const complete = lines.length > 0 && (mode !== 'packing' || lines.every((l) => l.grossKg && (l.cbmCarton || l.cartonL)));
    if (complete) return { lines, engine: 'excel' };
    // Mise en page inhabituelle (en-têtes non reconnus) : Claude lit le contenu des cellules
    const sample = await sampleCap();
    if (sample) {
      try {
        const text = await sheetText(file);
        const r = text && clean(await sample.json(`${PROMPT}\n\nContenu de la proforma Excel (cellules séparées par « | ») :\n${text}`, { modelTier: 'default' }));
        if (r && r.lines.length) return r;
      } catch {
        /* Claude indisponible : rien lu */
      }
    } else {
      const text = await sheetText(file).catch(() => '');
      const r = text ? await serverRead({ text, mode }) : null;
      if (r?.ex?.lines.length) return r.ex;
    }
    return lines.length ? { lines, engine: 'excel' } : { lines: [], engine: 'aucun' };
  }
  const isPdf = type === 'application/pdf';
  let text: string[] = [];
  if (isPdf) {
    try {
      text = await pdfLines(await file.arrayBuffer());
    } catch {
      text = [];
    }
  }
  const sample = await sampleCap();
  let serverError: ReadError | undefined;
  if (sample) {
    try {
      if (isPdf && text.length) {
        const r = clean(await sample.json(`${PROMPT}\n\nTexte de la proforma (cellules séparées par « | ») :\n${text.join('\n').slice(0, 30000)}`, { modelTier: 'default' }));
        if (r?.lines.length) return r;
      } else if (!isPdf && (await sample.limits?.())?.images) {
        const r = clean(await sample.json(PROMPT, { images: [file], modelTier: 'default' }));
        if (r?.lines.length) return r;
      }
    } catch {
      /* Claude indisponible ou refusé : lecture du texte */
    }
  } else if (isPdf && !text.length) {
    // Plateforme, PDF scanné (aucun texte) : lu page par page en images
    const r = await readScannedPdf(file, mode, onProgress);
    if (r) return r;
  } else {
    // Plateforme : Claude côté serveur (le document lui-même : tableaux, en-tête, zones scannées ; texte seul s'il est trop lourd), ou la photo
    const asFile = file.type ? file : new Blob([file], { type });
    const r = await serverRead(!isPdf || file.size <= 3_000_000 ? { file: asFile, mode } : { text: text.join('\n'), mode });
    if (r.ex?.lines.length) return r.ex;
    serverError = r.error;
  }
  const lines = parseTextLines(text);
  return { lines, engine: lines.length ? 'texte' : 'aucun', ...(!lines.length && serverError ? { error: serverError } : {}) };
}

// ---------------------------------------------------------------------------
// Rapprochement avec les produits existants du fournisseur

const key = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const words = (s: string) =>
  new Set(
    s
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2),
  );

/** Morceaux d'une référence composée (séparés par / , ; espace, tiret entouré d'espaces, parenthèses) */
export const refParts = (r: string) =>
  r
    .split(/\s*[/,;()|]\s*|\s+-\s+|\s+/)
    .map(key)
    .filter((x) => x.length >= 3);

export interface Match {
  product?: Product;
  /** ref / ean : sûr ; nom : à confirmer */
  by?: 'ref' | 'ean' | 'nom';
}

/**
 * Produit correspondant à une ligne lue.
 * `catalog` : tout le catalogue JONAS — une référence ou un EAN JONAS existant, c'est ce produit, quel que soit son fournisseur.
 * `products` : produits du fournisseur — sa référence fournisseur connue, ou une désignation quasi identique.
 */
export function matchProduct(l: ExtractedLine, products: Product[], catalog: Product[] = products): Match {
  if (l.jonasRef) {
    const jonas = catalog.find((x) => key(x.ref) === key(l.jonasRef!) || key(x.id) === key(l.jonasRef!));
    if (jonas) return { product: jonas, by: 'ref' };
  }
  if (l.ref) {
    const jonas = catalog.find((x) => key(x.ref) === key(l.ref));
    if (jonas) return { product: jonas, by: 'ref' };
    // Référence composée sur le document (« YK-179/DSL012 », « DSL012 - YK-179 ») : une partie est la réf. JONAS
    const parts = refParts(l.ref);
    const inRef = parts.length > 1 ? catalog.find((x) => parts.includes(key(x.ref))) : undefined;
    if (inRef) return { product: inRef, by: 'ref' };
    const same = products.filter((x) => x.supplierRef && key(x.supplierRef) === key(l.ref));
    // … ou la réf. fournisseur connue de la fiche
    const twins = same.length ? same : parts.length > 1 ? products.filter((x) => x.supplierRef && parts.includes(key(x.supplierRef))) : [];
    if (twins.length === 1) return { product: twins[0], by: 'ref' };
    // Même réf. fournisseur pour plusieurs produits JONAS (une marque chacun) : le gencode, puis la marque écrite sur la ligne
    if (twins.length > 1) {
      const byEan = l.ean ? twins.find((x) => x.ean === l.ean) : undefined;
      if (byEan) return { product: byEan, by: 'ean' };
      const lw = words(`${l.name ?? ''} ${l.ref}`);
      const byBrand = twins.filter((x) => {
        const bw = [...words(x.brandId.replace(/-/g, ' '))];
        return bw.length > 0 && bw.every((w) => lw.has(w));
      });
      if (byBrand.length === 1) return { product: byBrand[0], by: 'ref' };
      // Impossible de trancher : rien de deviné, la ligne est à rattacher à la main
      return {};
    }
  }
  if (l.ean) {
    const p = catalog.find((x) => x.ean === l.ean);
    if (p) return { product: p, by: 'ean' };
  }
  if (l.name) {
    const w = words(l.name);
    let best: Product | undefined;
    let score = 0;
    for (const p of products) {
      const pw = words(p.name);
      const inter = [...w].filter((x) => pw.has(x)).length;
      // proportion de mots communs, rapportée à la désignation la plus longue
      const s = inter / Math.max(1, w.size, pw.size);
      if (s > score) {
        score = s;
        best = p;
      }
    }
    // Une référence inconnue sur le document : il faut des désignations quasi identiques
    if (best && score >= (l.ref ? 0.9 : 0.75)) return { product: best, by: 'nom' };
  }
  return {};
}
