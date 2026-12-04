import { ext } from './files';

const IMG = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);
const TXT = new Set(['txt', 'csv', 'json', 'xml', 'md', 'log']);

/** Ce que le navigateur sait afficher : PDF, image, texte ; sinon rien (fichier .ai, .psd, .xlsx…) */
export function viewKind(name: string, type = ''): 'pdf' | 'image' | 'text' | null {
  const e = ext(name);
  if (type === 'application/pdf' || e === 'pdf') return 'pdf';
  if (type.startsWith('image/') ? !/photoshop|illustrator|tiff/.test(type) : IMG.has(e)) return 'image';
  if (type.startsWith('text/') || TXT.has(e)) return 'text';
  return null;
}
