import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { nextJonasCodes, useStore, validEan } from '../data/store';
import type { Product } from '../data/types';
import { Dialog } from './QuoteDialogs';
import { toast } from './ui-shared';

/**
 * Dupliquer un produit : la copie reçoit la référence JONAS et le code-barres EAN-13 suivants de la série (modifiables).
 * La fiche est reprise ; développement, pack, stock et discussion repartent à zéro.
 */
export default function DuplicateProduct({ p, onClose }: { p: Product; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const navigate = useNavigate();
  const [code] = useState(() => nextJonasCodes(state, p.supplierId, 1)[0]);
  const [name, setName] = useState(`${p.name} (copie)`);
  const [ref, setRef] = useState(code.ref);
  const [ean, setEan] = useState(code.ean);
  const r = ref.trim().toUpperCase();
  const e = ean.replace(/\D/g, '');
  const refTaken = state.products.some((x) => x.id === r || x.ref === r);
  const eanTaken = state.products.some((x) => x.ean === e);
  const eanBad = !validEan(e);
  const ok = !!r && !!name.trim() && !refTaken && !eanTaken && !eanBad;
  const go = () => {
    if (!ok) return;
    dispatch({ type: 'duplicateProduct', id: p.id, ref: r, ean: e, name });
    toast(`Produit dupliqué : ${r} créé (EAN ${e})`);
    onClose();
    navigate(`/produits/${r}`);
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
    </Dialog>
  );
}
