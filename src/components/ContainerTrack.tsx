import type { KeyboardEvent, MouseEvent } from 'react';
import { Radar } from 'lucide-react';
import { containerTracking } from '../lib/containerTracking';
import { toast } from './ui-shared';

/**
 * Lien « Suivre » d'un conteneur : ouvre la page de suivi de la compagnie maritime dans un nouvel onglet
 * et copie le numéro (à coller si la page ne le reprend pas). Rien à suivre sans numéro au format conteneur.
 * `compact` : version courte pour la carte de la liste ; sinon bouton avec le nom de la compagnie
 * et, si le chiffre de contrôle ne correspond pas, l'alerte « N° à vérifier » (fiche du conteneur seulement).
 */
export default function ContainerTrack({ number, carrier, compact = false }: { number?: string; carrier?: string; compact?: boolean }) {
  const tr = containerTracking(number, carrier);
  if (!tr) return null;
  const stop = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();
  const open = (e: MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(tr.number).catch(() => undefined);
    toast(
      tr.needsPaste
        ? `${tr.number} copié : collez-le dans la page de suivi ${tr.carrier ?? ''}`.trim()
        : `Suivi de ${tr.number} ouvert${tr.carrier ? ` sur ${tr.carrier}` : ''} (numéro copié)`,
    );
  };
  return (
    <span className="ct-track-wrap">
      <a
        className={compact ? 'ct-track' : 'btn sm'}
        href={tr.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={open}
        onKeyDown={stop}
        aria-label={`${tr.label} : ${tr.number}`}
        title={`${tr.label} : ${tr.number}${tr.needsPaste ? ' (numéro copié, à coller dans la page)' : ''}`}
      >
        <Radar size={compact ? 13 : 14} /> {compact ? 'Suivre' : tr.label}
      </a>
      {!tr.valid && !compact && (
        <span className="ct-track-bad" title="Le chiffre de contrôle du numéro ne correspond pas : faute de frappe probable, vérifier sur le BL">
          N° à vérifier
        </span>
      )}
    </span>
  );
}
