import { useEffect, useState } from 'react';
import { Copy, Languages, Loader2, RefreshCw } from 'lucide-react';
import { canDesignations, currentUser, useStore } from '../data/store';
import type { Product, ShortLang } from '../data/types';
import { SHORT_LANGS, SHORT_MAX, translateDesignation } from '../lib/designations';
import { toast } from './ui-shared';

/** Traduction en cours depuis plus de 10 min : abandonnée (onglet fermé), on peut la relancer */
const STALE = 10 * 60 * 1000;
/** Produits déjà envoyés pendant cette session (pas de nouvel essai en boucle) */
const tried = new Set<string>();

const copy = (text: string, what: string) =>
  navigator.clipboard?.writeText(text).then(
    () => toast(`${what} copié`),
    () => toast('Copie impossible'),
  );

/**
 * Désignation produit traduite pour les packs : EN NL DE ES IT PL PT RO ET AR, complète et courte (étiquette, ticket de caisse ;
 * la courte aussi en français). Créée automatiquement par Claude dès que le produit est ouvert (Développement, pack de la fiche produit),
 * refaite quand la désignation française change, relancée si elle avait échoué ou s'il manque une langue ou les courtes ;
 * chaque langue se corrige à la main et se copie.
 */
export default function DesignationsCard({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const me = currentUser(state);
  const allowed = canDesignations(me);
  const d = p.designations;
  const source = p.name.trim();
  const outdated = !d || d.source !== source;
  const running = d?.status === 'running' && Date.now() - new Date(d.at).getTime() < STALE;
  // Échec (service indisponible un temps) ou traduction d'avant l'anglais, le néerlandais et les courtes : relancée une fois par session
  const incomplete = !!d && d.source === source && !running && (d.status === 'failed' || (d.status === 'done' && (!d.texts.en || !d.texts.nl || !d.short)));
  const [editing, setEditing] = useState<ShortLang | null>(null);
  const [draft, setDraft] = useState('');
  const [draftShort, setDraftShort] = useState('');
  const [notice, setNotice] = useState('');

  const run = async (force = false) => {
    if (!allowed || !source) return;
    if (!force && tried.has(`${p.id}|${source}`)) return;
    tried.add(`${p.id}|${source}`);
    const at = new Date().toISOString();
    // Prise en charge : les autres utilisateurs voient « en cours » et n'en lancent pas une deuxième
    const keep = d?.source === source ? { texts: d.texts, ...(d.short ? { short: d.short } : {}) } : { texts: {} };
    dispatch({ type: 'setDesignations', productId: p.id, designations: { source, ...keep, status: 'running', at } });
    const r = await translateDesignation(source, p.description?.en);
    if (typeof r === 'string') {
      const msg =
        r === 'not_configured'
          ? 'Traduction pas encore activée : clé Claude (ANTHROPIC_API_KEY) à ajouter dans Vercel.'
          : r === 'unavailable'
            ? 'Traduction automatique indisponible ici : saisissez les traductions.'
            : 'Traduction impossible pour le moment.';
      setNotice(msg);
      dispatch({ type: 'setDesignations', productId: p.id, designations: { source, ...keep, status: 'failed', at, error: msg } });
      return;
    }
    setNotice('');
    dispatch({ type: 'setDesignations', productId: p.id, designations: { source, texts: r.texts, ...(r.short ? { short: r.short } : {}), status: 'done', at: new Date().toISOString() } });
  };

  // Automatique : pas encore traduite, désignation changée, échec ou langues manquantes
  useEffect(() => {
    if (allowed && (outdated || incomplete) && !running) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id, source, allowed]);

  const cur = d?.source === source ? d : undefined;
  const all = SHORT_LANGS.map((l) => {
    const full = l.id === 'fr' ? source : cur?.texts[l.id];
    const short = cur?.short?.[l.id];
    return full || short ? `${l.label} : ${full ?? '—'}${short ? ` | courte : ${short}` : ''}` : '';
  })
    .filter(Boolean)
    .join('\n');
  return (
    <section className="card pad dsg" aria-label="Désignation produit – traductions">
      <header className="dsg-head">
        <Languages size={18} />
        <b className="grow">Désignation produit – traductions</b>
        {running && (
          <span className="small muted">
            <Loader2 size={14} className="spin" /> Traduction en cours…
          </span>
        )}
        {all && (
          <button type="button" className="btn sm" onClick={() => copy(all, 'Toutes les désignations')}>
            <Copy size={14} /> Tout copier
          </button>
        )}
        {allowed && (
          <button type="button" className="btn sm ghost" disabled={running} onClick={() => run(true)} title="Refaire toutes les traductions (les corrections à la main sont gardées)">
            <RefreshCw size={14} /> Retraduire
          </button>
        )}
      </header>
      {(notice || (d?.status === 'failed' && d.error)) && <p className="small orange">{notice || d?.error}</p>}
      <div className="dsg-list">
        {SHORT_LANGS.map((l) => {
          // Français : la complète est la désignation du produit (modifiée sur la fiche) ; seule la courte se corrige ici
          const fr = l.id === 'fr';
          const text = l.id === 'fr' ? source : cur?.texts[l.id];
          const short = cur?.short?.[l.id];
          const mine = l.id !== 'fr' && cur?.edited?.includes(l.id);
          const mineShort = cur?.editedShort?.includes(l.id);
          const long = (short?.length ?? 0) > SHORT_MAX;
          const dir = l.rtl ? 'rtl' : undefined;
          return (
            <div key={l.id} className="dsg-row">
              <span className="dsg-lang" title={l.name}>
                {l.label}
              </span>
              {editing === l.id ? (
                <form
                  className="dsg-edit dsg-edit2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const changedText = !fr && draft.trim() !== (text ?? '');
                    const changedShort = draftShort.trim() !== (short ?? '');
                    if (changedText || changedShort) {
                      dispatch({ type: 'editDesignation', productId: p.id, lang: l.id, ...(changedText ? { text: draft } : {}), ...(changedShort ? { short: draftShort } : {}) });
                      toast(`Désignation ${l.label} enregistrée`);
                    }
                    setEditing(null);
                  }}
                >
                  {!fr && <input className="input" dir={dir} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={`Désignation ${l.name}`} placeholder="Complète" />}
                  <input
                    className="input"
                    dir={dir}
                    autoFocus={fr}
                    value={draftShort}
                    onChange={(e) => setDraftShort(e.target.value)}
                    aria-label={`Désignation courte ${l.name}`}
                    placeholder={`Courte (${SHORT_MAX} caractères max.)`}
                  />
                  <span className={`small ${draftShort.trim().length > SHORT_MAX ? 'orange' : 'muted'}`}>
                    {draftShort.trim().length}/{SHORT_MAX}
                  </span>
                  <button type="submit" className="btn sm primary">
                    OK
                  </button>
                  <button type="button" className="btn sm ghost" onClick={() => setEditing(null)}>
                    Annuler
                  </button>
                </form>
              ) : (
                <>
                  <div className="dsg-texts">
                    <span className={`dsg-text ${text ? '' : 'muted'}`} dir={dir} lang={l.id}>
                      {fr ? <b>{text}</b> : (text ?? (running ? '…' : '—'))}
                      {mine && <small className="dsg-mine"> corrigé</small>}
                    </span>
                    <span className="dsg-short small" data-testid={`dsg-short-${l.id}`}>
                      <span className="muted">Courte : </span>
                      <span className={short ? '' : 'muted'} dir={dir} lang={l.id}>
                        {short ?? (running ? '…' : '—')}
                      </span>
                      {short && (
                        <span className={long ? 'orange' : 'muted'}>
                          {' '}
                          ({short.length} car.{long ? ` : plus de ${SHORT_MAX}` : ''})
                        </span>
                      )}
                      {mineShort && <small className="dsg-mine"> corrigé</small>}
                    </span>
                  </div>
                  {text && !fr && (
                    <button type="button" className="icon-btn" aria-label={`Copier ${l.label}`} title="Copier la complète" onClick={() => copy(text, `Désignation ${l.label}`)}>
                      <Copy size={14} />
                    </button>
                  )}
                  {short && (
                    <button type="button" className="icon-btn" aria-label={`Copier courte ${l.label}`} title="Copier la courte" onClick={() => copy(short, `Désignation courte ${l.label}`)}>
                      <Copy size={12} />
                    </button>
                  )}
                  {allowed && (
                    <button
                      type="button"
                      className="btn sm ghost"
                      aria-label={`Modifier ${l.label}`}
                      onClick={() => {
                        setDraft(fr ? '' : (text ?? ''));
                        setDraftShort(short ?? '');
                        setEditing(l.id);
                      }}
                    >
                      Modifier
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
