// PDF de conformité : déclaration UE de conformité (modèle de la décision 768/2008/CE, annexe III) signée et tamponnée,
// et fiche de données de sécurité en 16 rubriques (REACH annexe II, règlement 2020/878).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Company } from '../data/types';
import { FDS_SECTIONS, GHS, H_PHRASES, P_PHRASES, lawOf, type EuDocData, type FdsData } from './compliance';
import { drawCompanyStamp, pdfSafe, signaturePath, SIGN_INK } from './pdfStamp';

const INK = rgb(0.1, 0.12, 0.16);
const GREY = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.82, 0.84, 0.87);
const ACCENT = rgb(0.06, 0.32, 0.45);
const RED = rgb(0.85, 0.1, 0.12);
const W = 595.28;
const H = 841.89;
const M = 50;

interface Fonts {
  r: PDFFont;
  b: PDFFont;
  i: PDFFont;
}

/** Mise en page simple : texte qui passe à la ligne et change de page tout seul */
class Writer {
  page: PDFPage;
  y = H - M;
  pdf: PDFDocument;
  f: Fonts;
  footer: string;
  constructor(pdf: PDFDocument, f: Fonts, footer: string) {
    this.pdf = pdf;
    this.f = f;
    this.footer = footer;
    this.page = this.newPage();
  }
  newPage() {
    const p = this.pdf.addPage([W, H]);
    this.page = p;
    this.y = H - M;
    return p;
  }
  need(h: number) {
    if (this.y - h < M + 20) this.newPage();
  }
  lines(s: string, size: number, font: PDFFont, width: number) {
    const out: string[] = [];
    for (const para of pdfSafe(s).split('\n')) {
      let cur = '';
      for (const w of para.split(/\s+/)) {
        const t = cur ? `${cur} ${w}` : w;
        if (font.widthOfTextAtSize(t, size) > width && cur) {
          out.push(cur);
          cur = w;
        } else cur = t;
      }
      out.push(cur);
    }
    return out;
  }
  text(s: string, o: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; x?: number; width?: number; gap?: number } = {}) {
    const size = o.size ?? 9.5;
    const font = o.font ?? this.f.r;
    const x = o.x ?? M;
    const lines = this.lines(s, size, font, o.width ?? W - x - M);
    for (const l of lines) {
      this.need(size + 3);
      this.page.drawText(l, { x, y: this.y - size, size, font, color: o.color ?? INK });
      this.y -= size + 3;
    }
    this.y -= o.gap ?? 2;
  }
  /** Libellé en gras + valeur sur la même ligne (la valeur passe à la ligne sous elle-même) */
  field(label: string, value: string, lw = 150) {
    const size = 9.5;
    const lines = this.lines(value || '—', size, this.f.r, W - M - (M + lw));
    this.need((size + 3) * lines.length);
    this.page.drawText(pdfSafe(label), { x: M, y: this.y - size, size, font: this.f.b, color: INK });
    for (const l of lines) {
      this.page.drawText(l, { x: M + lw, y: this.y - size, size, font: this.f.r, color: value ? INK : GREY });
      this.y -= size + 3;
    }
    this.y -= 3;
  }
  rule(color = LINE) {
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: W - M, y: this.y }, thickness: 0.7, color });
    this.y -= 8;
  }
  heading(s: string) {
    this.need(36);
    this.y -= 4;
    this.page.drawRectangle({ x: M, y: this.y - 17, width: W - 2 * M, height: 18, color: rgb(0.92, 0.95, 0.97) });
    const t = pdfSafe(s);
    const size = Math.min(10, (10 * (W - 2 * M - 12)) / this.f.b.widthOfTextAtSize(t, 10));
    this.page.drawText(t, { x: M + 6, y: this.y - 12.5, size, font: this.f.b, color: ACCENT });
    this.y -= 26;
  }
  footers() {
    const pages = this.pdf.getPages();
    pages.forEach((p, i) => {
      p.drawText(pdfSafe(this.footer), { x: M, y: 26, size: 7, font: this.f.r, color: GREY });
      const t = `${i + 1} / ${pages.length}`;
      p.drawText(t, { x: W - M - this.f.r.widthOfTextAtSize(t, 7), y: 26, size: 7, font: this.f.r, color: GREY });
    });
  }
}

async function fonts(pdf: PDFDocument): Promise<Fonts> {
  return { r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold), i: await pdf.embedFont(StandardFonts.HelveticaOblique) };
}

const frDate = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

export interface DocPdfInput {
  doc: EuDocData;
  company: Company;
  product: { ref: string; ean?: string; name: string };
  /** Signer et tamponner (sinon cadre de signature vide) */
  signed: boolean;
}

