import { useRef, useState, type ReactNode } from 'react';
import { Check, Download, Eye, FileText, Upload } from 'lucide-react';
import { currentUser, useAuth, useStore } from '../data/store';
import { isForwarder, isSupplier } from '../data/permissions';
import ContainerDocSearch from './ContainerDocSearch';
import PackingListSync from './PackingListSync';
import BlSync from './BlSync';
import type { Container } from '../data/types';
import { fileMime, forwarderScope, newFileId, putBlob, supplierScope } from '../lib/files';
import { containerDocBlob, downloadContainerDoc } from '../lib/containerDocs';
import PdfViewer from './PdfViewer';
import { toast } from './ui-shared';
import { useT } from '../i18n';
import type { Key } from '../i18n/dict';

/** Où ranger le fichier : chez le transitaire du conteneur s'il dépose, sinon chez le fournisseur */
const scopeOf = (c: Container, byForwarder: boolean) => (byForwarder && c.forwarder ? forwarderScope(c.forwarder) : supplierScope(c.supplierId));

/**
 * Dépôt d'un vrai fichier pour un document de conteneur (BL, Invoice, Packing List…) :
 * le bouton ouvre le choix du fichier, qui est enregistré dans le stockage puis rattaché au conteneur.
 */
export function ContainerDocUpload({
  c,
  doc,
  className,
  title,
  byForwarder = false,
  done,
  onUploaded,
  children,
}: {
  c: Container;
  doc: string;
  className?: string;
  title?: string;
  byForwarder?: boolean;
  done: string;
  /** Fichier enregistré (ex. packing list : lue tout de suite) */
  onUploaded?: (f: File) => void;
  children: ReactNode;
}) {
  const { dispatch } = useStore();
  const { t } = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const fileId = newFileId(scopeOf(c, byForwarder), `${c.id}-${doc.replace(/\W+/g, '-')}`, 0);
      await putBlob(fileId, f);
      dispatch({ type: 'addContainerDoc', containerId: c.id, doc, file: { fileId, name: f.name, size: f.size, type: fileMime(f.type, f.name) || 'application/octet-stream' } });
      toast(done);
      onUploaded?.(f);
    } catch {
      toast(t('cl.uploadFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <input ref={input} type="file" hidden aria-label={`${title ?? doc} (${c.number ?? c.id})`} onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} />
      <button type="button" className={className} title={title} disabled={busy} onClick={() => input.current?.click()}>
        {children}
      </button>
    </>
  );
}

export function ContainerDocLink({ c, doc, className = 'icon-btn' }: { c: Container; doc: string; className?: string }) {
  const { t } = useT();
  const f = c.docFiles?.[doc];
  return (
    <button
      type="button"
      className={className}
      aria-label={`${t('cl.download')} ${doc}`}
      title={f ? t('cl.fileBy', { name: f.name, by: f.by }) : t('cl.noFile')}
      onClick={() => downloadContainerDoc(c, doc)}
    >
      <Download size={13} />
    </button>
  );
}

/** Les 4 documents du conteneur, chacun avec son rond : BL, Packing List, Facture, Telex release */
const ROUNDS: { doc: string; label: Key; hint: Key }[] = [
  { doc: 'BL.pdf', label: 'cl.bl', hint: 'cl.blHint' },
  { doc: 'Packing List.xlsx', label: 'cl.pl', hint: 'cl.plHint' },
  { doc: 'Invoice.pdf', label: 'cl.invoice', hint: 'cl.invoiceHint' },
  { doc: 'Telex Release.pdf', label: 'cl.telex', hint: 'cl.telexHint' },
];

/** N° de conteneur et plomb, puis 4 ronds à uploader (BL, Packing List, Facture, Telex release) et la recherche dans les mails / le Drive */
export function ContainerPapers({ c }: { c: Container }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const { t } = useT();
  const [num, setNum] = useState(c.number ?? '');
  const [seal, setSeal] = useState(c.seal ?? '');
  const [booking, setBooking] = useState(c.bookingNo ?? '');
  const canBooking = auth.allowed({ type: 'setBookingNo', containerId: c.id, bookingNo: 'X' });
  const bookingChanged = !!booking.trim() && booking.trim().toUpperCase() !== (c.bookingNo ?? '');
  const clean = num.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const valid = /^[A-Z]{4}\d{7}$/.test(clean);
  const canNumber = auth.allowed({ type: 'setContainerNumber', containerId: c.id, number: 'ABCD1234567' });
  const canUpload = auth.allowed({ type: 'addContainerDoc', containerId: c.id, doc: 'BL.pdf' });
  // Recherche dans Gmail / Drive : l'équipe JONAS (sa propre boîte Google)
  const me = currentUser(state);
  const canSearch = canUpload && !isSupplier(me) && !isForwarder(me);
  // « Voir » : le document à l'écran, sans téléchargement
  const [viewed, setViewed] = useState<{ blob: Blob; name: string; title: string } | null>(null);
  // Packing list qui vient d'être déposée par JONAS : lue et comparée aussitôt
  const [plFile, setPlFile] = useState<File | null>(null);
  // BL qui vient d'être déposé : lu et comparé à la fiche
  const [blFile, setBlFile] = useState<File | null>(null);
  const changed = clean !== (c.number ?? '') || seal.trim().toUpperCase() !== (c.seal ?? '');
  return (
    <div className="ctp">
      <div className="ctp-num">
        <label htmlFor={`ctn-num-${c.id}`}>
          <span>{t('cl.number')}</span>
          <input
            id={`ctn-num-${c.id}`}
            className={`input ${num && !valid ? 'bad' : ''}`}
            placeholder="Ex. MSKU1234567"
            value={num}
            disabled={!canNumber}
            maxLength={13}
            onChange={(e) => setNum(e.target.value.toUpperCase())}
          />
        </label>
        <label htmlFor={`ctn-seal-${c.id}`}>
          <span>{t('cl.seal')}</span>
          <input id={`ctn-seal-${c.id}`} className="input" placeholder="Ex. SL400123" value={seal} disabled={!canNumber} onChange={(e) => setSeal(e.target.value.toUpperCase())} />
        </label>
        {(canBooking || c.bookingNo) && (
          <label htmlFor={`ctn-bk-${c.id}`}>
            <span>{t('cl.booking')}</span>
            <input
              id={`ctn-bk-${c.id}`}
              className="input"
              placeholder="Ex. SHAS00299840"
              value={booking}
              disabled={!canBooking}
              maxLength={40}
              onChange={(e) => setBooking(e.target.value.toUpperCase())}
            />
          </label>
        )}
        {(canNumber || canBooking) && (
          <button
            type="button"
            className="btn primary"
            disabled={!((valid && changed) || (canBooking && bookingChanged))}
            onClick={() => {
              if (canBooking && bookingChanged) {
                dispatch({ type: 'setBookingNo', containerId: c.id, bookingNo: booking });
                toast(t('cl.bookingSaved', { no: booking.trim() }));
              }
              if (canNumber && valid && changed) {
                dispatch({ type: 'setContainerNumber', containerId: c.id, number: clean, seal });
                toast(t('cl.numberSaved', { id: clean }));
                // Même n° déjà sur une autre fiche de ce fournisseur : même conteneur ? on propose de fusionner
                const twin = state.containers.find((x) => x.id !== c.id && x.supplierId === c.supplierId && x.number?.toUpperCase().replace(/[^A-Z0-9]/g, '') === clean);
                if (twin && auth.allowed({ type: 'mergeContainers', keepId: twin.id, dropId: c.id })) {
                  if (window.confirm(`Le n° ${clean} est déjà sur ${twin.id}. C'est le même conteneur : fusionner les deux fiches ?`)) {
                    const order = ['a_booker', 'booking_demande', 'booke', 'en_transit', 'arrive'];
                    const [keep, drop] = order.indexOf(twin.status) >= order.indexOf(c.status) ? [twin, c] : [c, twin];
                    dispatch({ type: 'mergeContainers', keepId: keep.id, dropId: drop.id });
                    toast(`Conteneurs fusionnés dans ${keep.id} (${clean})`);
                  }
                }
              }
            }}
          >
            {t('cl.save')}
          </button>
        )}
        {num && !valid && <span className="small red ctp-err">{t('cl.numberFormat')}</span>}
      </div>
      <div className="ctp-rounds">
        {ROUNDS.map((r) => {
          const f = c.docFiles?.[r.doc];
          const noted = c.documents.includes(r.doc);
          return (
            <div key={r.doc} className={`ctp-round ${f ? 'done' : ''}`}>
              {canUpload ? (
                <ContainerDocUpload
                  c={c}
                  doc={r.doc}
                  className="ctp-ring"
                  title={`${f ? t('cl.replace') : t('cl.upload')} : ${t(r.label)}`}
                  done={t('cl.uploaded', { doc: t(r.label) })}
                  onUploaded={r.doc === 'Packing List.xlsx' && canSearch ? setPlFile : r.doc === 'BL.pdf' ? setBlFile : undefined}
                >
                  {f ? <Check size={30} strokeWidth={3} /> : <Upload size={26} />}
                </ContainerDocUpload>
              ) : (
                <span className="ctp-ring">{f ? <Check size={30} strokeWidth={3} /> : <FileText size={26} />}</span>
              )}
              <b>{t(r.label)}</b>
              <small title={t(r.hint)}>{f ? f.name : noted ? t('cl.notedNoFile') : t('cl.toUpload')}</small>
              {f && (
                <span className="ctp-acts">
                  <button
                    type="button"
                    className="btn sm primary"
                    title={t('cl.view')}
                    aria-label={`${t('cl.view')} ${t(r.label)}`}
                    onClick={async () => {
                      const x = await containerDocBlob(c, r.doc);
                      if (x) setViewed({ ...x, title: t(r.label) });
                    }}
                  >
                    <Eye size={14} />
                  </button>
                  <button type="button" className="btn sm" title={t('cl.download')} onClick={() => downloadContainerDoc(c, r.doc)} aria-label={`${t('cl.download')} ${t(r.label)}`}>
                    <Download size={14} />
                  </button>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <BlSync c={c} file={blFile} onDone={() => setBlFile(null)} />
      {canSearch && <PackingListSync c={c} file={plFile} onDone={() => setPlFile(null)} />}
      {canSearch && <ContainerDocSearch c={c} />}
      {viewed && <PdfViewer {...viewed} pdfAsImages onClose={() => setViewed(null)} />}
    </div>
  );
}
