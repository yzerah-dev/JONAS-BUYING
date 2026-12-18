// En-tête de la proforma : bon de commande JONAS (PDF), proforma fournisseur signée et tamponnée, envoi des deux au fournisseur
import { useRef, useState } from 'react';
import { Eye, FileSignature, Send, Upload } from 'lucide-react';
import PdfViewer from './PdfViewer';
import { signedVersion, useAuth, useStore } from '../data/store';
import { remoteEnabled } from '../data/remote';
import type { Proforma } from '../data/types';
import { mailRecipients, sendMailNow } from '../lib/mail/outbox';
import { proformaBestPdf, purchaseOrderPdf } from '../lib/proformaPdf';
import { toast } from './ui-shared';
import { getBlob, newFileId, putBlob, supplierScope } from '../lib/files';
import { isSheet, sheetMime, SHEET_ACCEPT } from '../lib/excelImport';

const PROFORMA_ACCEPT = `.pdf,.png,.jpg,.jpeg,${SHEET_ACCEPT},application/pdf,image/png,image/jpeg`;

/**
 * Pas encore de PI du fournisseur sur la commande (reprise du suivi, reçue par e-mail / WeChat) : JONAS la dépose ici.
 * Elle devient la proforma à signer : « Proforma fournisseur » pour la voir, « Signer », puis « Envoyer la commande ».
 */
function UploadPiButton({ pf }: { pf: Proforma }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  if (!auth.allowed({ type: 'uploadProforma', id: pf.id, fileId: 'x', name: 'x', size: 1, mime: 'application/pdf' })) return null;
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept={PROFORMA_ACCEPT}
        aria-label={`Déposer la PI du fournisseur (${pf.id})`}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setBusy(true);
          try {
            const fileId = newFileId(supplierScope(pf.supplierId), pf.id, 0);
            await putBlob(fileId, f);
            dispatch({ type: 'uploadProforma', id: pf.id, fileId, name: f.name, size: f.size, mime: isSheet(f) ? sheetMime(f) : f.type || 'application/pdf' });
            toast(`PI du fournisseur déposée sur ${pf.id} : « Proforma fournisseur » pour la voir, puis « Signer »`);
          } catch {
            toast('Envoi du fichier impossible, réessayez.');
          } finally {
            setBusy(false);
          }
        }}
      />
      <button className="btn primary" disabled={busy} onClick={() => input.current?.click()} title="PDF, Excel ou photo de la proforma reçue du fournisseur">
        <Upload size={16} /> {busy ? 'Envoi…' : 'Déposer la PI fournisseur'}
      </button>
    </>
  );
}

export default function OrderDocsButtons({ pf }: { pf: Proforma }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [busy, setBusy] = useState('');
  const [view, setView] = useState<{ blob: Blob; name: string; title: string } | null>(null);
  const sup = state.suppliers.find((x) => x.id === pf.supplierId);
  if (!sup) return null;
  const ctx = { supplier: sup, products: state.products, company: state.settings.company, fx: state.settings.fx };
  const signed = signedVersion(pf);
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
        title="Voir le bon de commande (téléchargement possible depuis la visionneuse)"
        onClick={run('po', async () =>
          setView({ blob: await purchaseOrderPdf(pf, ctx), name: `${pf.poNumber || pf.id}_bon-de-commande${signed ? '-signe' : ''}.pdf`, title: `Bon de commande ${pf.poNumber || pf.id}` }),
        )}
      >
        <Eye size={16} /> Bon de commande
      </button>
      {hasPi && (
        <button
          className="btn"
          disabled={busy === 'pi'}
          title={signed ? 'Proforma du fournisseur, signée et tamponnée par JONAS' : 'Proforma déposée par le fournisseur (pas encore signée)'}
          onClick={run('pi', async () => {
            const r = await proformaBestPdf(pf, ctx);
            setView({ blob: r.blob, name: r.name, title: signed ? `Proforma signée ${pf.id}` : `Proforma fournisseur ${pf.id}` });
          })}
        >
          <FileSignature size={16} /> {signed ? 'Proforma signée' : 'Proforma fournisseur'}
        </button>
      )}
      {signed && signed.fileId && (
        <button
          className="btn"
          disabled={busy === 'orig'}
          title="Fichier d’origine envoyé par le fournisseur (sans signature)"
          onClick={run('orig', async () => {
            const b = await getBlob(signed.fileId);
            if (!b) throw new Error('absent');
            setView({ blob: b, name: signed.name, title: `Proforma fournisseur ${pf.id} (original)` });
          })}
        >
          <FileSignature size={16} /> Proforma fournisseur
        </button>
      )}
      {!hasPi && <UploadPiButton pf={pf} />}
      {!hasPi && !!pf.sourceFiles?.length && (
        <button
          className="btn"
          disabled={busy === 'src'}
          title="Fichier source de la proforma du fournisseur (joint à la reprise)"
          onClick={run('src', async () => {
            const f = pf.sourceFiles![pf.sourceFiles!.length - 1];
            const b = await getBlob(f.fileId);
            if (!b) throw new Error('absent');
            setView({ blob: b, name: f.name, title: `Proforma fournisseur ${pf.id}` });
          })}
        >
          <FileSignature size={16} /> Proforma fournisseur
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
      {view && <PdfViewer {...view} onClose={() => setView(null)} />}
    </>
  );
}
