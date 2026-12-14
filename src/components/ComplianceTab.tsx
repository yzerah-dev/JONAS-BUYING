import { useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  ClipboardList,
  Eye,
  FileCheck2,
  FileSignature,
  FlaskConical,
  Globe2,
  Plus,
  Recycle,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  TreePine,
  Upload,
} from 'lucide-react';
import { byId, canPpwr, currentUser, useStore } from '../data/store';
import { can } from '../data/permissions';
import type { Product } from '../data/types';
import { getBlob, newFileId, putBlob } from '../lib/files';
import { TODAY, fdate } from '../lib/format';
import { ppwrChecks, ppwrProgress, type PpwrAnswer } from '../lib/ppwr';
import {
  DOC_NEED_LABEL,
  EUDR_COMMODITIES,
  EUDR_DEADLINES,
  FDS_HINTS,
  FDS_NEED_LABEL,
  FDS_SECTIONS,
  GHS,
  H_PHRASES,
  LEGISLATIONS,
  ORFILA,
  P_PHRASES,
  REQUEST_ITEMS,
  detectEudr,
  detectLaws,
  docNeed,
  docProgress,
  eudrProgress,
  fdsNeed,
  fdsProgress,
  lawOf,
  missingItems,
  reqItem,
  type Area,
  type EuDocData,
  type EudrData,
  type FdsData,
  type FdsIngredient,
  type GhsCode,
} from '../lib/compliance';
import { aiEstimate, autofill, factsOf } from '../lib/complianceAi';
import PpwrTab, { Answer, Section } from './PpwrTab';
import { DocList } from './ProductDocs';
import PdfViewer from './PdfViewer';
import { Dialog } from './QuoteDialogs';
import { toast } from './ui-shared';

type Sub = 'ppwr' | 'eudr' | 'doc' | 'fds';

