// Bon de commande fournisseur (PDF) au format JONAS : bandeau, logo, cartouches, acheteur / fournisseur / livraison,
// tableau avec photo et code-barres EAN-13, conditions et totaux, signatures ; libellés français + chinois.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import type { Company, Proforma, Product, Supplier } from '../data/types';
import { drawCompanyStamp, pdfSafe, signaturePath, SIGN_INK } from './pdfStamp';

export interface PoContext {
  supplier: Supplier;
  products: Product[];
  company: Company;
  fx?: Partial<Record<string, number>>;
}

const NAVY = rgb(0.133, 0.176, 0.29);
const INK = rgb(0.1, 0.11, 0.14);
const GREY = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.86, 0.87, 0.9);
const SOFT = rgb(0.955, 0.96, 0.97);
const RED = rgb(0.78, 0.16, 0.16);
const GREEN = rgb(0.06, 0.48, 0.36);
const WHITE = rgb(1, 1, 1);

const W = 595;
const H = 842;
const M = 30;

const fr = (iso?: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
const n0 = (v: number) => Math.round(v).toLocaleString('fr-FR').replace(/ | /g, ' ');
const n2 = (v: number) => v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, ' ');

/** Police chinoise (sous-ensemble WenQuanYi Zen Hei), chargée une fois à la demande ; absente dans la démo */
let cjkBytes: Promise<ArrayBuffer | null> | null = null;
function loadCjk(): Promise<ArrayBuffer | null> {
  cjkBytes ??= (async () => {
    try {
      const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
      const r = await fetch(`${base}fonts/wqy-zenhei-sc.ttf`);
      return r.ok ? await r.arrayBuffer() : null;
    } catch {
      return null;
    }
  })();
  return cjkBytes;
}

