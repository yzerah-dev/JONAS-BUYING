/**
 * GED : tous les documents (contrats, certificats, factures, BAT, packing lists…), versions, associations, validations.
 * L'accès dépend de la confidentialité (interne / partenaire / finance / juridique) : le serveur ne renvoie que ce que l'utilisateur peut voir.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Download, ExternalLink, FileText, Link2, RotateCcw, Search, Send, ShieldAlert, Trash2, Upload, X } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { DOC_STATUS, ENTITY_LINK, daysFromToday, fmtDate, fmtDateTime, relDays, timeAgo } from '../format';
import { Drawer, Empty, ErrorBox, Field, Loading, Missing, Modal, Pill, StatusPill, useAction, useApi, useToast } from '../ui';
import { openFile, ValidationCard, type Validation } from './Design';

// ---------- Types (server/routes/assets.ts) ----------
export interface DocType {
  code: string;
  label: string;
  family: string;
  confidentiality: string;
  expires: boolean;
}
interface DocRow {
  id: string;
  title: string;
  type_code: string;
  type_label: string;
  family: string;
  status: string;
  confidentiality: string;
  current_version: number;
  expires_on: string | null;
  doc_date: string | null;
  tags: string[] | null;
  is_example: boolean;
  updated_at: string;
  deleted_at: string | null;
  file_id: string;
  mime: string;
  original_name: string;
  size_bytes: number | string;
  scan_status: string;
  supplier_name: string | null;
  links: { type: string; id: string }[] | null;
}
interface DocDetail {
  id: string;
  title: string;
  type_code: string;
  status: string;
  confidentiality: string;
  current_version: number;
  expires_on: string | null;
  doc_date: string | null;
  tags: string[] | null;
  owner_org_id: string;
  supplier_id: string | null;
  is_example: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  versions: { version: number; file_id: string; note: string | null; locked: boolean; created_at: string; author: string | null; original_name: string; size_bytes: number | string; mime: string; scan_status: string }[];
  links: { entity_type: string; entity_id: string; label: string | null }[];
  validations: (Validation & { circuit_code: string; created_at: string })[];
}

export const CONF: Record<string, { label: string; tone: 'blue' | 'violet' | 'amber' | 'red' | '' }> = {
  interne: { label: 'Interne', tone: '' },
  partenaire: { label: 'Partenaire', tone: 'violet' },
  finance: { label: 'Finance', tone: 'amber' },
  juridique: { label: 'Juridique', tone: 'red' },
};
const FAMILY: Record<string, string> = { achats: 'Achats', marketing: 'Marketing', juridique: 'Juridique', finance: 'Finance', qualite: 'Qualité', logistique: 'Logistique', autre: 'Autre' };
export const ENTITY_LABEL: Record<string, string> = {
  product: 'Article',
  brand: 'Marque',
  order: 'Commande',
  supplier: 'Fournisseur',
  container: 'Conteneur',
  project: 'Projet sourcing',
  design_project: 'Projet design',
  dispute: 'Litige',
  sample: 'Échantillon',
  license: 'Licence',
  inspection: 'Inspection',
};
const CIRCUIT: Record<string, string> = { bat: 'Validation du BAT', conformite: 'Validation conformité' };
/** Types d'entités que la recherche globale renvoie et qu'un document peut référencer */
const LINKABLE_SEARCH = ['product', 'order', 'container', 'supplier', 'design_project'];

