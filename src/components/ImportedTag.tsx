import { Download } from 'lucide-react';
import type { ImportTag } from '../data/types';
import { fdate } from '../lib/format';

/** Tag « Importé » : donnée reprise d'un ancien fichier (tableau de suivi, ERP TCI) */
export default function ImportedTag({ tag, small }: { tag?: ImportTag; small?: boolean }) {
  if (!tag) return null;
  const label = `Importé depuis ${tag.source} le ${fdate(tag.at)}`;
  return (
    <span className={`pill grey imp-tag${small ? ' sm' : ''}`} title={label} aria-label={label}>
      <Download size={small ? 10 : 12} /> Importé
    </span>
  );
}
