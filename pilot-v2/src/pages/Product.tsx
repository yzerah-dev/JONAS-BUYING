/**
 * Fiche article 360° : une seule page qui rassemble ce que l'on sait d'un article (informations, classification V1,
 * variantes, médias, documents, conditionnements, achats, qualité, prix, logistique, échanges et historique).
 * Les onglets affichés suivent les droits renvoyés par le serveur ; aucune valeur n'est inventée (« Manquant » / « Réservé »).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CalendarClock, FileText, History, Image as ImageIcon, MessageSquare, Package, Pencil, Plus, Save, Star, Upload } from 'lucide-react';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { pickMainPhoto, type ProductIds } from '../../shared/photos';
import { CONTAINER_STATUS, DESIGN_STATUS, DOC_STATUS, fmtDate, fmtDateTime, fmtMoney, fmtNum, fmtPct, ORDER_STATUS, PRIORITY, PRODUCT_STATUS, relDays, TASK_STATUS, timeAgo, todayParis } from '../format';
import { ApiImage, Bar, Card, Empty, ErrorBox, Field, Loading, Missing, Modal, Pill, Reserved, Ring, StatusPill, Tabs, useAction, useApi, useToast } from '../ui';
import { cbmPerPiece, isValidEan13, qtyPerContainer } from '../../shared/calc';
import { ClassificationPicker, SEP, useClassification } from './Catalogue';

// ---------- Types (forme exacte de GET /products/:id) ----------
interface Person {
  id: string;
  display_name: string;
  avatar_color: string | null;
}
type Prod = Record<string, unknown> & {
  id: string;
  ref: string | null;
  ean: string | null;
  name: string;
  status: string;
  kind: string;
  parent_id: string | null;
  is_demo: boolean;
  row_version: number;
  variant_axes: Record<string, string> | null;
  brand: { id: string; code: string; name: string; kind: string; color: string | null } | null;
  classification: { id: string; labels: string[]; code_tci: string | null; path: string } | null;
  buyer: Person | null;
  product_manager: Person | null;
  designer: Person | null;
  v1_classification?: unknown;
};
interface Pack {
  level: string;
  length_cm: number | string | null;
  width_cm: number | string | null;
  height_cm: number | string | null;
  gross_kg: number | string | null;
  net_kg: number | string | null;
  units_per: number | string | null;
  barcode: string | null;
  per_layer: number | string | null;
  layers: number | string | null;
  stackable: boolean | null;
  constraints: string | null;
  cbm: number | null;
}
interface Landed {
  pa: number;
  freight: number;
  fees: number;
  customsValue: number;
  duty: number;
  antidumping: number;
  total: number;
  cbmPiece: number;
  incoterm: string;
  eu: boolean;
  notes: string[];
  missing: string[];
}
interface Attr {
  id: string;
  code: string;
  label: string;
  data_type: 'texte' | 'nombre' | 'booleen' | 'date' | 'liste' | 'multi';
  unit: string | null;
  allowed_values: string[] | null;
  required: boolean;
  value: unknown;
}
interface Detail {
  product: Prod;
  parent: { id: string; ref: string | null; name: string } | null;
  inherited: string[];
  variants: { id: string; ref: string | null; ean: string | null; name: string; variant_axes: Record<string, string> | null; status: string }[];
  components: { qty: number; id: string; ref: string | null; name: string; ean: string | null }[];
  packaging: Pack[];
  suppliers: { id: string; name: string; country: string | null; currency: string; incoterm: string | null; supplier_ref: string | null; is_main: boolean; moq: number | null; lead_time_days: number | null }[];
  media: { id: string; title: string; kind: string; tags: string[] | null; is_official: boolean; is_example: boolean; credit: string | null; current_version: number; role: string; file_id: string; mime: string | null; size_bytes: number | null; original_name: string | null; created_at: string }[];
  documents: { id: string; title: string; type_code: string; type_label: string | null; family: string | null; status: string; confidentiality: string | null; current_version: number; expires_on: string | null; doc_date: string | null; is_example: boolean; file_id: string | null; original_name: string | null; scan_status: string | null; author: string | null }[];
  checklist: { type_code: string; label: string; criticity: string; legal: boolean; note: string | null; present: boolean; expired: boolean; validated: boolean }[];
  design: { id: string; code: string; kind: string; title: string; status: string; due_on: string | null; approved_version: number | null; designer_name: string | null; updated_at: string }[];
  orders: { id: string; code: string; status: string; currency: string; etd: string | null; eta: string | null; order_date: string | null; supplier_name: string | null; qty_ordered: number; qty_produced: number; qty_shipped: number; qty_received: number; unit_price?: number | string | null }[];
  containers: { id: string; code: string; number: string | null; size: string | null; status: string; etd: string | null; eta: string | null; eta_actual: string | null; pod: string | null; loading_on: string | null; order_code: string | null }[];
  offers: { id: string; price: number | string | null; currency: string; incoterm: string | null; moq: number | null; lead_time_days: number | null; status: string; valid_until: string | null; supplier_name: string }[];
  prices: { id: string; kind: string; amount: number; currency: string; incoterm: string | null; valid_from: string; note: string | null; customer: string | null; supplier: string | null }[];
  finance: { landed: Landed | null; landedMissing: string[]; markup: number | null; marginOnCost: number | null; qtyPer40HC: number | null } | null;
  inspections: { id: string; kind: string; planned_on: string | null; done_on: string | null; result: string | null; decision: string | null; order_code: string | null }[];
  disputes: { id: string; code: string; reason: string | null; severity: string; status: string; due_on: string | null }[];
  samples: { id: string; version: number | null; status: string; requested_on: string | null; expected_on: string | null; received_on: string | null; supplier_name: string | null }[];
  tasks: { id: string; title: string; status: string; priority: string; due_on: string | null; role_code: string | null; assignee_name: string | null; avatar_color: string | null }[];
  attributes: Attr[];
  header: {
    photo: { file_id: string; is_example: boolean; credit: string | null } | null;
    completeness: { score: number; missing: string[] };
    alerts: { level: 'critique' | 'urgent' | 'info'; text: string; tab: string }[];
    tasksOpen: number;
    nextDeadline: { date: string; label: string } | null;
    favorite: boolean;
  };
  counts: { media: number; documents: number; documentsMissing: number; packagingValidated: { title: string; status: string; approved_version: number | null } | null; ordersActive: number; validationsPending: number; shipments: number; qtyOrdered: number; qtyReceived: number };
  tabs: string[];
  /** packaging : niveaux de conditionnement modifiables (la Logistique remplit seulement la palette) */
  perms: { edit: boolean; packaging: string[]; dam: boolean; ged: boolean; prixAchatWrite: boolean; prixVenteWrite: boolean };
}
interface Refs {
  brands: { id: string; code: string; name: string }[];
  users: { id: string; display_name: string; title: string | null; roles: string[] }[];
}

const TAB_LABELS: Record<string, string> = {
  vue: 'Vue d’ensemble',
  informations: 'Informations',
  variantes: 'Variantes & composants',
  medias: 'Médias',
  documents: 'Documents',
  packaging: 'Conditionnements',
  achats: 'Fournisseurs & commandes',
  conformite: 'Conformité',
  qualite: 'Qualité',
  production: 'Production',
  finance: 'Prix & marge',
  logistique: 'Conteneurs',
  design: 'Design',
  commentaires: 'Commentaires',
  historique: 'Historique',
};
const PACK_LEVELS: [string, string][] = [
  ['unite', 'Unité'],
  ['inner', 'Inner'],
  ['master', 'Carton (master)'],
  ['display', 'Display'],
  ['palette', 'Palette'],
];
const PRICE_KINDS: Record<string, string> = {
  achat: 'Prix d’achat',
  revient_prev: 'Prix de revient prévisionnel',
  revient_reel: 'Prix de revient réel',
  vente_ht: 'Prix de vente HT',
  pvc: 'Prix public conseillé',
  promo: 'Prix promo',
  client: 'Prix client',
};
const ALERT_TONE: Record<string, string> = { critique: 'red', urgent: 'amber', info: 'blue' };

const num = (v: unknown): number | null => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const str = (v: unknown): string => (v == null ? '' : String(v));

/** Affichage lisible d'une valeur de journal (jamais d'objet brut illisible) */
function showVal(v: unknown): string {
  if (v == null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  if (Array.isArray(v)) return v.map(showVal).join(', ');
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('avant' in o || 'apres' in o) return `${showVal(o.avant)} → ${showVal(o.apres)}`;
    if ('from' in o || 'to' in o) return `${showVal(o.from)} → ${showVal(o.to)}`;
    return Object.entries(o)
      .map(([k, x]) => `${k} : ${showVal(x)}`)
      .join(' · ');
  }
  return String(v);
}

/** Lien interne seulement si la personne a accès à l'écran cible ; sinon texte simple */
function MaybeLink({ to, ok, children }: { to: string; ok: boolean; children: ReactNode }) {
  return ok ? <Link to={to}>{children}</Link> : <>{children}</>;
}

