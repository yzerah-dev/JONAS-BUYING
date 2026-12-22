import { useState } from 'react';
import { AlertTriangle, Send } from 'lucide-react';
import { byId, useStore } from '../data/store';
import { remoteEnabled } from '../data/remote';
import type { Quotation } from '../data/types';
import { mailRecipients, sendMailNow, supplierLang } from '../lib/mail/outbox';
import { rfqMailBatches } from '../lib/quotes';
import { num } from '../lib/format';
import { Dialog } from './QuoteDialogs';
import { SupplierLogo } from './ui';
import { toast } from './ui-shared';

const LANG_LABEL = { fr: 'français + anglais', en: 'anglais', zh: 'chinois + anglais' } as const;

/**
 * Envoi groupé des demandes de prix sélectionnées (Offres de prix) : un seul e-mail par fournisseur,
 * avec tous ses articles et leurs photos, dans sa langue. Seules les demandes encore sans prix partent.
 */
export default function RfqBatchSend({ quotes, onClose }: { quotes: Quotation[]; onClose: (sent?: boolean) => void }) {
  const { state, dispatch } = useStore();
  const [busy, setBusy] = useState(false);
  const batches = rfqMailBatches(quotes).map((b) => {
    const sup = byId(state.suppliers, b.supplierId);
    return {
      ...b,
      sup,
      to: mailRecipients(sup),
      list: b.ids.map((id) => quotes.find((q) => q.id === id)!),
    };
  });
  const ready = batches.filter((b) => b.to.length > 0);
  const articles = ready.reduce((t, b) => t + b.ids.length, 0);

  const send = () => {
    setBusy(true);
    for (const b of ready) {
      const pending = b.list.filter((q) => q.mailPending).map((q) => q.id);
      sendMailNow(
        state,
        {
          kind: 'quote',
          supplierId: b.supplierId,
          quoteId: b.ids[0],
          quoteIds: b.ids,
        },
        {
          remote: remoteEnabled(),
          log: (m) => {
            dispatch({ type: 'logSupplierMail', ...m });
            // Parti (ou préparé en démo) : les demandes ne sont plus « e-mail à envoyer »
            if (m.ok && pending.length) dispatch({ type: 'quotesMailed', ids: pending });
          },
        },
      );
    }
    toast(`${ready.length} e-mail(s) en cours d’envoi : ${ready.map((b) => `${b.sup.shortName} (${b.ids.length} article${b.ids.length > 1 ? 's' : ''})`).join(', ')}`);
    onClose(true);
  };

  return (
    <Dialog
      title="Envoyer les demandes de prix"
      sub="Un seul e-mail par fournisseur, avec tous ses articles et leurs photos, dans sa langue. Seules les demandes encore sans prix sont envoyées."
      onClose={() => onClose()}
      foot={
        <>
          <span>{ready.length ? `${ready.length} e-mail(s) · ${num(articles)} article(s)` : 'Aucun e-mail à envoyer'}</span>
          <button type="button" className="btn ghost" onClick={() => onClose()}>
            Annuler
          </button>
          <button type="button" className="btn primary" disabled={busy || !ready.length} onClick={send}>
            <Send size={16} /> Envoyer {ready.length > 1 ? `les ${ready.length} e-mails` : 'l’e-mail'}
          </button>
        </>
      }
    >
      {!batches.length && <div className="bk-wide card empty">Aucune demande sans prix dans la sélection : rien à envoyer.</div>}
      <div className="bk-wide rfqb-list">
        {batches.map((b) => (
          <section key={b.supplierId} className="rfqb-sup" aria-label={`E-mail à ${b.sup.shortName}`}>
            <header className="row" style={{ gap: 10 }}>
              <SupplierLogo supplier={b.sup} size={32} />
              <div className="grow">
                <b>{b.sup.name}</b>
                <div className="xs muted">{b.to.length ? `À : ${b.to.map((r) => r.email).join(', ')} · en ${LANG_LABEL[supplierLang(b.sup)]}` : ''}</div>
              </div>
              <span className="pill grey">
                {b.ids.length} article{b.ids.length > 1 ? 's' : ''}
              </span>
            </header>
            {!b.to.length && (
              <p className="rfqb-warn small">
                <AlertTriangle size={14} /> Aucun contact avec e-mail : pas d’envoi. Ajoutez-en un dans sa fiche (onglet Contacts).
              </p>
            )}
            <ul className="rfqb-items small">
              {b.list.map((q) => (
                <li key={q.id}>
                  {q.name}
                  {q.qty ? <span className="muted"> · {num(q.qty)} pcs</span> : null}
                  {!q.mailPending && <span className="pill grey xs">rappel</span>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
