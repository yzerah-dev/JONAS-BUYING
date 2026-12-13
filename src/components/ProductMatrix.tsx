// Onglet « Référencement » : la matrice de référencement JONAS, remplie bloc par bloc.
// À gauche les étapes (blocs qui concernent le produit), à droite le bloc en cours : une question par ligne, Oui / Non en boutons,
// unités affichées, champs de l'autre partie en lecture. Vue simple = seulement ce qui me reste à remplir ; vue complète = toute la fiche.
import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardList, Lock, Save, Sparkles } from 'lucide-react';
import type { Product } from '../data/types';
import { brandOf, canEditProduct, currentUser, useStore } from '../data/store';
import { isSupplier } from '../data/permissions';
import { ARBO, REGIME_CODES, RESP_UE_DEFAULT, SHEET_CODES, arboLabel, blockTitle, isFilled, matrixView, type MatrixField } from '../lib/matrix';
import { MATRIX_LISTS } from '../data/matrixData';
import { toast } from './ui-shared';
import { useT } from '../i18n';

type Mode = 'jonas' | 'supplier';
const LONG = /description|INCI|liste |formule|avertissement|précautions|5 points|adresse|composition|ingrédients|textes|mots-clés|contenu du coffret|arguments/i;
const UNIT = /\((cm|mm|g|kg|ml|m³|jours|mois|°C|h|€|%|UVC|d)\b[^)]*\)/i;
const REGIMES = MATRIX_LISTS.REGIME ?? [];

/** Ce que contient chaque bloc, en une phrase (index = ordre des blocs de la matrice) */
const HELP: [string, string][] = [
  ['Les références et noms de l’article.', 'Item references and names.'],
  ['Où l’article se range chez JONAS et pour quelle saison.', 'JONAS classification and season.'],
  ['Prix, conditions d’achat et dates.', 'Price, purchase terms and dates.'],
  ['L’article lui-même : matière, couleurs, dimensions, poids, origine, usine.', 'The item itself: material, colours, size, weight, origin, factory.'],
  ['L’emballage de vente (ce que voit le client en magasin).', 'The retail packaging (what the shopper sees).'],
  ['Le poids de chaque matériau d’emballage, pour l’éco-contribution.', 'Weight of each packaging material (EPR / PPWR).'],
  ['Seulement s’il y a un sous-colis entre l’article et le carton.', 'Only if there is an inner pack between the item and the carton.'],
  ['Le carton d’expédition : colisage, dimensions, poids.', 'The shipping carton: units, size, weight.'],
  ['Seulement si l’article est livré dans un présentoir.', 'Only if the item comes in a display.'],
  ['Comment les cartons se rangent sur palette et en conteneur.', 'How cartons are stacked on pallets and in containers.'],
  ['Les obligations qui valent pour tous les produits (GPSR, REACH…).', 'Requirements for every product (GPSR, REACH…).'],
  ['Pour tout ce qui touche des aliments.', 'For anything that touches food.'],
  ['Pour les produits cosmétiques (dossier, INCI, CPNP…).', 'For cosmetics (PIF, INCI, CPNP…).'],
  ['Pour les mélanges classés CLP (entretien, détergents).', 'For CLP mixtures (cleaning, detergents).'],
  ['Pour les biocides et insecticides.', 'For biocides and insecticides.'],
  ['Pour les marchandises dangereuses ou inflammables (transport, stockage).', 'For dangerous or flammable goods (transport, storage).'],
  ['Pour les aérosols.', 'For aerosols.'],
  ['Pour les denrées alimentaires et boissons.', 'For food and drinks.'],
  ['Pour les jouets.', 'For toys.'],
  ['Pour les appareils électriques ou électroniques.', 'For electrical or electronic items.'],
  ['Pour les articles avec piles ou batterie.', 'For items with batteries.'],
  ['Pour le textile, les chaussures et la maroquinerie.', 'For textiles, footwear and leather goods.'],
  ['Pour le bois, le papier et les meubles (EUDR).', 'For wood, paper and furniture (EUDR).'],
  ['Pour les bougies et parfums d’ambiance.', 'For candles and home fragrance.'],
  ['Les photos et fichiers HD.', 'Photos and HD files.'],
  ['Les textes de vente pour le web et les marketplaces.', 'Sales copy for web and marketplaces.'],
  ['Les audits de l’usine.', 'Factory audits.'],
];

