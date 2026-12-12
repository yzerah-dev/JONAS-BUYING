// « Recherche IA » : bouton en haut de la fiche produit, et résultat « Analyse de la photo · douane et normes »
import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Database, Loader2, Sparkles } from 'lucide-react';
import { currentUser, useAuth, useStore } from '../data/store';
import type { AiResearch, Product } from '../data/types';
import { aiResearch } from '../lib/aiResearch';
import { erpCheck } from '../lib/erp';
import { fstamp } from '../lib/format';
import { toast } from './ui-shared';

/** Recherches lancées dans cette session : leur analyse s'affiche dépliée */
const justRun = new Set<string>();

const EMPTY: AiResearch = {
  at: '',
  by: '',
  withPhoto: false,
  designationFr: '',
  designationEn: '',
  material: '',
  hs: '',
  hsLabel: '',
  dutyFr: 0,
  antidumping: 0,
  dutyNote: '',
  norms: [],
  markings: [],
  documents: [],
  warnings: [],
};
/** « 9615 19 00 » */
const nc = (hs: string) => hs.replace(/^(\d{4})(\d{2})?(\d{2})?(\d*)$/, (_m, a, b, c, d) => [a, b, c, d].filter(Boolean).join(' '));

export function AiResearchButton({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  if (!auth.allowed({ type: 'setAiResearch', productId: p.id, research: EMPTY })) return null;
  const run = async () => {
    setBusy(true);
    try {
      const [r, erp] = await Promise.all([aiResearch(state, p), erpCheck(p)]);
      if (r === 'not_configured') return toast('Recherche IA pas encore activée : la clé Claude (ANTHROPIC_API_KEY) doit être ajoutée dans Vercel.');
      if (typeof r === 'string') return toast('Recherche impossible pour le moment : réessayez dans un instant.');
      const at = new Date().toISOString();
      justRun.add(at);
      dispatch({ type: 'setAiResearch', productId: p.id, research: { ...r.body, withPhoto: r.withPhoto, at, by: currentUser(state).name, ...(erp ? { erp } : {}) } });
      toast(
        `Recherche IA prête pour ${p.ref} : code NC ${nc(r.body.hs) || '—'}, droits ${r.body.dutyFr} %${erp ? (erp.found.length ? ` · existe dans l’ERP (${erp.found.map((f) => f.reference).join(', ')})` : ' · inconnu dans l’ERP') : ''}`,
      );
      setTimeout(() => document.getElementById(`air-${p.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="btn sm primary ai-btn" disabled={busy} onClick={run} title="Claude analyse la photo : désignation, code douanier, droits, normes, marquages, documents à demander">
      {busy ? <Loader2 size={14} className="spin" /> : <Sparkles size={16} strokeWidth={2.4} />} {busy ? 'Recherche en cours…' : p.aiResearch ? 'Refaire la recherche IA' : 'Recherche IA'}
    </button>
  );
}

export function AiResearchCard({ p }: { p: Product }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const r = p.aiResearch;
  const [toggled, setToggled] = useState<{ at: string; open: boolean } | null>(null);
  if (!r) return null;
  const cl = r.classification;
  const same = !!cl && cl.rayon === p.rayon && cl.famille === (p.famille ?? '') && cl.sousFamille === (p.sousFamille ?? '') && (cl.sousSousFamille ?? '') === (p.sousSousFamille ?? '');
  const apply = cl && {
    type: 'updateProducts' as const,
    items: [{ productId: p.id, patch: { rayon: cl.rayon, famille: cl.famille, sousFamille: cl.sousFamille, sousSousFamille: cl.sousSousFamille ?? '' } }],
    source: 'fiche' as const,
  };
  // Repliable : ouverte juste après une recherche lancée ici, repliée sinon (le choix de l'utilisateur prime)
  const open = toggled?.at === r.at ? toggled.open : justRun.has(r.at);
  const list = (title: string, items: string[]) =>
    items.length > 0 && (
      <>
        <div className="air-h">{title}</div>
        <ul>
          {items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </>
    );
  return (
    <div className="card pad mb air" id={`air-${p.id}`} role="region" aria-label="Analyse de la photo · douane et normes">
      <button type="button" className="air-h air-toggle" aria-expanded={open} onClick={() => setToggled({ at: r.at, open: !open })}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Analyse de la photo · douane et normes
        <span className="xs muted" style={{ textTransform: 'none', fontWeight: 400 }}>
          {' '}
          · {r.by} · {fstamp(r.at)}
          {r.withPhoto ? '' : ' · d’après la fiche (sans photo)'}
        </span>
        <span className="grow" />
        <span className="xs green" style={{ textTransform: 'none' }}>
          {open ? 'Masquer' : 'Afficher le détail'}
        </span>
      </button>
      <ErpBlock r={r} />
      {!open && (
        <div className="small">
          <b>{r.designationFr}</b>
          {r.hs && <span className="muted"> · NC {nc(r.hs)}</span>}
          <span className="muted"> · droits {r.dutyFr} %</span>
          {cl && <span className="muted"> · {[cl.rayon, cl.famille, cl.sousFamille, cl.sousSousFamille].filter(Boolean).join(' › ')}</span>}
        </div>
      )}
      {open && (
        <>
          <div className="air-title">
            <b>{r.designationFr}</b>
            {r.material && <span className="muted"> · {r.material}</span>}
          </div>
          {r.designationEn && <div className="small muted">EN : {r.designationEn}</div>}
          <div className="air-fig mt">
            <div>
              <small>Code NC UE</small>
              <b>{nc(r.hs) || '—'}</b>
              {r.hsLabel && <span className="xs muted">{r.hsLabel}</span>}
            </div>
            <div>
              <small>Droits France</small>
              <b>{r.dutyFr} %</b>
            </div>
            <div>
              <small>Antidumping</small>
              <b className={r.antidumping ? 'red' : ''}>{r.antidumping ? `${r.antidumping} %` : 'aucun'}</b>
            </div>
          </div>
          {r.dutyNote && <p className="small muted">{r.dutyNote}</p>}
          <div className="air-class mt">
            <small>Classement proposé</small>
            {cl ? (
              <>
                <b>{[cl.rayon, cl.famille, cl.sousFamille, cl.sousSousFamille].filter(Boolean).join(' › ')}</b>
                {same ? (
                  <span className="xs green">déjà appliqué</span>
                ) : (
                  apply &&
                  auth.allowed(apply) && (
                    <button
                      type="button"
                      className="btn sm primary"
                      onClick={() => {
                        dispatch(apply);
                        toast(`${p.ref} classé : ${[cl.rayon, cl.famille, cl.sousFamille, cl.sousSousFamille].filter(Boolean).join(' › ')}`);
                      }}
                    >
                      Appliquer ce classement
                    </button>
                  )
                )}
              </>
            ) : (
              <span className="small muted">Aucun classement de vos rayons ne correspond (complétez l’arborescence dans Paramètres).</span>
            )}
          </div>
          <div className="xs muted">Code NC et droits repris dans le prix de revient s’ils n’étaient pas déjà saisis (modifiables).</div>
          {r.norms.length > 0 && (
            <>
              <div className="air-h">Normes à respecter</div>
              <ul>
                {r.norms.map((n, i) => (
                  <li key={i}>
                    <b>{n.name}</b> : {n.why}
                  </li>
                ))}
              </ul>
            </>
          )}
          {list('Marquages / étiquette', r.markings)}
          {list('Documents à demander au fournisseur', r.documents)}
          {r.warnings.length > 0 && (
            <div className="air-warn">
              <b>
                <AlertTriangle size={14} /> Attention
              </b>
              <ul>
                {r.warnings.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Résultat de la recherche dans l'ERP : référence déjà connue (fiche, stock) ou nouvelle */
function ErpBlock({ r }: { r: AiResearch }) {
  const e = r.erp;
  if (!e) return null;
  return (
    <div className={`air-erp ${e.found.length ? 'known' : 'new'}`} role="status" aria-label="Recherche dans l’ERP">
      <Database size={15} />
      {e.found.length ? (
        <div className="grow">
          <b>Déjà dans l’ERP</b> <span className="muted xs">(stock arrêté au {e.asOf ?? '—'})</span>
          {e.found.map((f) => (
            <div key={f.reference} className="small">
              <b>{f.reference}</b>
              {f.designation && ` · ${f.designation}`}
              {f.rayon && <span className="muted"> · {f.rayon}</span>}
              {f.ean && <span className="muted"> · EAN {f.ean}</span>}
              <span className="muted">
                {' '}
                · stock réel {f.stockReel} · dispo {f.stockDispo}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="grow small">
          <b>Inconnu dans l’ERP</b> <span className="muted">: aucun article pour {e.asked.join(', ')} — nouvelle référence à créer.</span>
        </div>
      )}
    </div>
  );
}
