// Portail, Conteneurs & documents : dépôt groupé. Chaque fichier est rattaché à son conteneur d'après le n° de conteneur
// (ou de booking) écrit dans son nom, et typé (BL, Invoice, Packing List, Telex release) ; écran de contrôle avant l'envoi.
import { useEffect, useState, type RefObject } from 'react';
import { Upload } from 'lucide-react';
import { useStore } from '../data/store';
import type { Container } from '../data/types';
import FileDrop from '../components/FileDrop';
import { guessDoc, CTN_DOCS } from '../lib/containerDocSearch';
import { newFileId, putBlob, supplierScope, fsize } from '../lib/files';
import { toast } from '../components/ui-shared';
import { useT } from '../i18n';
import { usePortal } from './usePortal';

interface Row {
  file: File;
  containerId: string;
  doc: string;
}

const key = (x: string) => x.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Conteneur dont le n° (ou le booking) apparaît dans le nom du fichier */
export function containerOfName(name: string, list: Container[]): Container | undefined {
  const k = key(name);
  return list.find((c) => c.number && k.includes(key(c.number))) ?? list.find((c) => c.bookingNo && key(c.bookingNo).length >= 6 && k.includes(key(c.bookingNo)));
}

/** Fichiers choisis depuis le bouton d'une ligne conteneur : rattachés à ce conteneur, typés d'après le nom ou les documents manquants */
export type AddFiles = (files: File[], containerId?: string, missing?: string[]) => void;

export default function BulkDocs({ addRef }: { addRef?: RefObject<AddFiles | null> }) {
  const { containers } = usePortal();
  const { dispatch } = useStore();
  const { t } = useT();
  const open = containers.filter((c) => ['booke', 'en_transit', 'arrive'].includes(c.status));
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const take: AddFiles = (fs, containerId, missing = []) =>
    setRows((prev) => {
      const out = [...prev];
      for (const file of fs) {
        const cid = containerId ?? containerOfName(file.name, open)?.id ?? '';
        let doc: string = guessDoc(file.name);
        // Bouton d'une ligne : type deviné, sinon le premier document manquant pas encore pris
        if (containerId && (!doc || !missing.includes(doc))) doc = missing.find((d) => !out.some((r) => r.containerId === cid && r.doc === d)) ?? doc;
        out.push({ file, containerId: cid, doc });
      }
      return out;
    });
  useEffect(() => {
    if (addRef) addRef.current = take;
  });
  if (!open.length) return null;
  const ready = rows.filter((r) => r.containerId && r.doc);
  const send = async () => {
    setBusy(true);
    let n = 0;
    for (const r of ready) {
      const c = open.find((x) => x.id === r.containerId)!;
      try {
        const fileId = newFileId(supplierScope(c.supplierId), `${c.id}-${r.doc.replace(/\W+/g, '-')}`, 0);
        await putBlob(fileId, r.file);
        dispatch({ type: 'addContainerDoc', containerId: c.id, doc: r.doc, file: { fileId, name: r.file.name, size: r.file.size, type: r.file.type || 'application/octet-stream' } });
        n++;
      } catch {
        toast(t('bulk.failed', { file: r.file.name }));
      }
    }
    setBusy(false);
    setRows(rows.filter((r) => !ready.includes(r)));
    toast(t('bulk.sent', { n }));
  };
  return (
    <section className="mb bulk-docs" aria-label={t('bulk.title')}>
      {/* Une seule zone compacte : glisser tous les fichiers, contrôle avant l'envoi */}
      <FileDrop multiple onFiles={take} ariaLabel={t('bulk.drop')} label={t('bulk.title')} hint={t('bulk.hint')} accept=".pdf,.xlsx,.xls,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" />
      {rows.length > 0 && (
        <>
          <table className="tbl mt" aria-label={t('bulk.check')}>
            <thead>
              <tr>
                <th>{t('bulk.file')}</th>
                <th>{t('col.container')}</th>
                <th>{t('bulk.type')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.file.name}-${i}`} className={!r.containerId || !r.doc ? 'po-missing' : ''}>
                  <td className="small">
                    <b>{r.file.name}</b> · {fsize(r.file.size)}
                  </td>
                  <td>
                    <select
                      className="input"
                      aria-label={`${t('col.container')} ${r.file.name}`}
                      value={r.containerId}
                      onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, containerId: e.target.value } : x)))}
                    >
                      <option value="">{t('bulk.choose')}</option>
                      {open.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.number ?? c.id}
                          {c.bookingNo ? ` · ${c.bookingNo}` : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select
                      className="input"
                      aria-label={`${t('bulk.type')} ${r.file.name}`}
                      value={r.doc}
                      onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, doc: e.target.value } : x)))}
                    >
                      <option value="">{t('bulk.choose')}</option>
                      {CTN_DOCS.map((d) => (
                        <option key={d} value={d}>
                          {d.split('.')[0]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button type="button" className="btn sm ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row mt" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <span className="small muted">{t('bulk.ready', { n: ready.length, total: rows.length })}</span>
            <button type="button" className="btn primary" disabled={!ready.length || busy} onClick={send}>
              <Upload size={15} /> {t('bulk.send', { n: ready.length })}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
