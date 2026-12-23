// Packing list finale d'un conteneur : lue par Claude (ou les colonnes d'un Excel), rapprochée des produits du conteneur,
// puis appliquée après vérification : quantités réellement expédiées, dimensions / CBM / poids des cartons sur les fiches.
import { useEffect, useState } from 'react';
import { Check, Loader2, Pin, RefreshCw } from 'lucide-react';
import { packingChanges, splitGaps, useAuth, useStore, type PackingItem } from '../data/store';
import type { Container } from '../data/types';
import { containerDocBlob } from '../lib/containerDocs';
import { extractProforma, matchProduct } from '../lib/proformaExtract';
import { factsOf } from '../lib/editLines';
import { toast, backdrop } from './ui-shared';

const PL = 'Packing List.xlsx';

export default function PackingListSync({ c, file, onDone }: { c: Container; file?: File | null; onDone?: () => void }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ items: PackingItem[]; unknown: string[] } | null>(null);
  const products = state.products.filter((p) => c.allocations.some((a) => a.productId === p.id));
  const allowed = products.length > 0 && auth.allowed({ type: 'applyPackingList', containerId: c.id, items: [{ productId: products[0].id, facts: {} }] });

  // silent : lecture automatique après dépôt — pas de message si le fichier n'est pas lisible
  const read = async (blob: Blob, name: string, silent = false) => {
    setBusy(true);
    try {
      const ext = await extractProforma(blob, blob.type, name, 'packing');
      if (!ext.lines.length) return silent ? undefined : toast('Packing list illisible : aucune ligne reconnue.');
      const byProduct = new Map<string, PackingItem>();
      const unknown: string[] = [];
      for (const l of ext.lines) {
        const m = matchProduct(l, products, products);
        if (!m.product || m.by === 'nom') {
          unknown.push(l.jonasRef || l.ref || l.name);
          continue;
        }
        const prev = byProduct.get(m.product.id);
        const facts = { ...(factsOf(l) ?? {}) };
        delete facts.supplierRef;
        byProduct.set(m.product.id, { productId: m.product.id, qty: (prev?.qty ?? 0) + (l.qty || 0) || undefined, facts: prev ? { ...facts, ...prev.facts } : facts });
      }
      setFound({ items: [...byProduct.values()], unknown });
    } catch {
      if (!silent) toast('Lecture de la packing list impossible pour le moment.');
    } finally {
      setBusy(false);
    }
  };

  // Packing list qui vient d'être déposée : lue tout de suite
  useEffect(() => {
    if (file && allowed) void read(file, file.name, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  if (!allowed || !c.docFiles?.[PL]) return null;
  const rows = found?.items.map((it) => ({ it, ref: state.products.find((p) => p.id === it.productId)?.ref ?? it.productId, d: packingChanges(state, c, it).diffs })) ?? [];
  const changed = rows.filter((r) => r.d.length);
  // Réf. absentes du conteneur : celles reconnues comme écart normal (note épinglée) ne sont plus signalées
  const { gaps, known } = splitGaps(c, found?.unknown ?? []);
  const close = () => (setFound(null), onDone?.());
  return (
    <>
      <button
        type="button"
        className="btn ctp-pl"
        disabled={busy}
        onClick={async () => {
          const x = await containerDocBlob(c, PL);
          if (x) await read(x.blob, x.name);
        }}
      >
        {busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} {busy ? 'Lecture de la packing list…' : 'Mettre à jour depuis la packing list'}
      </button>
      {found && (
        <div className="palette-back" {...backdrop(close)}>
          <div className="card rc-dialog bk-dialog" role="dialog" aria-label="Packing list finale" onMouseDown={(e) => e.stopPropagation()}>
            <header className="rc-head">
              <div>
                <h2>Packing list finale · {c.number ?? c.id}</h2>
                <span className="muted small">Écarts avec la proforma et les fiches : quantités réellement expédiées, carton (dimensions, CBM) et poids. Vérifiez puis appliquez.</span>
              </div>
            </header>
            {c.note && (
              <p className="ct-pin pad-x" title={c.note.text}>
                <Pin size={12} /> {c.note.text}
              </p>
            )}
            {changed.length ? (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Réf.</th>
                    <th>Changements</th>
                  </tr>
                </thead>
                <tbody>
                  {changed.map((r) => (
                    <tr key={r.it.productId}>
                      <td className="bold">{r.ref}</td>
                      <td className="small">{r.d.join(' · ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="pad">Aucun écart : la packing list correspond aux fiches et au conteneur.</p>
            )}
            {gaps.length > 0 && (
              <div className="small orange pad">
                Lignes non reconnues dans ce conteneur (à ajouter via « Modifier le contenu », ou à marquer comme écart normal) :
                <ul className="pl-gaps">
                  {gaps.map((g) => (
                    <li key={g}>
                      <b>{g}</b>
                      {auth.allowed({ type: 'setKnownGap', containerId: c.id, ref: g, on: true }) && (
                        <button
                          type="button"
                          className="btn sm pl-gap-btn"
                          onClick={() => {
                            dispatch({ type: 'setKnownGap', containerId: c.id, ref: g, on: true });
                            toast(`${g} : écart normal, il ne sera plus signalé sur ce conteneur`);
                          }}
                        >
                          <Check size={13} /> Écart normal
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {known.length > 0 && (
              <p className="small muted pad">
                Écarts normaux connus (non signalés) : <b>{known.join(', ')}</b>
              </p>
            )}
            <div className="row pad" style={{ justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={close}>
                Fermer
              </button>
              {changed.length > 0 && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    dispatch({ type: 'applyPackingList', containerId: c.id, items: changed.map((r) => r.it) });
                    toast(`Packing list appliquée : ${changed.length} produit(s) mis à jour`);
                    close();
                  }}
                >
                  Appliquer ({changed.length})
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