export default function ProductMatrix({ p, mode = 'jonas' }: { p: Product; mode?: Mode }) {
  const { state, dispatch } = useStore();
  const { t, lang } = useT();
  const u = currentUser(state);
  const supplier = state.suppliers.find((s) => s.id === p.supplierId);
  const brand = p.brandId ? brandOf(state.brands, p.brandId).name : undefined;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [view, setView] = useState<'simple' | 'complete'>('simple');
  const [cur, setCur] = useState<number>();
  const [editRegimes, setEditRegimes] = useState(false);
  /** Champs à liste où l'on ajoute une nouvelle valeur (« + Ajouter ») */
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  // Personne responsable UE : KOMPASS + celles déjà saisies sur les autres produits
  const respUe = useMemo(
    () =>
      [...new Set([RESP_UE_DEFAULT, ...state.products.map((x) => x.matrix?.values.GE02?.trim() ?? '').filter(Boolean)])].sort((a, b) =>
        a === RESP_UE_DEFAULT ? -1 : b === RESP_UE_DEFAULT ? 1 : a.localeCompare(b),
      ),
    [state.products],
  );
  const saved = useMemo(() => matrixView(p, supplier, brand), [p, supplier, brand]);
  const mv = useMemo(() => matrixView(p, supplier, brand, draft), [p, supplier, brand, draft]);
  const fr = mode === 'jonas' || lang === 'fr';
  const L = (f: MatrixField) => (fr ? f.fr : f.en);
  const canJonas = mode === 'jonas' && canEditProduct(u) && !isSupplier(u);
  const canSupplier = mode === 'supplier' && isSupplier(u) && u.supplierId === p.supplierId;
  const editable = (f: MatrixField) => f.who !== 'a' && !SHEET_CODES.has(f.code) && (canJonas || (canSupplier && f.who !== 'j'));
  /** À remplir par moi (d'après les valeurs enregistrées : un champ ne disparaît pas pendant la saisie) */
  // JONAS : sa part (colonnes bleues) + les valeurs fournisseur à valider ; fournisseur : sa part (orange / jaune)
  const mine = (f: MatrixField) => (mode === 'jonas' ? f.who === 'j' && !REGIME_CODES.includes(f.code) : f.who === 'f' || f.who === 'v');
  const toCheck = (f: MatrixField) => canJonas && f.who === 'v' && isFilled(saved.values[f.code]) && !p.matrix?.checked?.[f.code];
  const todo = (f: MatrixField) => editable(f) && ((mine(f) && f.req && !isFilled(saved.values[f.code])) || toCheck(f));
  const dirty = Object.keys(draft).length;
  const set = (code: string, v: string) => setDraft((d) => ({ ...d, [code]: v }));
  const val = (f: MatrixField) => draft[f.code] ?? mv.values[f.code] ?? '';
  const otherName = (f: MatrixField) => (f.who === 'j' ? 'JONAS' : f.who === 'a' ? t('mx.who.a') : t('mx.theSupplier'));

  // Blocs affichés : vue simple = ceux où il me reste quelque chose ; vue complète = tous ceux qui concernent le produit
  const blocks = saved.blocks.filter((b) => view === 'complete' || b.fields.some(todo));
  const curB = blocks.find((b) => b.index === cur) ?? blocks[0];
  const fields = curB ? curB.fields.filter((f) => view === 'complete' || todo(f)) : [];
  const myTodo = saved.fields.filter(todo).length;
  const pos = curB ? blocks.indexOf(curB) : -1;

  function save() {
    const values = Object.fromEntries(Object.entries(draft).filter(([c, v]) => (p.matrix?.values[c] ?? '') !== v.trim()));
    if (Object.keys(values).length) {
      dispatch({ type: 'setMatrix', productId: p.id, values });
      toast(t('mx.saved', { n: Object.keys(values).length }));
    }
    setDraft({});
  }
  function go(i: number) {
    save();
    setCur(blocks[i]?.index);
  }

  function toggleRegime(r: string) {
    const curR = mv.regimesSuggested ? [] : [...mv.regimes];
    const next = curR.includes(r) ? curR.filter((x) => x !== r) : curR.length < 3 ? [...curR, r] : curR;
    setDraft((d) => ({ ...d, ...Object.fromEntries(REGIME_CODES.map((c, i) => [c, next[i] ?? ''])) }));
  }

  function input(f: MatrixField) {
    const v = val(f);
    const id = `mx-${p.id}-${f.code}`;
    const aria = `${f.code} ${L(f)}`;
    if (!editable(f))
      return (
        <div className="mx-ro" id={id} aria-label={aria}>
          {isFilled(v) ? v : <span className="muted">{SHEET_CODES.has(f.code) ? t('mx.inSheet') : t('mx.toFillBy', { who: otherName(f) })}</span>}
        </div>
      );
    if (f.list === 'OUINON' || f.list === 'USBC')
      return (
        <div className="mx-yn" role="radiogroup" aria-label={aria} id={id}>
          {MATRIX_LISTS[f.list].map((o) => (
            <button key={o} type="button" role="radio" aria-checked={v === o} className={v === o ? 'on' : ''} onClick={() => set(f.code, v === o ? '' : o)}>
              {fr ? o.split(' / ')[0].replace('OUI', 'Oui').replace('NON', 'Non') : (o.split(' / ')[1] ?? o)}
            </button>
          ))}
        </div>
      );
    if (f.code === 'GE02') {
      if (adding[f.code])
        return (
          <span className="mx-unit">
            <input id={id} aria-label={aria} className="mx-input" autoFocus value={v === RESP_UE_DEFAULT ? '' : v} placeholder={t('mx.newRespUe')} onChange={(e) => set(f.code, e.target.value)} />
            <button type="button" className="btn ghost sm" onClick={() => (setAdding((a) => ({ ...a, [f.code]: false })), set(f.code, RESP_UE_DEFAULT))}>
              {t('mx.cancelAdd')}
            </button>
          </span>
        );
      return (
        <select
          id={id}
          aria-label={aria}
          className="mx-input"
          value={v}
          onChange={(e) => (e.target.value === '+' ? (setAdding((a) => ({ ...a, [f.code]: true })), set(f.code, '')) : set(f.code, e.target.value))}
        >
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
              {o}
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
    const v = val(f);
    const chk = p.matrix?.checked?.[f.code];
    const src = mv.source[f.code];
    const me = editable(f);
    return (
      <div key={f.code} className={`mx-q ${me ? 'me' : 'other'} ${me && f.req && !isFilled(v) ? 'todo' : ''}`}>
        <label htmlFor={`mx-${p.id}-${f.code}`} className="mx-ql">
          {!me && <Lock size={11} className="muted" aria-hidden />} {L(f).replace(UNIT, '').trim()}
          {f.req && me ? <b className="mx-req"> *</b> : null}
        </label>
        <div className="mx-qv">
          {input(f)}
          <div className="mx-hint">
            {src === 'fiche' && !(f.code in draft) && <span>{t('mx.fromSheet')}</span>}
            {src === 'auto' && <span>{t('mx.auto')}</span>}
            {f.who === 'v' &&
              isFilled(saved.values[f.code]) &&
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

  return (
    <section className="card pad mx" aria-label={t('mx.title')}>
      <div className="mx-head">
        <div className="card-title" style={{ margin: 0 }}>
          <ClipboardList size={18} className="green" /> {t('mx.title')}
        </div>
        <div className="mx-seg" role="group" aria-label={t('mx.view')}>
          <button type="button" className={view === 'simple' ? 'on' : ''} aria-pressed={view === 'simple'} onClick={() => (save(), setView('simple'), setCur(undefined))}>
            {t('mx.simple')}
          </button>
          <button type="button" className={view === 'complete' ? 'on' : ''} aria-pressed={view === 'complete'} onClick={() => (save(), setView('complete'))}>
            {t('mx.complete')}
          </button>
        </div>
      </div>
      <p className="small muted mx-intro">
        {view === 'simple' ? t('mx.introSimple') : t('mx.introComplete')} {t('mx.elsewhere')}
      </p>

      <div className="mx-sum">
        <div className="mx-pct" aria-label={t('mx.completion')}>
          <b>{saved.pct} %</b>
          <span className="mx-bar" aria-hidden>
            <i style={{ width: `${saved.pct}%` }} className={saved.pct === 100 ? 'full' : saved.pct >= 60 ? 'mid' : ''} />
          </span>
        </div>
        <span className={`mx-chip ${myTodo ? 'warn' : 'ok'}`}>{myTodo ? t('mx.myTodo', { n: myTodo }) : t('mx.myDone')}</span>
        <span className="xs muted">{mode === 'jonas' ? t('mx.otherTodo', { n: saved.missingBy.f }) : t('mx.jonasTodo', { n: saved.missingBy.j })}</span>
        <span className="grow" />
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

      {!curB ? (
        <div className="mx-done">
          <CheckCircle2 size={28} className="green" />
          <div>
            <b>{t('mx.allDone')}</b>
            <div className="small muted">{t('mx.allDoneSub')}</div>
          </div>
        </div>
      ) : (
        <div className="mx-wiz">
          <nav className="mx-steps" aria-label={t('mx.steps')}>
            {blocks.map((b, i) => {
              const mine = b.fields.filter(todo).length;
              return (
                <button key={b.index} type="button" className={`mx-step ${b === curB ? 'on' : ''}`} aria-current={b === curB ? 'step' : undefined} onClick={() => go(i)}>
                  <span className={`mx-num ${mine ? '' : b.missing ? 'ro' : 'ok'}`} title={mine ? undefined : b.missing ? t('mx.waitOther') : undefined}>
                    {!mine && !b.missing ? '✓' : i + 1}
                  </span>
                  <span className="mx-step-n">{blockTitle(b.name)}</span>
                  {mine > 0 && <span className="mx-step-c">{mine}</span>}
                </button>
              );
            })}
          </nav>
          <div className="mx-form" id={`mx-b-${curB.index}`}>
            <div className="xs muted">{t('mx.stepOf', { a: pos + 1, b: blocks.length })}</div>
            <h3>{blockTitle(curB.name)}</h3>
            <p className="small muted">{(HELP[curB.index] ?? ['', ''])[fr ? 0 : 1]}</p>
            {fields.length ? <div className="mx-qs">{fields.map(row)}</div> : <p className="small muted">{t('mx.nothingHere')}</p>}
            <div className="mx-form-f">
              <button type="button" className="btn sm" disabled={pos <= 0} onClick={() => go(pos - 1)}>
                <ArrowLeft size={14} /> {t('mx.prev')}
              </button>
              <span className="grow" />
              {dirty > 0 && <span className="xs muted">{t('mx.pending', { n: dirty })}</span>}
              <button type="button" className="btn sm" disabled={!dirty} onClick={save}>
                <Save size={14} /> {t('mx.save')}
              </button>
              {pos < blocks.length - 1 && (
                <button type="button" className="btn sm primary" onClick={() => go(pos + 1)}>
                  {dirty ? t('mx.saveNext') : t('mx.next')} <ArrowRight size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