/** Déclaration UE de conformité */
export async function euDocPdf(x: DocPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const f = await fonts(pdf);
  const d = x.doc;
  const c = x.company;
  const w = new Writer(pdf, f, `${c.name} · Déclaration UE de conformité ${d.number ?? ''} · ${x.product.ref}`);
  pdf.setTitle(`Déclaration UE de conformité ${x.product.ref}`);
  w.text('DÉCLARATION UE DE CONFORMITÉ', { size: 17, font: f.b, color: ACCENT, gap: 0 });
  w.text('EU Declaration of Conformity', { size: 10, font: f.i, color: GREY, gap: 6 });
  if (d.number) w.field('N°', d.number, 60);
  w.rule();

  w.heading('1. Produit (modèle, type, lot ou n° de série)');
  w.field('Modèle / type', d.model || x.product.ref);
  w.field('Désignation', x.product.name);
  w.field('Référence JONAS', x.product.ref);
  if (x.product.ean) w.field('EAN', x.product.ean);

  w.heading('2. Nom et adresse du fabricant ou de son mandataire');
  if (d.issuer === 'fournisseur' && d.maker) {
    w.field('Fabricant', d.maker);
    if (d.makerAddress) w.field('Adresse', d.makerAddress);
    w.field('Importateur', [c.name, c.address, c.city].filter(Boolean).join(', '));
  } else {
    w.field('Fabricant', c.name);
    w.field('Adresse', [c.address, c.city].filter(Boolean).join(', '));
    if (c.vat) w.field('N° TVA', c.vat);
    if (c.email || c.phone) w.field('Contact', [c.email, c.phone].filter(Boolean).join(' · '));
    if (d.maker) w.field('Site de production', [d.maker, d.makerAddress].filter(Boolean).join(', '));
  }

  w.heading('3. Responsabilité');
  w.text('La présente déclaration de conformité est établie sous la seule responsabilité du fabricant.');

  w.heading('4. Objet de la déclaration');
  w.text(d.object || `${x.product.name} (réf. ${x.product.ref})`);

  w.heading('5. L’objet de la déclaration est conforme à la législation d’harmonisation de l’Union applicable');
  for (const k of d.laws ?? []) w.text(`•  ${lawOf(k)?.title ?? k}`, { x: M + 6 });

  w.heading('6. Normes harmonisées ou spécifications techniques appliquées');
  if (!(d.standards ?? []).length) w.text('—', { color: GREY });
  for (const s of d.standards ?? []) w.text(`•  ${s.ref}${s.title ? ` — ${s.title}` : ''}`, { x: M + 6 });

  if (d.notified) {
    w.heading('7. Organisme notifié');
    w.text(d.notified);
  }
  if (d.extra) {
    w.heading(d.notified ? '8. Informations supplémentaires' : '7. Informations supplémentaires');
    w.text(d.extra);
  }

  // Signature
  w.need(150);
  w.y -= 10;
  w.text(`Signé par et au nom de : ${c.name}`, { font: f.b });
  w.text(`${d.place || 'Paris'}, le ${frDate(d.date) || '—'}`);
  w.text(`${d.signer || '—'}${d.signerRole ? `, ${d.signerRole}` : ''}`);
  const boxY = w.y - 100;
  w.page.drawRectangle({ x: M, y: boxY, width: 300, height: 96, borderColor: LINE, borderWidth: 0.8 });
  if (x.signed && d.signer) {
    drawCompanyStamp(w.page, c, M + 12, boxY + 12, f.r, f.b, pdfSafe, 0.6);
    w.page.drawSvgPath(signaturePath(d.signer), { x: M + 190, y: boxY + 70, borderColor: SIGN_INK, borderWidth: 1.2, scale: 0.7 });
  } else w.page.drawText('Signature et cachet', { x: M + 8, y: boxY + 8, size: 7.5, font: f.i, color: GREY });
  w.y = boxY - 10;
  w.footers();
  return pdf.save();
}

export interface FdsPdfInput {
  fds: FdsData;
  company: Company;
  product: { ref: string; ean?: string; name: string };
}

/** Losange rouge de pictogramme SGH (code + libellé, sans l'image officielle) */
function ghs(p: PDFPage, f: Fonts, x: number, y: number, code: string) {
  const s = 26;
  p.drawSvgPath(`M ${s} 0 L ${2 * s} ${s} L ${s} ${2 * s} L 0 ${s} Z`, { x, y: y + 2 * s, borderColor: RED, borderWidth: 2.4, color: rgb(1, 1, 1) });
  const t = code.replace('GHS', '');
  p.drawText(t, { x: x + s - f.b.widthOfTextAtSize(t, 13) / 2, y: y + s - 4, size: 13, font: f.b, color: INK });
  const l = pdfSafe(GHS[code as keyof typeof GHS] ?? '');
  const lw = f.r.widthOfTextAtSize(l, 6.5);
  p.drawText(l, { x: x + s - lw / 2, y: y - 8, size: 6.5, font: f.r, color: GREY });
}

