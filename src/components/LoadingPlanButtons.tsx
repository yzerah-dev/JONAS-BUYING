import { useState } from 'react';
import { FileSpreadsheet, Send } from 'lucide-react';
import { useAuth, useStore } from '../data/store';
import { remoteEnabled } from '../data/remote';
import type { Container, Proforma } from '../data/types';
import { saveBlob } from '../lib/files';
import { globalLoadingPlanXlsx, globalPlanFileName, loadingPlanFileName, loadingPlanXlsx } from '../lib/loadingPlan';
import { mailRecipients, sendMailNow } from '../lib/mail/outbox';
import { toast } from './ui-shared';

/** Plan de chargement : télécharger l'Excel, l'envoyer au fournisseur par e-mail (Excel joint) */
export default function LoadingPlanButtons({ c, send = true }: { c: Container; send?: boolean }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const canSend = send && (auth.can('logistics.plan') || auth.can('proforma.edit')) && c.allocations.length > 0;
  const sup = state.suppliers.find((s) => s.id === c.supplierId);
  return (
    <div className="lp-btns">
      <button
        type="button"
        className="btn"
        disabled={busy || !c.allocations.length}
        onClick={async () => {
          setBusy(true);
          try {
            await saveBlob(await loadingPlanXlsx(state, c), loadingPlanFileName(c));
          } finally {
            setBusy(false);
          }
        }}
      >
        <FileSpreadsheet size={16} /> Plan de ce conteneur (Excel)
      </button>
      {canSend && sup && (
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            if (!mailRecipients(sup).length) return toast(`${sup.shortName} n’a aucun contact avec e-mail : ajoutez-en un dans sa fiche (onglet Contacts).`);
            sendMailNow(
              state,
              { kind: 'loading', supplierId: c.supplierId, containerId: c.id, proformaId: c.allocations[0]?.proformaId },
              { remote: remoteEnabled(), log: (m) => dispatch({ type: 'logSupplierMail', ...m }) },
            );
            toast(`Plan de chargement envoyé à ${sup.shortName}`);
          }}
        >
          <Send size={16} /> Envoyer ce conteneur au fournisseur
        </button>
      )}
    </div>
  );
}

/**
 * Plan de chargement global de la proforma : tous ses conteneurs dans un seul Excel (récapitulatif + une feuille
 * par conteneur), à télécharger ou à envoyer au fournisseur en un seul e-mail.
 */
export function GlobalPlanButtons({ pf, containers, send = true }: { pf: Proforma; containers: Container[]; send?: boolean }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const list = containers.filter((c) => c.allocations.length > 0);
  const canSend = send && (auth.can('logistics.plan') || auth.can('proforma.edit')) && list.length > 0;
  const sup = state.suppliers.find((x) => x.id === pf.supplierId);
  if (list.length < 1) return null;
  return (
    <div className="lp-btns lp-global">
      <button
        type="button"
        className="btn sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await saveBlob(await globalLoadingPlanXlsx(state, list, pf.id), globalPlanFileName(pf.id));
          } finally {
            setBusy(false);
          }
        }}
      >
        <FileSpreadsheet size={15} /> Plan global ({list.length} conteneur{list.length > 1 ? 's' : ''}) · Excel
      </button>
      {canSend && sup && (
        <button
          type="button"
          className="btn sm primary"
          onClick={() => {
            if (!mailRecipients(sup).length) return toast(`${sup.shortName} n’a aucun contact avec e-mail : ajoutez-en un dans sa fiche (onglet Contacts).`);
            sendMailNow(
              state,
              { kind: 'loading', supplierId: pf.supplierId, proformaId: pf.id, containerIds: list.map((c) => c.id) },
              { remote: remoteEnabled(), log: (m) => dispatch({ type: 'logSupplierMail', ...m }) },
            );
            toast(`Plan de chargement global (${list.length} conteneurs) envoyé à ${sup.shortName}`);
          }}
        >
          <Send size={15} /> Envoyer le plan global au fournisseur
        </button>
      )}
    </div>
  );
}