/** Caractères que la police latine standard sait écrire (WinAnsi) */
const LATIN_EXTRA = new Set([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ']);
const isLatin = (ch: string) => ch.charCodeAt(0) <= 0xff || LATIN_EXTRA.has(ch);

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  cjk: PDFFont | null;
}

/** Morceaux d'un texte : latin / chinois (police différente) */
function runs(text: string, f: PDFFont, fonts: Fonts): { t: string; font: PDFFont }[] {
  const out: { t: string; font: PDFFont }[] = [];
  for (const raw of text.replace(/ | /g, ' ').replace(/→/g, '->')) {
    const latin = isLatin(raw);
    const font = latin ? f : (fonts.cjk ?? f);
    const ch = latin || fonts.cjk ? raw : '';
    if (!ch) continue;
    const last = out[out.length - 1];
    if (last && last.font === font) last.t += ch;
    else out.push({ t: ch, font });
  }
  return out;
}
const widthOf = (text: string, size: number, f: PDFFont, fonts: Fonts) => runs(text, f, fonts).reduce((w, r) => w + r.font.widthOfTextAtSize(r.t, size), 0);

/** Texte (latin + chinois) ; align : gauche, droite ou centre autour de x */
function txt(page: PDFPage, fonts: Fonts, text: string, x: number, y: number, size: number, opts: { font?: PDFFont; color?: RGB; align?: 'left' | 'right' | 'center' } = {}) {
  const f = opts.font ?? fonts.regular;
  const w = widthOf(text, size, f, fonts);
  let cx = opts.align === 'right' ? x - w : opts.align === 'center' ? x - w / 2 : x;
  for (const r of runs(text, f, fonts)) {
    page.drawText(r.t, { x: cx, y, size, font: r.font, color: opts.color ?? INK });
    cx += r.font.widthOfTextAtSize(r.t, size);
  }
}

/** Découpe un texte en lignes d'au plus `width` points */
function wrap(text: string, width: number, size: number, f: PDFFont, fonts: Fonts, max = 3): string[] {
  const words = text.split(/(\s+)/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur + w;
    if (widthOf(next.trim(), size, f, fonts) <= width || !cur.trim()) cur = next;
    else {
      lines.push(cur.trim());
      cur = w.trimStart();
    }
  }
  if (cur.trim()) lines.push(cur.trim());
  if (lines.length > max) {
    const kept = lines.slice(0, max);
    kept[max - 1] = `${kept[max - 1].replace(/.{2}$/, '')}…`;
    return kept;
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Code-barres EAN-13

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** Modules (1 = barre) d'un EAN-13 valide, sinon null */
export function ean13Modules(ean: string): string | null {
  if (!/^\d{13}$/.test(ean)) return null;
  const d = [...ean].map(Number);
  const sum = d.slice(0, 12).reduce((t, v, i) => t + v * (i % 2 ? 3 : 1), 0);
  if ((10 - (sum % 10)) % 10 !== d[12]) return null;
  const par = PARITY[d[0]];
  const left = d
    .slice(1, 7)
    .map((v, i) => (par[i] === 'L' ? L[v] : G[v]))
    .join('');
  const right = d
    .slice(7)
    .map((v) => R[v])
    .join('');
  return `101${left}01010${right}101`;
}

function drawEan(page: PDFPage, fonts: Fonts, ean: string, x: number, y: number, w = 92, h = 22) {
  const mods = ean13Modules(ean);
  if (!mods) {
    if (!ean) return;
    txt(page, fonts, `EAN ${ean}`, x, y + 12, 7, { color: GREY });
    txt(page, fonts, /^\d{13}$/.test(ean) ? 'clé EAN invalide · 条码校验错误' : 'EAN non conforme · 条码格式错误', x, y + 3, 6.2, { font: fonts.bold, color: RED });
    return;
  }
  const quiet = 7;
  const mw = (w - quiet) / mods.length;
  const guard = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94]);
  for (let i = 0; i < mods.length; i++) {
    if (mods[i] !== '1') continue;
    const long = guard.has(i);
    page.drawRectangle({ x: x + quiet + i * mw, y: y + (long ? 0 : 6), width: mw, height: h - (long ? 0 : 6), color: INK });
  }
  // Chiffres : 1er à gauche, puis 6 + 6 sous les barres
  txt(page, fonts, ean[0], x, y + 1, 6.5);
  txt(page, fonts, ean.slice(1, 7), x + quiet + 3 * mw + 21 * mw, y + 1, 6.5, { align: 'center' });
  txt(page, fonts, ean.slice(7), x + quiet + 50 * mw + 21 * mw, y + 1, 6.5, { align: 'center' });
}

const CUR: Record<string, { label: string; sym: string }> = {
  CNY: { label: 'RMB (¥)', sym: '¥' },
  USD: { label: 'USD ($)', sym: '$' },
  EUR: { label: 'EUR (€)', sym: '€' },
};

/**
 * Bon de commande fournisseur : `pf` = la commande (proforma JONAS), `opts.signedBy` / `signedAt` = signature JONAS
 * quand la commande est confirmée ; `photos` = photo JPEG par produit (facultatif).
 */
export async function purchaseOrderDoc(
  pf: Proforma,
  ctx: PoContext,
  opts: { photos?: Map<string, Uint8Array>; signedBy?: string; signedAt?: string; signedRole?: string; balanceDays?: number; heading?: { title: string; status: string } } = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
    cjk: null,
  };
  const cjk = await loadCjk();
  if (cjk) {
    try {
      const fontkit = (await import('@pdf-lib/fontkit')).default;
      pdf.registerFontkit(fontkit);
      // Police entière : le sous-ensemble de pdf-lib perd des glyphes chinois (police déjà réduite à ~4 000 caractères)
      fonts.cjk = await pdf.embedFont(cjk);
    } catch {
      fonts.cjk = null;
    }
  }
  const c = ctx.company;
  const sup = ctx.supplier;
  const cur = pf.currency ?? 'EUR';
  const cu = CUR[cur] ?? { label: cur, sym: cur };
  const confirmed = !!opts.signedBy;
  const date = pf.order?.at.slice(0, 10) ?? pf.date;
  const po = pf.poNumber || pf.id;
  const port = sup.port || sup.city || '';
  const incoterm = `FOB${port ? ` · ${port}` : ''}`;
  const pages: PDFPage[] = [];

  // En-tête de page : bandeau, logo, titre
  const header = (page: PDFPage) => {
    page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: NAVY });
    page.drawRectangle({ x: 0, y: 0, width: W, height: 8, color: NAVY });
    // Logo : monogramme + raison sociale
    const name = (c.name || 'JONAS INTERNATIONAL').toUpperCase().split(/\s+/);
    page.drawRectangle({ x: M, y: H - 72, width: 24, height: 38, color: rgb(0.07, 0.07, 0.08) });
    txt(page, fonts, name[0][0] ?? 'J', M + 12, H - 64, 28, { font: fonts.bold, color: WHITE, align: 'center' });
    txt(page, fonts, name[0].split('').join(' '), M + 32, H - 52, 20, { color: INK });
    if (name.length > 1) txt(page, fonts, name.slice(1).join(' ').split('').join(' '), M + 33, H - 64, 6.5, { color: INK });
    txt(page, fonts, 'GLOBAL SOURCING · TRADING · SOLUTIONS', M + 33, H - 73, 4.8, { color: GREY });
    // Titre
    txt(page, fonts, opts.heading?.title ?? 'PURCHASE ORDER', W - M, H - 52, 21, { font: fonts.bold, color: NAVY, align: 'right' });
    const status = opts.heading ? opts.heading.status : confirmed ? 'BON DE COMMANDE ACHAT · 采购订单 · CONFIRMÉ 已确认' : 'BON DE COMMANDE ACHAT · 采购订单 · À CONFIRMER 待确认';
    txt(page, fonts, status, W - M, H - 66, 7.5, { font: fonts.bold, color: confirmed ? GREEN : NAVY, align: 'right' });
    if (pf.title) {
      const sw = widthOf(status, 7.5, fonts.bold, fonts);
      txt(page, fonts, `${pf.title.toUpperCase()} · `, W - M - sw, H - 66, 7.5, { font: fonts.bold, color: RED, align: 'right' });
    }
    txt(page, fonts, `N° ${po}  ·  ${fr(date)}`, W - M, H - 79, 8.5, { align: 'right' });
    page.drawLine({ start: { x: M, y: H - 88 }, end: { x: W - M, y: H - 88 }, thickness: 0.7, color: LINE });
  };
  const newPage = () => {
    const p = pdf.addPage([W, H]);
    header(p);
    pages.push(p);
    return p;
  };

  let page = newPage();
  let y = H - 98;

  // Cartouches (2 × 4)
  const cells: [string, string][] = [
    ['N° DE COMMANDE / 订单号', po],
    ['DATE / 日期', fr(date)],
    ['FOURNISSEUR / 供应商编号', sup.shortName || sup.id],
    ['CHARGEMENT PRÉVU / 装柜日期', fr(pf.etd)],
    ['INCOTERM / 贸易条款', incoterm],
    ['DEVISE / 币种', cu.label],
    ['ACOMPTE / 定金', pf.depositPct ? `${pf.depositPct} %` : '—'],
    ['DESTINATION / 目的地', 'France · 法国'],
  ];
  const cw = (W - 2 * M) / 4;
  cells.forEach(([l, v], i) => {
    const cx = M + (i % 4) * cw;
    const cy = y - Math.floor(i / 4) * 30;
    page.drawRectangle({ x: cx, y: cy - 30, width: cw, height: 30, color: SOFT, borderColor: LINE, borderWidth: 0.6 });
    txt(page, fonts, l, cx + 6, cy - 10, 5.6, { color: GREY });
    txt(page, fonts, v, cx + 6, cy - 23, 9.5, { font: fonts.bold });
  });
  y -= 72;

  // Acheteur / Fournisseur / Livrer à
  const bw = (W - 2 * M - 16) / 3;
  const boxes: [string, string, string[]][] = [
    ['ACHETEUR · BUYER · 买方', c.name || 'JONAS INTERNATIONAL', [[c.address, c.city].filter(Boolean).join(', '), [c.phone, c.email].filter(Boolean).join(' · '), c.website ?? ''].filter(Boolean)],
    [
      'FOURNISSEUR · SUPPLIER · 供应商',
      sup.name,
      [[sup.city, sup.country].filter(Boolean).join(', '), [sup.contact?.name, sup.contact?.phone].filter(Boolean).join(' · '), sup.contact?.email ?? ''].filter(Boolean),
    ],
    ['LIVRER À · SHIP TO · 收货方', c.name || 'JONAS INTERNATIONAL', [[c.address, c.city].filter(Boolean).join(', '), c.email ?? ''].filter(Boolean)],
  ];
  boxes.forEach(([head, title, lines], i) => {
    const bx = M + i * (bw + 8);
    page.drawRectangle({ x: bx, y: y - 78, width: bw, height: 78, borderColor: LINE, borderWidth: 0.6, color: WHITE });
    page.drawRectangle({ x: bx, y: y - 15, width: bw, height: 15, color: NAVY });
    txt(page, fonts, head, bx + 6, y - 10.5, 6.5, { font: fonts.bold, color: WHITE });
    txt(page, fonts, title, bx + 6, y - 29, 8.5, { font: fonts.bold });
    let ly = y - 41;
    for (const l of lines)
      for (const w of wrap(l, bw - 12, 6.8, fonts.regular, fonts, 2)) {
        txt(page, fonts, w, bx + 6, ly, 6.8, { color: GREY });
        ly -= 9;
      }
  });
  y -= 92;

  // Tableau
  // Bords gauches (texte) ; colonnes chiffrées : bord droit
  const X = { n: M + 4, photo: M + 16, ref: M + 62, sref: M + 160, name: M + 204, ctn: M + 368, pcb: M + 404, qty: M + 446, pu: M + 488, amt: W - M - 4 };
  const tableHead = () => {
    page.drawRectangle({ x: M, y: y - 24, width: W - 2 * M, height: 24, color: NAVY });
    const h = (t1: string, t2: string, x: number, align: 'left' | 'right' = 'left') => {
      txt(page, fonts, t1, x, y - 10, 6.4, { font: fonts.bold, color: WHITE, align });
      txt(page, fonts, t2, x, y - 19, 5.6, { color: rgb(0.8, 0.83, 0.9), align });
    };
    h('#', '', X.n);
    h('PHOTO', '图片', X.photo);
    h('RÉF. JONAS · EAN', '货号 · 条码', X.ref);
    h('RÉF. FOURN.', '贵司货号', X.sref);
    h('DÉSIGNATION', '品名', X.name);
    h('COLIS', '箱数', X.ctn, 'right');
    h('PCS/CTN', '每箱', X.pcb, 'right');
    h('QTÉ', '总数', X.qty, 'right');
    h(`P.U. ${cu.sym}`, '单价', X.pu, 'right');
    h(`MONTANT ${cu.sym}`, '金额', X.amt, 'right');
    y -= 24;
  };
  tableHead();

  const BOTTOM = 52;
  let totCtn = 0;
  let totPcs = 0;
  let totCbm = 0;
  let totKg = 0;
  let total = 0;
  const rows = [...pf.lines.map((l) => ({ l, cancelled: false })), ...(pf.cancelledLines ?? []).map((l) => ({ l: { productId: l.productId, qty: l.qty, price: l.price }, cancelled: true }))];
  for (const [i, { l, cancelled }] of rows.entries()) {
    const p = ctx.products.find((x) => x.id === l.productId);
    const name = p?.description?.fr?.split('\n')[0] && p.description.fr.length < 80 ? p.description.fr.split('\n')[0] : (p?.name ?? l.productId);
    const nameLines = wrap(p?.name ?? name, X.ctn - X.name - 34, 8, fonts.bold, fonts, 3);
    const en = p?.description?.en ? wrap(p.description.en.replace(/\s+/g, ' '), X.ctn - X.name - 34, 6.6, fonts.regular, fonts, 2) : [];
    const assort = p?.assortment?.length
      ? wrap(`混装（每箱）/ Assortiment : ${p.assortment.map((a) => `${a.name} ×${a.perCarton}`).join(', ')}`, X.ctn - X.name - 34, 6.2, fonts.italic, fonts, 2)
      : [];
    const textH = nameLines.length * 10 + en.length * 8 + assort.length * 8 + 8;
    const rowH = Math.max(64, textH + 10);
    if (y - rowH < BOTTOM) {
      page = newPage();
      y = H - 98;
      tableHead();
    }
    const top = y - 8;
    const pcb = p?.pcb || 0;
    const ctn = pcb ? l.qty / pcb : 0;
    const amount = l.qty * l.price;
    if (!cancelled) {
      totCtn += Math.ceil(ctn);
      totPcs += l.qty;
      totCbm += (p?.cbmCarton ?? 0) * ctn;
      totKg += (p?.weight ?? 0) * l.qty;
      total += amount;
    }
    const col = cancelled ? GREY : INK;
    txt(page, fonts, String(i + 1), X.n, top - 6, 8, { color: GREY });
    // Photo
    const jpg = p ? opts.photos?.get(p.id) : undefined;
    let drawn = false;
    if (jpg) {
      try {
        const img = await pdf.embedJpg(jpg);
        const k = Math.min(42 / img.width, 50 / img.height);
        page.drawImage(img, { x: X.photo + (42 - img.width * k) / 2, y: top - 50 + (50 - img.height * k) / 2, width: img.width * k, height: img.height * k });
        drawn = true;
      } catch {
        drawn = false;
      }
    }
    if (!drawn) page.drawRectangle({ x: X.photo, y: top - 50, width: 42, height: 50, color: SOFT, borderColor: LINE, borderWidth: 0.5 });
    // Réf. + code-barres
    txt(page, fonts, p?.ref ?? l.productId, X.ref, top - 7, 9.5, { font: fonts.bold, color: cancelled ? GREY : NAVY });
    if (p?.ean) drawEan(page, fonts, p.ean, X.ref, top - 44);
    txt(page, fonts, p?.supplierRef || '—', X.sref, top - 7, 7.5, { color: GREY });
    // Désignation
    let ty = top - 7;
    for (const t of nameLines) {
      txt(page, fonts, t, X.name, ty, 8, { font: fonts.bold, color: col });
      ty -= 10;
    }
    for (const t of en) {
      txt(page, fonts, t, X.name, ty, 6.6, { color: GREY });
      ty -= 8;
    }
    for (const t of assort) {
      txt(page, fonts, t, X.name, ty, 6.2, { font: fonts.italic, color: GREY });
      ty -= 8;
    }
    if (cancelled) txt(page, fonts, 'ANNULÉ · 已取消', X.name, ty - 2, 7, { font: fonts.bold, color: RED });
    // Chiffres
    txt(page, fonts, ctn ? (Number.isInteger(ctn) ? n0(ctn) : ctn.toFixed(1)) : '—', X.ctn, top - 7, 8, { align: 'right', color: col });
    txt(page, fonts, pcb ? n0(pcb) : '—', X.pcb, top - 7, 8, { align: 'right', color: col });
    txt(page, fonts, n0(l.qty), X.qty, top - 7, 8, { font: fonts.bold, align: 'right', color: col });
    txt(page, fonts, n2(l.price), X.pu, top - 7, 8, { align: 'right', color: col });
    txt(page, fonts, cancelled ? '—' : n2(amount), X.amt, top - 7, 8, { font: fonts.bold, align: 'right', color: col });
    if (cancelled) page.drawLine({ start: { x: X.ref, y: top - 4 }, end: { x: X.amt, y: top - 4 }, thickness: 0.6, color: RED });
    y -= rowH;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE });
  }

  // Conditions + totaux, puis signatures (sur une nouvelle page si besoin)
  if (y - 250 < BOTTOM) {
    page = newPage();
    y = H - 98;
  }
  y -= 14;
  // Acompte négocié (ex. après expédition partielle) : stocké en €, converti dans la devise de la commande
  const rate = cur === 'EUR' ? 1 : ctx.fx?.[cur];
  const deposit = pf.depositAmount !== undefined && rate ? pf.depositAmount / rate : (total * pf.depositPct) / 100;
  const balanceDays = opts.balanceDays ?? pf.balanceDays;
  const condW = 320;
  const conds = [
    `1. Prix ${incoterm} en ${cu.label}, fermes pour cette commande. 价格为${incoterm}价，本订单价格固定。`,
    `2. Chargement prévu le ${fr(pf.etd)}. 预计装柜日期：${pf.etd}。`,
    pf.depositPct
      ? `3. Paiement : ${pf.depositPct} % d’acompte à la commande, solde${balanceDays ? ` ${balanceDays} jours après départ (B/L)` : ' avant départ'}. 付款：定金${pf.depositPct}%，余款${balanceDays ? `提单后${balanceDays}天` : '装柜前'}支付。`
      : `3. Paiement : 100 %${balanceDays ? ` ${balanceDays} jours après départ (B/L)` : ' avant départ'}. 付款：${balanceDays ? `提单后${balanceDays}天` : '装柜前'}全额支付。`,
    '4. Emballages, étiquettes et codes-barres selon les fichiers validés par JONAS. 包装、标签和条码须按JONAS确认的文件生产。',
    '5. Toute modification (prix, quantité, délai, emballage) doit être validée par écrit. 任何变更须书面确认。',
  ];
  const condLines = conds.flatMap((t) => wrap(t, condW - 14, 7, fonts.regular, fonts, 4));
  const condH = Math.max(150, 24 + condLines.length * 10);
  page.drawRectangle({ x: M, y: y - condH, width: condW, height: condH, borderColor: LINE, borderWidth: 0.6, color: WHITE });
  page.drawRectangle({ x: M, y: y - 15, width: condW, height: 15, color: NAVY });
  txt(page, fonts, 'CONDITIONS · TERMS · 条款', M + 6, y - 10.5, 6.8, { font: fonts.bold, color: WHITE });
  let cy = y - 28;
  for (const t of condLines) {
    txt(page, fonts, t, M + 7, cy, 7);
    cy -= 10;
  }
  // Totaux
  const tx = M + condW + 12;
  const tw = W - M - tx;
  const trows: [string, string, boolean?][] = [
    ['Total colis / 总箱数', n0(totCtn)],
    ['Total pièces / 总件数', n0(totPcs)],
    ['Volume / 体积', `${n2(totCbm)} m³`],
    ['Poids brut / 毛重', `${n0(totKg)} kg`],
    [`TOTAL ${incoterm.split(' ')[0]} / 合计`, `${n2(total)} ${cu.sym}`, true],
    ['Acompte / 定金', `${n2(deposit)} ${cu.sym}`],
    ['RESTE À PAYER / 余款', `${n2(total - deposit)} ${cu.sym}`, true],
  ];
  let ry = y;
  for (const [l, v, strong] of trows) {
    page.drawRectangle({ x: tx, y: ry - 21, width: tw, height: 21, color: strong ? NAVY : SOFT, borderColor: LINE, borderWidth: 0.5 });
    txt(page, fonts, l, tx + 7, ry - 14, strong ? 7.6 : 7.2, { font: strong ? fonts.bold : fonts.regular, color: strong ? WHITE : INK });
    txt(page, fonts, v, tx + tw - 7, ry - 14, strong ? 9 : 8, { font: fonts.bold, color: strong ? WHITE : INK, align: 'right' });
    ry -= 21;
  }
  y -= Math.max(condH, 21 * trows.length) + 14;

  // Signatures : signé par JONAS → tampon de la société + paraphe, comme sur la proforma signée
  const sw = (W - 2 * M - 16) / 2;
  const SH = opts.signedBy ? 112 : 80;
  if (y - SH < BOTTOM) {
    page = newPage();
    y = H - 98;
  }
  const sigs: [string, string, string][] = [
    ['POUR L’ACHETEUR · BUYER · 买方', opts.signedBy ?? '', opts.signedAt ? `Date : ${fr(opts.signedAt)}` : 'Date : ____ / ____ / ________'],
    ['POUR LE FOURNISSEUR · SUPPLIER · 供应商（签字盖章）', sup.name, 'Date : ____ / ____ / ________'],
  ];
  sigs.forEach(([head, who, d], i) => {
    const sx = M + i * (sw + 16);
    page.drawRectangle({ x: sx, y: y - SH, width: sw, height: SH, borderColor: LINE, borderWidth: 0.6, color: WHITE });
    page.drawRectangle({ x: sx, y: y - 15, width: sw, height: 15, color: SOFT });
    txt(page, fonts, head, sx + 6, y - 10.5, 6.6, { font: fonts.bold, color: INK });
    if (i === 0 && opts.signedBy) {
      drawCompanyStamp(page, c, sx + 10, y - 82, fonts.regular, fonts.bold, pdfSafe, 0.62);
      page.drawSvgPath(signaturePath(opts.signedBy), { x: sx + sw - 104, y: y - 40, borderColor: SIGN_INK, borderWidth: 1.2, scale: 0.62 });
      if (opts.signedAt) txt(page, fonts, `Bon pour accord, le ${fr(opts.signedAt)}`, sx + sw - 8, y - 76, 7.4, { font: fonts.bold, color: INK, align: 'right' });
    }
    const sub = i === 0 && opts.signedBy && opts.signedRole ? `${who} · ${opts.signedRole}` : who;
    txt(page, fonts, sub, sx + 6, y - SH + 7, 7, { color: GREY });
    txt(page, fonts, d, sx + sw - 6, y - SH + 7, 7, { color: GREY, align: 'right' });
  });

  // Pied de page numéroté
  pages.forEach((pg, i) => {
    pg.drawLine({ start: { x: M, y: 36 }, end: { x: W - M, y: 36 }, thickness: 0.5, color: LINE });
    txt(pg, fonts, [c.name, [c.address, c.city].filter(Boolean).join(', ')].filter(Boolean).join(' · '), M, 26, 6.5, { color: GREY });
    txt(pg, fonts, [c.phone, c.email, c.website].filter(Boolean).join(' · '), M, 17, 6.5, { color: GREY });
    txt(pg, fonts, po, W - M, 26, 7, { font: fonts.bold, align: 'right' });
    txt(pg, fonts, `Page ${i + 1} / ${pages.length}`, W - M, 17, 6.5, { color: GREY, align: 'right' });
  });
  return pdf.save();
}
