/**
 * Studio design : projets packaging en kanban par statut, fiche projet (article, brief, charte, conditionnement),
 * versions du BAT, circuit de validation (marketing → juridique / réglementaire → acheteur), transmission au fournisseur.
 * Chaque bouton appelle une route réelle ; les droits sont vérifiés par le serveur (le bouton n'est qu'un raccourci).
 */
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, Check, CheckCircle2, Circle, Clock, ExternalLink, FileText, MessageSquare, Palette, Send, Upload, X } from 'lucide-react';
import { api, fileUrl } from '../api';
import { useAuth } from '../auth';
import { DESIGN_STATUS, daysFromToday, fmtDate, fmtDateTime, fmtNum, relDays, timeAgo } from '../format';
import { ApiImage, Avatar, Card, Empty, ErrorBox, Field, Loading, Missing, Pill, StatusPill, useAction, useApi, useToast, V } from '../ui';
import { ROLES } from '../../shared/permissions';

// ---------- Types (formes renvoyées par server/routes/design.ts) ----------
interface ProjectRow {
  id: string;
  code: string;
  kind: string;
  title: string;
  status: string;
  status_label: string;
  due_on: string | null;
  updated_at: string;
  approved_version: number | null;
  is_demo: boolean;
  product_id: string;
  ref: string | null;
  product_name: string;
  brand_name: string | null;
  brand_color: string | null;
  designer_name: string | null;
  avatar_color: string | null;
  photo_file_id: string | null;
  bat_version: number | null;
  comments: number;
}
interface Step {
  step: number;
  label: string;
  roles: string[];
}
interface Decision {
  step: number;
  decision: 'approuve' | 'refuse' | 'correction';
  comment: string | null;
  by: string;
  at: string;
}
export interface Validation {
  id: string;
  status: string;
  current_step: number;
  entity_version: number;
  steps: Step[];
  decisions: Decision[] | null;
}
interface BatVersion {
  version: number;
  file_id: string;
  note: string | null;
  locked: boolean;
  created_at: string;
  author: string | null;
  mime: string;
  original_name: string;
}
interface ProjectDetail {
  project: Record<string, unknown> & { id: string; code: string; title: string; status: string; status_label: string; due_on: string | null; brief: string | null; dimensions: string | null; pantones: string[] | null; kind: string; approved_version: number | null; is_demo: boolean };
  product: { id: string; ref: string | null; ean: string | null; name: string; description_fr: string | null; material: string | null; color: string | null; pantone: string | null; brand_id: string | null; brand_name: string | null; brand_color: string | null; pantones: string[] | null; fonts: string[] | null; class_labels: string[] | null };
  packaging: { level: string; length_cm: string | null; width_cm: string | null; height_cm: string | null; units_per: number | null; gross_kg: string | null; barcode: string | null }[];
  bat: { id: string; title: string; current_version: number; status: string } | null;
  versions: BatVersion[];
  validation: Validation | null;
  charte: { id: string; title: string; kind: string; file_id: string; mime: string }[];
  comments: { id: string; body: string; created_at: string; visibility: string; author: string; avatar_color: string | null }[];
  checks: { label: string; ok: boolean }[];
  perms: { work: boolean; validate: boolean; transmit: boolean; supplierConfirm: boolean };
}

const ACTIVE = ['a_creer', 'en_cours', 'a_corriger', 'a_valider'];
const COLUMNS = ['a_creer', 'en_cours', 'a_corriger', 'a_valider', 'valide', 'transmis_fournisseur', 'bat_usine_valide'];
const KIND_LABEL: Record<string, string> = { packaging: 'Packaging', carton: 'Carton', display: 'Présentoir', shipping_mark: 'Marquage carton', notice: 'Notice', autre: 'Autre' };
const LEVEL_LABEL: Record<string, string> = { unite: 'Unité', inner: 'Inner', master: 'Carton (master)', display: 'Présentoir', palette: 'Palette' };
const roleLabel = (code: string) => ROLES.find((r) => r.code === code)?.label ?? code;
const isLate = (due: string | null, status: string) => !!due && ACTIVE.includes(status) && (daysFromToday(due) ?? 0) < 0;