/** Champ texte enregistré en le quittant */
function Txt({ label, value, onSave, ph, area, disabled, hint }: { label: string; value?: string; onSave: (v: string) => void; ph?: string; area?: boolean; disabled?: boolean; hint?: string }) {
  const common = {
    'aria-label': label,
    defaultValue: value ?? '',
    placeholder: ph,
    disabled,
    onBlur: (e: { target: { value: string } }) => e.target.value.trim() !== (value ?? '') && onSave(e.target.value.trim()),
  };
  return (
    <label className="ppwr-field">
      <span>{label}</span>
      {area ? <textarea key={value ?? ''} rows={3} {...common} /> : <input key={value ?? ''} {...common} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

function Pill({ ok, total, na, label }: { ok: number; total: number; na?: string; label?: string }) {
  if (na) return <span className="cf-pill na">{na}</span>;
  const pct = total ? Math.round((ok / total) * 100) : 0;
  return <span className={`cf-pill ${pct === 100 ? 'ok' : pct ? 'mid' : ''}`}>{label ?? `${pct} %`}</span>;
}

/** Documents d'un volet (FDS, RDUE, DUE-C) : type, envoi, liste avec aperçu */
function AreaDocs({ p, area, types, ro, empty }: { p: Product; area: Area; types: string[]; ro: boolean; empty: string }) {
  const { dispatch } = useStore();
  const [docType, setDocType] = useState(types[0]);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const list = (p.compliance?.docs ?? []).filter((d) => d.area === area);
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      const docs = [];
      for (const [i, f] of [...files].entries()) {
        const id = newFileId('internal/conformite', `${p.id}-${area}`, i);
        await putBlob(id, f);
        docs.push({ id, docType, name: f.name, size: f.size, type: f.type, area });
      }
      dispatch({ type: 'addComplianceDocs', productId: p.id, docs });
      toast(`${docs.length} document(s) ajouté(s) : ${docType}`);
    } catch {
      toast('Envoi impossible : espace de stockage insuffisant ou refusé.');
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  }
  return (
    <>
      {!ro && (
        <div className="ppwr-up cf-up">
          <select aria-label={`Type de document ${area}`} value={docType} onChange={(e) => setDocType(e.target.value)}>
            {types.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <button type="button" className="btn sm" disabled={busy} onClick={() => ref.current?.click()}>
            <Upload size={14} /> Joindre
          </button>
          <input ref={ref} type="file" multiple hidden aria-label={`Fichier ${area}`} onChange={(e) => void upload(e.target.files)} />
        </div>
      )}
      <DocList
        items={list.map((x) => ({
          key: x.id,
          group: x.docType,
          name: x.name,
          sub: x.uploadedBy,
          type: x.type,
          size: x.size,
          at: x.uploadedAt,
          load: async () => getBlob(x.id).catch(() => undefined),
        }))}
        empty={empty}
        onRemove={ro ? undefined : (x) => dispatch({ type: 'removeComplianceDoc', productId: p.id, docId: x.key })}
      />
    </>
  );
}

/** Onglet Conformité de la fiche produit : PPWR, RDUE, déclaration UE de conformité, FDS ; remplissage par IA et demande au fournisseur */
export default function ComplianceTab({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const me = currentUser(state);
  const ro = !canPpwr(me);
  const [sub, setSub] = useState<Sub>('ppwr');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ filled: { area: string; text: string }[]; ai: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const c = p.compliance ?? {};
  const facts = factsOf(state, p);
  const laws = c.doc?.laws ?? detectLaws(facts);
  const need = docNeed(laws);
  const fds = fdsNeed(facts);
  const fdsNow = c.fds?.need ?? fds.need;
  const eudrIn = c.eudr?.scope ? c.eudr.scope === 'oui' : detectEudr(facts).length > 0;
  const ppwrNow = ppwrProgress(ppwrChecks(p.ppwr ?? {}, state.settings.ppwr))[0];
  const missing = missingItems({
    ppwr: p.ppwr ?? {},
    compliance: c,
    laws,
    fds: fds.need,
    eudr: eudrIn,
    quality: (p.pack.files ?? []).filter((f) => f.kind === 'quality').map((f) => f.docType ?? 'Autre'),
  });
  const req = c.request && !c.request.closedAt ? c.request : undefined;
  const toAsk = missing.filter((k) => !req?.items.includes(k));

  async function fill() {
    setBusy(true);
    try {
      const est = await aiEstimate(state, p);
      const r = autofill(state, p, me, est);
      // Référencement : régimes et conformité générale proposés, à vérifier par JONAS
      // Chargé à la demande : la matrice reste hors du paquet principal
      const { proposeCompliance } = await import('../lib/matrix');
      const mx = proposeCompliance(p, byId(state.suppliers, p.supplierId), est ? est.standards.map((x) => x.ref) : null);
      if (Object.keys(mx).length) {
        dispatch({ type: 'setMatrix', productId: p.id, values: mx, proposed: true });
        r.filled.push({ area: 'Référencement', text: `${Object.keys(mx).length} information(s) proposée(s) à vérifier (régimes, conformité générale)` });
      }
      if (r.ppwr) dispatch({ type: 'setPpwr', productId: p.id, data: r.ppwr, label: 'rempli automatiquement' });
      dispatch({
        type: 'setCompliance',
        productId: p.id,
        data: { ...r.compliance, autofill: { at: new Date().toISOString(), by: me.name, filled: r.filled.length } },
        label: `remplissage automatique (${r.filled.length} information(s)${r.ai ? ', avec Claude' : ''})`,
      });
      setResult({ filled: r.filled, ai: r.ai });
    } finally {
      setBusy(false);
    }
  }

  const tabs: { id: Sub; label: string; icon: ReactNode; pill: ReactNode }[] = [
    { id: 'ppwr', label: 'PPWR', icon: <Recycle size={16} />, pill: <Pill ok={ppwrNow.ok} total={ppwrNow.total} /> },
    {
      id: 'eudr',
      label: 'RDUE',
      icon: <TreePine size={16} />,
      pill: eudrIn ? <Pill {...eudrProgress(c.eudr)} /> : <Pill ok={0} total={0} na="Hors champ" />,
    },
    { id: 'doc', label: 'DUE-C', icon: <FileSignature size={16} />, pill: <Pill {...docProgress(c.doc)} /> },
    {
      id: 'fds',
      label: 'FDS',
      icon: <FlaskConical size={16} />,
      pill: fdsNow === 'non' ? <Pill ok={0} total={0} na="Non concerné" /> : <Pill {...fdsProgress(c.fds)} />,
    },
  ];

  return (
    <div className="cf">
      <div className="card cf-head">
        <div className="cf-head-l">
          <div className="ppwr-kicker">
            <ShieldCheck size={16} /> Conformité réglementaire
          </div>
          <h2>{missing.length ? `${missing.length} information(s) ou document(s) à obtenir` : 'Dossier de conformité complet'}</h2>
          <p className="muted small">
            Déclaration UE : {DOC_NEED_LABEL[need].toLowerCase()} · FDS : {FDS_NEED_LABEL[fdsNow].toLowerCase()} · RDUE : {eudrIn ? 'concerné' : 'hors champ'}
            {c.autofill ? ` · rempli automatiquement le ${fdate(c.autofill.at.slice(0, 10))} par ${c.autofill.by}` : ''}
          </p>
        </div>
        {!ro && (
          <div className="cf-actions">
            <button type="button" className="btn primary" disabled={busy} onClick={() => void fill()}>
              <Sparkles size={16} /> {busy ? 'Recherche en cours…' : 'Remplir par IA'}
            </button>
            <button type="button" className="btn" onClick={() => setAsking(true)}>
              <Send size={16} /> Demander au fournisseur{toAsk.length ? ` (${toAsk.length})` : ''}
            </button>
          </div>
        )}
      </div>

      {c.request && <RequestCard p={p} ro={ro} />}

      <div className="cf-tabs" role="tablist" aria-label="Volets de conformité">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={sub === t.id} className={`cf-tab ${sub === t.id ? 'on' : ''}`} onClick={() => setSub(t.id)}>
            {t.icon}
            <b>{t.label}</b>
            {t.pill}
          </button>
        ))}
      </div>

      {sub === 'ppwr' && <PpwrTab key={p.id} p={p} />}
      {sub === 'eudr' && <EudrPane key={p.id} p={p} ro={ro} inScope={eudrIn} />}
      {sub === 'doc' && <DocPane key={p.id} p={p} ro={ro} laws={laws} />}
      {sub === 'fds' && <FdsPane key={p.id} p={p} ro={ro} need={fdsNow} why={c.fds?.need ? 'choisi à la main' : fds.why} />}

      {result && (
        <Dialog
          title="Remplissage automatique"
          sub={
            result.ai
              ? 'Fiche, recherche IA, contrôle du pack, réponses du fournisseur et estimation de Claude'
              : 'Fiche, recherche IA, contrôle du pack et réponses du fournisseur (Claude indisponible)'
          }
          onClose={() => setResult(null)}
          foot={
            <>
              <button type="button" className="btn" onClick={() => setResult(null)}>
                Fermer
              </button>
              {toAsk.length > 0 && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    setResult(null);
                    setAsking(true);
                  }}
                >
                  <Send size={15} /> Demander les {toAsk.length} manquant(s) au fournisseur
                </button>
              )}
            </>
          }
        >
          {result.filled.length ? (
            <ul className="cf-filled">
              {result.filled.map((f, i) => (
                <li key={i}>
                  <span className="cf-area">{f.area}</span> {f.text}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Rien de plus à déduire : tout ce qui est connu est déjà rempli.</p>
          )}
          {missing.length > 0 && (
            <div>
              <b className="small">Reste à obtenir du fournisseur</b>
              <ul className="cf-missing">
                {missing.map((k) => (
                  <li key={k}>{reqItem(k)?.label.fr}</li>
                ))}
              </ul>
            </div>
          )}
        </Dialog>
      )}
      {asking && <RequestDialog p={p} missing={missing} onClose={() => setAsking(false)} />}
    </div>
  );
}

/** Choix des éléments à demander (les manquants sont cochés) et message au fournisseur */
function RequestDialog({ p, missing, onClose }: { p: Product; missing: string[]; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const open = p.compliance?.request && !p.compliance.request.closedAt ? p.compliance.request : undefined;
  const [sel, setSel] = useState<string[]>(missing.filter((k) => !open?.items.includes(k)));
  const [note, setNote] = useState('');
  const sup = byId(state.suppliers, p.supplierId);
  const areas: { a: Area; t: string }[] = [
    { a: 'ppwr', t: 'Emballage (PPWR)' },
    { a: 'doc', t: 'Déclaration UE de conformité' },
    { a: 'fds', t: 'Fiche de données de sécurité' },
    { a: 'eudr', t: 'Déforestation (RDUE)' },
  ];
  return (
    <Dialog
      title="Demander au fournisseur"
      sub={`${sup?.name ?? 'Fournisseur'} le verra dans son portail (onglet Conformité), en français, anglais ou chinois.`}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!sel.length}
            onClick={() => {
              dispatch({ type: 'requestCompliance', productId: p.id, items: sel, note });
              toast(`Demande envoyée au fournisseur : ${sel.length} élément(s)`);
              onClose();
            }}
          >
            <Send size={15} /> Envoyer la demande ({sel.length})
          </button>
        </>
      }
    >
      {areas.map(({ a, t }) => (
        <div key={a} className="cf-req-group">
          <b className="small">{t}</b>
          {REQUEST_ITEMS.filter((i) => i.area === a).map((i) => {
            const already = open?.items.includes(i.key);
            return (
              <label key={i.key} className={`ppwr-check ${missing.includes(i.key) ? '' : 'cf-opt'}`}>
                <input
                  type="checkbox"
                  aria-label={i.label.fr}
                  checked={already || sel.includes(i.key)}
                  disabled={already}
                  onChange={(e) => setSel(e.target.checked ? [...sel, i.key] : sel.filter((k) => k !== i.key))}
                />
                <span>
                  <b>
                    {i.label.fr}
                    {already ? ' — déjà demandé' : missing.includes(i.key) ? ' — manquant' : ''}
                  </b>
                  <small className="muted">{i.hint.fr}</small>
                </span>
              </label>
            );
          })}
        </div>
      ))}
      <label className="ppwr-field">
        <span>Message au fournisseur (facultatif)</span>
        <textarea
          aria-label="Message au fournisseur"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="ex. merci de joindre les rapports avant le départ de la marchandise"
        />
      </label>
    </Dialog>
  );
}

