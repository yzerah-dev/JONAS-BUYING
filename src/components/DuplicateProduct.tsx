import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { canCancelLines, canEditProduct, currentUser, nextJonasCodes, roundToCarton, useStore, validEan } from '../data/store';
import type { Product, Proforma } from '../data/types';
import { money, num } from '../lib/format';
import { Dialog } from './QuoteDialogs';
import { toast } from './ui-shared';

/**
 * Dupliquer un produit : la copie reçoit la référence JONAS et le code-barres EAN-13 suivants de la série (modifiables).
 * La fiche est reprise ; développement, pack, stock et discussion repartent à zéro.
 */
export default function DuplicateProduct({ p, pf, onClose }: { p: Product; /** Ouvert depuis une proforma : la copie peut y être ajoutée */ pf?: Proforma; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const navigate = useNavigate();
  const [code] = useState(() => nextJonasCodes(state, p.supplierId, 1)[0]);
  const [name, setName] = useState(`${p.name} (copie)`);
  const [ref, setRef] = useState(code.ref);
  const [ean, setEan] = useState(code.ean);
  // Proforma pas encore signée : la copie y est ajoutée (même prix, quantité modifiable)
  const line = pf?.lines.find((l) => l.productId === p.id);
  const canAdd = !!pf && !!line && pf.status === 'a_signer' && canCancelLines(currentUser(state), pf);
  const [addToPf, setAddToPf] = useState(canAdd);
  const [qty, setQty] = useState(String(line?.qty ?? ''));
  // Quantité arrondie au colis supérieur (même colisage que le produit d'origine)
  const typed = Number(qty.replace(/\D/g, '')) || 0;
  const n = roundToCarton(typed, p.pcb);
  const r = ref.trim().toUpperCase();
  const e = ean.replace(/\D/g, '');
  const refTaken = state.products.some((x) => x.id === r || x.ref === r);
  const eanTaken = state.products.some((x) => x.ean === e);
  const eanBad = !validEan(e);
  const adding = canAdd && addToPf;
  const ok = !!r && !!name.trim() && !refTaken && !eanTaken && !eanBad && (!adding || n > 0);
  const go = () => {
    if (!ok) return;
    dispatch({ type: 'duplicateProduct', id: p.id, ref: r, ean: e, name });
    if (adding) {
      dispatch({ type: 'addProformaLines', id: pf!.id, lines: [{ productId: r, qty: n, price: line!.price }] });
      toast(`Produit dupliqué : ${r} créé (EAN ${e}) et ajouté à ${pf!.id} (${num(n)} pcs)`);
      onClose();
      return;
    }
    toast(`Produit dupliqué : ${r} créé (EAN ${e})`);
    onClose();
    if (!pf) navigate(`/produits/${r}`);
  };
  return (
    <Dialog
      title="Dupliquer le produit"
      sub={`${p.ref} · ${p.name}`}
      onClose={onClose}
      foot={
        <>
          <span>Nouvelle réf. et nouveau code-barres</span>
          <button type="button" className="btn ghost" onClick={onClose}>
            Annuler
          </button>
          <button type="button" className="btn primary" disabled={!ok} onClick={go}>
            <Copy size={16} /> Dupliquer
          </button>
        </>
      }
    >
      <p className="small muted bk-wide">
        La copie reprend la fiche (marque, fournisseur, textes, photos, prix, colisage, assortiment). Le développement, le pack, le stock et la discussion repartent à zéro.
      </p>
      <label className="bk-wide">
        <span>Désignation</span>
        <input className="input" value={name} onChange={(ev) => setName(ev.target.value)} autoFocus />
      </label>
      <label>
        <span>Nouvelle réf. JONAS</span>
        <input className="input" value={ref} onChange={(ev) => setRef(ev.target.value)} aria-invalid={refTaken || !r} />
        {refTaken && <small className="red">Référence déjà utilisée</small>}
      </label>
      <label>
        <span>Nouveau code-barres EAN-13</span>
        <input className="input" inputMode="numeric" value={ean} onChange={(ev) => setEan(ev.target.value)} aria-invalid={eanBad || eanTaken} />
        {eanBad ? <small className="red">EAN invalide (13 chiffres, clé de contrôle)</small> : eanTaken ? <small className="red">Code-barres déjà utilisé</small> : null}
      </label>
      {canAdd && (
        <>
          <label className="row bk-wide" style={{ gap: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={addToPf} onChange={(ev) => setAddToPf(ev.target.checked)} />
            <span>
              Ajouter la copie à la proforma {pf!.id} (prix {money(line!.price, pf!.currency ?? 'EUR')})
            </span>
          </label>
          {addToPf && (
            <label>
              <span>Quantité sur la proforma (pièces)</span>
              <input className="input" inputMode="numeric" value={qty} onChange={(ev) => setQty(ev.target.value)} onBlur={() => n && n !== typed && setQty(String(n))} />
              {p.pcb > 1 && n > 0 && (
                <small className={n !== typed ? 'orange bold' : 'muted'}>
                  {n !== typed ? `Arrondi au colis supérieur : ${num(n)} pcs (${num(n / p.pcb)} colis de ${p.pcb})` : `${num(n / p.pcb)} colis de ${p.pcb} pcs`}
                </small>
              )}
            </label>
          )}
        </>
      )}
      {pf && !canAdd && <p className="small muted bk-wide">La proforma {pf.id} est signée : la copie est créée au catalogue, sans être ajoutée à la proforma.</p>}
    </Dialog>
  );
}

/** Sur une ligne de proforma : « Dupliquer » ce produit (la copie peut être ajoutée à la proforma non signée) */
export function LineDuplicateButton({ pf, p, compact }: { pf: Proforma; p: Product; compact?: boolean }) {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  if (!canEditProduct(currentUser(state))) return null;
  return (
    // Les clics ne doivent pas ouvrir la fiche (ligne / carte cliquable)
    <span onClick={(ev) => ev.stopPropagation()} onMouseDown={(ev) => ev.stopPropagation()} style={{ display: 'contents' }}>
      <button
        type="button"
        className={`btn sm pfl-dup${compact ? ' compact' : ''}`}
        title={`Dupliquer ${p.ref} (nouvelle réf., nouveau code-barres)`}
        aria-label={`Dupliquer le produit ${p.ref}`}
        onClick={() => setOpen(true)}
      >
        <Copy size={14} /> Dupliquer
      </button>
      {open && <DuplicateProduct p={p} pf={pf} onClose={() => setOpen(false)} />}
    </span>
  );
}
