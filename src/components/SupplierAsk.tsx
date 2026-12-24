// Demande au fournisseur : die cut, photos HD et informations manquantes à mettre à jour dans son espace JONAS BUYING.
// Un e-mail type par fournisseur (sa langue + anglais), avec pour chaque article ce qui lui manque ; aperçu avant l'envoi.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mail } from 'lucide-react';
import { SUPPLIER_ASK_KINDS, SUPPLIER_ASK_LABELS, reducer, supplierAskItems, useAuth, useStore } from '../data/store';
import type { Product, SupplierAskKind } from '../data/types';
import { fdate } from '../lib/format';
import { detectMailEvents, mailRecipients, prepareMail } from '../lib/mail/outbox';
import { askLine } from '../lib/mail/templates';
import { Dialog } from './QuoteDialogs';
import { toast } from './ui-shared';

const TITLE = 'Demander au fournisseur de mettre à jour dans son espace : die cut, photos HD et informations manquantes (e-mail type)';

/** Bouton « Demander die cut + photos HD » : visible s'il manque quelque chose sur au moins un article et que l'utilisateur peut demander */
export function SupplierAskButton({
  products,
  pfId,
  className = 'btn sm',
  label = 'Demander die cut + photos HD',
}: {
  products: Product[];
  pfId?: string;
  className?: string;
  label?: string;
}) {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const kinds = SUPPLIER_ASK_KINDS;
  if (!products.length || !auth.allowed({ type: 'askSupplierInfo', productIds: products.map((p) => p.id), what: kinds, pfId })) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} title={TITLE}>
        <Mail size={14} /> {label}
      </button>
      {open && createPortal(<SupplierAskDialog products={products} pfId={pfId} kinds={kinds} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function SupplierAskDialog({ products, pfId, kinds, onClose }: { products: Product[]; pfId?: string; kinds: SupplierAskKind[]; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  // Articles concernés par chaque demande (photos : ceux sans photo)
  const count = useMemo(() => {
    const c = Object.fromEntries(kinds.map((k) => [k, 0])) as Record<SupplierAskKind, number>;
    for (const p of products) for (const i of supplierAskItems(state, p, { what: kinds })) c[i.kind]++;
    return c;
  }, [state, products, kinds]);
  const [what, setWhat] = useState<SupplierAskKind[]>(() => kinds.filter((k) => count[k] > 0));
  const [photosAll, setPhotosAll] = useState(false);
  const rows = useMemo(
    () => products.map((p) => ({ p, items: what.length ? supplierAskItems(state, p, { what, photosAll }) : [] })).filter((r) => r.items.length),
    [state, products, what, photosAll],
  );
  const action = useMemo(
    () => ({
      type: 'askSupplierInfo' as const,
      productIds: rows.map((r) => r.p.id),
      what: SUPPLIER_ASK_KINDS.filter((k) => what.includes(k)),
      photosAll: photosAll || undefined,
      pfId,
    }),
    [rows, what, photosAll, pfId],
  );
  const ok = rows.length > 0 && auth.allowed(action);
  // Un e-mail par fournisseur : destinataires
  const bySupplier = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.p.supplierId, (m.get(r.p.supplierId) ?? 0) + 1);
    return [...m].map(([id, n]) => {
      const sup = state.suppliers.find((x) => x.id === id);
      return { id, n, name: sup?.name ?? id, to: sup ? mailRecipients(sup) : [] };
    });
  }, [rows, state.suppliers]);
  // Aperçu : l'e-mail exact qui partira (premier fournisseur)
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  useEffect(() => {
    let live = true;
    setPreview(null);
    if (!ok) return;
    const next = reducer(state, action);
    const ev = detectMailEvents(state, next).find((e) => e.kind === 'infos');
    if (ev)
      prepareMail(next, ev)
        .then((m) => live && setPreview({ subject: m.subject, html: m.html }))
        .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [state, action, ok]);
  const toggle = (k: SupplierAskKind, on: boolean) => setWhat((w) => (on ? [...w, k] : w.filter((x) => x !== k)));
  const send = () => {
    if (!ok) return;
    dispatch(action);
    toast(`Demande au fournisseur enregistrée : ${bySupplier.length} e-mail(s) préparé(s) pour ${rows.length} article(s)`);
    onClose();
  };
  return (
    <Dialog
      title="Demander au fournisseur : die cut, photos HD, informations"
      className="ska-dialog"
      sub={`${products.length} article(s) — le fournisseur met à jour dans son espace JONAS BUYING ce qui manque sur chaque article`}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="button" className="btn primary" disabled={!ok} onClick={send}>
            <Mail size={14} /> Envoyer la demande ({bySupplier.length} e-mail{bySupplier.length > 1 ? 's' : ''})
          </button>
        </>
      }
    >
      <fieldset className="ska-kinds">
        <legend className="small bold">À demander</legend>
        {kinds.map((k) => (
          <label key={k} className={`ska-kind ${count[k] || (k === 'photos' && photosAll) ? '' : 'muted'}`}>
            <input type="checkbox" checked={what.includes(k)} disabled={!count[k] && !(k === 'photos' && photosAll)} onChange={(e) => toggle(k, e.target.checked)} />
            {SUPPLIER_ASK_LABELS[k]} <small className="muted">({k === 'photos' && photosAll ? products.length : count[k]})</small>
          </label>
        ))}
        {kinds.includes('photos') && (
          <label className="ska-kind">
            <input
              type="checkbox"
              checked={photosAll}
              onChange={(e) => {
                setPhotosAll(e.target.checked);
                if (e.target.checked && !what.includes('photos')) toggle('photos', true);
              }}
            />
            Photos HD aussi pour les articles qui ont déjà une photo
          </label>
        )}
      </fieldset>

      {rows.length ? (
        <div className="ska-list" role="table" aria-label="Articles et informations demandées">
          {rows.map(({ p, items }) => (
            <div key={p.id} className="ska-row" role="row">
              <b role="cell">{p.ref}</b>
              <span role="cell" className="ska-name">
                {p.name}
                <small className="muted">{askLine(items, 'fr')}</small>
              </span>
              <small role="cell" className="muted">
                {p.infoAsked ? `Déjà demandé le ${fdate(p.infoAsked.at.slice(0, 10))} (${p.infoAsked.by})` : ''}
              </small>
            </div>
          ))}
        </div>
      ) : (
        <p className="small muted">Rien à demander : ces articles ont déjà ce qui est coché.</p>
      )}

      {bySupplier.map((s) => (
        <p key={s.id} className={`small ${s.to.length ? '' : 'orange'}`}>
          {s.to.length
            ? `E-mail à ${s.name} (${s.to.map((x) => x.email).join(', ')}) : ${s.n} article(s).`
            : `${s.name} : aucun contact avec une adresse e-mail. Ajoutez-en une sur la fiche du fournisseur, sinon l’e-mail ne partira pas.`}
        </p>
      ))}

      {preview && (
        <details className="ska-preview">
          <summary className="small bold">Aperçu de l’e-mail : {preview.subject}</summary>
          <iframe title="Aperçu de l’e-mail au fournisseur" sandbox="" srcDoc={preview.html} />
        </details>
      )}
    </Dialog>
  );
}
