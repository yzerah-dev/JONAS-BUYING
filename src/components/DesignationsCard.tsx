import { useEffect, useState } from 'react';
import { Copy, Languages, Loader2, RefreshCw } from 'lucide-react';
import { canDesignations, currentUser, useStore } from '../data/store';
import type { PackLang, Product } from '../data/types';
import { PACK_LANGS, translateDesignation } from '../lib/designations';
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
 * Désignation produit traduite pour les packs : DE ES IT PL PT RO ET AR.
 * Créée automatiquement par Claude dès que le produit est ouvert (Développement, pack de la fiche produit),
 * refaite quand la désignation française change ; chaque langue se corrige à la main et se copie.
 */
export default function DesignationsCard({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const me = currentUser(state);
  const allowed = canDesignations(me);
  const d = p.designations;
  const source = p.name.trim();
  const outdated = !d || d.source !== source;
  const running = d?.status === 'running' && Date.now() - new Date(d.at).getTime() < STALE;
  const [editing, setEditing] = useState<PackLang | null>(null);
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('');

  const run = async (force = false) => {
    if (!allowed || !source) return;
    if (!force && tried.has(`${p.id}|${source}`)) return;
    tried.add(`${p.id}|${source}`);
    const at = new Date().toISOString();
    // Prise en charge : les autres utilisateurs voient « en cours » et n'en lancent pas une deuxième
    dispatch({ type: 'setDesignations', productId: p.id, designations: { source, texts: d?.source === source ? d.texts : {}, status: 'running', at } });
    const r = await translateDesignation(source, p.description?.en);
    if (typeof r === 'string') {
      const msg =
        r === 'not_configured'
          ? 'Traduction pas encore activée : clé Claude (ANTHROPIC_API_KEY) à ajouter dans Vercel.'
          : r === 'unavailable'
            ? 'Traduction automatique indisponible ici : saisissez les traductions.'
            : 'Traduction impossible pour le moment.';
      setNotice(msg);
      dispatch({ type: 'setDesignations', productId: p.id, designations: { source, texts: d?.source === source ? d.texts : {}, status: 'failed', at, error: msg } });
      return;
    }
    setNotice('');
    dispatch({ type: 'setDesignations', productId: p.id, designations: { source, texts: r, status: 'done', at: new Date().toISOString() } });
  };

  // Automatique : pas encore traduite, ou désignation changée
  useEffect(() => {
    if (allowed && outdated && !running) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id, source, allowed]);

  const all = PACK_LANGS.filter((l) => d?.texts[l.id])
    .map((l) => `${l.label} : ${d!.texts[l.id]}`)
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
          <button type="button" className="btn sm" onClick={() => copy(`FR : ${source}\n${all}`, 'Toutes les désignations')}>
            <Copy size={14} /> Tout copier
          </button>
        )}
        {allowed && (
          <button type="button" className="btn sm ghost" disabled={running} onClick={() => run(true)} title="Refaire toutes les traductions (les corrections à la main sont gardées)">
            <RefreshCw size={14} /> Retraduire
          </button>
        )}
      </header>
      <div className="dsg-src small">
        <span className="dsg-lang">FR</span> <b>{source}</b>
      </div>
      {(notice || (d?.status === 'failed' && d.error)) && <p className="small orange">{notice || d?.error}</p>}
      <div className="dsg-list">
        {PACK_LANGS.map((l) => {
          const text = d?.source === source ? d.texts[l.id] : undefined;
          const mine = d?.edited?.includes(l.id);
          return (
            <div key={l.id} className="dsg-row">
              <span className="dsg-lang" title={l.name}>
                {l.label}
              </span>
              {editing === l.id ? (
                <form
                  className="dsg-edit"
                  onSubmit={(e) => {
                    e.preventDefault();
                    dispatch({ type: 'editDesignation', productId: p.id, lang: l.id, text: draft });
                    toast(`Désignation ${l.label} enregistrée`);
                    setEditing(null);
                  }}
                >
                  <input className="input" dir={l.rtl ? 'rtl' : undefined} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={`Désignation ${l.name}`} />
                  <button type="submit" className="btn sm primary">
                    OK
                  </button>
                  <button type="button" className="btn sm ghost" onClick={() => setEditing(null)}>
                    Annuler
                  </button>
                </form>
              ) : (
                <>
                  <span className={`dsg-text ${text ? '' : 'muted'}`} dir={l.rtl ? 'rtl' : undefined} lang={l.id}>
                    {text ?? (running ? '…' : '—')}
                    {mine && <small className="dsg-mine"> corrigé</small>}
                  </span>
                  {text && (
                    <button type="button" className="icon-btn" aria-label={`Copier ${l.label}`} title="Copier" onClick={() => copy(text, `Désignation ${l.label}`)}>
                      <Copy size={14} />
                    </button>
                  )}
                  {allowed && (
                    <button
                      type="button"
                      className="btn sm ghost"
                      aria-label={`Modifier ${l.label}`}
                      onClick={() => {
                        setDraft(text ?? '');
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
