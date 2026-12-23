// Intitulé d'une proforma : affiché sous le n°, modifiable par un acheteur ou le pilote (tracé dans l'historique).
// Proformas créées automatiquement : bandeau « à valider » et bouton « Valider la création auto ».
import { useState } from 'react';
import { BadgeCheck, Check, Pencil, Sparkles, X } from 'lucide-react';
import { TITLE_MAX, isAutoToValidate, useAuth, useStore, withoutAutoMark } from '../data/store';
import { isForwarder, isSupplier } from '../data/permissions';
import type { Proforma } from '../data/types';
import { fdate } from '../lib/format';
import { toast } from './ui-shared';

export default function ProformaTitle({ pf }: { pf: Proforma }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const [draft, setDraft] = useState<string | null>(null);
  const canEdit = auth.can('proforma.edit') && !isSupplier(auth.user) && !isForwarder(auth.user);
  const auto = isAutoToValidate(pf);
  const canValidate = auth.allowed({ type: 'validateAutoCreation', id: pf.id });
  const save = () => {
    if (draft === null) return;
    const action = { type: 'renameProforma' as const, id: pf.id, title: draft };
    if (draft.trim() === (pf.title ?? '').trim()) return setDraft(null);
    if (!auth.allowed(action)) return toast(draft.trim() ? `Intitulé trop long (${TITLE_MAX} caractères au plus).` : 'L’intitulé ne peut pas être vide.');
    dispatch(action);
    setDraft(null);
    toast('Intitulé enregistré');
  };
  return (
    <>
      <div className="pf-name row" style={{ gap: 8 }}>
        {draft === null ? (
          <>
            <span className={pf.title ? 'pf-name-text' : 'pf-name-text muted'} data-testid="pf-title">
              {pf.title || 'Sans intitulé'}
            </span>
            {canEdit && (
              <button type="button" className="btn ghost sm" onClick={() => setDraft(pf.title ?? '')} title="Modifier l’intitulé" aria-label="Modifier l’intitulé">
                <Pencil size={14} />
              </button>
            )}
            {pf.autoValidated && (
              <span className="small muted row" style={{ gap: 4 }}>
                <BadgeCheck size={14} /> Création auto validée par {pf.autoValidated.by} le {fdate(pf.autoValidated.at.slice(0, 10))}
              </span>
            )}
          </>
        ) : (
          <form
            className="row grow"
            style={{ gap: 6 }}
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <input
              className="input grow"
              aria-label="Intitulé de la proforma"
              value={draft}
              maxLength={TITLE_MAX}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setDraft(null)}
            />
            <button type="submit" className="btn primary sm" disabled={!draft.trim()}>
              <Check size={14} /> Enregistrer
            </button>
            <button type="button" className="btn sm" onClick={() => setDraft(null)}>
              <X size={14} /> Annuler
            </button>
          </form>
        )}
      </div>
      {auto && (
        <section className="card pad mb auto-banner" role="region" aria-label="Création auto à valider">
          <div className="row wrap" style={{ gap: 10 }}>
            <Sparkles size={18} className="orange" />
            <span className="grow">
              <b>Proforma créée automatiquement, à valider.</b> Vérifiez le fournisseur, les lignes et les dates, puis validez : la mention « création auto – à valider » est
              retirée de l’intitulé (« {withoutAutoMark(pf.title ?? '') || '—'} »).
            </span>
            {canValidate ? (
              <button
                type="button"
                className="btn primary sm"
                onClick={() => {
                  dispatch({ type: 'validateAutoCreation', id: pf.id });
                  toast('Création auto validée');
                }}
              >
                <BadgeCheck size={14} /> Valider la création auto
              </button>
            ) : (
              <span className="small muted">Validation : acheteur, pilote ou personne autorisée.</span>
            )}
          </div>
        </section>
      )}
    </>
  );
}
