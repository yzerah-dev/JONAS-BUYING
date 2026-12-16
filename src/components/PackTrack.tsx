import { Check, Clock, MonitorSmartphone, Package, RotateCcw, Scissors } from 'lucide-react';
import { PACK_TRACK_LABELS, packTrack, trackStatus, type PackTrack } from '../data/store';
import type { Product } from '../data/types';

/** Rond + libellé d'un statut du pack */
const TRACK_LOOK: Record<PackTrack | 'diecut' | 'diecut_req', { cls: string; icon: typeof Check; label: string }> = {
  diecut: { cls: 'red', icon: Scissors, label: 'Die cut manquant' },
  diecut_req: { cls: 'orange', icon: Scissors, label: 'Die cut demandé' },
  a_faire: { cls: 'grey', icon: Package, label: PACK_TRACK_LABELS.a_faire },
  attente: { cls: 'orange', icon: Clock, label: 'En attente de validation' },
  a_refaire: { cls: 'red', icon: RotateCcw, label: PACK_TRACK_LABELS.a_refaire },
  valide: { cls: 'green', icon: Check, label: PACK_TRACK_LABELS.valide },
};

/** Rond seul (filtres) */
export function TrackRound({ k }: { k: PackTrack | 'diecut' | 'diecut_req' }) {
  const l = TRACK_LOOK[k];
  return (
    <span className={`trk ${l.cls}`}>
      <span className="trk-round">
        <l.icon size={20} strokeWidth={2.6} />
      </span>
    </span>
  );
}

/** Un gros rond avec son statut écrit */
export function TrackBadge({ k }: { k: PackTrack | 'diecut' }) {
  const l = TRACK_LOOK[k];
  return (
    <span className={`trk ${l.cls}`} data-k={k}>
      <span className="trk-round">
        <l.icon size={20} strokeWidth={2.6} />
      </span>
      <span className="trk-label">{l.label}</span>
    </span>
  );
}

/** Suivi du pack sur une ligne : statut du pack, et « Die cut manquant » s'il manque */
export default function PackTrackDots({ p }: { p: Product }) {
  const { dieCutMissing, status } = packTrack(p);
  return (
    <span className="trk-list" aria-label={`Suivi pack : ${[dieCutMissing ? 'Die cut manquant' : '', TRACK_LOOK[status].label].filter(Boolean).join(', ')}`}>
      <TrackBadge k={status} />
      {dieCutMissing && <TrackBadge k="diecut" />}
      {p.display && <DisplayBadge p={p} />}
    </span>
  );
}

/** Le produit a aussi un display : son statut à côté de celui du pack */
function DisplayBadge({ p }: { p: Product }) {
  const { status } = trackStatus(p, 'display');
  const l = TRACK_LOOK[status];
  return (
    <span className={`trk ${l.cls}`} data-k="display">
      <span className="trk-round">
        <MonitorSmartphone size={18} strokeWidth={2.4} />
      </span>
      <span className="trk-label">Display : {l.label.replace(/^Pack /, '').toLowerCase()}</span>
    </span>
  );
}