/** Fiche de données de sécurité (16 rubriques) */
export async function fdsPdf(x: FdsPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const f = await fonts(pdf);
  const d = x.fds;
  const c = x.company;
  const name = d.tradeName || x.product.name;
  const w = new Writer(pdf, f, `FDS ${name} · version ${d.version || '1.0'} du ${frDate(d.revision) || '—'} · ${c.name}`);
  pdf.setTitle(`FDS ${x.product.ref} ${name}`);
  w.text('FICHE DE DONNÉES DE SÉCURITÉ', { size: 17, font: f.b, color: ACCENT, gap: 0 });
  w.text('Conforme à l’annexe II du règlement (CE) n° 1907/2006 (REACH), modifiée par le règlement (UE) 2020/878', { size: 8.5, font: f.i, color: GREY, gap: 6 });
  w.field('Produit', `${name} (réf. ${x.product.ref})`, 110);
  w.field('Version', `${d.version || '1.0'} — révision du ${frDate(d.revision) || '—'}`, 110);
  w.rule();
  const sec = d.sections ?? {};
  const free = (n: number) => {
    const v = sec[String(n)]?.trim();
    w.text(v || 'Non renseigné — à compléter d’après la FDS du fabricant.', { color: v ? INK : GREY });
  };
  FDS_SECTIONS.forEach((title, i) => {
    const n = i + 1;
    w.heading(`RUBRIQUE ${n} : ${title}`);
    if (n === 1) {
      w.field('1.1 Identificateur', name);
      if (d.ufi) w.field('UFI', d.ufi);
      w.field('1.2 Utilisations identifiées', d.use || '—');
      if (d.usesAdvised) w.field('Usages déconseillés', d.usesAdvised);
      w.field('1.3 Fournisseur', [c.name, c.address, c.city, c.phone, c.email].filter(Boolean).join(', '));
      w.field('1.4 Appel d’urgence', d.emergency || '—');
    } else if (n === 2) {
      const pictos = d.pictos ?? [];
      const classified = (d.hazards ?? []).length || pictos.length || d.signal;
      w.field(
        '2.1 Classification',
        (d.hazards ?? []).length
          ? (d.hazards ?? []).join(', ')
          : classified
            ? 'Classé dangereux selon le règlement (CE) n° 1272/2008 (CLP) : voir 2.2'
            : 'Non classé dangereux selon le règlement (CE) n° 1272/2008 (CLP)',
      );
      w.text('2.2 Éléments d’étiquetage', { font: f.b });
      if (pictos.length) {
        w.need(80);
        pictos.forEach((p, k) => ghs(w.page, f, M + k * 66, w.y - 62, p));
        w.y -= 78;
      }
      if (d.signal) w.field('Mention d’avertissement', d.signal);
      for (const h of d.hazards ?? []) w.text(`${h} : ${H_PHRASES[h] ?? ''}`, { x: M + 6 });
      for (const p of d.precautions ?? []) w.text(`${p} : ${P_PHRASES[p] ?? ''}`, { x: M + 6 });
      w.field('2.3 Autres dangers', d.otherHazards || 'Aucun connu (PBT, vPvB, perturbateur endocrinien : non identifié par le fournisseur).');
    } else if (n === 3) {
      const ing = d.ingredients ?? [];
      if (!ing.length) w.text('Non renseigné — composition à obtenir du fabricant.', { color: GREY });
      else {
        const cols = [M, M + 210, M + 290, M + 370, M + 420];
        w.need(16);
        ['Substance', 'N° CAS', 'N° CE', '%', 'Classification CLP'].forEach((h, k) => w.page.drawText(h, { x: cols[k], y: w.y - 9, size: 8.5, font: f.b, color: INK }));
        w.y -= 14;
        for (const g of ing) {
          w.need(14);
          [g.name, g.cas ?? '', g.ec ?? '', g.pct ?? '', g.clp ?? ''].forEach((v, k) => {
            const max = (cols[k + 1] ?? W - M) - cols[k] - 4;
            let t = pdfSafe(v);
            while (t && f.r.widthOfTextAtSize(t, 8.5) > max) t = t.slice(0, -2) + '…';
            w.page.drawText(t, { x: cols[k], y: w.y - 9, size: 8.5, font: f.r, color: INK });
          });
          w.y -= 13;
        }
        w.y -= 4;
      }
    } else if (n === 14) {
      const t = d.transport ?? {};
      if (t.none) w.text('Non soumis à la réglementation du transport des marchandises dangereuses (ADR, IMDG, IATA).');
      else {
        w.field('14.1 N° ONU', t.un || '—');
        w.field('14.2 Désignation', t.name || '—');
        w.field('14.3 Classe', t.cls || '—');
        w.field('14.4 Groupe d’emballage', t.pg || '—');
        w.field('14.5 Dangers environnement', t.env ? 'Oui (matière dangereuse pour l’environnement)' : 'Non');
      }
    } else free(n);
  });
  w.y -= 6;
  w.text('Les informations de cette fiche reposent sur les données communiquées par le fabricant et sur l’état de nos connaissances à la date de révision.', {
    size: 8,
    font: f.i,
    color: GREY,
  });
  w.footers();
  return pdf.save();
}
