// Onglet « Référencement » : la matrice de référencement JONAS sur la fiche produit.
// Vue simple (l'essentiel + avancement par bloc) et vue complète (tous les blocs) ; seuls les blocs des régimes du produit s'affichent.
import { useMemo, useState } from 'react';
import { Building2, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Factory, ListChecks, Save, Sparkles, Undo2 } from 'lucide-react';
import type { Product } from '../data/types';
import { brandOf, canEditProduct, currentUser, useStore } from '../data/store';
import { isSupplier } from '../data/permissions';
import { ARBO, REGIME_CODES, arboLabel, blockTitle, isFilled, matrixView, type MatrixField } from '../lib/matrix';
import { MATRIX_LISTS } from '../data/matrixData';
import { toast } from './ui-shared';
import { useT } from '../i18n';

type Mode = 'jonas' | 'supplier';
type Filter = 'all' | 'missing' | 'j' | 'f';
const LONG = /description|INCI|liste|list|formule|formula|avertissement|warning|précautions|precautions|5 points|bullet|long|adresse|address|composition/i;
const REGIMES = MATRIX_LISTS.REGIME ?? [];

export default function ProductMatrix({ p, mode = 'jonas' }: { p: Product; mode?: Mode }) {
  const { state, dispatch } = useStore();
  const { t, lang } = useT();
  const u = currentUser(state);
  const supplier = state.suppliers.find((s) => s.id === p.supplierId);
  const brand = p.brandId ? brandOf(state.brands, p.brandId).name : undefined;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [view, setView] = useState<'simple' | 'complete'>('simple');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [editRegimes, setEditRegimes] = useState(false);
  const mv = useMemo(() => matrixView(p, supplier, brand, draft), [p, supplier, brand, draft]);
  const fr = mode === 'jonas' || lang === 'fr';
  const label = (f: MatrixField) => (fr ? f.fr : f.en);
  const canJonas = mode === 'jonas' && canEditProduct(u) && !isSupplier(u);
  const canSupplier = mode === 'supplier' && isSupplier(u) && u.supplierId === p.supplierId;
  const editable = (f: MatrixField) => f.who !== 'a' && (canJonas || (canSupplier && f.who !== 'j'));
  const dirty = Object.keys(draft).length;
  const set = (code: string, v: string) => setDraft((d) => ({ ...d, [code]: v }));

  function save() {
    const values = Object.fromEntries(Object.entries(draft).filter(([c, v]) => (p.matrix?.values[c] ?? '') !== v.trim()));
    if (!Object.keys(values).length) return setDraft({});
    dispatch({ type: 'setMatrix', productId: p.id, values });
    setDraft({});
    toast(t('mx.saved', { n: Object.keys(values).length }));
  }

  function toggleRegime(r: string) {
    const cur = mv.regimesSuggested ? [] : [...mv.regimes];
    const next = cur.includes(r) ? cur.filter((x) => x !== r) : cur.length < 3 ? [...cur, r] : cur;
    setDraft((d) => ({ ...d, ...Object.fromEntries(REGIME_CODES.map((c, i) => [c, next[i] ?? ''])) }));
  }
  function confirmSuggested() {
    setDraft((d) => ({ ...d, ...Object.fromEntries(REGIME_CODES.map((c, i) => [c, mv.regimes[i] ?? ''])) }));
  }

  function goBlock(i: number) {
    setView('complete');
    setOpen((o) => new Set(o).add(i));
    setTimeout(() => document.getElementById(`mx-b-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  const who = (f: MatrixField) => (
    <span className={`mx-who ${f.who}`} title={t(`mx.who.${f.who}` as 'mx.who.j')}>
      {f.who === 'j' ? 'JONAS' : f.who === 'f' ? t('mx.supplierShort') : f.who === 'v' ? `${t('mx.supplierShort')} → JONAS` : 'AUTO'}
    </span>
  );

  function input(f: MatrixField) {
    const v = draft[f.code] ?? mv.values[f.code] ?? '';
    const ro = !editable(f);
    const id = `mx-${p.id}-${f.code}`;
    const common = { id, 'aria-label': `${f.code} ${label(f)}`, disabled: ro, className: `mx-input ${!isFilled(v) && f.req ? 'empty' : ''}` };
    if (f.list === 'ARBO')
      return (
        <>
          <input {...common} list="mx-arbo" value={v} placeholder={t('mx.arboPh')} onChange={(e) => set(f.code, e.target.value)} />
          <datalist id="mx-arbo">
            {ARBO.map((a) => (
              <option key={a[0]} value={arboLabel(a)}>
                {a[2]} › {a[3]} › {a[4]}
              </option>
            ))}
          </datalist>
        </>
      );
    if (f.list && MATRIX_LISTS[f.list])
      return (
        <select {...common} value={v} onChange={(e) => set(f.code, e.target.value)}>
          <option value="">—</option>
          {!MATRIX_LISTS[f.list].includes(v) && v && <option value={v}>{v}</option>}
          {MATRIX_LISTS[f.list].map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    if (LONG.test(f.fr)) return <textarea {...common} rows={2} value={v} onChange={(e) => set(f.code, e.target.value)} />;
    return <input {...common} value={v} onChange={(e) => set(f.code, e.target.value)} />;
  }

  function row(f: MatrixField) {
    const src = mv.source[f.code];
    const chk = p.matrix?.checked?.[f.code];
    const val = mv.values[f.code];
    return (
      <div key={f.code} className={`mx-row ${f.req && !isFilled(draft[f.code] ?? val) ? 'miss' : ''}`}>
        <label htmlFor={`mx-${p.id}-${f.code}`} className="mx-lbl">
          <span className="mx-code">{f.code}</span> {label(f)}
          {f.req ? <b className="mx-req">*</b> : null}
        </label>
        <div className="mx-val">
          {input(f)}
          <div className="mx-meta">
            {who(f)}
            {src === 'fiche' && !(f.code in draft) && <span className="mx-src">{t('mx.fromSheet')}</span>}
            {src === 'auto' && <span className="mx-src">{t('mx.auto')}</span>}
            {f.who === 'v' &&
              isFilled(val) &&
              (chk ? (
                <span className="mx-ok">
                  <CheckCircle2 size={12} /> {t('mx.checked')}
                </span>
              ) : canJonas ? (
                <button type="button" className="btn xs" onClick={() => dispatch({ type: 'checkMatrix', productId: p.id, code: f.code, ok: true })}>
                  {t('mx.check')}
                </button>
              ) : (
                <span className="mx-tocheck">{t('mx.toCheck')}</span>
              ))}
          </div>
        </div>
      </div>
    );
  }

  const shown = (f: MatrixField) =>
    filter === 'all' ? true : filter === 'missing' ? f.req && f.who !== 'a' && !isFilled(draft[f.code] ?? mv.values[f.code]) : filter === 'j' ? f.who === 'j' : f.who !== 'j' && f.who !== 'a';
  const essentials =
    mode === 'jonas'
      ? mv.fields.filter((f) => f.who === 'j' && f.req && !REGIME_CODES.includes(f.code))
      : mv.fields.filter((f) => f.who !== 'j' && f.who !== 'a' && f.req && !isFilled(mv.values[f.code]));
  const bar = (pct: number) => (
    <span className="mx-bar" aria-hidden>
      <i style={{ width: `${pct}%` }} className={pct === 100 ? 'full' : pct >= 60 ? 'mid' : ''} />
    </span>
  );

  return (
    <section className="card pad mx" aria-label={t('mx.title')}>
      <div className="mx-head">
        <div className="card-title" style={{ margin: 0 }}>
          <ClipboardList size={18} className="green" /> {t('mx.title')}
        </div>
        <div className="mx-seg" role="group" aria-label={t('mx.view')}>
          <button type="button" className={view === 'simple' ? 'on' : ''} aria-pressed={view === 'simple'} onClick={() => setView('simple')}>
            {t('mx.simple')}
          </button>
          <button type="button" className={view === 'complete' ? 'on' : ''} aria-pressed={view === 'complete'} onClick={() => setView('complete')}>
            {t('mx.complete')}
          </button>
        </div>
      </div>

      <div className="mx-sum">
        <div className="mx-pct" aria-label={t('mx.completion')}>
          <b>{mv.pct} %</b>
          {bar(mv.pct)}
          <span className="xs muted">{t('mx.filled', { a: mv.filled, b: mv.required })}</span>
        </div>
        <div className="mx-miss">
          <span className={`mx-chip ${mv.missingBy.j ? 'warn' : 'ok'}`}>
            <Building2 size={13} /> {t('mx.missJ', { n: mv.missingBy.j })}
          </span>
          <span className={`mx-chip ${mv.missingBy.f ? 'warn' : 'ok'}`}>
            <Factory size={13} /> {t('mx.missF', { n: mv.missingBy.f })}
          </span>
        </div>
        <div className="mx-reg">
          <span className="xs muted">{t('mx.regimes')}</span>
          {mv.regimes.map((r) => (
            <span key={r} className={`mx-rg ${mv.regimesSuggested ? 'sugg' : ''}`}>
              {r}
            </span>
          ))}
          {mv.regimesSuggested && (
            <span className="xs muted" title={t('mx.suggestedHint')}>
              <Sparkles size={12} /> {t('mx.suggested')}
            </span>
          )}
          {canJonas && mv.regimesSuggested && (
            <button type="button" className="btn xs" onClick={confirmSuggested}>
              {t('mx.confirm')}
            </button>
          )}
          {canJonas && (
            <button type="button" className="btn xs" aria-expanded={editRegimes} onClick={() => setEditRegimes((x) => !x)}>
              {t('mx.editRegimes')}
            </button>
          )}
        </div>
        {editRegimes && canJonas && (
          <div className="mx-regpick" role="group" aria-label={t('mx.regimes')}>
            {REGIMES.map((r) => {
              const on = !mv.regimesSuggested && mv.regimes.includes(r);
              return (
                <button key={r} type="button" className={`mx-rgbtn ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggleRegime(r)}>
                  {r}
                </button>
              );
            })}
            <span className="xs muted">{t('mx.max3')}</span>
          </div>
        )}
      </div>

      {view === 'simple' ? (
        <div className="mx-simple">
          <div>
            <div className="mx-sub">
              {mode === 'jonas' ? <Building2 size={15} /> : <ListChecks size={15} />} {mode === 'jonas' ? t('mx.jonasPart') : t('mx.yourMissing', { n: essentials.length })}
            </div>
            {essentials.length ? <div className="mx-grid">{essentials.map(row)}</div> : <p className="small muted">{t('mx.nothingMissing')}</p>}
          </div>
          <div>
            <div className="mx-sub">
              <ListChecks size={15} /> {t('mx.byBlock')}
            </div>
            <div className="mx-blocks">
              {mv.blocks.map((b) => {
                const pct = b.required ? Math.round((b.filled / b.required) * 100) : 100;
                return (
                  <button key={b.index} type="button" className="mx-blk" onClick={() => goBlock(b.index)}>
                    <span className="mx-blk-n">{blockTitle(b.name)}</span>
                    {bar(pct)}
                    <span className={`xs ${b.missing ? 'amber' : 'green'}`}>{b.missing ? t('mx.blockMissing', { n: b.missing }) : '✓'}</span>
                    <ChevronRight size={14} className="muted" />
                  </button>
                );
              })}
            </div>
            <p className="xs muted mt">{t('mx.hiddenBlocks', { n: 27 - mv.blocks.length })}</p>
          </div>
        </div>
      ) : (
        <div className="mx-full">
          <div className="mx-filters" role="group" aria-label={t('mx.filter')}>
            {(['all', 'missing', 'j', 'f'] as Filter[]).map((k) => (
              <button key={k} type="button" className={`mx-rgbtn ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                {t(`mx.f.${k}` as 'mx.f.all')}
              </button>
            ))}
            <span className="grow" />
            <button type="button" className="btn xs" onClick={() => setOpen(new Set(mv.blocks.map((b) => b.index)))}>
              {t('mx.openAll')}
            </button>
            <button type="button" className="btn xs" onClick={() => setOpen(new Set())}>
              {t('mx.closeAll')}
            </button>
          </div>
          {mv.blocks.map((b) => {
            const fs = b.fields.filter((f) => shown(f));
            if (!fs.length) return null;
            const isOpen = open.has(b.index) || filter !== 'all';
            const pct = b.required ? Math.round((b.filled / b.required) * 100) : 100;
            return (
              <div key={b.index} id={`mx-b-${b.index}`} className="mx-sec">
                <button
                  type="button"
                  className="mx-sec-h"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setOpen((o) => {
                      const n = new Set(o);
                      if (n.has(b.index)) n.delete(b.index);
                      else n.add(b.index);
                      return n;
                    })
                  }
                >
                  {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  <b>{blockTitle(b.name)}</b>
                  <span className="grow" />
                  {bar(pct)}
                  <span className="xs muted">
                    {b.filled}/{b.required}
                  </span>
                </button>
                {isOpen && <div className="mx-grid">{fs.map(row)}</div>}
              </div>
            );
          })}
        </div>
      )}

      {dirty > 0 && (
        <div className="mx-save" role="status">
          <span className="small">{t('mx.pending', { n: dirty })}</span>
          <span className="grow" />
          <button type="button" className="btn sm" onClick={() => setDraft({})}>
            <Undo2 size={14} /> {t('mx.cancel')}
          </button>
          <button type="button" className="btn sm primary" onClick={save}>
            <Save size={14} /> {t('mx.save')}
          </button>
        </div>
      )}
    </section>
  );
}
