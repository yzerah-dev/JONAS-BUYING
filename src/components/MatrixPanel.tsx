// Champs du référencement à leur place dans la fiche produit (un seul endroit par information) :
// Informations produit, Commandes, Design & Pack, Logistique, Conformité. Jaune = rempli par le fournisseur, vert = par JONAS,
// auto = calculé par l'application. Côté portail : une seule page « À compléter » avec tous les champs du fournisseur.
import { PALLET_CODES, matrixErrors } from '../data/matrixRules';
import { useMemo, useState } from 'react';
import { CheckCircle2, Lock, Save, Sparkles } from 'lucide-react';
import type { Product } from '../data/types';
import { brandOf, canEditProduct, currentUser, useStore } from '../data/store';
import { can, isSupplier } from '../data/permissions';
import {
  ARBO,
  PIECES_CODE,
  PLACES,
  REGIME_CODES,
  RESP_UE_DEFAULT,
  arboLabel,
  blockTitle,
  fieldFilled,
  isFilled,
  matrixView,
  pieceCount,
  piecesOf,
  type MatrixField,
  type MatrixPlace,
  type Piece,
} from '../lib/matrix';
import { MATRIX_LISTS } from '../data/matrixData';
import { toast } from './ui-shared';
import { useT } from '../i18n';
import { MATRIX_BLOCK_EN, MATRIX_BLOCK_ZH, MATRIX_OPTION_ZH, MATRIX_ZH } from '../i18n/matrixZh';

const LONG = /description|INCI|liste |formule|avertissement|précautions|adresse|composition|ingrédients|textes|fabricant/i;
const UNIT = /\((cm|mm|g|kg|ml|m³|jours|mois|°C|h|€|%|UVC|d)\b[^)]*\)/i;
const REGIMES = MATRIX_LISTS.REGIME ?? [];
const PALLET_BLOCK = 'PALETTISATION & CONTENEUR';

type Mode = 'jonas' | 'supplier';

/** Portail fournisseur : les champs en 5 petites étapes (lot 6) */
export type MatrixStep = 'product' | 'pack' | 'pallet' | 'compliance' | 'terms';
export const MATRIX_STEPS: MatrixStep[] = ['product', 'pack', 'pallet', 'compliance', 'terms'];
export const stepOf = (f: MatrixField): MatrixStep =>
  REGIME_CODES.includes(f.code)
    ? 'compliance'
    : [4, 5, 6, 7, 8].includes(f.bloc)
      ? 'pack'
      : f.bloc === 9
        ? 'pallet'
        : f.bloc === 2 || f.bloc === 26
          ? 'terms'
          : f.bloc >= 10 && f.bloc <= 20
            ? 'compliance'
            : 'product';

