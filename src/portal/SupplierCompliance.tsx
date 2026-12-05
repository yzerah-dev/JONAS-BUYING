import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleDashed, Paperclip, Plus, Send, ShieldCheck, Trash2 } from 'lucide-react';
import type { Product } from '../data/types';
import { useStore } from '../data/store';
import { newFileId, putBlob, supplierScope } from '../lib/files';
import { PPWR_MATERIALS } from '../lib/ppwr';
import { complianceTodo, reqItem, type ComplianceAnswer, type ReqItemDef } from '../lib/compliance';
import { toast } from '../components/ui-shared';
import { ProductPic } from '../components/ui';
import { useT } from '../i18n';

type Row = { name: string; material: string; weightG: string; recycledPct: string };

/** Réponse à un élément : champs, tableau des composants, fichiers */
function ItemForm({ p, def, answer }: { p: Product; def: ReqItemDef; answer?: ComplianceAnswer }) {
  const { dispatch } = useStore();
  const { t, td, lang, fmt } = useT();
  const [vals, setVals] = useState<Record<string, string>>(answer?.values ?? {});
  const [rows, setRows] = useState<Row[]>(
    answer?.rows?.map((r) => ({ name: r.name, material: r.material, weightG: r.weightG == null ? '' : String(r.weightG), recycledPct: r.recycledPct == null ? '' : String(r.recycledPct) })) ?? [
      { name: '', material: '', weightG: '', recycledPct: '' },
    ],
  );
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const L = (x: { fr: string; en: string; zh: string }) => x[lang];
  const n = (s: string) => {
    const v = Number(s.replace(',', '.'));
    return s.trim() && Number.isFinite(v) ? v : undefined;
  };

  async function send() {
    const cleanRows = def.rows
      ? rows.filter((r) => r.name.trim() || r.material).map((r) => ({ name: r.name.trim(), material: r.material, weightG: n(r.weightG), recycledPct: n(r.recycledPct) }))
      : undefined;
    const values = Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, v.trim()]));
    if (!files.length && !cleanRows?.length && !Object.values(values).some(Boolean)) return toast(t('conf.nothing'));
    setBusy(true);
    try {
      const up = [];
      for (const [i, f] of files.entries()) {
        const id = newFileId(supplierScope(p.supplierId), `conformite-${p.id}-${def.key.replace('.', '-')}`, i);
        await putBlob(id, f);
        up.push({ id, name: f.name, size: f.size, type: f.type });
      }
      dispatch({ type: 'answerCompliance', productId: p.id, key: def.key, values, rows: cleanRows, files: up });
      setFiles([]);
      toast(t('conf.sent'));
    } catch {
      toast(t('conf.error'));
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  }

  return (
    <div className={`scf-item ${answer ? 'ok' : ''}`} role="group" aria-label={L(def.label)}>
      <div className="scf-item-h">
        {answer ? <CheckCircle2 size={18} className="green" /> : <CircleDashed size={18} className="muted" />}
        <div className="grow">
          <b>{L(def.label)}</b>
          <small className="muted">{L(def.hint)}</small>
        </div>
        {answer && <span className="pill green">{t('conf.sentAt', { date: fmt.fdate(answer.at.slice(0, 10)) })}</span>}
      </div>
      {def.rows && (
        <div className="scf-rows">
          {rows.map((r, i) => (
            <div key={i} className="scf-row">
              <input
                aria-label={`${t('conf.rowName')} ${i + 1}`}
                placeholder={t('conf.rowName')}
                value={r.name}
                onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))}
              />
              <select aria-label={`${t('conf.rowMaterial')} ${i + 1}`} value={r.material} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, material: e.target.value } : x)))}>
                <option value="">{t('conf.pick')}</option>
                {PPWR_MATERIALS.map((m) => (
                  <option key={m} value={m}>
                    {td(m)}
                  </option>
                ))}
              </select>
              <input
                aria-label={`${t('conf.rowWeight')} ${i + 1}`}
                placeholder={t('conf.rowWeight')}
                inputMode="decimal"
                value={r.weightG}
                onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, weightG: e.target.value } : x)))}
              />
              <input
                aria-label={`${t('conf.rowRecycled')} ${i + 1}`}
                placeholder={t('conf.rowRecycled')}
                inputMode="decimal"
                value={r.recycledPct}
                onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, recycledPct: e.target.value } : x)))}
              />
              <button type="button" className="icon-btn danger-ico" aria-label={`${t('conf.removeRow')} ${i + 1}`} onClick={() => setRows(rows.filter((_, k) => k !== i))}>
                <Trash2 size={15} />
              </button>
            </div>
          ))}
          <button type="button" className="btn sm" onClick={() => setRows([...rows, { name: '', material: '', weightG: '', recycledPct: '' }])}>
            <Plus size={14} /> {t('conf.addRow')}
          </button>
        </div>
      )}
      {def.fields && (
        <div className="scf-fields">
          {def.fields.map((f) => (
            <label key={f.k} className="ppwr-field">
              <span>{L(f.label)}</span>
              {f.type === 'yesno' ? (
                <select aria-label={L(f.label)} value={vals[f.k] ?? ''} onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })}>
                  <option value="">{t('conf.pick')}</option>
                  <option value="oui">{t('conf.yes')}</option>
                  <option value="non">{t('conf.no')}</option>
                </select>
              ) : f.type === 'textarea' ? (
                <textarea aria-label={L(f.label)} rows={3} value={vals[f.k] ?? ''} onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })} />
              ) : (
                <input aria-label={L(f.label)} inputMode={f.type === 'number' ? 'decimal' : undefined} value={vals[f.k] ?? ''} onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })} />
              )}
            </label>
          ))}
        </div>
      )}
      <div className="scf-foot">
        {def.docType && (
          <>
            <button type="button" className="btn sm" onClick={() => ref.current?.click()}>
              <Paperclip size={14} /> {t('conf.attach')}
            </button>
            <input ref={ref} type="file" multiple hidden aria-label={`${t('conf.attach')} : ${L(def.label)}`} onChange={(e) => setFiles([...(e.target.files ?? [])])} />
            {files.length > 0 && <small className="muted">{t('conf.files', { n: files.length })}</small>}
          </>
        )}
        <span className="grow" />
        <button type="button" className="btn sm primary" disabled={busy} onClick={() => void send()}>
          <Send size={14} /> {answer ? t('conf.update') : t('conf.send')}
        </button>
      </div>
    </div>
  );
}

