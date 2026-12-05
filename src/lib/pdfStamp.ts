// Tampon de la société et paraphe manuscrit : communs à la proforma signée et au bon de commande signé.
import { degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Company } from '../data/types';

/** Texte sûr pour les polices standard (WinAnsi) */
export const pdfSafe = (s: string) =>
  s
    .replace(/[→]/g, '->')
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/[^\x20-\x7e\u00a0-\u00ff€’‘“”–—…•·«»]/g, '?');

export const STAMP_BLUE = rgb(0.11, 0.25, 0.69);
export const SIGN_INK = rgb(0.05, 0.12, 0.45);

export /** Paraphe manuscrit stylisé, propre à chaque signataire */
function signaturePath(name: string) {
  let seed = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) % 1000) / 1000;
  let d = 'M 0 10';
  let x = 0;
  for (let i = 0; i < 7; i++) {
    const w = 10 + rnd() * 9;
    d += ` C ${x + w * 0.3} ${-6 - rnd() * 12} ${x + w * 0.7} ${22 + rnd() * 6} ${x + w} ${6 + rnd() * 8}`;
    x += w;
  }
  d += ` M ${x * 0.15} 18 L ${x * 0.95} 12`;
  return d;
}

/** Taille du tampon (pour réserver la place) */
export function stampSize(company: Company, font: PDFFont, bold: PDFFont, safe: (s: string) => string = (s) => s) {
  const lines = stampLines(company, font, bold);
  return { w: Math.max(150, ...lines.map((l) => l.f.widthOfTextAtSize(safe(l.t), l.size) + 26)), h: 18 + lines.reduce((s, l) => s + l.size + 5, 0) };
}

function stampLines(company: Company, font: PDFFont, bold: PDFFont) {
  return [
    { t: company.name || 'JONAS INTERNATIONAL', size: 14, f: bold },
    ...(company.address ? [{ t: company.address, size: 8.5, f: font }] : []),
    ...(company.city ? [{ t: company.city, size: 8.5, f: font }] : []),
    ...(company.vat ? [{ t: `N° TVA intracom. : ${company.vat}`, size: 8, f: bold }] : []),
  ];
}

/** Tampon : encre bleue, cadre double, texte centré, incliné de -4° autour du coin bas gauche (x, y) */
export function drawCompanyStamp(page: PDFPage, company: Company, x: number, y: number, font: PDFFont, bold: PDFFont, safe: (s: string) => string = (s) => s, scale = 1) {
  const lines = stampLines(company, font, bold).map((l) => ({ ...l, size: l.size * scale }));
  const sw = Math.max(150 * scale, ...lines.map((l) => l.f.widthOfTextAtSize(safe(l.t), l.size) + 26 * scale));
  const sh = 18 * scale + lines.reduce((s, l) => s + l.size + 5 * scale, 0);
  const a = (-4 * Math.PI) / 180;
  const at = (dx: number, dy: number) => ({ x: x + dx * Math.cos(a) - dy * Math.sin(a), y: y + dx * Math.sin(a) + dy * Math.cos(a) });
  const rot = degrees(-4);
  page.drawRectangle({ ...at(0, 0), width: sw, height: sh, borderColor: STAMP_BLUE, borderWidth: 2.2 * scale, rotate: rot, borderOpacity: 0.88 });
  page.drawRectangle({ ...at(4 * scale, 4 * scale), width: sw - 8 * scale, height: sh - 8 * scale, borderColor: STAMP_BLUE, borderWidth: 0.8, rotate: rot, borderOpacity: 0.88 });
  let dy = sh - 12 * scale;
  for (const l of lines) {
    dy -= l.size;
    const tw = l.f.widthOfTextAtSize(safe(l.t), l.size);
    page.drawText(safe(l.t), { ...at((sw - tw) / 2, dy), size: l.size, font: l.f, color: STAMP_BLUE, rotate: rot, opacity: 0.9 });
    dy -= 5 * scale;
  }
  return { w: sw, h: sh };
}