/** Suivi de la demande au fournisseur : ce qui est demandé, ce qu'il a répondu */
function RequestCard({ p, ro }: { p: Product; ro: boolean }) {
  const { dispatch } = useStore();
  const r = p.compliance!.request!;
  const ans = r.answers ?? {};
  const done = r.items.filter((k) => ans[k]).length;
  const docs = [...(p.ppwr?.docs ?? []), ...(p.compliance?.docs ?? [])];
  return (
    <section className={`card cf-req ${r.closedAt ? 'closed' : ''}`} aria-label="Demande au fournisseur">
      <header className="ppwr-card-h">
        <span className="pi-ic">
          <ClipboardList size={18} />
        </span>
        <div>
          <h3>
            Demande au fournisseur · {done}/{r.items.length} reçu(s)
          </h3>
          <small className="muted">
            envoyée le {fdate(r.at.slice(0, 10))} par {r.by}
            {r.closedAt ? ` · close le ${fdate(r.closedAt.slice(0, 10))}` : ''}
            {r.note ? ` · « ${r.note} »` : ''}
          </small>
        </div>
        <span className="grow" />
        {!ro && !r.closedAt && (
          <button type="button" className="btn sm" onClick={() => dispatch({ type: 'closeComplianceRequest', productId: p.id })}>
            Clore la demande
          </button>
        )}
      </header>
      <div className="cf-req-list">
        {r.items.map((k) => {
          const def = reqItem(k);
          const a = ans[k];
          const files = docs.filter((d) => a?.files?.includes(d.id));
          return (
            <div key={k} className={`cf-req-row ${a ? 'ok' : ''}`}>
              {a ? <CheckCircle2 size={17} className="green" /> : <CircleDashed size={17} className="muted" />}
              <div className="grow">
                <b>{def?.label.fr ?? k}</b>
                {a ? (
                  <div className="small">
                    {Object.entries(a.values ?? {})
                      .filter(([, v]) => v)
                      .map(([f, v]) => (
                        <div key={f}>
                          <span className="muted">{def?.fields?.find((x) => x.k === f)?.label.fr ?? f} :</span> {v}
                        </div>
                      ))}
                    {a.rows?.map((x, i) => (
                      <div key={i}>
                        {x.name} · {x.material}
                        {x.weightG ? ` · ${x.weightG} g` : ''}
                        {x.recycledPct ? ` · ${x.recycledPct} % recyclé` : ''}
                      </div>
                    ))}
                    {files.length > 0 && <div className="muted">Fichier(s) : {files.map((f) => f.name).join(', ')} (rangés dans les documents)</div>}
                    <div className="xs muted">
                      reçu le {fdate(a.at.slice(0, 10))} · {a.by}
                    </div>
                  </div>
                ) : (
                  <div className="xs muted">en attente</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ─────────────────────────── RDUE ─────────────────────────── */

const EUDR_DOC_TYPES = ['Preuve de légalité RDUE', 'Géolocalisation (GeoJSON / KML)', 'Évaluation des risques RDUE', 'Déclaration de diligence (DDS)', 'Autre'];

function EudrPane({ p, ro, inScope }: { p: Product; ro: boolean; inScope: boolean }) {
  const { state, dispatch } = useStore();
  const e: EudrData = p.compliance?.eudr ?? {};
  const detected = detectEudr(factsOf(state, p));
  const put = (patch: Partial<EudrData>, label: string) => {
    dispatch({ type: 'setCompliance', productId: p.id, data: { eudr: { ...e, ...patch } }, label: `RDUE — ${label}` });
    toast(`RDUE : ${label}`);
  };
  const prog = eudrProgress(e);
  const checks: [string, boolean][] = [
    ['Matières et code NC identifiés', (e.commodities ?? []).length > 0 && !!e.hs],
    ['Pays (et région) de production', !!e.country],
    ['Géolocalisation de toutes les parcelles', !!e.geo || (p.compliance?.docs ?? []).some((d) => d.docType === 'Géolocalisation (GeoJSON / KML)')],
    ['Date ou période de production', !!(e.productionFrom || e.productionTo)],
    ['Sans déforestation après le 31/12/2020', e.deforestationFree === 'ok'],
    ['Produit conformément à la législation du pays', e.legal === 'ok'],
    ['Risque évalué (négligeable, ou atténué)', e.risk === 'negligeable' || (e.risk === 'non_negligeable' && !!e.mitigation)],
    ['Déclaration de diligence déposée (n° de référence)', !!(e.ddsRef || e.upstreamRef)],
  ];
  return (
    <div className="ppwr">
      <div className="card ppwr-hero">
        <div className="ppwr-hero-l">
          <div className="ppwr-kicker">
            <TreePine size={16} /> RDUE · règlement (UE) 2023/1115 produits sans déforestation
          </div>
          <h2>{inScope ? `${prog.ok}/${prog.total} éléments de diligence raisonnée` : 'Produit hors du champ du RDUE'}</h2>
          <p className="muted small">
            Bois (dont papier, carton vendu comme produit, meubles, imprimés), caoutchouc, cuir, cacao, café, palme, soja. L’emballage qui protège un autre produit n’est pas concerné.
            {detected.length ? ` Repéré dans la fiche : ${detected.map((k) => EUDR_COMMODITIES.find((x) => x.key === k)?.label).join(', ')}.` : ''}
          </p>
          <div className="ppwr-roles cf-scope" role="radiogroup" aria-label="Champ du RDUE">
            {(
              [
                ['oui', 'Concerné'],
                ['non', 'Hors champ'],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={(e.scope ?? (inScope ? 'oui' : 'non')) === v}
                className={`ppwr-role ${(e.scope ?? (inScope ? 'oui' : 'non')) === v ? 'on' : ''}`}
                disabled={ro}
                onClick={() => put({ scope: v }, l.toLowerCase())}
              >
                <b>{l}</b>
              </button>
            ))}
          </div>
        </div>
        <div className="ppwr-steps">
          {EUDR_DEADLINES.map((d) => (
            <div key={d.date} className={`ppwr-step ${d.date <= TODAY ? 'now' : ''}`}>
              <div>
                <b>{d.label}</b>
                <small className="muted">{d.what}</small>
              </div>
            </div>
          ))}
          <small className="muted">Dates après le report de 2025 : à vérifier si le règlement est de nouveau modifié.</small>
        </div>
      </div>
      {inScope && (
        <>
          <div className="ppwr-grid">
            <Section title="Matière et origine" icon={<Globe2 size={18} />} sub="Article 9 : informations à collecter">
              <div className="cf-chips" role="group" aria-label="Matières RDUE">
                {EUDR_COMMODITIES.map((x) => {
                  const on = (e.commodities ?? []).includes(x.key);
                  return (
                    <button
                      key={x.key}
                      type="button"
                      aria-pressed={on}
                      className={`cf-chip ${on ? 'on' : ''}`}
                      disabled={ro}
                      onClick={() => put({ commodities: on ? (e.commodities ?? []).filter((k) => k !== x.key) : [...(e.commodities ?? []), x.key] }, `matière ${x.label}`)}
                    >
                      {x.label}
                    </button>
                  );
                })}
              </div>
              <div className="cf-2">
                <Txt label="Code NC" value={e.hs} disabled={ro} onSave={(v) => put({ hs: v }, 'code NC')} ph="ex. 44209190" />
                <Txt label="Essence / espèce" value={e.species} disabled={ro} onSave={(v) => put({ species: v }, 'essence')} ph="ex. hêtre (Fagus sylvatica)" />
                <Txt label="Pays de production" value={e.country} disabled={ro} onSave={(v) => put({ country: v }, 'pays de production')} ph="ex. Chine" />
                <Txt label="Région" value={e.region} disabled={ro} onSave={(v) => put({ region: v }, 'région')} ph="ex. Heilongjiang" />
                <Txt label="Production du" value={e.productionFrom} disabled={ro} onSave={(v) => put({ productionFrom: v }, 'début de production')} ph="ex. 2026-03" />
                <Txt label="Production au" value={e.productionTo} disabled={ro} onSave={(v) => put({ productionTo: v }, 'fin de production')} ph="ex. 2026-06" />
              </div>
              <Txt
                label="Géolocalisation des parcelles"
                area
                value={e.geo}
                disabled={ro}
                onSave={(v) => put({ geo: v }, 'géolocalisation')}
                ph="latitude, longitude (6 décimales) par parcelle ; polygone GeoJSON au-delà de 4 ha"
              />
            </Section>
            <Section title="Diligence raisonnée" icon={<ShieldCheck size={18} />} sub="Articles 10 à 12 : risque et atténuation">
              <div className="ppwr-q">
                <div>
                  <b>Sans déforestation</b>
                  <small className="muted">Aucune déforestation ni dégradation des forêts après le 31/12/2020</small>
                </div>
                <Answer label="Sans déforestation" value={e.deforestationFree} disabled={ro} onChange={(v: PpwrAnswer) => put({ deforestationFree: v }, 'sans déforestation')} />
              </div>
              <div className="ppwr-q">
                <div>
                  <b>Légalité</b>
                  <small className="muted">Droit d’usage des terres, environnement, travail, droits humains, fiscalité du pays de production</small>
                </div>
                <Answer label="Légalité" value={e.legal} disabled={ro} onChange={(v: PpwrAnswer) => put({ legal: v }, 'légalité')} />
              </div>
              <label className="ppwr-field">
                <span>Évaluation du risque</span>
                <select aria-label="Évaluation du risque" value={e.risk ?? ''} disabled={ro} onChange={(x) => put({ risk: x.target.value as EudrData['risk'] }, 'évaluation du risque')}>
                  <option value="">— à évaluer —</option>
                  <option value="negligeable">Risque négligeable</option>
                  <option value="non_negligeable">Risque non négligeable : mesures d’atténuation</option>
                </select>
              </label>
              {e.risk === 'non_negligeable' && (
                <Txt
                  label="Mesures d’atténuation"
                  area
                  value={e.mitigation}
                  disabled={ro}
                  onSave={(v) => put({ mitigation: v }, 'atténuation')}
                  ph="audit, analyse satellite, certification, changement de source…"
                />
              )}
              <div className="cf-2">
                <Txt label="N° de référence DDS" value={e.ddsRef} disabled={ro} onSave={(v) => put({ ddsRef: v }, 'n° de référence DDS')} hint="Système d’information de l’UE (TRACES)" />
                <Txt label="N° de vérification DDS" value={e.ddsVerif} disabled={ro} onSave={(v) => put({ ddsVerif: v }, 'n° de vérification DDS')} />
              </div>
              <Txt label="Déclaration amont (fournisseur)" value={e.upstreamRef} disabled={ro} onSave={(v) => put({ upstreamRef: v }, 'déclaration amont')} />
            </Section>
          </div>
          <div className="ppwr-grid">
            <Section title="Check-list RDUE" icon={<CheckCircle2 size={18} />}>
              {checks.map(([l, ok]) => (
                <div key={l} className={`ppwr-row ${ok ? 'ok' : 'todo'}`}>
                  <span className="ppwr-ico">{ok ? <CheckCircle2 size={17} /> : <CircleDashed size={17} />}</span>
                  <span className="ppwr-row-t">
                    <b>{l}</b>
                  </span>
                  <span className={`ppwr-badge ${ok ? 'ok' : 'todo'}`}>{ok ? 'Fait' : 'À faire'}</span>
                </div>
              ))}
            </Section>
            <Section title="Documents RDUE" icon={<FileCheck2 size={18} />} sub="À conserver 5 ans">
              <AreaDocs p={p} area="eudr" types={EUDR_DOC_TYPES} ro={ro} empty="Joignez les preuves de légalité, la géolocalisation et l’évaluation des risques." />
            </Section>
          </div>
          <Section title="Notes RDUE" icon={<ClipboardList size={18} />}>
            <textarea
              key={e.notes ?? ''}
              className="ppwr-notes"
              aria-label="Notes RDUE"
              defaultValue={e.notes ?? ''}
              disabled={ro}
              onBlur={(x) => x.target.value !== (e.notes ?? '') && put({ notes: x.target.value }, 'notes')}
            />
          </Section>
        </>
      )}
    </div>
  );
}

/* ─────────────────────── Déclaration UE de conformité ─────────────────────── */

function DocPane({ p, ro, laws }: { p: Product; ro: boolean; laws: string[] }) {
  const { state, dispatch } = useStore();
  const me = currentUser(state);
  const d: EuDocData = p.compliance?.doc ?? {};
  const [view, setView] = useState<{ blob: Blob; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const signer = can(me, 'proforma.sign');
  const put = (patch: Partial<EuDocData>, label: string) => {
    dispatch({ type: 'setCompliance', productId: p.id, data: { doc: { ...d, ...patch } }, label: `DUE-C — ${label}` });
    toast(`Déclaration UE : ${label}`);
  };
  const chosen = d.laws ?? laws;
  const need = docNeed(chosen);
  const std = d.standards ?? [];
  const suggestions = chosen.flatMap((k) => lawOf(k)?.standards ?? []).filter((s) => !std.some((x) => x.ref === s.ref));

  async function generate() {
    setBusy(true);
    try {
      const { euDocPdf } = await import('../lib/compliancePdf');
      const full = { ...d, laws: chosen };
      const bytes = await euDocPdf({ doc: full, company: state.settings.company, product: p, signed: signer && !!full.signer });
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      const version = (d.pdf?.version ?? 0) + 1;
      const name = `Declaration_UE_${p.ref}_v${version}.pdf`;
      const id = newFileId('internal/ppwr', `${p.id}-due`, version);
      await putBlob(id, blob);
      dispatch({ type: 'addPpwrDocs', productId: p.id, docs: [{ id, docType: 'Déclaration UE de conformité', name, size: blob.size, type: 'application/pdf' }] });
      dispatch({
        type: 'setCompliance',
        productId: p.id,
        data: { doc: { ...full, pdf: { fileId: id, at: new Date().toISOString(), by: me.name, version } } },
        label: `déclaration UE de conformité éditée (v${version}${signer && full.signer ? ', signée et tamponnée' : ''})`,
      });
      setView({ blob, name });
      toast(`Déclaration UE v${version} éditée et rangée dans les documents PPWR`);
    } catch {
      toast('Édition impossible : espace de stockage insuffisant ou refusé.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ppwr">
      <div className="card ppwr-hero">
        <div className="ppwr-hero-l">
          <div className="ppwr-kicker">
            <FileSignature size={16} /> Déclaration UE de conformité (DUE-C)
          </div>
          <h2>{DOC_NEED_LABEL[need]}</h2>
          <p className="muted small">
            Modèle de la décision 768/2008/CE (annexe III). JONAS vend sous sa marque : il a les obligations du fabricant et signe la déclaration. À garder 10 ans à la disposition des autorités.
            {d.pdf ? ` Dernière édition v${d.pdf.version} le ${fdate(d.pdf.at.slice(0, 10))} par ${d.pdf.by}.` : ''}
          </p>
          <div className="ppwr-actions">
            {!ro && (
              <button type="button" className="btn primary" disabled={busy} onClick={() => void generate()}>
                <FileSignature size={16} /> {signer ? 'Éditer et signer la déclaration' : 'Éditer la déclaration (PDF)'}
              </button>
            )}
            {d.pdf && (
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const b = await getBlob(d.pdf!.fileId).catch(() => undefined);
                  if (b) setView({ blob: b, name: `Declaration_UE_${p.ref}_v${d.pdf!.version}.pdf` });
                  else toast('Fichier introuvable sur cet appareil.');
                }}
              >
                <Eye size={16} /> Voir la déclaration
              </button>
            )}
          </div>
          {!signer && !ro && <small className="muted">Signature et tampon : réservés à la Direction (droit de signer les proformas).</small>}
        </div>
      </div>
      <div className="ppwr-grid">
        <Section title="Produit et fabricant" icon={<ClipboardList size={18} />}>
          <div className="ppwr-roles" role="radiogroup" aria-label="Émetteur de la déclaration">
            {(
              [
                ['jonas', 'JONAS (marque propre)', 'JONAS établit et signe la déclaration ; l’usine figure comme site de production.'],
                ['fournisseur', 'Le fabricant', 'Le fabricant établit la déclaration ; JONAS (importateur) en garde une copie.'],
              ] as const
            ).map(([v, l, h]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={(d.issuer ?? 'jonas') === v}
                className={`ppwr-role ${(d.issuer ?? 'jonas') === v ? 'on' : ''}`}
                disabled={ro}
                onClick={() => put({ issuer: v }, `émetteur : ${l}`)}
              >
                <b>{l}</b>
                <small>{h}</small>
              </button>
            ))}
          </div>
          <div className="cf-2">
            <Txt label="N° de la déclaration" value={d.number} disabled={ro} onSave={(v) => put({ number: v }, 'n° de déclaration')} ph={`DoC-${p.ref}-${TODAY.slice(0, 4)}`} />
            <Txt label="Modèle / type / lot" value={d.model} disabled={ro} onSave={(v) => put({ model: v }, 'modèle')} ph={p.ref} />
            <Txt label="Fabricant (usine)" value={d.maker} disabled={ro} onSave={(v) => put({ maker: v }, 'fabricant')} />
            <Txt label="Adresse du fabricant" value={d.makerAddress} disabled={ro} onSave={(v) => put({ makerAddress: v }, 'adresse du fabricant')} />
          </div>
          <Txt label="Objet de la déclaration" area value={d.object} disabled={ro} onSave={(v) => put({ object: v }, 'objet')} ph="désignation, matière, couleur, photo de référence…" />
        </Section>
        <Section title="Législations et normes" icon={<ShieldCheck size={18} />} sub="Cochées d’après la fiche ; à ajuster">
          <div className="cf-laws">
            {LEGISLATIONS.map((l) => {
              const on = chosen.includes(l.key);
              return (
                <label key={l.key} className="ppwr-check">
                  <input
                    type="checkbox"
                    aria-label={l.short}
                    checked={on}
                    disabled={ro}
                    onChange={() => put({ laws: on ? chosen.filter((k) => k !== l.key) : [...chosen, l.key] }, `${l.short} ${on ? 'retirée' : 'ajoutée'}`)}
                  />
                  <span>
                    <b>
                      {l.short}
                      {l.ce ? ' · CE' : ''}
                    </b>
                    <small className="muted">{l.title}</small>
                  </span>
                </label>
              );
            })}
          </div>
          <div className="cf-std">
            {std.map((s, i) => (
              <div key={`${s.ref}${i}`} className="cf-std-row">
                <span>
                  <b>{s.ref}</b> {s.title && <small className="muted">{s.title}</small>}
                </span>
                {!ro && (
                  <button
                    type="button"
                    className="icon-btn danger-ico"
                    aria-label={`Retirer la norme ${s.ref}`}
                    onClick={() => put({ standards: std.filter((_, k) => k !== i) }, `norme ${s.ref} retirée`)}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
            {!ro && (
              <input
                aria-label="Ajouter une norme"
                placeholder="Ajouter une norme (ex. EN 71-3:2019) puis Entrée"
                onKeyDown={(e) => {
                  const v = (e.target as HTMLInputElement).value.trim();
                  if (e.key === 'Enter' && v) {
                    put({ standards: [...std, { ref: v }] }, `norme ${v} ajoutée`);
                    (e.target as HTMLInputElement).value = '';
                  }
                }}
              />
            )}
            {!ro && suggestions.length > 0 && (
              <div className="cf-chips">
                {suggestions.map((s) => (
                  <button key={s.ref} type="button" className="cf-chip" title={s.title} onClick={() => put({ standards: [...std, s] }, `norme ${s.ref} ajoutée`)}>
                    <Plus size={12} /> {s.ref}
                  </button>
                ))}
              </div>
            )}
            <small className="muted">Seulement les normes couvertes par un rapport d’essai (à joindre dans Documents PPWR ou demander au fournisseur).</small>
          </div>
        </Section>
      </div>
      <div className="ppwr-grid">
        <Section title="Organisme notifié et informations" icon={<AlertTriangle size={18} />}>
          <Txt
            label="Organisme notifié"
            value={d.notified}
            disabled={ro}
            onSave={(v) => put({ notified: v }, 'organisme notifié')}
            ph="nom, n° d’organisme, certificat (jouets : examen UE de type, radio…)"
          />
          <Txt
            label="Informations supplémentaires"
            area
            value={d.extra}
            disabled={ro}
            onSave={(v) => put({ extra: v }, 'informations supplémentaires')}
            ph="ex. âge minimum, avertissements, n° des rapports d’essai"
          />
        </Section>
        <Section title="Signature" icon={<FileSignature size={18} />}>
          <div className="cf-2">
            <Txt label="Lieu" value={d.place} disabled={ro} onSave={(v) => put({ place: v }, 'lieu')} ph="Paris" />
            <Txt label="Date" value={d.date} disabled={ro} onSave={(v) => put({ date: v }, 'date')} ph={TODAY} />
            <Txt label="Signataire" value={d.signer} disabled={ro} onSave={(v) => put({ signer: v }, 'signataire')} ph={me.name} />
            <Txt label="Fonction" value={d.signerRole} disabled={ro} onSave={(v) => put({ signerRole: v }, 'fonction')} ph="Directeur général" />
          </div>
        </Section>
      </div>
      {view && <PdfViewer blob={view.blob} name={view.name} title={`Déclaration UE de conformité · ${p.ref}`} onClose={() => setView(null)} />}
    </div>
  );
}

/* ─────────────────────────── FDS ─────────────────────────── */

const FDS_DOC_TYPES = ['FDS du fabricant', 'Fiche composition', 'Rapport d’essai (transport, point d’éclair…)', 'Autre'];

function FdsPane({ p, ro, need, why }: { p: Product; ro: boolean; need: 'obligatoire' | 'recommandee' | 'non'; why: string }) {
  const { state, dispatch } = useStore();
  const me = currentUser(state);
  const f: FdsData = p.compliance?.fds ?? {};
  const [view, setView] = useState<{ blob: Blob; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (patch: Partial<FdsData>, label: string) => {
    dispatch({ type: 'setCompliance', productId: p.id, data: { fds: { ...f, ...patch } }, label: `FDS — ${label}` });
    toast(`FDS : ${label}`);
  };
  const ing = f.ingredients ?? [];
  const setIng = (i: number, patch: Partial<FdsIngredient>) => put({ ingredients: ing.map((x, k) => (k === i ? { ...x, ...patch } : x)) }, 'composition');
  const toggle = <T extends string>(list: T[] | undefined, v: T) => ((list ?? []).includes(v) ? (list ?? []).filter((x) => x !== v) : [...(list ?? []), v]);
  const sec = f.sections ?? {};
  const prog = fdsProgress(f);

  async function generate() {
    setBusy(true);
    try {
      const { fdsPdf } = await import('../lib/compliancePdf');
      const bytes = await fdsPdf({ fds: f, company: state.settings.company, product: p });
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      const version = (f.pdf?.version ?? 0) + 1;
      const name = `FDS_${p.ref}_v${version}.pdf`;
      const id = newFileId('internal/conformite', `${p.id}-fds`, version);
      await putBlob(id, blob);
      dispatch({ type: 'addComplianceDocs', productId: p.id, docs: [{ id, docType: 'FDS JONAS', name, size: blob.size, type: 'application/pdf', area: 'fds' }] });
      dispatch({ type: 'setCompliance', productId: p.id, data: { fds: { ...f, pdf: { fileId: id, at: new Date().toISOString(), by: me.name, version } } }, label: `FDS éditée (v${version})` });
      setView({ blob, name });
      toast(`FDS v${version} éditée`);
    } catch {
      toast('Édition impossible : espace de stockage insuffisant ou refusé.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ppwr">
      <div className="card ppwr-hero">
        <div className="ppwr-hero-l">
          <div className="ppwr-kicker">
            <FlaskConical size={16} /> Fiche de données de sécurité · REACH annexe II (règlement 2020/878)
          </div>
          <h2>
            FDS : {FDS_NEED_LABEL[need].toLowerCase()}
            {need !== 'non' ? ` · ${prog.ok}/${prog.total}` : ''}
          </h2>
          <p className="muted small">
            {why}. Les dangers, la composition et le transport viennent de la FDS du fabricant : ne rien inventer.
            {f.pdf ? ` Dernière édition v${f.pdf.version} le ${fdate(f.pdf.at.slice(0, 10))} par ${f.pdf.by}.` : ''}
          </p>
          <div className="ppwr-actions">
            <select
              aria-label="Besoin de FDS"
              value={f.need ?? ''}
              disabled={ro}
              onChange={(e) => {
                const n = (e.target.value || undefined) as FdsData['need'];
                // Passage en « obligatoire / recommandée » : identification préremplie (rien n'est écrasé)
                const id = n && n !== 'non' ? { tradeName: f.tradeName || p.name, emergency: f.emergency || ORFILA, version: f.version || '1.0', revision: f.revision || TODAY } : {};
                put({ ...id, need: n }, 'besoin de FDS');
              }}
            >
              <option value="">Déduit de la fiche</option>
              <option value="obligatoire">Obligatoire</option>
              <option value="recommandee">Recommandée</option>
              <option value="non">Non concerné</option>
            </select>
            {!ro && need !== 'non' && (
              <button type="button" className="btn primary" disabled={busy} onClick={() => void generate()}>
                <FileCheck2 size={16} /> Éditer la FDS (PDF)
              </button>
            )}
            {f.pdf && (
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const b = await getBlob(f.pdf!.fileId).catch(() => undefined);
                  if (b) setView({ blob: b, name: `FDS_${p.ref}_v${f.pdf!.version}.pdf` });
                  else toast('Fichier introuvable sur cet appareil.');
                }}
              >
                <Eye size={16} /> Voir la FDS
              </button>
            )}
          </div>
        </div>
      </div>
      {need !== 'non' && (
        <>
          <div className="ppwr-grid">
            <Section title="1. Identification" icon={<ClipboardList size={18} />}>
              <div className="cf-2">
                <Txt label="Nom commercial" value={f.tradeName} disabled={ro} onSave={(v) => put({ tradeName: v }, 'nom commercial')} ph={p.name} />
                <Txt
                  label="UFI"
                  value={f.ufi}
                  disabled={ro}
                  onSave={(v) => put({ ufi: v.toUpperCase() }, 'UFI')}
                  ph="XXXX-XXXX-XXXX-XXXX"
                  hint="Mélange dangereux : notification aux centres antipoison"
                />
                <Txt label="Version" value={f.version} disabled={ro} onSave={(v) => put({ version: v }, 'version')} ph="1.0" />
                <Txt label="Date de révision" value={f.revision} disabled={ro} onSave={(v) => put({ revision: v }, 'date de révision')} ph={TODAY} />
              </div>
              <Txt label="Utilisations identifiées" value={f.use} disabled={ro} onSave={(v) => put({ use: v }, 'utilisations')} ph="ex. bougie parfumée, usage grand public" />
              <Txt label="Usages déconseillés" value={f.usesAdvised} disabled={ro} onSave={(v) => put({ usesAdvised: v }, 'usages déconseillés')} />
              <Txt label="Appel d’urgence" value={f.emergency} disabled={ro} onSave={(v) => put({ emergency: v }, 'appel d’urgence')} ph={ORFILA} />
            </Section>
            <Section title="2. Dangers (CLP)" icon={<AlertTriangle size={18} />} sub="D’après la FDS du fabricant">
              <div className="cf-ghs" role="group" aria-label="Pictogrammes de danger">
                {(Object.keys(GHS) as GhsCode[]).map((g) => {
                  const on = (f.pictos ?? []).includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={on}
                      className={`cf-ghs-b ${on ? 'on' : ''}`}
                      disabled={ro}
                      onClick={() => put({ pictos: toggle(f.pictos, g) }, `pictogramme ${g}`)}
                      title={GHS[g]}
                    >
                      <i>{g.slice(3)}</i>
                      <small>{GHS[g]}</small>
                    </button>
                  );
                })}
              </div>
              <label className="ppwr-field">
                <span>Mention d’avertissement</span>
                <select aria-label="Mention d’avertissement" value={f.signal ?? ''} disabled={ro} onChange={(e) => put({ signal: e.target.value as FdsData['signal'] }, 'mention d’avertissement')}>
                  <option value="">Aucune (non classé)</option>
                  <option>Danger</option>
                  <option>Attention</option>
                </select>
              </label>
              <PhrasePick label="Mentions de danger" all={H_PHRASES} value={f.hazards} ro={ro} onChange={(v) => put({ hazards: v }, 'mentions de danger')} />
              <PhrasePick label="Conseils de prudence" all={P_PHRASES} value={f.precautions} ro={ro} onChange={(v) => put({ precautions: v }, 'conseils de prudence')} />
              <Txt label="Autres dangers" value={f.otherHazards} disabled={ro} onSave={(v) => put({ otherHazards: v }, 'autres dangers')} ph="PBT, vPvB, perturbateur endocrinien…" />
            </Section>
          </div>
          <Section
            title="3. Composition"
            icon={<FlaskConical size={18} />}
            sub="Substances dangereuses, n° CAS, concentration"
            action={
              !ro && (
                <button type="button" className="btn sm" onClick={() => put({ ingredients: [...ing, { name: '' }] }, 'ligne de composition ajoutée')}>
                  <Plus size={14} /> Substance
                </button>
              )
            }
          >
            {ing.length ? (
              <div className="ppwr-table-wrap">
                <table className="tbl ppwr-table">
                  <thead>
                    <tr>
                      <th>Substance</th>
                      <th>N° CAS</th>
                      <th>N° CE</th>
                      <th>%</th>
                      <th>Classification CLP</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {ing.map((x, i) => (
                      <tr key={i}>
                        {(['name', 'cas', 'ec', 'pct', 'clp'] as const).map((k) => (
                          <td key={k}>
                            <input
                              key={x[k] ?? ''}
                              aria-label={`${k === 'name' ? 'Substance' : k.toUpperCase()} ${i + 1}`}
                              defaultValue={x[k] ?? ''}
                              disabled={ro}
                              onBlur={(e) => e.target.value.trim() !== (x[k] ?? '') && setIng(i, { [k]: e.target.value.trim() })}
                            />
                          </td>
                        ))}
                        <td>
                          {!ro && (
                            <button
                              type="button"
                              className="icon-btn danger-ico"
                              aria-label={`Retirer la substance ${i + 1}`}
                              onClick={() => put({ ingredients: ing.filter((_, k) => k !== i) }, 'substance retirée')}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small">Aucune substance saisie : la composition vient de la FDS du fabricant (à demander au fournisseur).</p>
            )}
          </Section>
          <Section title="Rubriques 4 à 16" icon={<ClipboardList size={18} />} sub="Reprendre la FDS du fabricant, en français">
            <div className="cf-secs">
              {FDS_SECTIONS.map((t, i) => {
                const n = String(i + 1);
                if (['1', '2', '3', '14'].includes(n)) return null;
                return <Txt key={n} label={`${n}. ${t}`} area value={sec[n]} disabled={ro} ph={FDS_HINTS[n]} onSave={(v) => put({ sections: { ...sec, [n]: v } }, `rubrique ${n}`)} />;
              })}
            </div>
          </Section>
          <div className="ppwr-grid">
            <Section title="14. Transport" icon={<Globe2 size={18} />}>
              <label className="ppwr-check">
                <input
                  type="checkbox"
                  checked={!!f.transport?.none}
                  disabled={ro}
                  onChange={(e) =>
                    put({ transport: { ...f.transport, none: e.target.checked } }, e.target.checked ? 'non soumis au transport de matières dangereuses' : 'transport de matières dangereuses')
                  }
                />
                <span>
                  <b>Non soumis (ADR, IMDG, IATA)</b>
                </span>
              </label>
              {!f.transport?.none && (
                <div className="cf-2">
                  <Txt label="N° ONU" value={f.transport?.un} disabled={ro} onSave={(v) => put({ transport: { ...f.transport, un: v } }, 'n° ONU')} ph="ex. UN1950" />
                  <Txt
                    label="Désignation officielle"
                    value={f.transport?.name}
                    disabled={ro}
                    onSave={(v) => put({ transport: { ...f.transport, name: v } }, 'désignation transport')}
                    ph="ex. AÉROSOLS"
                  />
                  <Txt label="Classe" value={f.transport?.cls} disabled={ro} onSave={(v) => put({ transport: { ...f.transport, cls: v } }, 'classe')} ph="ex. 2.1" />
                  <Txt label="Groupe d’emballage" value={f.transport?.pg} disabled={ro} onSave={(v) => put({ transport: { ...f.transport, pg: v } }, 'groupe d’emballage')} ph="I, II, III" />
                </div>
              )}
            </Section>
            <Section title="Documents FDS" icon={<FileCheck2 size={18} />}>
              <AreaDocs p={p} area="fds" types={FDS_DOC_TYPES} ro={ro} empty="Joignez la FDS du fabricant : elle sert de source à cette fiche." />
            </Section>
          </div>
        </>
      )}
      {view && <PdfViewer blob={view.blob} name={view.name} title={`FDS · ${p.ref}`} onClose={() => setView(null)} />}
    </div>
  );
}

/** Choix de phrases H ou P : cases à cocher compactes */
function PhrasePick({ label, all, value, ro, onChange }: { label: string; all: Record<string, string>; value?: string[]; ro: boolean; onChange: (v: string[]) => void }) {
  const v = value ?? [];
  return (
    <details className="cf-phr" open={v.length > 0}>
      <summary>
        <b>{label}</b> <small className="muted">{v.length ? v.join(', ') : 'aucune'}</small>
      </summary>
      <div className="cf-phr-list" role="group" aria-label={label}>
        {Object.entries(all).map(([k, t]) => (
          <label key={k} className={`cf-phr-i ${v.includes(k) ? 'on' : ''}`}>
            <input type="checkbox" checked={v.includes(k)} disabled={ro} aria-label={k} onChange={() => onChange(v.includes(k) ? v.filter((x) => x !== k) : [...v, k])} />
            <b>{k}</b> <span>{t}</span>
          </label>
        ))}
      </div>
    </details>
  );
}