function Kv({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="kv">
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: 'contents' }}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// =====================================================================
export function ProductPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { can, me } = useAuth();
  const [sp, setSp] = useSearchParams();
  const { data, error, loading, reload, setData } = useApi<Detail>(`/products/${id}`, [id]);
  const refs = useApi<Refs>(me?.external ? null : '/refs');
  const toast = useToast();
  const { run, busy } = useAction();

  const tabs = useMemo(() => {
    if (!data) return [] as string[];
    const t = [...data.tabs];
    if (!me?.external && (can('design.read') || data.design.length) && !t.includes('design')) t.splice(Math.max(1, t.indexOf('documents') + 1), 0, 'design');
    const hi = t.indexOf('historique');
    t.splice(hi >= 0 ? hi : t.length, 0, 'commentaires');
    return t;
  }, [data, can, me]);
  const tab = tabs.includes(sp.get('onglet') ?? '') ? (sp.get('onglet') as string) : 'vue';
  const setTab = (k: string) => {
    const n = new URLSearchParams(sp);
    k === 'vue' ? n.delete('onglet') : n.set('onglet', k);
    setSp(n, { replace: true });
  };

  if (error && !data)
    return (
      <div className="page">
        <div className="breadcrumb">
          <Link to="/catalogue">Catalogue</Link>
        </div>
        <ErrorBox error={error} retry={reload} />
      </div>
    );
  if (!data)
    return (
      <div className="page">
        <Loading rows={10} />
      </div>
    );

  const p = data.product;
  const h = data.header;
  const eanOk = p.ean ? isValidEan13(p.ean) : null;
  const toggleFav = async () => {
    const on = !h.favorite;
    const r = await run(() => api.post('/favorites', { entity_type: 'product', entity_id: p.id, on }), on ? 'Ajouté aux favoris.' : 'Retiré des favoris.');
    if (r) setData({ ...data, header: { ...h, favorite: on } });
  };

  return (
    <div className="page">
      <div className="breadcrumb row wrap">
        <button className="btn ghost sm" onClick={() => nav(-1)} aria-label="Retour">
          <ArrowLeft size={14} />
        </button>
        <Link to="/catalogue">Catalogue</Link>
        {p.classification && (
          <>
            <span aria-hidden>›</span>
            <Link to={`/catalogue?classification=${p.classification.id}`}>{p.classification.labels.join(SEP)}</Link>
          </>
        )}
      </div>

      {/* ---------- En-tête ---------- */}
      <div className="card">
        <div className="card-body row wrap" style={{ alignItems: 'flex-start', gap: 20 }}>
          <ApiImage className="hero-photo" fileId={h.photo?.file_id} alt={p.name} example={h.photo?.is_example} />
          <div className="col" style={{ flex: '1 1 320px', gap: 6, minWidth: 0 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <StatusPill map={PRODUCT_STATUS} value={p.status} />
              {p.brand && <Pill tone="blue">{p.brand.name}</Pill>}
              {p.kind && p.kind !== 'article' && <Pill>{p.kind}</Pill>}
              {p.is_demo && (
                <Pill tone="amber" title="Donnée de démonstration">
                  Démo
                </Pill>
              )}
              {data.parent && (
                <span className="small muted">
                  Variante de{' '}
                  <Link to={`/catalogue/${data.parent.id}`}>
                    {data.parent.ref ?? ''} {data.parent.name}
                  </Link>
                </span>
              )}
            </div>
            <h1 style={{ margin: 0 }}>{p.name}</h1>
            <div className="row wrap small" style={{ gap: 16 }}>
              <span>
                Réf. <span className="mono strong">{p.ref ?? <Missing />}</span>
              </span>
              <span>
                EAN{' '}
                {p.ean ? (
                  <span className="mono">
                    {p.ean} {eanOk === false && <Pill tone="red">clé invalide</Pill>}
                  </span>
                ) : (
                  <Missing />
                )}
              </span>
              <span className="muted">
                {p.classification ? (
                  <>
                    {p.classification.labels.join(SEP)}
                    {p.classification.code_tci ? ` · TCI ${p.classification.code_tci}` : ''}
                  </>
                ) : (
                  <span className="missing">Article à classer</span>
                )}
              </span>
            </div>
            {h.nextDeadline && (
              <div className="row small" style={{ gap: 6 }}>
                <CalendarClock size={14} aria-hidden /> Prochaine échéance : <strong>{h.nextDeadline.label}</strong> — {fmtDate(h.nextDeadline.date)} ({relDays(h.nextDeadline.date)})
              </div>
            )}
            {h.alerts.length > 0 && (
              <div className="col" style={{ gap: 4, marginTop: 4 }}>
                {h.alerts.map((a, i) => (
                  <button
                    key={i}
                    className={`alert ${ALERT_TONE[a.level] ?? 'blue'}`}
                    style={{ textAlign: 'left', cursor: 'pointer', padding: '6px 10px' }}
                    onClick={() => setTab(tabs.includes(a.tab) ? a.tab : 'vue')}
                    title={`Ouvrir l’onglet ${TAB_LABELS[a.tab] ?? a.tab}`}
                  >
                    <AlertTriangle size={14} aria-hidden /> <strong>{a.level === 'critique' ? 'Critique' : a.level === 'urgent' ? 'Urgent' : 'Info'}</strong> — {a.text}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="col" style={{ alignItems: 'center', gap: 8 }}>
            <Ring value={h.completeness.score} />
            <span className="small muted">Complétude</span>
            <button className="btn sm" onClick={toggleFav} disabled={busy} aria-pressed={h.favorite} aria-label={h.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}>
              <Star size={14} fill={h.favorite ? 'currentColor' : 'none'} /> {h.favorite ? 'Favori' : 'Suivre'}
            </button>
          </div>
        </div>
        {h.completeness.missing.length > 0 && (
          <div className="card-body small" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <span className="muted">À compléter : </span>
            {h.completeness.missing.join(' · ')}
          </div>
        )}
      </div>

      <Tabs
        tabs={tabs.map((k) => ({
          key: k,
          label: TAB_LABELS[k] ?? k,
          count: k === 'medias' ? data.counts.media : k === 'documents' ? data.counts.documents : k === 'variantes' ? data.variants.length + data.components.length || null : k === 'design' ? data.design.length || null : null,
        }))}
        value={tab}
        onChange={setTab}
      />

      {tab === 'vue' && <Overview d={data} goTab={(k) => setTab(tabs.includes(k) ? k : 'vue')} />}
      {tab === 'informations' && <InfoTab d={data} refs={refs.data} reload={reload} toast={toast} />}
      {tab === 'variantes' && <VariantsTab d={data} />}
      {tab === 'medias' && <MediaTab d={data} reload={reload} />}
      {tab === 'documents' && <DocumentsTab d={data} />}
      {tab === 'design' && <DesignTab d={data} />}
      {tab === 'packaging' && <PackagingTab d={data} reload={reload} />}
      {tab === 'achats' && <PurchasingTab d={data} />}
      {tab === 'conformite' && <ComplianceTab d={data} />}
      {tab === 'qualite' && <QualityTab d={data} />}
      {tab === 'production' && <ProductionTab d={data} />}
      {tab === 'finance' && <FinanceTab d={data} reload={reload} />}
      {tab === 'logistique' && <LogisticsTab d={data} />}
      {tab === 'commentaires' && <CommentsTab productId={p.id} external={!!me?.external} />}
      {tab === 'historique' && <HistoryTab productId={p.id} />}
      {loading && <span className="small muted">Actualisation…</span>}
    </div>
  );
}

// ---------- Vue d'ensemble ----------
function Overview({ d, goTab }: { d: Detail; goTab: (k: string) => void }) {
  const c = d.counts;
  const main = d.suppliers[0];
  const master = d.packaging.find((x) => x.level === 'master');
  const kpi = (label: string, value: ReactNode, note?: ReactNode, tab?: string) => (
    <div className="kpi" role={tab ? 'button' : undefined} tabIndex={tab ? 0 : undefined} style={tab ? { cursor: 'pointer' } : undefined} onClick={tab ? () => goTab(tab) : undefined} onKeyDown={tab ? (e) => e.key === 'Enter' && goTab(tab) : undefined}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {note && <div className="kpi-note">{note}</div>}
    </div>
  );
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="grid g4">
        {kpi('Commandes en cours', c.ordersActive, `${fmtNum(c.qtyOrdered)} pcs commandées · ${fmtNum(c.qtyReceived)} reçues`, 'achats')}
        {kpi('Expéditions en cours', c.shipments, undefined, 'logistique')}
        {kpi('Documents', c.documents, c.documentsMissing ? <span style={{ color: 'var(--red)' }}>{c.documentsMissing} obligatoire(s) manquant(s)</span> : 'Checklist complète', 'documents')}
        {kpi('Médias', c.media, undefined, 'medias')}
      </div>
      <div className="grid g2">
        <Card title="Repères" icon={<Package size={16} />}>
          <Kv
            rows={[
              ['Fournisseur principal', main ? `${main.name}${main.country ? ` (${main.country})` : ''}` : <Missing />],
              ['Acheteur', d.product.buyer?.display_name ?? <Missing />],
              ['Chef de produit', d.product.product_manager?.display_name ?? <Missing />],
              ['Designer', d.product.designer?.display_name ?? <Missing />],
              ['Carton', master && master.units_per ? `PCB ${fmtNum(num(master.units_per))} · ${master.cbm != null ? `${fmtNum(master.cbm, 4)} m³` : 'volume manquant'}` : <Missing what="carton" />],
              ['Packaging validé', c.packagingValidated ? `${c.packagingValidated.title}${c.packagingValidated.approved_version ? ` (v${c.packagingValidated.approved_version})` : ''}` : <span className="muted">Aucun</span>],
              ['Validations en attente', c.validationsPending ? String(c.validationsPending) : '0'],
            ]}
          />
        </Card>
        <Card title={`Tâches ouvertes (${d.tasks.length})`} icon={<CalendarClock size={16} />}>
          {!d.tasks.length ? (
            <Empty>Aucune tâche ouverte sur cet article.</Empty>
          ) : (
            <div className="list">
              {d.tasks.map((t) => (
                <div key={t.id} className="list-item col" style={{ gap: 4 }}>
                  <div className="title">{t.title}</div>
                  <div className="meta row wrap" style={{ gap: 6 }}>
                    <StatusPill map={TASK_STATUS} value={t.status} />
                    <StatusPill map={PRIORITY} value={t.priority} />
                    {t.due_on && <span style={t.due_on < todayParis() ? { color: 'var(--red)' } : undefined}>{fmtDate(t.due_on)}</span>}
                    {t.assignee_name && <span>{t.assignee_name}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      {d.product.description_fr ? (
        <Card title="Description">
          <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{str(d.product.description_fr)}</p>
        </Card>
      ) : null}
    </div>
  );
}

// ---------- Informations (édition avec contrôle de version) ----------
type FKind = 'text' | 'textarea' | 'number' | 'int' | 'status' | 'kind' | 'brand' | 'user' | 'color';
const SECTIONS: { title: string; fields: { k: string; label: string; t?: FKind; hint?: string; role?: string[] }[] }[] = [
  {
    title: 'Identification',
    fields: [
      { k: 'name', label: 'Désignation' },
      { k: 'name_long', label: 'Désignation longue' },
      { k: 'ref', label: 'Référence interne' },
      { k: 'tci_ref', label: 'Référence TCI' },
      { k: 'ean', label: 'EAN', hint: '13 chiffres, clé vérifiée' },
      { k: 'kind', label: 'Type', t: 'kind' },
      { k: 'status', label: 'Statut', t: 'status' },
    ],
  },
  {
    title: 'Marque & gamme',
    fields: [
      { k: 'brand_id', label: 'Marque', t: 'brand' },
      { k: 'univers', label: 'Univers' },
      { k: 'collection', label: 'Collection' },
      { k: 'saison', label: 'Saison' },
      { k: 'gamme', label: 'Gamme' },
      { k: 'gender', label: 'Genre / cible' },
    ],
  },
  {
    title: 'Descriptions',
    fields: [
      { k: 'description_fr', label: 'Description (FR)', t: 'textarea' },
      { k: 'description_en', label: 'Description (EN)', t: 'textarea' },
      { k: 'marketing_pitch', label: 'Argumentaire', t: 'textarea' },
    ],
  },
  {
    title: 'Caractéristiques',
    fields: [
      { k: 'material', label: 'Matière' },
      { k: 'sizes', label: 'Tailles / dimensions produit' },
      { k: 'color', label: 'Couleur' },
      { k: 'pantone', label: 'Pantone' },
      { k: 'color_hex', label: 'Couleur (hexadécimal)', t: 'color', hint: 'Format #RRGGBB' },
    ],
  },
  {
    title: 'Douane & origine',
    fields: [
      { k: 'country_of_origin', label: 'Pays d’origine' },
      { k: 'hs_code', label: 'Code douanier (HS)' },
      { k: 'duty_pct', label: 'Droits de douane (%)', t: 'number' },
      { k: 'antidumping_pct', label: 'Antidumping (%)', t: 'number' },
    ],
  },
  {
    title: 'Équipe & objectifs',
    fields: [
      { k: 'buyer_id', label: 'Acheteur', t: 'user', role: ['acheteur', 'direction_achats'] },
      { k: 'product_manager_id', label: 'Chef de produit', t: 'user', role: ['chef_produit'] },
      { k: 'designer_id', label: 'Designer', t: 'user', role: ['designer'] },
      { k: 'target_qty', label: 'Quantité cible', t: 'int' },
    ],
  },
];
const ALL_FIELDS = SECTIONS.flatMap((s) => s.fields);

function InfoTab({ d, refs, reload, toast }: { d: Detail; refs: Refs | null; reload: () => void; toast: (t: string, tone?: 'ok' | 'error' | 'info') => void }) {
  const p = d.product;
  const edit = d.perms.edit;
  const initial = useMemo(() => Object.fromEntries(ALL_FIELDS.map((f) => [f.k, str(p[f.k])])), [p]);
  const [draft, setDraft] = useState<Record<string, string>>(initial);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [picking, setPicking] = useState(false);
  const [classDraft, setClassDraft] = useState<string | null>(null);
  const cls = useClassification();
  useEffect(() => {
    setDraft(initial);
    setConflict(false);
  }, [initial]);
  const changed = ALL_FIELDS.filter((f) => draft[f.k] !== initial[f.k]);

  const send = async (patch: Record<string, unknown>) => {
    setSaving(true);
    try {
      await api.patch(`/products/${p.id}`, { row_version: p.row_version, ...patch });
      toast('Fiche enregistrée.', 'ok');
      reload();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      else toast(e instanceof ApiError ? e.message : 'Enregistrement impossible : réessayez.', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };
  const save = () => {
    const patch: Record<string, unknown> = {};
    for (const f of changed) {
      const v = draft[f.k].trim();
      if (f.t === 'number') patch[f.k] = v === '' ? null : Number(v.replace(',', '.'));
      else if (f.t === 'int') patch[f.k] = v === '' ? null : Math.round(Number(v));
      else patch[f.k] = v === '' && f.k !== 'name' ? null : v;
    }
    for (const [k, v] of Object.entries(patch)) if (typeof v === 'number' && Number.isNaN(v)) return toast(`Valeur numérique invalide : ${ALL_FIELDS.find((f) => f.k === k)?.label}.`, 'error');
    void send(patch);
  };

  const input = (f: (typeof ALL_FIELDS)[number]) => {
    const v = draft[f.k] ?? '';
    const on = (x: string) => setDraft((s) => ({ ...s, [f.k]: x }));
    const dis = !edit || saving;
    switch (f.t) {
      case 'textarea':
        return <textarea className="textarea" rows={4} value={v} onChange={(e) => on(e.target.value)} disabled={dis} />;
      case 'status':
        return (
          <select className="select" value={v} onChange={(e) => on(e.target.value)} disabled={dis}>
            {Object.entries(PRODUCT_STATUS).map(([k, s]) => (
              <option key={k} value={k}>
                {s.label}
              </option>
            ))}
          </select>
        );
      case 'kind':
        return (
          <select className="select" value={v} onChange={(e) => on(e.target.value)} disabled={dis}>
            {['article', 'display', 'assortiment', 'multipack', 'coffret', 'lot'].map((k) => (
              <option key={k} value={k}>
                {k[0].toUpperCase() + k.slice(1)}
              </option>
            ))}
          </select>
        );
      case 'brand':
        return refs ? (
          <select className="select" value={v} onChange={(e) => on(e.target.value)} disabled={dis}>
            <option value="">Aucune</option>
            {refs.brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        ) : (
          <input className="input" value={p.brand?.name ?? ''} disabled />
        );
      case 'user': {
        const cur = f.k === 'buyer_id' ? p.buyer : f.k === 'designer_id' ? p.designer : p.product_manager;
        if (!refs) return <input className="input" value={cur?.display_name ?? ''} disabled />;
        const opts = refs.users.filter((u) => !f.role || u.roles.some((r) => f.role!.includes(r)) || u.id === v);
        return (
          <select className="select" value={v} onChange={(e) => on(e.target.value)} disabled={dis}>
            <option value="">Personne</option>
            {opts.map((u) => (
              <option key={u.id} value={u.id}>
                {u.display_name}
                {u.title ? ` — ${u.title}` : ''}
              </option>
            ))}
          </select>
        );
      }
      case 'color':
        return (
          <div className="row">
            <input className="input mono" value={v} onChange={(e) => on(e.target.value)} disabled={dis} placeholder="#000000" />
            {/^#[0-9a-fA-F]{6}$/.test(v) && <span aria-hidden style={{ width: 24, height: 24, borderRadius: 6, background: v, border: '1px solid var(--border)', flex: 'none' }} />}
          </div>
        );
      case 'number':
      case 'int':
        return <input className="input" inputMode="decimal" value={v} onChange={(e) => on(e.target.value)} disabled={dis} />;
      default:
        return <input className={`input ${f.k === 'ean' || f.k === 'ref' ? 'mono' : ''}`} value={v} onChange={(e) => on(e.target.value)} disabled={dis} />;
    }
  };

  const v1 = p.v1_classification;
  return (
    <div className="col" style={{ gap: 16 }}>
      {conflict && (
        <div className="alert red row wrap" role="alert">
          <strong>Fiche modifiée entre-temps.</strong> Quelqu’un d’autre a enregistré cette fiche pendant que vous la modifiiez : vos changements n’ont pas été enregistrés. Rechargez pour voir la version à jour, puis refaites vos modifications.
          <button className="btn sm" onClick={reload}>
            Recharger la fiche
          </button>
        </div>
      )}
      <Card title="Classification V1">
        <Kv
          rows={[
            ['Chemin', p.classification ? p.classification.labels.join(SEP) : <span className="missing">À classer</span>],
            ['Code TCI', p.classification?.code_tci ?? <Missing />],
            ...(d.inherited.includes('classification_id') ? ([['Origine', <Pill key="h">hérité de l’article parent</Pill>]] as [string, ReactNode][]) : []),
            ...(v1 != null
              ? ([
                  [
                    'Valeurs V1 d’origine',
                    <span key="v1" className="small muted">
                      {typeof v1 === 'object' ? showVal(v1) : String(v1)}
                    </span>,
                  ],
                ] as [string, ReactNode][])
              : []),
          ]}
        />
        {edit && cls.index && (
          <button className="btn sm" style={{ marginTop: 8 }} onClick={() => (setClassDraft(p.classification?.id ?? null), setPicking(true))}>
            <Pencil size={14} /> Changer de nœud
          </button>
        )}
      </Card>
      {picking && cls.index && (
        <Modal
          title="Classer l’article"
          onClose={() => setPicking(false)}
          wide
          footer={
            <>
              <button className="btn" onClick={() => setPicking(false)}>
                Annuler
              </button>
              <button className="btn primary" disabled={!classDraft || classDraft === p.classification?.id || saving} onClick={async () => (await send({ classification_id: classDraft })) && setPicking(false)}>
                Enregistrer
              </button>
            </>
          }
        >
          <ClassificationPicker index={cls.index} value={classDraft} onChange={setClassDraft} />
        </Modal>
      )}

      {SECTIONS.map((s) => (
        <Card key={s.title} title={s.title}>
          <div className="form-grid">
            {s.fields.map((f) => (
              <Field key={f.k} label={`${f.label}${d.inherited.includes(f.k) ? ' (hérité du parent)' : ''}`} hint={f.hint}>
                {input(f)}
              </Field>
            ))}
          </div>
        </Card>
      ))}
      {edit && (
        <div className="row" style={{ position: 'sticky', bottom: 0, background: 'var(--bg)', padding: '8px 0', justifyContent: 'flex-end' }}>
          <span className="small muted">{changed.length ? `${changed.length} champ(s) modifié(s)` : 'Aucune modification'}</span>
          <button className="btn" disabled={!changed.length || saving} onClick={() => setDraft(initial)}>
            Annuler
          </button>
          <button className="btn primary" disabled={!changed.length || saving || conflict} onClick={save}>
            <Save size={14} /> Enregistrer
          </button>
        </div>
      )}
      <AttributesCard d={d} reload={reload} />
    </div>
  );
}

function AttributesCard({ d, reload }: { d: Detail; reload: () => void }) {
  const [editing, setEditing] = useState<Attr | null>(null);
  if (!d.attributes.length) return null;
  const show = (a: Attr) => {
    if (a.value == null || a.value === '') return a.required ? <Missing /> : <span className="muted">—</span>;
    if (a.data_type === 'booleen') return a.value ? 'Oui' : 'Non';
    if (a.data_type === 'date') return fmtDate(String(a.value));
    if (Array.isArray(a.value)) return a.value.join(', ');
    return `${String(a.value)}${a.unit ? ` ${a.unit}` : ''}`;
  };
  return (
    <Card title="Attributs de la famille">
      <div className="table-wrap">
        <table className="tbl">
          <tbody>
            {d.attributes.map((a) => (
              <tr key={a.id}>
                <td>
                  {a.label}
                  {a.required && <span className="muted"> *</span>}
                </td>
                <td>{show(a)}</td>
                <td style={{ width: 40 }}>
                  {d.perms.edit && (
                    <button className="btn ghost sm" onClick={() => setEditing(a)} aria-label={`Modifier ${a.label}`}>
                      <Pencil size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <AttrEditor productId={d.product.id} a={editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), reload())} />}
    </Card>
  );
}

function AttrEditor({ productId, a, onClose, onSaved }: { productId: string; a: Attr; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<unknown>(a.value ?? (a.data_type === 'multi' ? [] : ''));
  const { run, busy } = useAction();
  const save = async (value: unknown) => {
    const r = await run(() => api.put(`/products/${productId}/attributes/${a.id}`, { value }), 'Attribut enregistré.');
    if (r) onSaved();
  };
  const toValue = (): unknown => {
    if (a.data_type === 'nombre') return v === '' ? null : Number(String(v).replace(',', '.'));
    if (a.data_type === 'booleen') return v === '' ? null : v === true || v === 'true';
    if (a.data_type === 'multi') return (v as string[]).length ? v : null;
    return v === '' ? null : v;
  };
  return (
    <Modal
      title={a.label}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={() => save(null)} disabled={busy}>
            Effacer
          </button>
          <button className="btn primary" onClick={() => save(toValue())} disabled={busy}>
            Enregistrer
          </button>
        </>
      }
    >
      <Field label={`${a.label}${a.unit ? ` (${a.unit})` : ''}`}>
        {a.data_type === 'texte' && <input className="input" value={String(v ?? '')} onChange={(e) => setV(e.target.value)} />}
        {a.data_type === 'nombre' && <input className="input" inputMode="decimal" value={String(v ?? '')} onChange={(e) => setV(e.target.value)} />}
        {a.data_type === 'date' && <input className="input" type="date" value={String(v ?? '')} onChange={(e) => setV(e.target.value)} />}
        {a.data_type === 'booleen' && (
          <select className="select" value={v === '' || v == null ? '' : String(v)} onChange={(e) => setV(e.target.value === '' ? '' : e.target.value === 'true')}>
            <option value="">Non renseigné</option>
            <option value="true">Oui</option>
            <option value="false">Non</option>
          </select>
        )}
        {a.data_type === 'liste' && (
          <select className="select" value={String(v ?? '')} onChange={(e) => setV(e.target.value)}>
            <option value="">Non renseigné</option>
            {(a.allowed_values ?? []).map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        )}
        {a.data_type === 'multi' && (
          <div className="col" style={{ gap: 4 }}>
            {(a.allowed_values ?? []).map((x) => (
              <label key={x} className="row small">
                <input type="checkbox" checked={(v as string[]).includes(x)} onChange={(e) => setV(e.target.checked ? [...(v as string[]), x] : (v as string[]).filter((y) => y !== x))} /> {x}
              </label>
            ))}
          </div>
        )}
      </Field>
    </Modal>
  );
}

// ---------- Variantes & composants ----------
function VariantsTab({ d }: { d: Detail }) {
  const nav = useNavigate();
  const p = d.product;
  const canCreate = d.perms.edit && !p.parent_id;
  const [axes, setAxes] = useState<[string, string][]>([['couleur', '']]);
  const [ref, setRef] = useState('');
  const [ean, setEan] = useState('');
  const [open, setOpen] = useState(false);
  const { run, busy } = useAction();
  const create = async () => {
    const ax = Object.fromEntries(axes.filter(([k, v]) => k.trim() && v.trim()).map(([k, v]) => [k.trim(), v.trim()]));
    if (!Object.keys(ax).length) return;
    const r = await run(() => api.post<{ id: string }>(`/products/${p.id}/variants`, { axes: ax, ref: ref.trim() || null, ean: ean.trim() || null }), 'Variante créée.');
    if (r) nav(`/catalogue/${r.id}`);
  };
  return (
    <div className="col" style={{ gap: 16 }}>
      {p.variant_axes && Object.keys(p.variant_axes).length > 0 && (
        <div className="alert blue">
          Cet article est une variante ({Object.entries(p.variant_axes)
            .map(([k, v]) => `${k} : ${v}`)
            .join(' · ')}
          ). Les champs vides sont hérités de l’article parent.
        </div>
      )}
      <Card
        title={p.parent_id ? 'Autres variantes du même parent' : 'Variantes'}
        more={
          canCreate && (
            <button className="btn sm primary" onClick={() => setOpen(true)}>
              <Plus size={14} /> Nouvelle variante
            </button>
          )
        }
        flush
      >
        {!d.variants.length ? (
          <Empty>Aucune variante.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Référence</th>
                  <th>Désignation</th>
                  <th>Axes</th>
                  <th>EAN</th>
                  <th>Statut</th>
                </tr>
              </thead>
              <tbody>
                {d.variants.map((v) => (
                  <tr key={v.id} className="clickable" onClick={() => nav(`/catalogue/${v.id}`)}>
                    <td className="mono">{v.ref ?? <Missing />}</td>
                    <td>
                      <Link to={`/catalogue/${v.id}`} onClick={(e) => e.stopPropagation()}>
                        {v.name}
                      </Link>
                    </td>
                    <td className="small">
                      {v.variant_axes
                        ? Object.entries(v.variant_axes)
                            .map(([k, x]) => `${k} : ${x}`)
                            .join(' · ')
                        : '—'}
                    </td>
                    <td className="mono small">{v.ean ?? <Missing />}</td>
                    <td>
                      <StatusPill map={PRODUCT_STATUS} value={v.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title="Composants (lot, coffret, display)" flush>
        {!d.components.length ? (
          <Empty>Aucun composant.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="num">Qté</th>
                  <th>Référence</th>
                  <th>Désignation</th>
                  <th>EAN</th>
                </tr>
              </thead>
              <tbody>
                {d.components.map((c) => (
                  <tr key={c.id}>
                    <td className="num">{fmtNum(c.qty)}</td>
                    <td className="mono">{c.ref ?? <Missing />}</td>
                    <td>
                      <Link to={`/catalogue/${c.id}`}>{c.name}</Link>
                    </td>
                    <td className="mono small">{c.ean ?? <Missing />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && (
        <Modal
          title="Nouvelle variante"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className="btn" onClick={() => setOpen(false)}>
                Annuler
              </button>
              <button className="btn primary" disabled={busy || !axes.some(([k, v]) => k.trim() && v.trim())} onClick={create}>
                Créer la variante
              </button>
            </>
          }
        >
          <p className="small muted">La variante reprend la marque, la classification, les descriptions et les fournisseurs du parent.</p>
          {axes.map(([k, v], i) => (
            <div key={i} className="row" style={{ marginBottom: 6 }}>
              <input className="input" placeholder="Axe (ex. couleur)" value={k} onChange={(e) => setAxes((a) => a.map((x, j) => (j === i ? [e.target.value, x[1]] : x)))} aria-label={`Axe ${i + 1}`} />
              <input className="input" placeholder="Valeur (ex. bleu)" value={v} onChange={(e) => setAxes((a) => a.map((x, j) => (j === i ? [x[0], e.target.value] : x)))} aria-label={`Valeur de l’axe ${i + 1}`} />
            </div>
          ))}
          {axes.length < 4 && (
            <button className="btn ghost sm" onClick={() => setAxes((a) => [...a, ['', '']])}>
              <Plus size={14} /> Ajouter un axe
            </button>
          )}
          <div className="form-grid" style={{ marginTop: 10 }}>
            <Field label="Référence">
              <input className="input mono" value={ref} onChange={(e) => setRef(e.target.value)} />
            </Field>
            <Field label="EAN">
              <input className="input mono" value={ean} onChange={(e) => setEan(e.target.value.replace(/\s/g, ''))} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- Médias ----------
const MEDIA_KINDS = ['photo', 'packshot', 'detouree', 'ambiance', 'video', '3d', 'illustrator', 'photoshop', 'pdf', 'logo', 'charte', 'mockup', 'packaging', 'bat', 'gabarit', 'plan_decoupe', 'notice', 'production', 'controle_qualite', 'autre'];
function MediaTab({ d, reload }: { d: Detail; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const { can, me } = useAuth();
  const dam = !me?.external && can('dam.read');
  const nav = useNavigate();
  return (
    <Card
      title="Médias de l’article"
      icon={<ImageIcon size={16} />}
      more={
        <div className="row">
          {dam && (
            <Link className="btn sm ghost" to="/medias">
              Médiathèque
            </Link>
          )}
          {d.perms.dam && (
            <button className="btn sm primary" onClick={() => setOpen(true)}>
              <Upload size={14} /> Ajouter un média
            </button>
          )}
        </div>
      }
    >
      {!d.media.length ? (
        <Empty icon={<ImageIcon size={26} />}>Aucun média rattaché à cet article.</Empty>
      ) : (
        <div className="media-grid">
          {d.media.map((m) => (
            <div
              key={m.id}
              className="media-card"
              role={dam ? 'link' : undefined}
              tabIndex={dam ? 0 : undefined}
              style={dam ? { cursor: 'pointer' } : undefined}
              onClick={dam ? () => nav(`/medias?m=${m.id}`) : undefined}
              onKeyDown={dam ? (e) => e.key === 'Enter' && nav(`/medias?m=${m.id}`) : undefined}
              aria-label={dam ? `Ouvrir ${m.title} dans la médiathèque` : undefined}
            >
              {m.mime?.startsWith('image/') ? (
                <ApiImage className="img" fileId={m.file_id} alt={m.title} example={m.is_example} />
              ) : (
                <div className="img" style={{ display: 'grid', placeItems: 'center' }}>
                  <FileText size={28} aria-label="Fichier" />
                </div>
              )}
              <div className="info col" style={{ gap: 4 }}>
                <span className="strong ellipsis">{m.title}</span>
                <div className="row wrap" style={{ gap: 4 }}>
                  <Pill>{m.kind}</Pill>
                  {m.role === 'principale' && <Pill tone="blue">Principale</Pill>}
                  {m.is_official && <Pill tone="green">Officiel</Pill>}
                  {m.is_example && <Pill tone="amber">Exemple</Pill>}
                </div>
                <span className="small muted">
                  v{m.current_version} · {fmtDate(m.created_at)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      {open && <MediaUploadModal productId={d.product.id} ids={[d.product.ref, d.product.ean, d.product.tci_ref as string | null, ...d.suppliers.map((x) => x.supplier_ref)]} onClose={() => setOpen(false)} onDone={() => (setOpen(false), reload())} />}
    </Card>
  );
}
function MediaUploadModal({ productId, ids, onClose, onDone }: { productId: string; ids: ProductIds; onClose: () => void; onDone: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('photo');
  const [tags, setTags] = useState('');
  const [main, setMain] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const several = files.length > 1;
  const photoKind = ['photo', 'packshot', 'detouree'].includes(kind);
  // Même règle que le serveur (shared/photos.ts) : « RÉF$all » (tous les coloris) puis « RÉF », la première à égalité
  const named = photoKind && !main ? pickMainPhoto(files, (f) => f.name, ids) : undefined;
  const send = async () => {
    if (!files.length) return;
    setBusy(true);
    let ok = 0;
    let chosen: string | null = null;
    try {
      // Dans l'ordre choisi : la meilleure photo d'après son nom devient la principale (le serveur décide)
      for (const file of files) {
        const f = new FormData();
        f.set('file', file);
        f.set('title', several ? file.name : title.trim() || file.name);
        f.set('kind', kind);
        f.set('tags', tags);
        f.set('entity_type', 'product');
        f.set('entity_id', productId);
        if (main && !several) f.set('role', 'principale');
        const r = await api.upload<{ duplicate: boolean; main: boolean; mainByName: boolean }>('/media', f);
        ok++;
        if (r.mainByName) chosen = file.name;
      }
      toast(`${ok > 1 ? `${ok} médias ajoutés` : 'Média ajouté'}.${chosen ? ` · photo principale : ${chosen}` : ''}`, 'ok');
      onDone();
    } catch (e) {
      toast(`${ok ? `${ok} média(s) ajouté(s), puis : ` : ''}${e instanceof ApiError ? e.message : 'dépôt impossible : réessayez.'}`, 'error');
      if (ok) onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Ajouter des médias"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn primary" disabled={!files.length || busy} onClick={send}>
            Déposer{several ? ` ${files.length} fichiers` : ''}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Fichier(s) *" hint="Plusieurs fichiers possibles (photos d’un même article)">
          <input className="input" type="file" multiple aria-label="Fichiers" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
        </Field>
        <Field label="Titre" hint={several ? 'Chaque média prend le nom de son fichier' : undefined}>
          <input className="input" value={several ? '' : title} disabled={several} onChange={(e) => setTitle(e.target.value)} placeholder={several ? '' : (files[0]?.name ?? '')} />
        </Field>
        <Field label="Type">
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
            {MEDIA_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Mots-clés" hint="Séparés par des virgules">
          <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>
      </div>
      {several && (
        <ul className="small media-files" style={{ margin: '8px 0', paddingLeft: 18 }}>
          {files.map((f) => (
            <li key={f.name + f.size}>
              {f.name}
              {named === f && <b style={{ color: 'var(--green)' }}> · photo principale</b>}
            </li>
          ))}
        </ul>
      )}
      {!several && (
        <label className="row small">
          <input type="checkbox" checked={main} onChange={(e) => setMain(e.target.checked)} /> Visuel principal de l’article
          {named && !main && <b style={{ color: 'var(--green)' }}> · photo principale d’après le nom du fichier</b>}
        </label>
      )}
      {photoKind && (
        <p className="muted small" style={{ marginTop: 6 }}>
          Photo principale choisie d’après le nom : « réf$all » (tous les coloris), puis « réf » (réf. JONAS, EAN, réf. TCI ou fournisseur).
        </p>
      )}
    </Modal>
  );
}

// ---------- Documents ----------
function Checklist({ items, onlyLegal }: { items: Detail['checklist']; onlyLegal?: boolean }) {
  const rows = onlyLegal ? items.filter((x) => x.legal) : items;
  if (!rows.length) return <Empty>Aucune exigence documentaire définie pour cette famille.</Empty>;
  return (
    <div className="table-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>Document attendu</th>
            <th>Criticité</th>
            <th>État</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.type_code}>
              <td>
                {x.label}
                {x.legal && (
                  <Pill tone="violet" title="Obligation légale">
                    légal
                  </Pill>
                )}
                {x.note && <div className="small muted">{x.note}</div>}
              </td>
              <td className="small">{x.criticity}</td>
              <td>{!x.present ? <Pill tone={x.legal || x.criticity === 'bloquant' ? 'red' : 'amber'}>Manquant</Pill> : x.expired ? <Pill tone="red">Expiré</Pill> : x.validated ? <Pill tone="green">Validé</Pill> : <Pill tone="blue">Présent, à valider</Pill>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function DocumentsTab({ d }: { d: Detail }) {
  const { can, me } = useAuth();
  const ok = !me?.external && can('ged.read');
  return (
    <div className="col" style={{ gap: 16 }}>
      <Card title="Checklist documentaire" flush>
        <Checklist items={d.checklist} />
      </Card>
      <Card title="Documents rattachés" icon={<FileText size={16} />} flush more={ok ? <Link to="/documents" className="btn sm ghost">Ouvrir la GED</Link> : undefined}>
        {!d.documents.length ? (
          <Empty>Aucun document rattaché.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Type</th>
                  <th>Statut</th>
                  <th>Version</th>
                  <th>Date</th>
                  <th>Expire le</th>
                </tr>
              </thead>
              <tbody>
                {d.documents.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <MaybeLink to={`/documents?d=${x.id}`} ok={ok}>
                        {x.title}
                      </MaybeLink> {x.is_example && <Pill tone="amber">Exemple</Pill>}
                      {x.scan_status && x.scan_status !== 'sain' && x.scan_status !== 'ok' && <Pill tone="amber">Analyse : {x.scan_status}</Pill>}
                    </td>
                    <td className="small">{x.type_label ?? x.type_code}</td>
                    <td>
                      <StatusPill map={DOC_STATUS} value={x.status} />
                    </td>
                    <td>v{x.current_version}</td>
                    <td className="small">{x.doc_date ? fmtDate(x.doc_date) : '—'}</td>
                    <td className="small" style={x.expires_on && x.expires_on < todayParis() ? { color: 'var(--red)' } : undefined}>
                      {x.expires_on ? fmtDate(x.expires_on) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------- Design ----------
function DesignTab({ d }: { d: Detail }) {
  const { can, me } = useAuth();
  const ok = !me?.external && can('design.read');
  return (
    <Card title="Projets design & packaging" flush>
      {!d.design.length ? (
        <Empty>Aucun projet design pour cet article.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Code</th>
                <th>Projet</th>
                <th>Type</th>
                <th>Statut</th>
                <th>Designer</th>
                <th>Échéance</th>
                <th>Version validée</th>
              </tr>
            </thead>
            <tbody>
              {d.design.map((x) => (
                <tr key={x.id}>
                  <td className="mono">
                    <MaybeLink to={`/design/${x.id}`} ok={ok}>
                      {x.code}
                    </MaybeLink>
                  </td>
                  <td>{x.title}</td>
                  <td className="small">{x.kind}</td>
                  <td>
                    <StatusPill map={DESIGN_STATUS} value={x.status} />
                  </td>
                  <td className="small">{x.designer_name ?? <Missing />}</td>
                  <td className="small">{x.due_on ? `${fmtDate(x.due_on)} (${relDays(x.due_on)})` : '—'}</td>
                  <td>{x.approved_version ? `v${x.approved_version}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ---------- Conditionnements ----------
function PackagingTab({ d, reload }: { d: Detail; reload: () => void }) {
  const { me } = useAuth();
  const [edit, setEdit] = useState<string | null>(null);
  // Palette : remplie par l'entrepôt JONAS, plus demandée ni montrée au fournisseur
  const levels = PACK_LEVELS.filter(([lv]) => !me?.external || lv !== 'palette');
  const by = new Map(d.packaging.map((x) => [x.level, x]));
  const master = by.get('master');
  const q40 = d.finance?.qtyPer40HC ?? qtyPerContainer(master?.cbm, num(master?.units_per)) ?? null;
  const perPiece = cbmPerPiece(master?.cbm, num(master?.units_per));
  const cell = (v: unknown, suffix = '', digits = 2) => (num(v) == null ? <span className="muted">—</span> : `${fmtNum(num(v), digits)}${suffix}`);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="grid g3">
        <div className="kpi">
          <div className="kpi-label">Volume par pièce</div>
          <div className="kpi-value">{perPiece != null ? `${fmtNum(perPiece, 5)} m³` : <Missing what="carton" />}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Pièces par 40’HC (90 % de remplissage)</div>
          <div className="kpi-value">{q40 != null ? fmtNum(q40) : <Missing what="dimensions + PCB du carton" />}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">PCB (pièces par carton)</div>
          <div className="kpi-value">{num(master?.units_per) != null ? fmtNum(num(master?.units_per)) : <Missing />}</div>
        </div>
      </div>
      <Card title="Niveaux de conditionnement" flush>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Niveau</th>
                <th className="num">L × l × h (cm)</th>
                <th className="num">Volume (m³)</th>
                <th className="num">Brut (kg)</th>
                <th className="num">Net (kg)</th>
                <th className="num">Unités</th>
                <th>Code-barres</th>
                <th>Palettisation</th>
                <th>Gerbable</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {levels.map(([lv, label]) => {
                const x = by.get(lv);
                return (
                  <tr key={lv}>
                    <td className="strong">{label}</td>
                    <td className="num">{x && num(x.length_cm) != null ? `${fmtNum(num(x.length_cm), 1)} × ${fmtNum(num(x.width_cm), 1)} × ${fmtNum(num(x.height_cm), 1)}` : <span className="muted">—</span>}</td>
                    <td className="num">{x?.cbm != null ? fmtNum(x.cbm, 4) : <span className="muted">—</span>}</td>
                    <td className="num">{cell(x?.gross_kg)}</td>
                    <td className="num">{cell(x?.net_kg)}</td>
                    <td className="num">{cell(x?.units_per, '', 0)}</td>
                    <td className="mono small">{x?.barcode ?? '—'}</td>
                    <td className="small">{x && (num(x.per_layer) || num(x.layers)) ? `${fmtNum(num(x.per_layer))} / couche × ${fmtNum(num(x.layers))} couches` : '—'}</td>
                    <td className="small">{x?.stackable == null ? '—' : x.stackable ? 'Oui' : 'Non'}</td>
                    <td>
                      {d.perms.packaging.includes(lv) && (
                        <button className="btn ghost sm" onClick={() => setEdit(lv)} aria-label={`Modifier le niveau ${label}`}>
                          <Pencil size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {d.packaging.some((x) => x.constraints) && (
          <div className="card-body small">
            {d.packaging
              .filter((x) => x.constraints)
              .map((x) => (
                <div key={x.level}>
                  <strong>{PACK_LEVELS.find(([k]) => k === x.level)?.[1]} :</strong> {x.constraints}
                </div>
              ))}
          </div>
        )}
      </Card>
      {edit && <PackEditor productId={d.product.id} level={edit} cur={by.get(edit)} onClose={() => setEdit(null)} onSaved={() => (setEdit(null), reload())} />}
    </div>
  );
}
function PackEditor({ productId, level, cur, onClose, onSaved }: { productId: string; level: string; cur?: Pack; onClose: () => void; onSaved: () => void }) {
  const keys = ['length_cm', 'width_cm', 'height_cm', 'gross_kg', 'net_kg', 'units_per', 'per_layer', 'layers'] as const;
  const labels: Record<(typeof keys)[number], string> = { length_cm: 'Longueur (cm)', width_cm: 'Largeur (cm)', height_cm: 'Hauteur (cm)', gross_kg: 'Poids brut (kg)', net_kg: 'Poids net (kg)', units_per: 'Unités contenues', per_layer: 'Colis par couche', layers: 'Nombre de couches' };
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries([...keys.map((k) => [k, str(cur?.[k])]), ['barcode', str(cur?.barcode)], ['constraints', str(cur?.constraints)], ['stackable', cur?.stackable == null ? '' : String(cur.stackable)]]));
  const { run, busy } = useAction();
  const toast = useToast();
  const save = async () => {
    const body: Record<string, unknown> = {};
    for (const k of keys) {
      const v = f[k].trim().replace(',', '.');
      const n = v === '' ? null : Number(v);
      if (n != null && (Number.isNaN(n) || n < 0)) return toast(`${labels[k]} : valeur invalide.`, 'error');
      body[k] = n != null && ['units_per', 'per_layer', 'layers'].includes(k) ? Math.round(n) : n;
    }
    if (body.gross_kg != null && body.net_kg != null && (body.net_kg as number) > (body.gross_kg as number)) return toast('Le poids net ne peut pas dépasser le poids brut.', 'error');
    body.barcode = f.barcode.trim() || null;
    body.constraints = f.constraints.trim() || null;
    body.stackable = f.stackable === '' ? null : f.stackable === 'true';
    const r = await run(() => api.put<{ cbm: number | null }>(`/products/${productId}/packaging/${level}`, body), 'Conditionnement enregistré.');
    if (r) onSaved();
  };
  return (
    <Modal
      title={`Conditionnement : ${PACK_LEVELS.find(([k]) => k === level)?.[1] ?? level}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn primary" onClick={save} disabled={busy}>
            Enregistrer
          </button>
        </>
      }
    >
      <div className="form-grid">
        {keys.map((k) => (
          <Field key={k} label={labels[k]}>
            <input className="input" inputMode="decimal" value={f[k]} onChange={(e) => setF((s) => ({ ...s, [k]: e.target.value }))} />
          </Field>
        ))}
        <Field label="Code-barres">
          <input className="input mono" value={f.barcode} onChange={(e) => setF((s) => ({ ...s, barcode: e.target.value }))} />
        </Field>
        <Field label="Gerbable">
          <select className="select" value={f.stackable} onChange={(e) => setF((s) => ({ ...s, stackable: e.target.value }))}>
            <option value="">Non renseigné</option>
            <option value="true">Oui</option>
            <option value="false">Non</option>
          </select>
        </Field>
      </div>
      <Field label="Contraintes (fragile, sens, etc.)">
        <textarea className="textarea" rows={2} value={f.constraints} onChange={(e) => setF((s) => ({ ...s, constraints: e.target.value }))} />
      </Field>
      <p className="small muted">Le volume est calculé par le serveur à partir des dimensions.</p>
    </Modal>
  );
}

// ---------- Fournisseurs & commandes ----------
function OrdersTable({ orders, withProgress }: { orders: Detail['orders']; withProgress?: boolean }) {
  const { me, can } = useAuth();
  const internal = !me?.external && can('commandes.read');
  if (!orders.length) return <Empty>Aucune commande pour cet article.</Empty>;
  const showPrice = orders.some((o) => 'unit_price' in o);
  return (
    <div className="table-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>Commande</th>
            <th>Fournisseur</th>
            <th>Statut</th>
            <th className="num">Commandé</th>
            <th className="num">Produit</th>
            <th className="num">Expédié</th>
            <th className="num">Reçu</th>
            {withProgress && <th>Avancement</th>}
            <th className="num">Prix unitaire</th>
            <th>ETD / ETA</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td className="mono">
                <MaybeLink to={`/commandes/${o.id}`} ok={internal}>
                  {o.code}
                </MaybeLink>
              </td>
              <td className="small">{o.supplier_name ?? <Missing />}</td>
              <td>
                <StatusPill map={ORDER_STATUS} value={o.status} />
              </td>
              <td className="num">{fmtNum(o.qty_ordered)}</td>
              <td className="num">{fmtNum(o.qty_produced)}</td>
              <td className="num">{fmtNum(o.qty_shipped)}</td>
              <td className="num">{fmtNum(o.qty_received)}</td>
              {withProgress && (
                <td style={{ minWidth: 120 }}>
                  <Bar value={o.qty_ordered ? (o.qty_produced / o.qty_ordered) * 100 : 0} tone={o.qty_produced >= o.qty_ordered ? 'green' : 'amber'} />
                </td>
              )}
              <td className="num">{!showPrice || !('unit_price' in o) ? <Reserved /> : o.unit_price == null ? <Missing /> : fmtMoney(o.unit_price, o.currency, 3)}</td>
              <td className="small">
                {o.etd ? fmtDate(o.etd) : '—'} / {o.eta ? fmtDate(o.eta) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function PurchasingTab({ d }: { d: Detail }) {
  const { can, me } = useAuth();
  const canSup = !me?.external && can('fournisseurs.read');
  return (
    <div className="col" style={{ gap: 16 }}>
      <Card title="Fournisseurs" flush>
        {!d.suppliers.length ? (
          <Empty>Aucun fournisseur rattaché.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Fournisseur</th>
                  <th>Pays</th>
                  <th>Réf. fournisseur</th>
                  <th>Devise</th>
                  <th>Incoterm</th>
                  <th className="num">MOQ</th>
                  <th className="num">Délai (j)</th>
                </tr>
              </thead>
              <tbody>
                {d.suppliers.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <MaybeLink to={`/fournisseurs/${s.id}`} ok={canSup}>
                        {s.name}
                      </MaybeLink> {s.is_main && <Pill tone="blue">Principal</Pill>}
                    </td>
                    <td className="small">{s.country ?? <Missing />}</td>
                    <td className="mono small">{s.supplier_ref ?? <Missing />}</td>
                    <td>{s.currency}</td>
                    <td>{s.incoterm ?? <Missing />}</td>
                    <td className="num">{s.moq != null ? fmtNum(s.moq) : <Missing />}</td>
                    <td className="num">{s.lead_time_days != null ? s.lead_time_days : <Missing />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {d.offers.length > 0 && (
        <Card title="Offres fournisseurs" flush>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Fournisseur</th>
                  <th className="num">Prix</th>
                  <th>Incoterm</th>
                  <th className="num">MOQ</th>
                  <th className="num">Délai (j)</th>
                  <th>Statut</th>
                  <th>Valable jusqu’au</th>
                </tr>
              </thead>
              <tbody>
                {d.offers.map((o) => (
                  <tr key={o.id}>
                    <td>{o.supplier_name}</td>
                    <td className="num">{o.price == null ? <Missing /> : fmtMoney(o.price, o.currency, 3)}</td>
                    <td>{o.incoterm ?? '—'}</td>
                    <td className="num">{o.moq != null ? fmtNum(o.moq) : '—'}</td>
                    <td className="num">{o.lead_time_days ?? '—'}</td>
                    <td className="small">{o.status}</td>
                    <td className="small">{o.valid_until ? fmtDate(o.valid_until) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {d.samples.length > 0 && (
        <Card title="Échantillons" flush>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Fournisseur</th>
                  <th>Statut</th>
                  <th>Demandé</th>
                  <th>Attendu</th>
                  <th>Reçu</th>
                </tr>
              </thead>
              <tbody>
                {d.samples.map((s) => (
                  <tr key={s.id}>
                    <td>{s.version != null ? `v${s.version}` : '—'}</td>
                    <td className="small">{s.supplier_name ?? '—'}</td>
                    <td className="small">{s.status}</td>
                    <td className="small">{s.requested_on ? fmtDate(s.requested_on) : '—'}</td>
                    <td className="small">{s.expected_on ? fmtDate(s.expected_on) : '—'}</td>
                    <td className="small">{s.received_on ? fmtDate(s.received_on) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <Card title="Commandes" flush>
        <OrdersTable orders={d.orders} />
      </Card>
    </div>
  );
}

// ---------- Conformité / Qualité / Production ----------
function ComplianceTab({ d }: { d: Detail }) {
  const p = d.product;
  return (
    <div className="col" style={{ gap: 16 }}>
      <Card title="Douane & origine">
        <Kv
          rows={[
            ['Pays d’origine', p.country_of_origin ? str(p.country_of_origin) : <Missing />],
            ['Code douanier (HS)', p.hs_code ? <span className="mono">{str(p.hs_code)}</span> : <Missing />],
            ['Droits de douane', num(p.duty_pct) != null ? `${fmtNum(num(p.duty_pct), 2)} %` : <Missing />],
            ['Antidumping', num(p.antidumping_pct) != null ? `${fmtNum(num(p.antidumping_pct), 2)} %` : <span className="muted">—</span>],
          ]}
        />
      </Card>
      <Card title="Obligations réglementaires" flush>
        <Checklist items={d.checklist} onlyLegal />
      </Card>
    </div>
  );
}
function QualityTab({ d }: { d: Detail }) {
  return (
    <div className="col" style={{ gap: 16 }}>
      <Card title="Inspections" flush>
        {!d.inspections.length ? (
          <Empty>Aucune inspection.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Commande</th>
                  <th>Prévue</th>
                  <th>Réalisée</th>
                  <th>Résultat</th>
                  <th>Décision</th>
                </tr>
              </thead>
              <tbody>
                {d.inspections.map((i) => (
                  <tr key={i.id}>
                    <td>{i.kind}</td>
                    <td className="mono small">{i.order_code ?? '—'}</td>
                    <td className="small">{i.planned_on ? fmtDate(i.planned_on) : '—'}</td>
                    <td className="small">{i.done_on ? fmtDate(i.done_on) : '—'}</td>
                    <td>{i.result ? <Pill tone={i.result === 'conforme' || i.result === 'ok' ? 'green' : i.result === 'non_conforme' ? 'red' : 'amber'}>{i.result}</Pill> : '—'}</td>
                    <td className="small">{i.decision ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title="Litiges" flush>
        {!d.disputes.length ? (
          <Empty>Aucun litige.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Motif</th>
                  <th>Gravité</th>
                  <th>Statut</th>
                  <th>Échéance</th>
                </tr>
              </thead>
              <tbody>
                {d.disputes.map((x) => (
                  <tr key={x.id}>
                    <td className="mono">{x.code}</td>
                    <td>{x.reason ?? <Missing />}</td>
                    <td>
                      <Pill tone={x.severity === 'critique' ? 'red' : x.severity === 'majeur' ? 'amber' : ''}>{x.severity}</Pill>
                    </td>
                    <td className="small">{x.status}</td>
                    <td className="small">{x.due_on ? fmtDate(x.due_on) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
function ProductionTab({ d }: { d: Detail }) {
  return (
    <Card title="Production par commande" flush>
      <OrdersTable orders={d.orders} withProgress />
    </Card>
  );
}

// ---------- Prix & marge ----------
function FinanceTab({ d, reload }: { d: Detail; reload: () => void }) {
  const f = d.finance;
  const l = f?.landed ?? null;
  const [open, setOpen] = useState(false);
  const canAdd = d.perms.prixAchatWrite || d.perms.prixVenteWrite;
  const eur = (v: number) => fmtMoney(v, 'EUR', 3);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="grid g4">
        <div className="kpi">
          <div className="kpi-label">Prix de revient rendu entrepôt</div>
          <div className="kpi-value">{l ? eur(l.total) : f ? <Missing what={f.landedMissing.join(', ') || undefined} /> : <Reserved />}</div>
          {l && l.missing.length > 0 && <div className="kpi-note" style={{ color: 'var(--amber)' }}>Partiel : {l.missing.join(', ')}</div>}
        </div>
        <div className="kpi">
          <div className="kpi-label">Taux de marque</div>
          <div className="kpi-value">{f?.markup != null ? fmtPct(f.markup) : f ? <Missing /> : <Reserved />}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Marge sur coût</div>
          <div className="kpi-value">{f?.marginOnCost != null ? fmtPct(f.marginOnCost) : f ? <Missing /> : <Reserved />}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Pièces par 40’HC</div>
          <div className="kpi-value">{f?.qtyPer40HC != null ? fmtNum(f.qtyPer40HC) : <Missing />}</div>
        </div>
      </div>
      {f && (
        <Card title="Détail du prix de revient (unitaire, hors TVA)">
          {!l ? (
            <div className="alert amber">
              Calcul impossible : il manque <strong>{f.landedMissing.join(', ') || 'des données'}</strong>.
            </div>
          ) : (
            <>
              <Kv
                rows={[
                  ['Prix d’achat converti', eur(l.pa)],
                  ['Fret maritime (réparti au m³)', eur(l.freight)],
                  ['Frais d’approche', eur(l.fees)],
                  ['Valeur en douane', eur(l.customsValue)],
                  ['Droits de douane', eur(l.duty)],
                  ['Antidumping', eur(l.antidumping)],
                  ['Total rendu entrepôt', <strong key="t">{eur(l.total)}</strong>],
                  ['Volume par pièce', l.cbmPiece ? `${fmtNum(l.cbmPiece, 5)} m³` : <Missing />],
                  ['Incoterm retenu', l.incoterm],
                  ['Fournisseur dans l’UE', l.eu ? 'Oui (ni fret maritime ni droits)' : 'Non'],
                ]}
              />
              {l.missing.length > 0 && (
                <div className="alert amber" style={{ marginTop: 8 }}>
                  Résultat partiel — données manquantes : {l.missing.join(', ')}.
                </div>
              )}
              {l.notes.length > 0 && (
                <ul className="small muted" style={{ marginTop: 8 }}>
                  {l.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Card>
      )}
      <Card
        title="Historique des prix"
        flush
        more={
          canAdd && (
            <button className="btn sm primary" onClick={() => setOpen(true)}>
              <Plus size={14} /> Nouveau prix
            </button>
          )
        }
      >
        {!d.prices.length ? (
          <Empty>Aucun prix visible pour vos droits.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Type</th>
                  <th className="num">Montant</th>
                  <th>Incoterm</th>
                  <th>À partir du</th>
                  <th>Fournisseur / client</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {d.prices.map((x) => (
                  <tr key={x.id}>
                    <td>{PRICE_KINDS[x.kind] ?? x.kind}</td>
                    <td className="num strong">{fmtMoney(x.amount, x.currency, 3)}</td>
                    <td>{x.incoterm ?? '—'}</td>
                    <td className="small">{fmtDate(x.valid_from)}</td>
                    <td className="small">{x.supplier ?? x.customer ?? '—'}</td>
                    <td className="small muted">{x.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && <PriceModal d={d} onClose={() => setOpen(false)} onDone={() => (setOpen(false), reload())} />}
    </div>
  );
}
function PriceModal({ d, onClose, onDone }: { d: Detail; onClose: () => void; onDone: () => void }) {
  // Le prix « client » exige un client : pas de liste de clients ici, il n'est donc pas proposé.
  const kinds = (['achat', 'revient_reel', 'vente_ht', 'pvc', 'promo'] as const).filter((k) => (k === 'achat' || k === 'revient_reel' ? d.perms.prixAchatWrite : d.perms.prixVenteWrite));
  const [kind, setKind] = useState<string>(kinds[0]);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(kinds[0] === 'achat' ? (d.suppliers[0]?.currency ?? 'USD') : 'EUR');
  const [incoterm, setIncoterm] = useState(d.suppliers[0]?.incoterm ?? '');
  const [supplier, setSupplier] = useState(d.suppliers[0]?.id ?? '');
  const [validFrom, setValidFrom] = useState('');
  const [note, setNote] = useState('');
  const { run, busy } = useAction();
  const n = Number(amount.replace(',', '.'));
  const ok = amount.trim() !== '' && Number.isFinite(n) && n >= 0 && /^[A-Za-z]{3}$/.test(currency);
  const send = async () => {
    const r = await run(
      () =>
        api.post(`/products/${d.product.id}/prices`, {
          kind,
          amount: n,
          currency: currency.toUpperCase(),
          incoterm: kind === 'achat' ? incoterm || null : null,
          supplier_id: kind === 'achat' && supplier ? supplier : null,
          valid_from: validFrom || undefined,
          note: note.trim() || null,
        }),
      'Prix enregistré (l’historique est conservé).',
    );
    if (r) onDone();
  };
  return (
    <Modal
      title="Nouveau prix"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn primary" disabled={!ok || busy} onClick={send}>
            Enregistrer
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Type de prix">
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {PRICE_KINDS[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Montant">
          <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Devise" hint="Code à 3 lettres (EUR, USD, CNY…)">
          <input className="input mono" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
        </Field>
        <Field label="Valable à partir du" hint="Vide = aujourd’hui">
          <input className="input" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
        </Field>
        {kind === 'achat' && (
          <>
            <Field label="Incoterm">
              <input className="input mono" value={incoterm} onChange={(e) => setIncoterm(e.target.value.toUpperCase())} maxLength={10} />
            </Field>
            {d.suppliers.length > 0 && (
              <Field label="Fournisseur">
                <select className="select" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                  <option value="">—</option>
                  {d.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </>
        )}
      </div>
      <Field label="Note">
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </Field>
    </Modal>
  );
}

// ---------- Conteneurs ----------
function LogisticsTab({ d }: { d: Detail }) {
  const { can, me } = useAuth();
  const ok = !me?.external && can('logistique.read');
  return (
    <Card title="Conteneurs contenant cet article" flush>
      {!d.containers.length ? (
        <Empty>Aucun conteneur.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Conteneur</th>
                <th>N°</th>
                <th>Type</th>
                <th>Statut</th>
                <th>Commande</th>
                <th>Chargement</th>
                <th>ETD</th>
                <th>ETA</th>
                <th>Port</th>
              </tr>
            </thead>
            <tbody>
              {d.containers.map((x) => (
                <tr key={x.id}>
                  <td className="mono">
                    <MaybeLink to={`/logistique?c=${x.id}`} ok={ok}>
                      {x.code}
                    </MaybeLink>
                  </td>
                  <td className="mono small">{x.number ?? <Missing />}</td>
                  <td>{x.size ?? '—'}</td>
                  <td>
                    <StatusPill map={CONTAINER_STATUS} value={x.status} />
                  </td>
                  <td className="mono small">{x.order_code ?? '—'}</td>
                  <td className="small">{x.loading_on ? fmtDate(x.loading_on) : '—'}</td>
                  <td className="small">{x.etd ? fmtDate(x.etd) : '—'}</td>
                  <td className="small">
                    {x.eta_actual ? (
                      <>
                        {fmtDate(x.eta_actual)} <span className="muted">(réelle)</span>
                      </>
                    ) : x.eta ? (
                      fmtDate(x.eta)
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="small">{x.pod ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ---------- Commentaires ----------
interface Comment {
  id: string;
  body: string;
  visibility: string;
  created_at: string;
  edited_at: string | null;
  author: string;
  author_external: boolean;
  author_org: string | null;
}
function CommentsTab({ productId, external }: { productId: string; external: boolean }) {
  const { data, error, reload } = useApi<{ comments: Comment[] }>(`/comments?entity_type=product&entity_id=${productId}`, [productId]);
  const [body, setBody] = useState('');
  const [vis, setVis] = useState<'interne' | 'partenaire'>(external ? 'partenaire' : 'interne');
  const { run, busy } = useAction();
  const send = async () => {
    const r = await run(() => api.post('/comments', { entity_type: 'product', entity_id: productId, body: body.trim(), visibility: vis }), 'Commentaire publié.');
    if (r) {
      setBody('');
      reload();
    }
  };
  return (
    <Card title="Commentaires" icon={<MessageSquare size={16} />}>
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading rows={3} />
      ) : !data.comments.length ? (
        <Empty>Aucun commentaire pour le moment.</Empty>
      ) : (
        <div className="list">
          {data.comments.map((c) => (
            <div key={c.id} className="list-item col" style={{ gap: 4 }}>
              <div className="meta row wrap" style={{ gap: 6 }}>
                <strong>{c.author}</strong>
                {c.author_external && c.author_org && <span className="muted">({c.author_org})</span>}
                <span className="muted" title={fmtDateTime(c.created_at)}>
                  {timeAgo(c.created_at)}
                </span>
                {c.visibility === 'partenaire' ? <Pill tone="violet">visible partenaire</Pill> : <Pill>interne</Pill>}
              </div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{c.body}</div>
            </div>
          ))}
        </div>
      )}
      <div className="col" style={{ gap: 8, marginTop: 12 }}>
        <textarea className="textarea" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Écrire un commentaire…" aria-label="Nouveau commentaire" maxLength={8000} />
        <div className="row">
          {!external && (
            <select className="select" style={{ width: 'auto' }} value={vis} onChange={(e) => setVis(e.target.value as 'interne' | 'partenaire')} aria-label="Visibilité">
              <option value="interne">Interne Jonas uniquement</option>
              <option value="partenaire">Visible aussi par les partenaires</option>
            </select>
          )}
          <span className="spacer" />
          <button className="btn primary" disabled={!body.trim() || busy} onClick={send}>
            Publier
          </button>
        </div>
      </div>
    </Card>
  );
}

// ---------- Historique ----------
function HistoryTab({ productId }: { productId: string }) {
  const { data, error, reload } = useApi<{ history: { at: string; user_label: string; action: string; changes: Record<string, unknown> | null }[] }>(`/history?entity_type=product&entity_id=${productId}`, [productId]);
  return (
    <Card title="Historique des modifications" icon={<History size={16} />}>
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading rows={4} />
      ) : !data.history.length ? (
        <Empty>Aucune modification enregistrée.</Empty>
      ) : (
        <div className="timeline">
          {data.history.map((x, i) => (
            <div key={i} className="tl-item">
              <span className="tl-dot" aria-hidden />
              <div>
                <div className="small">
                  <strong>{x.user_label}</strong> · {x.action} · <span className="muted">{fmtDateTime(x.at)}</span>
                </div>
                {x.changes && Object.keys(x.changes).length > 0 && (
                  <div className="small muted">
                    {Object.entries(x.changes)
                      .slice(0, 12)
                      .map(([k, v]) => `${k} : ${showVal(v)}`)
                      .join(' · ')}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

