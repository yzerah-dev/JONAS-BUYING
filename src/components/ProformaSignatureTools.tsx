import { useState } from 'react';
import { Handshake, Unlock, X } from 'lucide-react';
import { PROFORMA_STATUS_LABEL, signedVersion, useAuth, useStore } from '../data/store';
import type { Proforma } from '../data/types';
import { toast, backdrop } from './ui-shared';
import { fdate, money, num } from '../lib/format';

/**
 * « Retirer la signature » : signature posée par erreur (ex. par un traitement automatique).
 * Direction / Pilote, avec un motif ; la PI reste jointe (à signer de nouveau), la commande repasse « À signer » et se modifie directement.
 */
export function UnsignButton({ pf }: { pf: Proforma }) {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  if (!auth.allowed({ type: 'unsignProforma', id: pf.id, reason: 'motif' })) return null;
  return (
    <>
      <button type="button" className="btn sm" data-testid="pf-unsign-btn" onClick={() => setOpen(true)}>
        <Unlock size={14} /> Retirer la signature
      </button>
      {open && <UnsignDialog pf={pf} onClose={() => setOpen(false)} />}
    </>
  );
}

function UnsignDialog({ pf, onClose }: { pf: Proforma; onClose: () => void }) {
  const { dispatch } = useStore();
  const [reason, setReason] = useState('');
  const v = signedVersion(pf)!;
  const sig = v.signature;
  const open = (pf.changeRequests ?? []).filter((r) => r.status === 'pending').length;
  const ok = reason.trim().length >= 5;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    dispatch({ type: 'unsignProforma', id: pf.id, reason });
    toast(`${pf.id} : signature retirée, commande modifiable`);
    onClose();
  };
  return (
    <div className="palette-back" {...backdrop(onClose)}>
      <form className="card rc-dialog bk-dialog" role="dialog" aria-label={`Retirer la signature de ${pf.id}`} onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <header className="rc-head">
          <div>
            <h2>Retirer la signature de {pf.id}</h2>
            <span className="muted small">{pf.title}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={20} />
          </button>
        </header>
        <div className="bk-form" style={{ display: 'grid', gap: 10 }}>
          <div className="small">
            PI v{v.version} « {v.name} »{sig ? ` signée par ${sig.by}${sig.role ? ` (${sig.role})` : ''} le ${fdate(sig.date)}` : ' signée'}.
          </div>
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>
              Statut : {PROFORMA_STATUS_LABEL[pf.status]} → {PROFORMA_STATUS_LABEL.a_signer} ; prix et quantités de nouveau modifiables, sans avenant.
            </li>
            <li>La PI reste jointe : à signer de nouveau quand la commande est juste.</li>
            {open > 0 && <li>{open} avenant(s) / demande(s) en attente clos (sans objet).</li>}
            <li>Rien n'est envoyé au fournisseur.</li>
          </ul>
          <label>
            <span className="small bold">Motif (5 caractères minimum)</span>
            <input
              className="input"
              value={reason}
              autoFocus
              onChange={(e) => setReason(e.target.value)}
              aria-label="Motif du retrait de la signature"
              placeholder="Ex. signée par erreur par le traitement automatique"
            />
          </label>
        </div>
        <footer className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose}>
            Fermer
          </button>
          <button type="submit" className="btn primary" disabled={!ok}>
            <Unlock size={16} /> Retirer la signature
          </button>
        </footer>
      </form>
    </div>
  );
}

/**
 * « Accord du fournisseur reçu » : le fournisseur a accepté (ou refusé) des avenants hors portail (e-mail, WeChat…).
 * Direction / Pilote l'enregistrent pour lui, en disant comment l'accord a été reçu ; un avenant accepté s'applique à la ligne.
 */
export function SupplierAgreementButton({ pf }: { pf: Proforma }) {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const first = (pf.changeRequests ?? []).find((r) => r.status === 'pending' && r.side === 'jonas');
  if (!first || !auth.allowed({ type: 'decideLineChange', id: pf.id, requestId: first.id, accept: true, forSupplier: 'accord' })) return null;
  return (
    <>
      <button type="button" className="btn sm primary" data-testid="pf-agreement-btn" onClick={() => setOpen(true)}>
        <Handshake size={14} /> Accord du fournisseur reçu
      </button>
      {open && <AgreementDialog pf={pf} onClose={() => setOpen(false)} />}
    </>
  );
}

function AgreementDialog({ pf, onClose }: { pf: Proforma; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const pending = (pf.changeRequests ?? []).filter((r) => r.status === 'pending' && r.side === 'jonas');
  const [picked, setPicked] = useState<string[]>(pending.map((r) => r.id));
  const [note, setNote] = useState('');
  const cur = pf.currency ?? 'EUR';
  const ok = note.trim().length >= 3 && picked.length > 0;
  const decide = (accept: boolean) => {
    if (!ok) return;
    for (const id of picked) dispatch({ type: 'decideLineChange', id: pf.id, requestId: id, accept, forSupplier: note });
    toast(`${picked.length} avenant(s) ${accept ? 'accepté(s) et appliqué(s)' : 'refusé(s)'} pour le fournisseur`);
    onClose();
  };
  return (
    <div className="palette-back" {...backdrop(onClose)}>
      <form
        className="card rc-dialog bk-dialog"
        role="dialog"
        aria-label={`Accord du fournisseur reçu pour ${pf.id}`}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          decide(true);
        }}
      >
        <header className="rc-head">
          <div>
            <h2>Accord du fournisseur reçu</h2>
            <span className="muted small">
              {pf.id} · {pf.title}
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={20} />
          </button>
        </header>
        <div className="bk-form" style={{ display: 'grid', gap: 10 }}>
          <div className="small muted">Le fournisseur a répondu hors portail : enregistrez sa réponse pour lui. Un avenant accepté s'applique tout de suite à la ligne.</div>
          {pending.map((r) => {
            const ref = state.products.find((x) => x.id === r.productId)?.ref ?? r.productId;
            return (
              <label key={r.id} className="row small" style={{ gap: 8, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={picked.includes(r.id)}
                  onChange={(e) => setPicked((x) => (e.target.checked ? [...x, r.id] : x.filter((y) => y !== r.id)))}
                  aria-label={`Avenant ${ref}`}
                />
                <b>{ref}</b>
                <span>
                  {r.qty !== undefined && (r.qty === 0 ? `Produit annulé (${num(r.qtyBefore)} pcs → 0) · ` : `Qté ${num(r.qtyBefore)} → ${num(r.qty)} · `)}
                  {r.price !== undefined && `Prix ${money(r.priceBefore, cur)} → ${money(r.price, cur)} · `}« {r.reason} »
                </span>
              </label>
            );
          })}
          <label>
            <span className="small bold">Comment l'accord a été reçu (3 caractères minimum)</span>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Comment l'accord a été reçu" placeholder="Ex. e-mail de Pearl du 29/12" />
          </label>
        </div>
        <footer className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose}>
            Fermer
          </button>
          <button type="button" className="btn" disabled={!ok} onClick={() => decide(false)}>
            Refusé par le fournisseur
          </button>
          <button type="submit" className="btn primary" disabled={!ok}>
            <Handshake size={16} /> Accepté par le fournisseur
          </button>
        </footer>
      </form>
    </div>
  );
}