/** Ouvre (ou télécharge) un fichier servi par l'API, droits vérifiés côté serveur */
export async function openFile(fileId: string, name?: string, download = false) {
  const url = await fileUrl(fileId);
  const a = document.createElement('a');
  a.href = download && !url.startsWith('blob:') ? `${url}?download=1` : url;
  if (download) a.download = name ?? '';
  else {
    a.target = '_blank';
    a.rel = 'noopener';
  }
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// =====================================================================
// Liste : kanban par statut
// =====================================================================
export function DesignPage() {
  const { me } = useAuth();
  const [mine, setMine] = useState(() => !!me?.roles.includes('designer'));
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useApi<ProjectRow[]>(`/design/projects${mine ? '?mine=1' : ''}`);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data ?? []).filter((p) => !s || [p.title, p.code, p.ref, p.product_name, p.brand_name, p.designer_name].some((x) => x?.toLowerCase().includes(s)));
  }, [data, q]);
  const late = rows.filter((p) => isLate(p.due_on, p.status)).length;
  const toValidate = rows.filter((p) => p.status === 'a_valider').length;
  const toFix = rows.filter((p) => p.status === 'a_corriger').length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Studio design</h1>
          <div className="sub">Packagings, BAT et validations : du brief à la validation usine.</div>
        </div>
        <div className="actions">
          <div className="seg" role="group" aria-label="Périmètre">
            <button className={!mine ? 'on' : ''} onClick={() => setMine(false)}>
              Tous les projets
            </button>
            <button className={mine ? 'on' : ''} onClick={() => setMine(true)}>
              Mes projets
            </button>
          </div>
        </div>
      </div>
      <div className="grid g4">
        <div className="card kpi">
          <span className="kpi-label">Projets affichés</span>
          <span className="kpi-value">{data ? rows.length : '…'}</span>
        </div>
        <div className="card kpi">
          <span className="kpi-label">
            <Clock size={14} /> En retard
          </span>
          <span className="kpi-value" style={{ color: late ? 'var(--red)' : undefined }}>{data ? late : '…'}</span>
          <span className="kpi-note">Échéance dépassée, projet non validé</span>
        </div>
        <div className="card kpi">
          <span className="kpi-label">À valider</span>
          <span className="kpi-value">{data ? toValidate : '…'}</span>
          <span className="kpi-note">BAT dans le circuit de validation</span>
        </div>
        <div className="card kpi">
          <span className="kpi-label">À corriger</span>
          <span className="kpi-value" style={{ color: toFix ? 'var(--amber)' : undefined }}>{data ? toFix : '…'}</span>
          <span className="kpi-note">Retours marketing ou juridique</span>
        </div>
      </div>
      <div className="toolbar">
        <input className="input" style={{ maxWidth: 360 }} placeholder="Filtrer : titre, référence, marque, designer…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filtrer les projets" />
      </div>
      <ErrorBox error={error} retry={reload} />
      {loading && !data ? (
        <Loading rows={5} />
      ) : (
        <div className="kanban" aria-label="Projets par statut">
          {COLUMNS.map((col) => {
            const items = rows.filter((p) => p.status === col);
            const st = DESIGN_STATUS[col];
            return (
              <section key={col} className="kan-col" aria-label={st.label}>
                <h3>
                  <Pill tone={st.tone}>{st.label}</Pill>
                  <span className="muted small">{items.length}</span>
                </h3>
                {items.map((p) => (
                  <ProjectCard key={p.id} p={p} />
                ))}
                {!items.length && <div className="muted small" style={{ padding: '4px 6px' }}>Aucun projet</div>}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ProjectCard({ p }: { p: ProjectRow }) {
  const late = isLate(p.due_on, p.status);
  return (
    <Link to={`/design/${p.id}`} className="kan-card" style={late ? { borderColor: 'var(--red)' } : undefined}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <ApiImage fileId={p.photo_file_id} alt={p.product_name} example={p.is_demo} />
        <div className="col" style={{ gap: 2, minWidth: 0 }}>
          <span className="strong small ellipsis">{p.title}</span>
          <span className="muted small ellipsis">
            {p.ref ?? '—'} · {p.product_name}
          </span>
        </div>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        <span className="muted small mono">{p.code}</span>
        <Pill>{KIND_LABEL[p.kind] ?? p.kind}</Pill>
        {p.brand_name && (
          <span className="row small" style={{ gap: 4 }}>
            <span className="dot" style={{ background: p.brand_color ?? 'var(--muted)' }} />
            {p.brand_name}
          </span>
        )}
      </div>
      <div className="row small" style={{ gap: 8, flexWrap: 'wrap' }}>
        {p.designer_name ? (
          <span className="row" style={{ gap: 5, minWidth: 0 }}>
            <Avatar name={p.designer_name} color={p.avatar_color} size="sm" />
            <span className="ellipsis" style={{ maxWidth: 110 }}>{p.designer_name}</span>
          </span>
        ) : (
          <span className="missing">Designer non affecté</span>
        )}
        <span className="spacer" />
        {p.bat_version != null && <Pill tone="blue">BAT v{p.bat_version}</Pill>}
        {p.comments > 0 && (
          <span className="row muted" style={{ gap: 3 }} title={`${p.comments} commentaire(s)`}>
            <MessageSquare size={13} /> {p.comments}
          </span>
        )}
      </div>
      {p.due_on && (
        <div className="row small" style={{ gap: 5, color: late ? 'var(--red)' : 'var(--muted)' }}>
          {late ? <AlertTriangle size={13} /> : <Clock size={13} />}
          Échéance {fmtDate(p.due_on)} ({relDays(p.due_on)})
        </div>
      )}
    </Link>
  );
}

// =====================================================================
// Fiche projet
// =====================================================================
export function DesignProjectPage() {
  const { id = '' } = useParams();
  const { data, error, loading, reload } = useApi<ProjectDetail>(`/design/projects/${id}`, [id]);
  const { run, busy } = useAction();

  if (loading && !data) return <div className="page"><Loading rows={8} /></div>;
  if (error || !data)
    return (
      <div className="page">
        <ErrorBox error={error} retry={reload} />
        <Link to="/design">← Retour au studio design</Link>
      </div>
    );
  const { project: pj, product, perms, versions, validation } = data;
  const late = isLate(pj.due_on, pj.status);
  const canSubmit = perms.work && ['en_cours', 'a_corriger'].includes(pj.status) && versions.length > 0;

  return (
    <div className="page">
      <div>
        <div className="breadcrumb">
          <Link to="/design">Studio design</Link> <span>›</span> <span className="mono">{pj.code}</span>
        </div>
        <div className="page-head">
          <div>
            <h1>{pj.title}</h1>
            <div className="row wrap sub" style={{ gap: 8 }}>
              <StatusPill map={DESIGN_STATUS} value={pj.status} />
              <Pill>{KIND_LABEL[pj.kind] ?? pj.kind}</Pill>
              {pj.due_on ? (
                <span style={{ color: late ? 'var(--red)' : undefined }} className="row small">
                  {late ? <AlertTriangle size={14} /> : <Clock size={14} />} Échéance {fmtDate(pj.due_on)} ({relDays(pj.due_on)})
                </span>
              ) : (
                <Missing what="échéance" />
              )}
              {pj.approved_version != null && <Pill tone="green">Version approuvée : v{pj.approved_version}</Pill>}
              {pj.is_demo && <Pill tone="amber">Données de démonstration</Pill>}
            </div>
          </div>
          <div className="actions">
            {canSubmit && (
              <button className="btn primary" disabled={busy} onClick={() => run(() => api.post(`/design/projects/${pj.id}/submit`), 'BAT soumis au circuit de validation').then((r) => r && reload())}>
                <Send size={16} /> Soumettre à validation
              </button>
            )}
            {perms.transmit && pj.status === 'valide' && (
              <button className="btn primary" disabled={busy} onClick={() => run(() => api.post(`/design/projects/${pj.id}/transmit`), 'BAT transmis au fournisseur').then((r) => r && reload())}>
                <Send size={16} /> Transmettre au fournisseur
              </button>
            )}
            {perms.supplierConfirm && (
              <button className="btn success" disabled={busy} onClick={() => run(() => api.post(`/design/projects/${pj.id}/factory-ok`), 'BAT usine confirmé').then((r) => r && reload())}>
                <CheckCircle2 size={16} /> Confirmer le BAT usine
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr)' }}>
        <div className="col" style={{ gap: 16, minWidth: 0 }}>
          <BatCard data={data} reload={reload} />
          <ValidationCard validation={validation} canDecide={perms.validate} onDone={reload} />
          <CommentsCard projectId={pj.id} initial={data.comments} />
        </div>
        <div className="col" style={{ gap: 16, minWidth: 0 }}>
          <Card title="Article" icon={<Palette size={16} />} more={<Link to={`/catalogue/${product.id}`}>Fiche 360°</Link>}>
            <dl className="kv">
              <dt>Référence</dt>
              <dd className="mono">
                <V v={product.ref} />
              </dd>
              <dt>Désignation</dt>
              <dd>{product.name}</dd>
              <dt>EAN</dt>
              <dd className="mono">{product.ean ?? <Missing />}</dd>
              <dt>Classification</dt>
              <dd>{product.class_labels?.length ? product.class_labels.join(' › ') : <Missing what="non classé" />}</dd>
              <dt>Matière</dt>
              <dd>
                <V v={product.material} />
              </dd>
              <dt>Couleur</dt>
              <dd>
                <V v={product.color} />
                {product.pantone ? ` · ${product.pantone}` : ''}
              </dd>
              <dt>Description</dt>
              <dd className="small">{product.description_fr ?? <Missing />}</dd>
            </dl>
          </Card>
          <Card title="Brief">
            <dl className="kv">
              <dt>Consignes</dt>
              <dd style={{ whiteSpace: 'pre-wrap' }}>{pj.brief ?? <Missing />}</dd>
              <dt>Dimensions</dt>
              <dd>
                <V v={pj.dimensions} />
              </dd>
              <dt>Pantones</dt>
              <dd>{pj.pantones?.length ? <div className="row wrap" style={{ gap: 4 }}>{pj.pantones.map((x) => <Pill key={x}>{x}</Pill>)}</div> : <Missing />}</dd>
            </dl>
          </Card>
          <Card title={product.brand_name ? `Charte ${product.brand_name}` : 'Charte de la marque'}>
            {!product.brand_id ? (
              <Missing what="article sans marque" />
            ) : (
              <div className="col">
                <dl className="kv">
                  <dt>Couleur</dt>
                  <dd className="row" style={{ gap: 6 }}>
                    {product.brand_color ? (
                      <>
                        <span className="dot" style={{ background: product.brand_color, width: 14, height: 14 }} /> <span className="mono">{product.brand_color}</span>
                      </>
                    ) : (
                      <Missing />
                    )}
                  </dd>
                  <dt>Pantones</dt>
                  <dd>{product.pantones?.length ? product.pantones.join(', ') : <Missing />}</dd>
                  <dt>Typographies</dt>
                  <dd>{product.fonts?.length ? product.fonts.join(', ') : <Missing />}</dd>
                </dl>
                {data.charte.length ? (
                  <div className="list" style={{ border: '1px solid var(--border)', borderRadius: 10 }}>
                    {data.charte.map((m) => (
                      <div key={m.id} className="list-item">
                        <FileText size={16} />
                        <div className="col" style={{ gap: 0, minWidth: 0 }}>
                          <span className="title ellipsis">{m.title}</span>
                          <span className="meta">{m.kind}</span>
                        </div>
                        <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => openFile(m.file_id, m.title)} aria-label={`Ouvrir ${m.title}`}>
                          <ExternalLink size={14} /> Ouvrir
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <span className="missing">Aucun fichier de charte (logo, gabarit, plan de découpe) dans la médiathèque.</span>
                )}
              </div>
            )}
          </Card>
          <Card title="Conditionnement" flush>
            {data.packaging.length ? (
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Niveau</th>
                      <th className="num">L × l × h (cm)</th>
                      <th className="num">Pièces</th>
                      <th className="num">Poids brut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.packaging.map((l) => (
                      <tr key={l.level}>
                        <td>{LEVEL_LABEL[l.level] ?? l.level}</td>
                        <td className="num">{l.length_cm && l.width_cm && l.height_cm ? `${fmtNum(l.length_cm, 1)} × ${fmtNum(l.width_cm, 1)} × ${fmtNum(l.height_cm, 1)}` : <Missing />}</td>
                        <td className="num">{l.units_per ?? <Missing />}</td>
                        <td className="num">{l.gross_kg ? `${fmtNum(l.gross_kg, 2)} kg` : <Missing />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>Aucun niveau de conditionnement renseigné sur la fiche article.</Empty>
            )}
          </Card>
          <Card title="Contrôles avant validation">
            <div className="col" style={{ gap: 6 }}>
              {data.checks.map((c) => (
                <div key={c.label} className="row small" style={{ gap: 8 }}>
                  {c.ok ? <CheckCircle2 size={16} color="var(--green)" /> : <AlertTriangle size={16} color="var(--amber)" />}
                  <span>{c.label}</span>
                  {!c.ok && <span className="missing" style={{ marginLeft: 'auto' }}>à compléter</span>}
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
      <style>{`@media (max-width: 1000px) { .page > .grid[style] { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}

function BatCard({ data, reload }: { data: ProjectDetail; reload: () => void }) {
  const { project: pj, perms, versions } = data;
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const { run, busy } = useAction();
  const locked = ['transmis_fournisseur', 'bat_usine_valide'].includes(pj.status);
  const canUpload = perms.work && !locked;
  const upload = async () => {
    if (!file) return;
    const fd = new FormData();
    fd.set('file', file);
    if (note.trim()) fd.set('note', note.trim());
    const r = await run(() => api.upload<{ version: number }>(`/design/projects/${pj.id}/bat`, fd), 'Nouvelle version du BAT déposée');
    if (r) {
      setFile(null);
      setNote('');
      setOpen(false);
      reload();
    }
  };
  const current = versions[0];
  return (
    <Card
      title={data.bat ? `BAT · version ${data.bat.current_version}` : 'BAT'}
      icon={<FileText size={16} />}
      more={
        canUpload && (
          <button className="btn sm primary" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            <Upload size={14} /> Déposer une version
          </button>
        )
      }
    >
      <div className="col" style={{ gap: 14 }}>
        {open && canUpload && (
          <div className="alert blue" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <Field label="Fichier du BAT" hint="PDF, AI, PSD, JPEG, PNG… Le type réel du fichier est contrôlé par le serveur.">
              <input className="input" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Fichier du BAT" />
            </Field>
            <Field label="Note de version">
              <input className="input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : logo agrandi, pictogramme ajouté" />
            </Field>
            {data.validation?.status === 'en_cours' && <span className="small">Une validation est en cours : déposer une nouvelle version l'annule, il faudra soumettre à nouveau.</span>}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setOpen(false)}>
                Annuler
              </button>
              <button className="btn primary" disabled={!file || busy} onClick={upload}>
                <Upload size={14} /> Déposer
              </button>
            </div>
          </div>
        )}
        {locked && <div className="alert green small">BAT transmis au fournisseur : la version officielle est figée. Toute modification passe par un nouveau projet.</div>}
        {!versions.length ? (
          <Empty icon={<FileText size={22} />}>Aucun BAT déposé pour l'instant.</Empty>
        ) : (
          <>
            {current && current.mime.startsWith('image/') && (
              <ApiImage fileId={current.file_id} alt={`BAT version ${current.version}`} className="hero-photo" size={260} example={pj.is_demo} />
            )}
            <div className="list" style={{ border: '1px solid var(--border)', borderRadius: 10 }}>
              {versions.map((v) => (
                <div key={v.version} className="list-item">
                  <Pill tone={v.version === current?.version ? 'blue' : ''}>v{v.version}</Pill>
                  <div className="col" style={{ gap: 2, minWidth: 0 }}>
                    <span className="title ellipsis">{v.original_name}</span>
                    <span className="meta">
                      {v.author ?? 'Auteur inconnu'} · {fmtDateTime(v.created_at)}
                      {v.note ? ` · ${v.note}` : ''}
                    </span>
                  </div>
                  <div className="row" style={{ marginLeft: 'auto', gap: 6 }}>
                    {v.locked && <Pill tone="green">Figée</Pill>}
                    {pj.approved_version === v.version && <Pill tone="green">Approuvée</Pill>}
                    <button className="btn sm" onClick={() => openFile(v.file_id, v.original_name)} aria-label={`Ouvrir la version ${v.version}`}>
                      <ExternalLink size={14} /> Ouvrir
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

/** Circuit de validation : étapes, décisions, personne attendue, et formulaire de décision si l'étape revient à l'utilisateur */
export function ValidationCard({ validation, canDecide, onDone, title = 'Circuit de validation' }: { validation: Validation | null; canDecide: boolean; onDone: () => void; title?: string }) {
  const [comment, setComment] = useState('');
  const { run, busy } = useAction();
  const toast = useToast();
  if (!validation)
    return (
      <Card title={title} icon={<CheckCircle2 size={16} />}>
        <span className="muted small">Pas encore soumis à validation.</span>
      </Card>
    );
  const decisions = validation.decisions ?? [];
  const decide = async (decision: 'approuve' | 'correction' | 'refuse') => {
    if (decision !== 'approuve' && !comment.trim()) {
      toast('Indiquez le motif de la correction ou du refus.', 'error');
      return;
    }
    const r = await run(() => api.post(`/validations/${validation.id}/decide`, { decision, comment: comment.trim() || undefined }), decision === 'approuve' ? 'Étape validée' : decision === 'correction' ? 'Correction demandée' : 'Refus enregistré');
    if (r) {
      setComment('');
      onDone();
    }
  };
  const statusTone = validation.status === 'approuve' ? 'green' : validation.status === 'en_cours' ? 'amber' : validation.status === 'annule' ? '' : 'red';
  const statusLabel: Record<string, string> = { en_cours: 'En cours', approuve: 'Approuvé', refuse: 'Refusé', correction: 'Correction demandée', annule: 'Annulé (nouvelle version)' };
  return (
    <Card title={title} icon={<CheckCircle2 size={16} />} more={<Pill tone={statusTone}>{statusLabel[validation.status] ?? validation.status}</Pill>}>
      <div className="col" style={{ gap: 12 }}>
        <span className="muted small">Version soumise : v{validation.entity_version}</span>
        <div className="timeline">
          {validation.steps.map((s) => {
            const dec = [...decisions].reverse().find((d) => d.step === s.step);
            const done = dec?.decision === 'approuve' && (s.step < validation.current_step || validation.status === 'approuve');
            const now = validation.status === 'en_cours' && s.step === validation.current_step;
            const ko = dec && dec.decision !== 'approuve';
            return (
              <div key={s.step} className="tl-item">
                <span className={`tl-dot ${done ? 'done' : ko ? 'late' : now ? 'now' : ''}`} aria-hidden>
                  {done ? <Check size={13} /> : ko ? <X size={13} /> : now ? <Clock size={12} /> : <Circle size={10} />}
                </span>
                <div className="col" style={{ gap: 2 }}>
                  <span className="strong small">
                    {s.step}. {s.label}
                  </span>
                  {dec ? (
                    <span className="small">
                      {dec.decision === 'approuve' ? 'Validé' : dec.decision === 'correction' ? 'Correction demandée' : 'Refusé'} par {dec.by}, {fmtDateTime(dec.at)}
                      {dec.comment && <span className="muted"> — « {dec.comment} »</span>}
                    </span>
                  ) : now ? (
                    <span className="small" style={{ color: 'var(--primary)' }}>En attente : {s.roles.map(roleLabel).join(', ')}</span>
                  ) : (
                    <span className="muted small">Revient à : {s.roles.map(roleLabel).join(', ')}</span>
                  )}
                </div>
                <span />
              </div>
            );
          })}
        </div>
        {validation.status === 'en_cours' && canDecide && (
          <div className="alert blue" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <strong className="small">Votre décision pour l'étape {validation.current_step}</strong>
            <textarea className="textarea" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} placeholder="Commentaire (obligatoire pour une correction ou un refus)" aria-label="Commentaire de décision" />
            <div className="row wrap" style={{ justifyContent: 'flex-end' }}>
              <button className="btn danger" disabled={busy} onClick={() => decide('refuse')}>
                <X size={14} /> Refuser
              </button>
              <button className="btn" disabled={busy} onClick={() => decide('correction')}>
                Demander une correction
              </button>
              <button className="btn success" disabled={busy} onClick={() => decide('approuve')}>
                <Check size={14} /> Valider l'étape
              </button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

function CommentsCard({ projectId, initial }: { projectId: string; initial: ProjectDetail['comments'] }) {
  const [items, setItems] = useState(initial);
  const [body, setBody] = useState('');
  const [partner, setPartner] = useState(false);
  const { run, busy } = useAction();
  const { me } = useAuth();
  const send = async () => {
    if (!body.trim()) return;
    const r = await run(() => api.post('/comments', { entity_type: 'design_project', entity_id: projectId, body: body.trim(), visibility: partner ? 'partenaire' : 'interne' }));
    if (r) {
      setBody('');
      const fresh = await api.get<{ comments: { id: string; body: string; created_at: string; visibility: string; author: string }[] }>(`/comments?entity_type=design_project&entity_id=${projectId}`).catch(() => null);
      if (fresh) setItems(fresh.comments.map((c) => ({ ...c, avatar_color: null })));
    }
  };
  return (
    <Card title={`Échanges (${items.length})`} icon={<MessageSquare size={16} />}>
      <div className="col" style={{ gap: 12 }}>
        {!items.length && <span className="muted small">Aucun échange pour l'instant.</span>}
        {items.map((c) => (
          <div key={c.id} className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
            <Avatar name={c.author} color={c.avatar_color} size="sm" />
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <span className="small">
                <strong>{c.author}</strong> <span className="muted">· {timeAgo(c.created_at)}</span> {c.visibility === 'partenaire' && <Pill tone="violet">Visible du fournisseur</Pill>}
              </span>
              <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.body}</span>
            </div>
          </div>
        ))}
        <textarea className="textarea" value={body} onChange={(e) => setBody(e.target.value)} maxLength={8000} placeholder="Écrire un message à l'équipe…" aria-label="Nouveau message" />
        <div className="row wrap">
          {!me?.external && (
            <label className="row small" style={{ gap: 6 }}>
              <input type="checkbox" checked={partner} onChange={(e) => setPartner(e.target.checked)} /> Visible du fournisseur
            </label>
          )}
          <button className="btn primary" style={{ marginLeft: 'auto' }} disabled={busy || !body.trim()} onClick={send}>
            <Send size={14} /> Envoyer
          </button>
        </div>
      </div>
    </Card>
  );
}