export function fmtSize(b: number | string | null | undefined) {
  const n = Number(b);
  if (!b || !Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} Ko`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}
export function ScanPill({ status }: { status: string }) {
  if (status === 'infecte')
    return (
      <Pill tone="red" title="Fichier bloqué par l'antivirus">
        <ShieldAlert size={12} /> Infecté
      </Pill>
    );
  if (status === 'non_analyse') return <Pill tone="amber" title="Aucun antivirus n'a analysé ce fichier">Non analysé</Pill>;
  if (status === 'en_attente') return <Pill tone="amber" title="Analyse antivirus en attente">Analyse en attente</Pill>;
  return null;
}
function ExpiryCell({ d }: { d: string | null }) {
  if (!d) return <span className="muted">—</span>;
  const n = daysFromToday(d) ?? 0;
  const color = n < 0 ? 'var(--red)' : n <= 60 ? 'var(--amber)' : undefined;
  return (
    <span style={{ color }} title={relDays(d)}>
      {n <= 60 && <AlertTriangle size={12} style={{ verticalAlign: -1, marginRight: 3 }} />}
      {fmtDate(d)}
    </span>
  );
}

// =====================================================================
// Liste
// =====================================================================
export function DocumentsPage() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    setSp(n, { replace: k !== 'd' });
  };
  const status = sp.get('status') ?? '';
  const type = sp.get('type') ?? '';
  const conf = sp.get('conf') ?? '';
  const expiring = sp.get('expiring') === '1';
  const trash = sp.get('trash') === '1' && can('ged.delete');
  const q = sp.get('q') ?? '';
  const openId = sp.get('d');
  const [qInput, setQInput] = useState(q);
  const [upload, setUpload] = useState(false);
  const [dup, setDup] = useState<{ id: string; title: string } | null>(null);

  useEffect(() => {
    const h = setTimeout(() => {
      if (qInput.trim() !== q) set('q', qInput.trim() || null);
    }, 350);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput]);

  const types = useApi<DocType[]>('/document-types');
  const path = useMemo(() => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (type) p.set('type', type);
    if (status) p.set('status', status);
    if (expiring) p.set('expiring', '1');
    if (trash) p.set('trash', '1');
    const s = p.toString();
    return `/documents${s ? `?${s}` : ''}`;
  }, [q, type, status, expiring, trash]);
  const { data, error, loading, reload } = useApi<DocRow[]>(path);
  const rows = useMemo(() => (data ?? []).filter((d) => !conf || d.confidentiality === conf), [data, conf]);
  const families = useMemo(() => {
    const m = new Map<string, DocType[]>();
    for (const t of types.data ?? []) m.set(t.family, [...(m.get(t.family) ?? []), t]);
    return [...m.entries()];
  }, [types.data]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Documents</h1>
          <div className="sub">GED : contrats, certificats, factures, BAT, packing lists… versionnés, associés et validés.</div>
        </div>
        <div className="actions">
          {can('ged.write') && (
            <button className="btn primary" onClick={() => setUpload(true)}>
              <Upload size={16} /> Déposer un document
            </button>
          )}
        </div>
      </div>

      {dup && (
        <div className="alert amber" role="status">
          <AlertTriangle size={18} />
          <div className="col" style={{ gap: 2 }}>
            <strong>Doublon probable</strong>
            <span className="small">
              Le fichier déposé a exactement le même contenu que « {dup.title} », déjà classé. Le nouveau document a bien été créé : supprimez-le si c'est un doublon.
            </span>
          </div>
          <div className="row" style={{ marginLeft: 'auto' }}>
            <button className="btn sm" onClick={() => set('d', dup.id)}>
              Ouvrir le document existant
            </button>
            <button className="btn ghost icon sm" onClick={() => setDup(null)} aria-label="Masquer l'alerte doublon">
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      <div className="toolbar" style={{ flexWrap: 'wrap' }}>
        <div className="row" style={{ position: 'relative', flex: '1 1 260px', maxWidth: 380 }}>
          <Search size={15} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} />
          <input className="input" style={{ paddingLeft: 32 }} value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Titre, mot-clé, texte du document…" aria-label="Rechercher un document" />
        </div>
        <select className="select" value={type} onChange={(e) => set('type', e.target.value || null)} aria-label="Type de document">
          <option value="">Tous les types</option>
          {families.map(([f, ts]) => (
            <optgroup key={f} label={FAMILY[f] ?? f}>
              {ts.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <select className="select" value={status} onChange={(e) => set('status', e.target.value || null)} aria-label="Statut" disabled={trash}>
          <option value="">Tous les statuts</option>
          {Object.entries(DOC_STATUS)
            .filter(([k]) => k !== 'corbeille')
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
        </select>
        <select className="select" value={conf} onChange={(e) => set('conf', e.target.value || null)} aria-label="Confidentialité">
          <option value="">Toutes confidentialités</option>
          {Object.entries(CONF).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <div className="seg" role="group" aria-label="Affichage">
          <button className={!expiring && !trash ? 'on' : ''} onClick={() => setSp(new URLSearchParams([...sp].filter(([k]) => k !== 'expiring' && k !== 'trash')), { replace: true })}>
            Tous
          </button>
          <button className={expiring ? 'on' : ''} onClick={() => set('expiring', expiring ? null : '1')} title="Expirés ou expirant sous 60 jours">
            Expirant
          </button>
          {can('ged.delete') && (
            <button className={trash ? 'on' : ''} onClick={() => set('trash', trash ? null : '1')}>
              <Trash2 size={13} /> Corbeille
            </button>
          )}
        </div>
      </div>

      <ErrorBox error={error} retry={reload} />
      {loading && !data ? (
        <Loading rows={8} />
      ) : !rows.length ? (
        <Empty icon={<FileText size={22} />}>{q || type || status || conf || expiring || trash ? 'Aucun document ne correspond à ces filtres.' : 'Aucun document classé pour l’instant.'}</Empty>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Type</th>
                  <th>Statut</th>
                  <th>Confidentialité</th>
                  <th className="num">Version</th>
                  <th>Expiration</th>
                  <th>Associations</th>
                  <th>Mis à jour</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="clickable" onClick={() => set('d', d.id)}>
                    <td style={{ maxWidth: 340 }}>
                      <div className="col" style={{ gap: 2 }}>
                        <button className="btn ghost sm" style={{ padding: 0, height: 'auto', justifyContent: 'flex-start', fontWeight: 600 }} onClick={(e) => (e.stopPropagation(), set('d', d.id))}>
                          <span className="ellipsis">{d.title}</span>
                        </button>
                        <span className="muted small ellipsis">
                          {d.original_name} · {fmtSize(d.size_bytes)}
                          {d.supplier_name ? ` · ${d.supplier_name}` : ''}
                        </span>
                        <span className="row wrap" style={{ gap: 4 }}>
                          {d.is_example && <Pill tone="amber">Exemple</Pill>}
                          <ScanPill status={d.scan_status} />
                          {d.tags?.slice(0, 3).map((t) => (
                            <Pill key={t}>{t}</Pill>
                          ))}
                        </span>
                      </div>
                    </td>
                    <td>{d.type_label}</td>
                    <td>{d.deleted_at ? <StatusPill map={DOC_STATUS} value="corbeille" /> : <StatusPill map={DOC_STATUS} value={d.status} />}</td>
                    <td>
                      <Pill tone={CONF[d.confidentiality]?.tone}>{CONF[d.confidentiality]?.label ?? d.confidentiality}</Pill>
                    </td>
                    <td className="num">v{d.current_version}</td>
                    <td>
                      <ExpiryCell d={d.expires_on} />
                    </td>
                    <td className="small">{d.links?.length ? [...new Set(d.links.map((l) => ENTITY_LABEL[l.type] ?? l.type))].join(', ') : <span className="muted">—</span>}</td>
                    <td className="small muted">{timeAgo(d.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data && data.length >= 300 && <div className="muted small" style={{ padding: '10px 18px' }}>Seuls les 300 documents les plus récents sont affichés : affinez la recherche.</div>}
        </div>
      )}

      {openId && <DocumentDrawer id={openId} types={types.data ?? []} onClose={() => set('d', null)} onChanged={reload} />}
      {upload && (
        <UploadModal
          types={types.data ?? []}
          onClose={() => setUpload(false)}
          onDone={(r) => {
            setUpload(false);
            reload();
            setDup(r.duplicateOf);
            set('d', r.id);
          }}
        />
      )}
    </div>
  );
}

// =====================================================================
// Détail (tiroir)
// =====================================================================
export function DocumentDrawer({ id, onClose, onChanged, types = [] }: { id: string; onClose: () => void; onChanged: () => void; types?: DocType[] }) {
  const { me, can } = useAuth();
  const { data: d, error, loading, reload } = useApi<DocDetail>(`/documents/${id}`, [id]);
  const { run, busy } = useAction();
  const [versionOpen, setVersionOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const refresh = () => {
    reload();
    onChanged();
  };
  const current = d?.versions.find((v) => v.version === d.current_version) ?? d?.versions[0];
  const running = d?.validations.find((v) => v.status === 'en_cours');
  const canWrite = !!me && (me.external ? d?.owner_org_id === me.org.id : can('ged.write'));
  const canSubmit = !!d && !me?.external && can('ged.write') && !d.deleted_at && !running && ['brouillon', 'refuse'].includes(d.status);

  const addVersion = async () => {
    if (!file || !d) return;
    const fd = new FormData();
    fd.set('file', file);
    if (note.trim()) fd.set('note', note.trim());
    const r = await run(() => api.upload<{ version: number }>(`/documents/${d.id}/versions`, fd), 'Nouvelle version déposée');
    if (r) {
      setFile(null);
      setNote('');
      setVersionOpen(false);
      refresh();
    }
  };

  return (
    <Drawer
      title={d?.title ?? 'Document'}
      onClose={onClose}
      footer={
        d && (
          <div className="row wrap" style={{ width: '100%' }}>
            {can('ged.delete') && !d.deleted_at && d.status !== 'valide' && (
              <button
                className="btn danger"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Mettre « ${d.title} » à la corbeille ?`)) run(() => api.del(`/documents/${d.id}`), 'Document mis à la corbeille').then((r) => r && refresh());
                }}
              >
                <Trash2 size={15} /> Corbeille
              </button>
            )}
            {can('ged.delete') && d.deleted_at && (
              <button className="btn" disabled={busy} onClick={() => run(() => api.post(`/documents/${d.id}/restore`), 'Document restauré').then((r) => r && refresh())}>
                <RotateCcw size={15} /> Restaurer
              </button>
            )}
            <span className="spacer" />
            {canSubmit && (
              <button className="btn primary" disabled={busy} onClick={() => run(() => api.post(`/documents/${d.id}/submit`), 'Document soumis à validation').then((r) => r && refresh())}>
                <Send size={15} /> Soumettre à validation
              </button>
            )}
          </div>
        )
      }
    >
      {loading && !d ? (
        <Loading rows={6} />
      ) : error || !d ? (
        <ErrorBox error={error} retry={reload} />
      ) : (
        <div className="col" style={{ gap: 16 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            {d.deleted_at ? <StatusPill map={DOC_STATUS} value="corbeille" /> : <StatusPill map={DOC_STATUS} value={d.status} />}
            <Pill tone={CONF[d.confidentiality]?.tone}>{CONF[d.confidentiality]?.label ?? d.confidentiality}</Pill>
            <Pill>v{d.current_version}</Pill>
            {d.is_example && <Pill tone="amber">Exemple</Pill>}
          </div>
          {d.deleted_at && <div className="alert red small">Dans la corbeille depuis le {fmtDateTime(d.deleted_at)}.</div>}

          {current && (
            <div className="card" style={{ padding: 14 }}>
              <div className="row" style={{ gap: 12 }}>
                <FileText size={28} color="var(--muted)" />
                <div className="col" style={{ gap: 2, minWidth: 0 }}>
                  <span className="strong ellipsis">{current.original_name}</span>
                  <span className="muted small">
                    {current.mime} · {fmtSize(current.size_bytes)}
                  </span>
                  <ScanPill status={current.scan_status} />
                </div>
              </div>
              {current.scan_status === 'infecte' ? (
                <div className="alert red small" style={{ marginTop: 10 }}>
                  Fichier bloqué par l'antivirus : il ne peut être ni ouvert ni téléchargé.
                </div>
              ) : (
                <div className="row" style={{ marginTop: 10 }}>
                  <button className="btn sm" onClick={() => openFile(current.file_id, current.original_name)} aria-label={`Ouvrir ${current.original_name}`}>
                    <ExternalLink size={14} /> Ouvrir
                  </button>
                  <button className="btn sm" onClick={() => openFile(current.file_id, current.original_name, true)} aria-label={`Télécharger ${current.original_name}`}>
                    <Download size={14} /> Télécharger
                  </button>
                </div>
              )}
            </div>
          )}

          <dl className="kv">
            <dt>Type</dt>
            <dd>{types.find((t) => t.code === d.type_code)?.label ?? d.type_code}</dd>
            <dt>Date du document</dt>
            <dd>{d.doc_date ? fmtDate(d.doc_date) : <Missing />}</dd>
            <dt>Expiration</dt>
            <dd>{d.expires_on ? <ExpiryCell d={d.expires_on} /> : <span className="muted">Sans expiration</span>}</dd>
            <dt>Mots-clés</dt>
            <dd>{d.tags?.length ? <span className="row wrap" style={{ gap: 4 }}>{d.tags.map((t) => <Pill key={t}>{t}</Pill>)}</span> : <span className="muted">—</span>}</dd>
            <dt>Créé</dt>
            <dd>{fmtDateTime(d.created_at)}</dd>
          </dl>

          <section className="col" style={{ gap: 8 }}>
            <h3 className="row small strong" style={{ gap: 6 }}>
              <Link2 size={15} /> Associations
            </h3>
            {d.links.length ? (
              <div className="row wrap" style={{ gap: 6 }}>
                {d.links.map((l) => {
                  const to = ENTITY_LINK(l.entity_type, l.entity_id);
                  const text = `${ENTITY_LABEL[l.entity_type] ?? l.entity_type} : ${l.label ?? '—'}`;
                  return to && !me?.external ? (
                    <Link key={`${l.entity_type}${l.entity_id}`} to={to} className="pill blue">
                      {text}
                    </Link>
                  ) : (
                    <Pill key={`${l.entity_type}${l.entity_id}`}>{text}</Pill>
                  );
                })}
              </div>
            ) : (
              <span className="missing">Document associé à rien : il sera difficile à retrouver.</span>
            )}
          </section>

          <section className="col" style={{ gap: 8 }}>
            <div className="row">
              <h3 className="small strong">Versions ({d.versions.length})</h3>
              {canWrite && !d.deleted_at && (
                <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setVersionOpen((o) => !o)} aria-expanded={versionOpen}>
                  <Upload size={14} /> Nouvelle version
                </button>
              )}
            </div>
            {versionOpen && (
              <div className="alert blue" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <Field label="Fichier">
                  <input className="input" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Fichier de la nouvelle version" />
                </Field>
                <Field label="Note de version">
                  <input className="input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
                </Field>
                {d.status === 'valide' && <span className="small">Le document validé repassera en brouillon ; la version validée reste figée et consultable.</span>}
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn" onClick={() => setVersionOpen(false)}>
                    Annuler
                  </button>
                  <button className="btn primary" disabled={!file || busy} onClick={addVersion}>
                    Déposer
                  </button>
                </div>
              </div>
            )}
            <div className="list" style={{ border: '1px solid var(--border)', borderRadius: 10 }}>
              {d.versions.map((v) => (
                <div key={v.version} className="list-item">
                  <Pill tone={v.version === d.current_version ? 'blue' : ''}>v{v.version}</Pill>
                  <div className="col" style={{ gap: 2, minWidth: 0 }}>
                    <span className="title ellipsis">{v.original_name}</span>
                    <span className="meta">
                      {v.author ?? '—'} · {fmtDateTime(v.created_at)} · {fmtSize(v.size_bytes)}
                      {v.note ? ` · ${v.note}` : ''}
                    </span>
                  </div>
                  <div className="row" style={{ marginLeft: 'auto', gap: 4 }}>
                    {v.locked && <Pill tone="green">Figée</Pill>}
                    {v.scan_status === 'infecte' ? (
                      <ScanPill status="infecte" />
                    ) : (
                      <button className="btn ghost icon sm" onClick={() => openFile(v.file_id, v.original_name, true)} aria-label={`Télécharger la version ${v.version}`}>
                        <Download size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {d.validations.map((v) => {
            const step = v.steps.find((s) => s.step === v.current_step);
            const mine = v.status === 'en_cours' && !!step && step.roles.some((r) => me?.roles.includes(r));
            return <ValidationCard key={v.id} title={`${CIRCUIT[v.circuit_code] ?? 'Validation'} · ${fmtDate(v.created_at)}`} validation={v} canDecide={mine} onDone={refresh} />;
          })}
          {!d.validations.length && !me?.external && <span className="muted small">Ce document n'a jamais été soumis à validation.</span>}
        </div>
      )}
    </Drawer>
  );
}

// =====================================================================
// Dépôt
// =====================================================================
function UploadModal({ types, onClose, onDone }: { types: DocType[]; onClose: () => void; onDone: (r: { id: string; duplicateOf: { id: string; title: string } | null }) => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const { run, busy } = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [typeCode, setTypeCode] = useState('');
  const [title, setTitle] = useState('');
  const [conf, setConf] = useState('');
  const [expires, setExpires] = useState('');
  const [docDate, setDocDate] = useState('');
  const [tags, setTags] = useState('');
  const [links, setLinks] = useState<{ entity_type: string; entity_id: string; label: string }[]>([]);
  const [lq, setLq] = useState('');
  const [results, setResults] = useState<{ type: string; label: string; items: { id: string; title: string; subtitle?: string | null }[] }[]>([]);
  const type = types.find((t) => t.code === typeCode);
  const allowedConf = ['interne', 'partenaire', ...(can('ged.read.finance') ? ['finance'] : []), ...(can('ged.read.juridique') ? ['juridique'] : [])];

  useEffect(() => {
    if (type) setConf(allowedConf.includes(type.confidentiality) ? type.confidentiality : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeCode]);
  useEffect(() => {
    const s = lq.trim();
    if (s.length < 2) {
      setResults([]);
      return;
    }
    let alive = true;
    const h = setTimeout(() => {
      api
        .get<{ groups: { type: string; label: string; items: { id: string; title: string; subtitle?: string | null }[] }[] }>(`/search?q=${encodeURIComponent(s)}`)
        .then((r) => alive && setResults(r.groups.filter((g) => LINKABLE_SEARCH.includes(g.type))))
        .catch(() => alive && setResults([]));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(h);
    };
  }, [lq]);

  const submit = async () => {
    if (!file) return toast('Choisissez un fichier.', 'error');
    if (!typeCode) return toast('Choisissez le type de document.', 'error');
    if (!conf) return toast('Choisissez la confidentialité.', 'error');
    const fd = new FormData();
    fd.set('file', file);
    fd.set('type_code', typeCode);
    fd.set('title', title.trim() || file.name);
    fd.set('confidentiality', conf);
    if (expires) fd.set('expires_on', expires);
    if (docDate) fd.set('doc_date', docDate);
    if (tags.trim()) fd.set('tags', tags);
    fd.set('links', JSON.stringify(links.map(({ entity_type, entity_id }) => ({ entity_type, entity_id }))));
    const r = await run(() => api.upload<{ id: string; duplicateOf: { id: string; title: string } | null }>('/documents', fd), 'Document déposé');
    if (r) onDone(r);
  };

  return (
    <Modal
      title="Déposer un document"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn primary" disabled={busy || !file || !typeCode || !conf} onClick={submit}>
            <Upload size={15} /> Déposer
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Fichier" hint="Le type réel du fichier est contrôlé, et le fichier passe à l'antivirus s'il est configuré.">
          <input
            className="input"
            type="file"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ''));
            }}
            aria-label="Fichier à déposer"
          />
        </Field>
        <Field label="Type de document">
          <select className="select" value={typeCode} onChange={(e) => setTypeCode(e.target.value)}>
            <option value="">Choisir…</option>
            {[...new Set(types.map((t) => t.family))].map((f) => (
              <optgroup key={f} label={FAMILY[f] ?? f}>
                {types
                  .filter((t) => t.family === f)
                  .map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field label="Titre">
          <input className="input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Confidentialité" hint={type && !allowedConf.includes(type.confidentiality) ? `Ce type est normalement classé « ${CONF[type.confidentiality]?.label} », niveau que vous ne pouvez pas attribuer.` : undefined}>
          <select className="select" value={conf} onChange={(e) => setConf(e.target.value)}>
            <option value="">Choisir…</option>
            {allowedConf.map((c) => (
              <option key={c} value={c}>
                {CONF[c].label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Date du document">
          <input className="input" type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
        </Field>
        <Field label={type?.expires ? "Date d'expiration (attendue pour ce type)" : "Date d'expiration"}>
          <input className="input" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
        </Field>
        <div className="span2">
          <Field label="Mots-clés" hint="Séparés par des virgules.">
            <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="ex. : 2026, licence, Europe" />
          </Field>
        </div>
        <div className="span2 col" style={{ gap: 8 }}>
          <Field label="Associer à" hint="Article, commande, conteneur, fournisseur ou projet design : tapez au moins 2 caractères.">
            <input className="input" value={lq} onChange={(e) => setLq(e.target.value)} placeholder="Référence, code commande, n° de conteneur, fournisseur…" />
          </Field>
          {links.length > 0 && (
            <div className="row wrap" style={{ gap: 6 }}>
              {links.map((l) => (
                <span key={l.entity_id} className="pill blue">
                  {ENTITY_LABEL[l.entity_type]} : {l.label}
                  <button className="btn ghost icon sm" style={{ height: 18, width: 18 }} onClick={() => setLinks(links.filter((x) => x.entity_id !== l.entity_id))} aria-label={`Retirer ${l.label}`}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {results.length > 0 && (
            <div className="list" style={{ border: '1px solid var(--border)', borderRadius: 10, maxHeight: 220, overflow: 'auto' }}>
              {results.flatMap((g) =>
                g.items.map((it) => (
                  <button
                    key={`${g.type}${it.id}`}
                    className="list-item"
                    style={{ width: '100%', textAlign: 'left', background: 'none', border: 0, borderBottom: '1px solid var(--border)', cursor: 'pointer' }}
                    disabled={links.some((l) => l.entity_id === it.id)}
                    onClick={() => {
                      setLinks([...links, { entity_type: g.type, entity_id: it.id, label: it.title }]);
                      setLq('');
                    }}
                  >
                    <Pill>{g.label}</Pill>
                    <span className="col" style={{ gap: 0, minWidth: 0 }}>
                      <span className="title ellipsis">{it.title}</span>
                      {it.subtitle && <span className="meta ellipsis">{it.subtitle}</span>}
                    </span>
                  </button>
                )),
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
