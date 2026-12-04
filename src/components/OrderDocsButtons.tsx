// En-tête de la proforma : bon de commande JONAS (PDF), proforma fournisseur signée et tamponnée, envoi des deux au fournisseur
import { useState } from 'react';
import { Download, FileSignature, Send } from 'lucide-react';
import { signedVersion, useAuth, useStore } from '../data/store';
import { remoteEnabled } from '../data/remote';
import type { Proforma } from '../data/types';
import { saveBlob } from '../lib/files';
import { mailRecipients, sendMailNow } from '../lib/mail/outbox';
import { proformaBestPdf, purchaseOrderPdf } from '../lib/proformaPdf';
import { toast } from './ui-shared';

export default function OrderDocsButtons({ pf }: { pf: Proforma }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [busy, setBusy] = useState('');
  const sup = state.suppliers.find((x) => x.id === pf.supplierId);
  if (!sup) return null;
  const ctx = { supplier: sup, products: state.products, company: state.settings.company, fx: state.settings.fx };
  const signed = !!signedVersion(pf);
  const hasPi = !!pf.versions?.length;
  const run = (k: string, f: () => Promise<unknown>) => async () => {
    setBusy(k);
    try {
      await f();
    } catch {
      toast('Document indisponible, réessayez.');
    } finally {
      setBusy('');
    }
  };
  const canSend = auth.can('proforma.edit') || auth.can('proforma.sign');
  return (
    <>
      <button
        className="btn"
        disabled={busy === 'po'}
        onClick={run('po', async () => saveBlob(await purchaseOrderPdf(pf, ctx), `${pf.poNumber || pf.id}_bon-de-commande${signed ? '-signe' : ''}.pdf`))}
      >
        <Download size={16} /> Bon de commande
      </button>
      {hasPi && (
        <button
          className="btn"
          disabled={busy === 'pi'}
          title={signed ? 'Proforma du fournisseur, signée et tamponnée par JONAS' : 'Proforma déposée par le fournisseur (pas encore signée)'}
          onClick={run('pi', async () => {
            const r = await proformaBestPdf(pf, ctx);
            await saveBlob(r.blob, r.name);
          })}
        >
          <FileSignature size={16} /> {signed ? 'Proforma signée' : 'Proforma fournisseur'}
        </button>
      )}
      {canSend && (
        <button
          className="btn"
          onClick={() => {
            if (!mailRecipients(sup).length) return toast(`${sup.shortName} n’a aucun contact avec e-mail : ajoutez-en un dans sa fiche (onglet Contacts).`);
            sendMailNow(state, { kind: signed ? 'signed' : 'order', supplierId: sup.id, proformaId: pf.id }, { remote: remoteEnabled(), log: (m) => dispatch({ type: 'logSupplierMail', ...m }) });
            toast(signed ? `Envoyé à ${sup.shortName} : bon de commande signé + proforma signée et tamponnée` : `Envoyé à ${sup.shortName} : bon de commande`);
          }}
        >
          <Send size={16} /> Envoyer la commande
        </button>
      )}
    </>
  );
}
