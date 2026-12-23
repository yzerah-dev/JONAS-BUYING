import type { SyntheticEvent } from 'react';
import { ChevronDown, UserPlus } from 'lucide-react';
import { UNASSIGNED, useAuth, useStore } from '../data/store';
import type { Product } from '../data/types';
import { initials } from '../lib/format';
import { designerColor, toast } from './ui-shared';
import { useDesigners } from '../lib/designers';

/** « Affecter à : [ABIR] [ALEX PANDA] [ROLAND] [À attribuer] » : un clic affecte tous les produits sélectionnés */
export default function AssignDesigner({ ids, onDone, dark }: { ids: string[]; onDone?: () => void; dark?: boolean }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const designers = useDesigners();
  if (!auth.can('pack.assign') || !ids.length) return null;
  const assign = (d: string) => {
    const ok = ids.filter((id) => auth.allowed({ type: 'reassignPack', productId: id, designer: d }));
    ok.forEach((id) => dispatch({ type: 'reassignPack', productId: id, designer: d }));
    toast(d === UNASSIGNED ? `${ok.length} pack${ok.length > 1 ? 's' : ''} remis « À attribuer »` : `${ok.length} pack${ok.length > 1 ? 's' : ''} affecté${ok.length > 1 ? 's' : ''} à ${d}`);
    onDone?.();
  };
  const current = new Set(ids.map((id) => state.products.find((p) => p.id === id)?.pack.designer));
  return (
    <div className={`asg ${dark ? 'dark' : ''}`} role="group" aria-label="Affecter au designer">
      <span className="asg-lbl">
        <UserPlus size={15} /> Affecter à :
      </span>
      {[...designers, UNASSIGNED].map((d) => (
        <button key={d} type="button" className={`asg-btn ${current.size === 1 && current.has(d) ? 'cur' : ''}`} onClick={() => assign(d)} aria-label={`Affecter à ${d}`}>
          <span className="dev-avatar" style={{ background: designerColor(d) }}>
            {d === UNASSIGNED ? '?' : initials(d)}
          </span>
          {d}
        </button>
      ))}
    </div>
  );
}

/**
 * Designer d'un pack, en clair (pastille initiales + nom). Qui peut affecter les packs le change sur place :
 * la pastille ouvre la liste des designers (sans ouvrir le pack).
 */
export function DesignerPick({ p }: { p: Product }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const designers = useDesigners();
  const d = p.pack.designer || UNASSIGNED;
  const none = d === UNASSIGNED;
  const face = (
    <>
      <span className="dev-avatar" style={{ background: designerColor(d) }} aria-hidden="true">
        {none ? '?' : initials(d)}
      </span>
      <span className="dpk-name">{d}</span>
    </>
  );
  if (!auth.can('pack.assign'))
    return (
      <span className={`dpk ${none ? 'none' : ''}`} title={`Designer : ${d}`}>
        {face}
      </span>
    );
  const opts = [...new Set([...designers, d])].filter((x) => x && x !== UNASSIGNED);
  // Choisir un designer ne doit ni ouvrir le pack ni lancer un glisser-déposer de la ligne
  const stop = (e: SyntheticEvent) => e.stopPropagation();
  return (
    <span className={`dpk edit ${none ? 'none' : ''}`} title="Changer de designer" onClick={stop} onKeyDown={stop} onDragStart={(e) => (e.preventDefault(), e.stopPropagation())}>
      {face}
      <ChevronDown size={13} aria-hidden="true" />
      <select
        aria-label={`Designer ${p.ref}`}
        value={d}
        onChange={(e) => {
          const to = e.target.value;
          if (!auth.allowed({ type: 'reassignPack', productId: p.id, designer: to })) return toast('Affectation refusée.');
          dispatch({ type: 'reassignPack', productId: p.id, designer: to });
          toast(to === UNASSIGNED ? `${p.ref} : pack remis « À attribuer »` : `${p.ref} : pack affecté à ${to}`);
        }}
      >
        {opts.map((x) => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
        <option value={UNASSIGNED}>{UNASSIGNED}</option>
      </select>
    </span>
  );
}
