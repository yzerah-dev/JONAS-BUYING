import { Check, Clock, MonitorSmartphone, Package, RotateCcw, Scissors } from 'lucide-react';
import { PACK_TRACK_LABELS, packTrack, packWaitingStep, supplierCanBeAsked, trackOf, trackStatus, trackWaitingStep, useStore, type PackTrack } from '../data/store';
import { VALIDATION_LABELS, type PackTarget, type Product, type ValidationStep } from '../data/types';
import { fdate } from '../lib/format';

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

/** Un gros rond avec son statut écrit (libellé et couleur précisés pour un pack en attente) */
export function TrackBadge({ k, label, title, cls }: { k: PackTrack | 'diecut'; label?: string; title?: string; cls?: string }) {
  const l = TRACK_LOOK[k];
  return (
    <span className={`trk ${cls ?? l.cls}`} data-k={k} title={title}>
      <span className="trk-round">
        <l.icon size={20} strokeWidth={2.6} />
      </span>
      <span className="trk-label">{label ?? l.label}</span>
    </span>
  );
}

/** Pack en attente : qui doit valider, et pourquoi rien n'arrive (fournisseur sans accès ni e-mail) */
function useWaiting(p: Product, step: ValidationStep | null, t: PackTarget) {
  const { state } = useStore();
  if (!step) return null;
  const v = trackOf(p, t).validations;
  if (step !== 'fournisseur') {
    return { label: `Attente validation ${VALIDATION_LABELS[step]}`, title: `À valider par : ${VALIDATION_LABELS[step]} (page Validation des packs)`, cls: 'orange' };
  }
  const sup = state.suppliers.find((x) => x.id === p.supplierId);
  const reach = supplierCanBeAsked(state, p.supplierId);
  const done = v.direction.date ? `Validé par la Direction le ${fdate(v.direction.date)}. ` : 'Validé par JONAS. ';
  if (!reach.account && !reach.email)
    return {
      label: 'Attente fournisseur · sans accès',
      title: `${done}À valider par ${sup?.name ?? 'le fournisseur'}, qui n'a ni accès à son espace ni adresse e-mail : il ne peut pas le valider. Ajoutez un contact e-mail ou un accès sur sa fiche.`,
      cls: 'red',
    };
  return {
    label: 'Attente validation fournisseur',
    title: `${done}À valider par ${sup?.name ?? 'le fournisseur'} dans son espace fournisseur${reach.account ? '' : " (pas encore d'accès : il est prévenu par e-mail)"}. Rien à valider côté JONAS.`,
    cls: 'orange',
  };
}

/** Suivi du pack sur une ligne : statut du pack, et « Die cut manquant » s'il manque */
export default function PackTrackDots({ p }: { p: Product }) {
  const { dieCutMissing, status } = packTrack(p);
  const waiting = useWaiting(p, packWaitingStep(p), trackWaitingStep(p, 'pack') ? 'pack' : 'display');
  return (
    <span className="trk-list" aria-label={`Suivi pack : ${[dieCutMissing ? 'Die cut manquant' : '', waiting?.label ?? TRACK_LOOK[status].label].filter(Boolean).join(', ')}`}>
      <TrackBadge k={status} label={waiting?.label} title={waiting?.title} cls={waiting?.cls} />
      {dieCutMissing && <TrackBadge k="diecut" />}
      {p.display && <DisplayBadge p={p} />}
    </span>
  );
}

/** Le produit a aussi un display : son statut à côté de celui du pack */
function DisplayBadge({ p }: { p: Product }) {
  const { status } = trackStatus(p, 'display');
  const l = TRACK_LOOK[status];
  const waiting = useWaiting(p, trackWaitingStep(p, 'display'), 'display');
  return (
    <span className={`trk ${waiting?.cls ?? l.cls}`} data-k="display" title={waiting?.title}>
      <span className="trk-round">
        <MonitorSmartphone size={18} strokeWidth={2.4} />
      </span>
      <span className="trk-label">Display : {(waiting?.label ?? l.label).replace(/^Pack /, '').toLowerCase()}</span>
    </span>
  );
}
