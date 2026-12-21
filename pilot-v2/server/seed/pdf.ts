/**
 * Petit générateur de PDF (une page, texte Helvetica) pour les documents d'exemple de la démo.
 * Chaque PDF porte la mention « EXEMPLE — DOCUMENT FICTIF ».
 */
const enc = (s: string) => {
  // WinAnsi (Latin-1) : suffisant pour le français ; les autres caractères deviennent « ? »
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out[i] = c === 0x2019 ? 0x92 : c === 0x2014 ? 0x97 : c === 0x2013 ? 0x96 : c === 0x203a ? 0x9b : c === 0x20ac ? 0x80 : c < 256 ? c : 63;
  }
  return out;
};
const esc = (s: string) => s.replace(/[\\()]/g, (m) => `\\${m}`);

export function tinyPdf(title: string, lines: string[]): Uint8Array {
  const body = [
    'BT /F1 9 Tf 0.75 0.1 0.1 rg 50 800 Td (EXEMPLE - DOCUMENT FICTIF DE DEMONSTRATION) Tj ET',
    `BT /F2 18 Tf 0.08 0.1 0.18 rg 50 760 Td (${esc(title)}) Tj ET`,
    ...lines.map((l, i) => `BT /F1 11 Tf 0.2 0.2 0.25 rg 50 ${725 - i * 18} Td (${esc(l)}) Tj ET`),
    '0.39 0.4 0.95 RG 2 w 50 745 m 545 745 l S',
  ].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${enc(body).length} >>\nstream\n${body}\nendstream`,
  ];
  const parts: Uint8Array[] = [];
  let size = 0;
  const push = (s: string) => {
    const b = enc(s);
    parts.push(b);
    size += b.length;
  };
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(size);
    push(`${i + 1} 0 obj\n${o}\nendobj\n`);
  });
  const xref = size;
  push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