export default function MatrixPanel({ p, place, mode = 'jonas', steps = false }: { p: Product; place?: MatrixPlace; mode?: Mode; steps?: boolean }) {
  const { state, dispatch } = useStore();
  const { t, lang } = useT();
  const u = currentUser(state);
  const supplier = state.suppliers.find((s) => s.id === p.supplierId);
  const brand = p.brandId ? brandOf(state.brands, p.brandId).name : undefined;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [editRegimes, setEditRegimes] = useState(false);
  const [step, setStep] = useState<MatrixStep | null>(null);
  // Bloc repliable (« Masquer » / « Afficher »), mémorisé par onglet sur cet appareil
  const hideKey = `jb-mx-hidden-${mode}-${place ?? 'all'}`;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(hideKey) === '1';
    } catch {
      return false;
    }
  });
  const toggleHidden = () =>
    setHidden((h) => {
      try {
        localStorage.setItem(hideKey, h ? '0' : '1');
      } catch {
        /* stockage indisponible : le choix vaut pour cette page */
      }
      return !h;
    });
  const mv = useMemo(() => matrixView(p, supplier, brand, draft), [p, supplier, brand, draft]);
  const fr = mode === 'jonas' || lang === 'fr';
  // Portail en chinois : questions, titres de blocs et choix traduits (valeurs enregistrées inchangées)
  const zh = mode === 'supplier' && lang === 'zh';
  const L = (f: MatrixField) => (zh ? (MATRIX_ZH[f.code] ?? f.en) : fr ? f.fr : f.en);
  const O = (o: string) => (zh ? (MATRIX_OPTION_ZH[o] ?? o) : o);
  const B = (name: string) =>
    // Fournisseur : la palette est remplie par l'entrepôt JONAS, il ne voit que les cartons par conteneur
    mode === 'supplier' && name === PALLET_BLOCK
      ? t('mx.block.container')
      : zh
        ? (MATRIX_BLOCK_ZH[name] ?? blockTitle(name))
        : !fr
          ? (MATRIX_BLOCK_EN[name] ?? blockTitle(name))
          : blockTitle(name);
  const canJonas = mode === 'jonas' && canEditProduct(u) && !isSupplier(u);
  const canSupplier = mode === 'supplier' && isSupplier(u) && u.supplierId === p.supplierId;
  // Entrepôt (Logistique) : la palette seulement, le reste de la fiche en lecture
  const canPallet = mode === 'jonas' && !canJonas && !isSupplier(u) && can(u, 'product.pallet');
  const editable = (f: MatrixField) => f.who !== 'a' && (canJonas || (canSupplier && f.who !== 'j') || (canPallet && PALLET_CODES.has(f.code)));
  const respUe = useMemo(
    () =>
      [...new Set([RESP_UE_DEFAULT, ...state.products.map((x) => x.matrix?.values.GE02?.trim() ?? '').filter(Boolean)])].sort((a, b) =>
        a === RESP_UE_DEFAULT ? -1 : b === RESP_UE_DEFAULT ? 1 : a.localeCompare(b),
      ),
    [state.products],
  );

  // Champs affichés : ceux de l'onglet (JONAS) ; côté fournisseur, seulement les siens, tous onglets confondus
  const fields = mv.fields.filter((f) => (place ? f.place === place : true) && (mode === 'supplier' ? f.who === 'f' || f.who === 'v' : !REGIME_CODES.includes(f.code)));
  const showRegimes = mode === 'jonas' && place === 'conformite';
  // Étapes : nombre de champs obligatoires encore vides par étape ; on ouvre la première étape qui en a
  const leftIn = (st: MatrixStep) => fields.filter((f) => stepOf(f) === st && editable(f) && f.req && !fieldFilled(f, { ...mv.values, ...draft })).length;
  const stepList = MATRIX_STEPS.filter((st) => fields.some((f) => stepOf(f) === st));
  const active: MatrixStep | undefined = steps ? (step ?? stepList.find((st) => leftIn(st) > 0) ?? stepList[0]) : undefined;
  const dirty = Object.keys(draft).length;
  const set = (code: string, v: string) => setDraft((d) => ({ ...d, [code]: v }));
  const val = (f: MatrixField) => draft[f.code] ?? mv.values[f.code] ?? '';
  const proposed = (f: MatrixField) => !!p.matrix?.proposed?.[f.code] && !(f.code in draft);

  if (!fields.length && !showRegimes) return null;

  function save(): boolean {
    const values = Object.fromEntries(Object.entries(draft).filter(([c, v]) => (mv.source[c] === 'fiche' ? true : (p.matrix?.values[c] ?? '') !== v.trim())));
    if (Object.keys(values).length) {
      const errs = matrixErrors(values, mv.values);
      if (errs.length) {
        toast(`${t('mx.invalid')} ${errs.join(' · ')}`);
        return false;
      }
      // Dimensions du carton : un volume qui change de plus de 5 % touche la commande et le plan de chargement
      if (['CT03', 'CT04', 'CT05'].some((c) => c in values) && p.cbmCarton > 0) {
        const dim = (c: string) => Number((values[c] ?? mv.values[c] ?? '').replace(',', '.'));
        const L = dim('CT03');
        const W = dim('CT04');
        const H = dim('CT05');
        if (L > 0 && W > 0 && H > 0) {
          const cbm = (L * W * H) / 1e6;
          const delta = (cbm - p.cbmCarton) / p.cbmCarton;
          if (Math.abs(delta) > 0.05 && !window.confirm(t('mx.cbmConfirm', { from: p.cbmCarton.toFixed(3), to: cbm.toFixed(3), pct: Math.round(delta * 100) }))) return false;
        }
      }
      dispatch({ type: 'setMatrix', productId: p.id, values });
      toast(t('mx.saved', { n: Object.keys(values).length }));
    }
    setDraft({});
    setAdding(false);
    return true;
  }

  function toggleRegime(r: string) {
    const curR = mv.regimesSuggested ? [] : [...mv.regimes];
    const next = curR.includes(r) ? curR.filter((x) => x !== r) : curR.length < 3 ? [...curR, r] : curR;
    setDraft((d) => ({ ...d, ...Object.fromEntries(REGIME_CODES.map((c, i) => [c, next[i] ?? ''])) }));
  }

  function pieces(f: MatrixField, id: string, aria: string) {
    const v = { ...mv.values, ...draft };
    const n = pieceCount(v);
    const ps: Piece[] = Array.from({ length: n }, (_, i) => piecesOf(v)[i] ?? {});
    const ro = !editable(f);
    const put = (i: number, k: keyof Piece, x: string) => set(f.code, JSON.stringify(ps.map((q, j) => (j === i ? { ...q, [k]: x } : q))));
    const cols: [keyof Piece, string, string][] = [
      ['l', t('mx.len'), 'cm'],
      ['w', t('mx.wid'), 'cm'],
      ['h', t('mx.hei'), 'cm'],
      ['d', t('mx.dia'), 'cm'],
      ['c', t('mx.cap'), 'ml / g'],
    ];
    return (
      <div className="mx-pieces-w">
        <table className="mx-pieces" id={id} aria-label={aria}>
          <thead>
            <tr>
              <th />
              {cols.map(([k, label, unit]) => (
                <th key={k}>
                  {label} <small>({unit})</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ps.map((q, i) => (
              <tr key={i}>
                <th>{t('mx.piece', { n: i + 1 })}</th>
                {cols.map(([k, label]) => (
                  <td key={k}>
                    {ro ? (
                      (q[k] ?? '—')
                    ) : (
                      <input className="mx-input" inputMode="decimal" aria-label={`${t('mx.piece', { n: i + 1 })} ${label}`} value={q[k] ?? ''} onChange={(e) => put(i, k, e.target.value)} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  function input(f: MatrixField) {
    const v = val(f);
    const id = `mx-${p.id}-${f.code}`;
    const aria = `${f.code} ${L(f)}`;
    if (f.code === PIECES_CODE) return pieces(f, id, aria);
    if (!editable(f))
      return (
        <div className="mx-ro" id={id} aria-label={aria}>
          {isFilled(v) ? v : <span className="muted">{f.who === 'a' ? t('mx.who.a') : t('mx.toFillBy', { who: f.who === 'j' ? 'JONAS' : t('mx.theSupplier') })}</span>}
        </div>
      );
    if (f.list === 'OUINON' || f.list === 'USBC')
      return (
        <div className="mx-yn" role="radiogroup" aria-label={aria} id={id}>
          {MATRIX_LISTS[f.list].map((o) => (
            <button key={o} type="button" role="radio" aria-checked={v === o} className={v === o ? 'on' : ''} onClick={() => set(f.code, v === o ? '' : o)}>
              {zh ? O(o) : fr ? o.split(' / ')[0].replace('OUI', 'Oui').replace('NON', 'Non') : (o.split(' / ')[1] ?? o)}
            </button>
          ))}
        </div>
      );
    if (f.code === 'GE02') {
      if (adding)
        return (
          <span className="mx-unit">
            <input id={id} aria-label={aria} className="mx-input" autoFocus value={v === RESP_UE_DEFAULT ? '' : v} placeholder={t('mx.newRespUe')} onChange={(e) => set(f.code, e.target.value)} />
            <button type="button" className="btn ghost sm" onClick={() => (setAdding(false), set(f.code, RESP_UE_DEFAULT))}>
              {t('mx.cancelAdd')}
            </button>
          </span>
        );
      return (
        <select id={id} aria-label={aria} className="mx-input" value={v} onChange={(e) => (e.target.value === '+' ? (setAdding(true), set(f.code, '')) : set(f.code, e.target.value))}>
          {!respUe.includes(v) && v && <option value={v}>{v}</option>}
          {respUe.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
          <option value="+">{t('mx.addRespUe')}</option>
        </select>
      );
    }
    if (f.list === 'ARBO')
      return (
        <>
          <input id={id} aria-label={aria} className="mx-input" list="mx-arbo" value={v} placeholder={t('mx.arboPh')} onChange={(e) => set(f.code, e.target.value)} />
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
        <select id={id} aria-label={aria} className="mx-input" value={v} onChange={(e) => set(f.code, e.target.value)}>
          <option value="">{t('mx.choose')}</option>
          {!MATRIX_LISTS[f.list].includes(v) && v && <option value={v}>{v}</option>}
          {MATRIX_LISTS[f.list].map((o) => (
            <option key={o} value={o}>
              {O(o)}
            </option>
          ))}
        </select>
      );
    if (LONG.test(f.fr)) return <textarea id={id} aria-label={aria} className="mx-input" rows={3} value={v} onChange={(e) => set(f.code, e.target.value)} />;
    const unit = f.fr.match(UNIT)?.[1];
    return (
      <span className="mx-unit">
        <input id={id} aria-label={aria} className="mx-input" inputMode={unit ? 'decimal' : undefined} value={v} onChange={(e) => set(f.code, e.target.value)} />
        {unit && <i>{unit}</i>}
      </span>
    );
  }

  function row(f: MatrixField) {
    const src = mv.source[f.code];
    const me = editable(f);
    const filled = fieldFilled(f, { ...mv.values, ...draft });
    return (
      <div key={f.code} className={`mx-q who-${f.who === 'v' ? 'f' : f.who} ${me ? 'me' : 'other'} ${f.req && !filled ? 'todo' : ''}`}>
        <label htmlFor={`mx-${p.id}-${f.code}`} className="mx-ql">
          {!me && <Lock size={11} className="muted" aria-hidden />}{' '}
          {L(f)
            .replace(UNIT, '')
            .replace(/ – auto$/, '')
            .trim()}
          {f.req && f.who !== 'a' ? <b className="mx-req"> *</b> : null}
        </label>
        <div className="mx-qv">
          {input(f)}
          <div className="mx-hint">
            {src === 'fiche' && !(f.code in draft) && <span>{t('mx.fromSheet')}</span>}
            {src === 'auto' && <span>{f.who === 'a' ? t('mx.auto') : t('mx.autoEdit')}</span>}
            {proposed(f) &&
              (canJonas ? (
                <>
                  <span className="mx-tocheck">
                    <Sparkles size={12} /> {t('mx.proposed')}
                  </span>
                  <button type="button" className="btn xs" onClick={() => dispatch({ type: 'checkMatrix', productId: p.id, code: f.code, ok: true })}>
                    {t('mx.check')}
                  </button>
                </>
              ) : (
                <span className="mx-tocheck">{t('mx.proposed')}</span>
              ))}
          </div>
        </div>
      </div>
    );
  }

  // Regroupés par thème : onglet (portail fournisseur) puis bloc de la matrice
  const shownFields = active ? fields.filter((f) => stepOf(f) === active) : fields;
  const groups = (active ? [undefined] : place ? [place] : PLACES)
    .map((pl) => ({
      pl: pl ?? 'info',
      blocks: [...new Set(shownFields.filter((f) => !pl || f.place === pl).map((f) => f.bloc))].map((b) => ({ b, fs: shownFields.filter((f) => (!pl || f.place === pl) && f.bloc === b) })),
    }))
    .filter((g) => g.blocks.length || (showRegimes && g.pl === 'conformite'));
  const todo = fields.filter((f) => editable(f) && f.req && !fieldFilled(f, mv.values)).length;

  return (
    <section className="card pad mx mxp" aria-label={place ? t(`mx.place.${place}`) : t('mx.toComplete')}>
      <div className="mx-head">
        <div className="card-title" style={{ margin: 0 }}>
          {place ? t('mx.refTitle', { what: t(`mx.place.${place}`) }) : t('mx.toComplete')}
        </div>
        <span className={`mx-chip ${todo ? 'warn' : 'ok'}`}>{todo ? t('mx.myTodo', { n: todo }) : t('mx.myDone')}</span>
        <span className="grow" />
        {!steps && (
          <button type="button" className="btn xs ghost" aria-expanded={!hidden} onClick={toggleHidden}>
            {hidden ? t('mx.show') : t('mx.hide')}
          </button>
        )}
      </div>
      {steps && (
        <div className="mxs-steps" role="group" aria-label={t('mx.steps')}>
          {stepList.map((st, i) => {
            const n = leftIn(st);
            return (
              <button key={st} type="button" className={`${st === active ? 'on' : ''} ${n ? 'todo' : 'ok'}`} aria-pressed={st === active} onClick={() => setStep(st)}>
                <b>
                  {i + 1}. {t(`mx.step.${st}`)}
                </b>
                <small>{n ? t('mx.stepLeft', { n }) : t('mx.stepDone')}</small>
              </button>
            );
          })}
        </div>
      )}
      {(steps || !hidden) && (
        <>
          <p className="small muted mx-intro">
            {mode === 'supplier' ? t('mx.toCompleteSub') : t('mx.legend')}{' '}
            {mode === 'jonas' && (
              <>
                <span className="mx-key f">{t('mx.keyF')}</span> <span className="mx-key j">{t('mx.keyJ')}</span> <span className="mx-key a">{t('mx.keyA')}</span>
              </>
            )}
          </p>

          {showRegimes && canJonas && <p className="xs muted">{t('mx.aiHint')}</p>}
          {showRegimes && (
            <div className="mx-sum">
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
                  {dirty > 0 && (
                    <button type="button" className="btn xs primary" onClick={() => (save(), setEditRegimes(false))}>
                      {t('mx.save')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {groups.map((g) => (
            <div key={g.pl} className="mxp-group">
              {!place && !active && <h3 className="mxp-place">{t(`mx.place.${g.pl}`)}</h3>}
              {g.blocks.map(({ b, fs }) => (
                <div key={b} className="mxp-block">
                  <h4>{B(mv.blocks.find((x) => x.index === b)?.name ?? '')}</h4>
                  <div className="mx-qs">{fs.map(row)}</div>
                </div>
              ))}
            </div>
          ))}

          {!fields.length && !showRegimes && (
            <div className="mx-done">
              <CheckCircle2 size={22} className="green" /> {t('mx.allDone')}
            </div>
          )}
          {(canJonas || canSupplier || canPallet) && fields.some(editable) && (
            <div className="mx-form-f mxp-foot">
              {dirty > 0 && <span className="xs muted">{t('mx.pending', { n: dirty })}</span>}
              <span className="grow" />
              {active ? (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    if (dirty && !save()) return;
                    const next = stepList[stepList.indexOf(active) + 1];
                    if (next) setStep(next);
                  }}
                >
                  <Save size={14} /> {stepList.indexOf(active) < stepList.length - 1 ? t('mx.saveNext') : t('mx.save')}
                </button>
              ) : (
                <button type="button" className="btn sm primary" disabled={!dirty} onClick={save}>
                  <Save size={14} /> {t('mx.save')}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
