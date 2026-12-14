// Onglet « Référencement » : tableau de suivi de la matrice JONAS. Les champs se remplissent chacun à leur place
// (Informations produit, Commandes, Design & Pack, Logistique, Conformité) ; ici : le % rempli, ce qui manque,
// côté fournisseur et côté JONAS, et un lien vers l'onglet où le remplir.
import { useMemo } from 'react';
import { ArrowRight, CheckCircle2, ClipboardList, Sparkles } from 'lucide-react';
import type { Product } from '../data/types';
import { brandOf, useStore } from '../data/store';
import { PLACES, fieldFilled, matrixView, type MatrixField, type MatrixPlace } from '../lib/matrix';
import { useT } from '../i18n';

export default function ProductMatrix({ p, onGo }: { p: Product; onGo?: (place: MatrixPlace) => void }) {
  const { state } = useStore();
  const { t } = useT();
  const supplier = state.suppliers.find((s) => s.id === p.supplierId);
  const brand = p.brandId ? brandOf(state.brands, p.brandId).name : undefined;
  const mv = useMemo(() => matrixView(p, supplier, brand), [p, supplier, brand]);
  const req = (f: MatrixField) => f.req && f.who !== 'a';
  const missing = (f: MatrixField) => req(f) && !fieldFilled(f, mv.values);
  const proposed = mv.fields.filter((f) => p.matrix?.proposed?.[f.code]);
  const rows = PLACES.map((pl) => {
    const fs = mv.fields.filter((f) => f.place === pl);
    const r = fs.filter(req);
    return {
      pl,
      total: r.length,
      done: r.filter((f) => !missing(f)).length,
      sup: fs.filter((f) => missing(f) && f.who !== 'j'),
      jon: fs.filter((f) => missing(f) && f.who === 'j'),
      check: proposed.filter((f) => f.place === pl),
    };
  }).filter((r) => r.total || r.check.length);
  const name = (f: MatrixField) => f.fr.replace(/\s*\([^)]*\)\s*$/, '').replace(/ – auto$/, '');

  return (
    <section className="card pad mx" aria-label={t('mx.title')}>
      <div className="mx-head">
        <div className="card-title" style={{ margin: 0 }}>
          <ClipboardList size={18} className="green" /> {t('mx.title')}
        </div>
      </div>
      <p className="small muted mx-intro">{t('mx.dashIntro')}</p>

      <div className="mx-sum">
        <div className="mx-pct" aria-label={t('mx.completion')}>
          <b>{mv.pct} %</b>
          <span className="mx-bar" aria-hidden>
            <i style={{ width: `${mv.pct}%` }} className={mv.pct === 100 ? 'full' : mv.pct >= 60 ? 'mid' : ''} />
          </span>
        </div>
        <span className={`mx-chip ${mv.missingBy.j ? 'warn' : 'ok'}`}>{mv.missingBy.j ? t('mx.jonasMissing', { n: mv.missingBy.j }) : t('mx.jonasDone')}</span>
        <span className="mx-chip sup">{mv.missingBy.f ? t('mx.otherTodo', { n: mv.missingBy.f }) : t('mx.supplierDone')}</span>
        {proposed.length > 0 && (
          <span className="mx-chip warn">
            <Sparkles size={12} /> {t('mx.toVerify', { n: proposed.length })}
          </span>
        )}
        <span className="grow" />
        <div className="mx-reg">
          <span className="xs muted">{t('mx.regimes')}</span>
          {mv.regimes.map((r) => (
            <span key={r} className={`mx-rg ${mv.regimesSuggested ? 'sugg' : ''}`}>
              {r}
            </span>
          ))}
        </div>
      </div>

      <table className="mxd" aria-label={t('mx.dashTable')}>
        <thead>
          <tr>
            <th>{t('mx.where')}</th>
            <th className="c">{t('mx.filledCol')}</th>
            <th>{t('mx.keyF')}</th>
            <th>{t('mx.keyJ')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.pl} className={r.done === r.total && !r.check.length ? 'ok' : ''}>
              <th scope="row">{t(`mx.place.${r.pl}`)}</th>
              <td className="c">
                {r.done === r.total ? (
                  <span className="green">
                    <CheckCircle2 size={14} /> {r.done}/{r.total}
                  </span>
                ) : (
                  `${r.done}/${r.total}`
                )}
              </td>
              <td>
                <span className="mxd-list f">{r.sup.length ? r.sup.map(name).join(' · ') : '—'}</span>
              </td>
              <td>
                <span className="mxd-list j">
                  {r.jon.length ? r.jon.map(name).join(' · ') : r.check.length ? '' : '—'}
                  {r.check.length > 0 && (
                    <em>
                      {r.jon.length ? ' · ' : ''}
                      {t('mx.toVerifyList', { list: r.check.map(name).join(', ') })}
                    </em>
                  )}
                </span>
              </td>
              <td className="r">
                {onGo && (
                  <button type="button" className="btn xs" onClick={() => onGo(r.pl)}>
                    {t('mx.open')} <ArrowRight size={12} />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