/** Portail fournisseur : ce que JONAS demande pour un produit */
export default function SupplierCompliance({ product: p }: { product: Product }) {
  const { t, fmt } = useT();
  const r = p.compliance?.request;
  if (!r || r.closedAt) return null;
  const done = r.items.filter((k) => r.answers?.[k]).length;
  return (
    <section className="card pad scf" aria-label={t('conf.title')}>
      <div className="scf-h">
        <ShieldCheck size={18} />
        <b>{t('conf.title')}</b>
        <span className="small muted">
          {t('conf.asked', { by: r.by, date: fmt.fdate(r.at.slice(0, 10)) })} · {t('conf.count', { done, n: r.items.length })}
        </span>
      </div>
      {r.note && <div className="scf-note">« {r.note} »</div>}
      {r.items.map((k) => {
        const def = reqItem(k);
        return def ? <ItemForm key={k} p={p} def={def} answer={r.answers?.[k]} /> : null;
      })}
    </section>
  );
}

/** Page « Conformité » du portail : produits avec une demande ouverte */
export function PortalCompliance({ products }: { products: Product[] }) {
  const { t } = useT();
  const list = products.filter((p) => p.compliance?.request && !p.compliance.request.closedAt).sort((a, b) => complianceTodo(b).length - complianceTodo(a).length);
  return (
    <>
      <div className="page-head">
        <h1>{t('conf.title')}</h1>
        <span className="page-sub">{t('conf.sub')}</span>
      </div>
      {!list.length && <div className="card empty">{t('conf.empty')}</div>}
      <div className="col" style={{ gap: 16 }}>
        {list.map((p) => (
          <div key={p.id} className="scf-prod">
            <Link to={`/portail/produits/${p.id}`} className="scf-prod-h">
              <span className="thumb" style={{ background: p.tint }}>
                <ProductPic product={p} />
              </span>
              <span className="grow">
                <span className="ref-tag">{p.ref}</span> <b>{p.name}</b>
                {p.supplierRef && <small className="muted"> · {p.supplierRef}</small>}
              </span>
              {complianceTodo(p).length > 0 && <span className="pill red">{t('conf.product', { n: complianceTodo(p).length })}</span>}
            </Link>
            <SupplierCompliance product={p} />
          </div>
        ))}
      </div>
    </>
  );
}
