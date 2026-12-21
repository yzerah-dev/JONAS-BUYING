/**
 * Médiathèque (DAM) : recherche, filtres par type et mots-clés, dépôt, versions (l'ancienne est conservée),
 * association à des articles. Les visuels d'exemple portent toujours le badge « Exemple ».
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, FileText, Image as ImageIcon, Link2, Search, Upload } from 'lucide-react';
import { api, fileUrl } from '../api';
import { useAuth } from '../auth';
import { fmtDate, fmtDateTime } from '../format';
import { ApiImage, Card, Drawer, Empty, ErrorBox, Field, Loading, Modal, Pill, useAction, useApi, useToast } from '../ui';

interface MediaRow {
  id: string;
  title: string;
  kind: string;
  tags: string[] | null;
  is_official: boolean;
  is_example: boolean;
  credit: string | null;
  current_version: number;
  file_id: string;
  mime: string | null;
  size_bytes: number | null;
  original_name: string | null;
  created_at: string;
  brand_name: string | null;
  products: { id: string; ref: string | null; name: string }[] | null;
}
interface Version {
  version: number;
  file_id: string;
  note: string | null;
  created_at: string;
  author: string | null;
  original_name: string | null;
  size_bytes: number | null;
}

const KINDS: Record<string, string> = {
  photo: 'Photo',
  packshot: 'Packshot',
  detouree: 'Photo détourée',
  ambiance: 'Ambiance',
  video: 'Vidéo',
  '3d': '3D',
  illustrator: 'Illustrator',
  photoshop: 'Photoshop',
  pdf: 'PDF',
  logo: 'Logo',
  charte: 'Charte graphique',
  mockup: 'Mockup',
  packaging: 'Packaging',
  bat: 'BAT',
  gabarit: 'Gabarit',
  plan_decoupe: 'Plan de découpe',
  notice: 'Notice',
  production: 'Photo de production',
  controle_qualite: 'Contrôle qualité',
  autre: 'Autre',
};
const ROLES: Record<string, string> = { principale: 'Visuel principal', galerie: 'Galerie', packaging: 'Packaging', production: 'Production', qualite: 'Qualité', autre: 'Autre' };

function fmtSize(b?: number | null): string {
  if (b == null) return '—';
  if (b < 1024) return `${b} o`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} Ko`;
  return `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}
const isImage = (m?: string | null) => !!m && m.startsWith('image/');

/** Ouvre un fichier servi par l'API (contrôle d'accès compris) */
function DownloadButton({ fileId, label = 'Télécharger' }: { fileId: string; label?: string }) {
  const toast = useToast();
  return (
    <button
      className="btn sm ghost"
      onClick={async () => {
        try {
          window.open(await fileUrl(fileId), '_blank', 'noopener');
        } catch {
          toast('Fichier inaccessible.', 'error');
        }
      }}
    >
      <Download size={14} /> {label}
    </button>
  );
}

/** Recherche d'un article (GET /products?q=) pour associer un média */
function ProductSearch({ value, onChange }: { value: { id: string; label: string } | null; onChange: (v: { id: string; label: string } | null) => void }) {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data, loading } = useApi<{ rows: { id: string; ref: string | null; name: string }[] }>(debounced.length >= 2 ? `/products?q=${encodeURIComponent(debounced)}&size=8` : null, [debounced]);
  if (value)
    return (
      <div className="row">
        <Pill tone="blue">{value.label}</Pill>
        <button type="button" className="btn ghost sm" onClick={() => onChange(null)}>
          Changer
        </button>
      </div>
    );
  return (
    <div className="col" style={{ gap: 4 }}>
      <input className="input" placeholder="Référence, EAN ou désignation (2 caractères min.)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un article" />
      {loading && <span className="small muted">Recherche…</span>}
      {data && debounced.length >= 2 && (
        <div className="list" style={{ maxHeight: 220, overflow: 'auto' }}>
          {!data.rows.length && <span className="small muted">Aucun article trouvé.</span>}
          {data.rows.map((r) => (
            <button key={r.id} type="button" className="list-item" style={{ textAlign: 'left', background: 'none', border: 0, cursor: 'pointer' }} onClick={() => onChange({ id: r.id, label: `${r.ref ?? ''} ${r.name}`.trim() })}>
              <span className="mono small">{r.ref ?? '—'}</span> {r.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MediaPage() {
  const { can, me } = useAuth();
  const [sp, setSp] = useSearchParams();
  const get = (k: string) => sp.get(k) ?? '';
  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) v ? n.set(k, v) : n.delete(k);
    setSp(n, { replace: true });
  };
  const [qInput, setQInput] = useState(get('q'));
  useEffect(() => {
    const t = setTimeout(() => qInput.trim() !== get('q') && set({ q: qInput.trim() || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput]);
  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (get('q')) p.set('q', get('q'));
    if (get('kind')) p.set('kind', get('kind'));
    return p.toString();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]);
  const { data, error, loading, reload } = useApi<MediaRow[]>(`/media${query ? `?${query}` : ''}`);
  const [uploading, setUploading] = useState(false);
  const canWrite = can('dam.write');
  const tag = get('tag');
  const official = get('officiel') === '1';

  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of data ?? []) for (const t of r.tags ?? []) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24);
  }, [data]);
  const rows = (data ?? []).filter((r) => (!tag || (r.tags ?? []).includes(tag)) && (!official || r.is_official));
  const openId = get('m');
  const open = openId ? (data ?? []).find((r) => r.id === openId) : undefined;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Médiathèque</h1>
          <div className="sub">{data ? `${rows.length} média${rows.length > 1 ? 's' : ''}${data.length >= 300 ? ' (300 plus récents : affinez la recherche)' : ''}` : 'Chargement…'}</div>
        </div>
        <div className="actions">
          {canWrite && (
            <button className="btn primary" onClick={() => setUploading(true)}>
              <Upload size={16} /> Déposer un média
            </button>
          )}
        </div>
      </div>

      <div className="toolbar">
        <div className="row" style={{ position: 'relative', flex: '1 1 260px' }}>
          <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} aria-hidden />
          <input className="input" style={{ paddingLeft: 32, width: '100%' }} placeholder="Titre ou mot-clé…" value={qInput} onChange={(e) => setQInput(e.target.value)} aria-label="Rechercher un média" />
        </div>
        <select className="select" value={get('kind')} onChange={(e) => set({ kind: e.target.value || null })} aria-label="Type de média">
          <option value="">Tous les types</option>
          {Object.entries(KINDS).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <label className="row small" style={{ gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={official} onChange={(e) => set({ officiel: e.target.checked ? '1' : null })} /> Officiels uniquement
        </label>
      </div>
      {allTags.length > 0 && (
        <div className="row wrap" aria-label="Mots-clés">
          {allTags.map(([t, n]) => (
            <button key={t} className="btn sm ghost" style={tag === t ? { borderColor: 'var(--primary)', color: 'var(--primary)' } : undefined} onClick={() => set({ tag: tag === t ? null : t })} aria-pressed={tag === t}>
              #{t} <span className="muted">{n}</span>
            </button>
          ))}
        </div>
      )}

      <ErrorBox error={error} retry={reload} />
      {loading && !data ? (
        <Card>
          <Loading rows={6} />
        </Card>
      ) : !rows.length ? (
        <Card>
          <Empty icon={<ImageIcon size={26} />}>Aucun média ne correspond.</Empty>
        </Card>
      ) : (
        <div className="media-grid">
          {rows.map((m) => (
            <button key={m.id} className="media-card" style={{ textAlign: 'left', cursor: 'pointer', padding: 0 }} onClick={() => set({ m: m.id })} aria-label={`Ouvrir ${m.title}`}>
              {isImage(m.mime) ? (
                <ApiImage className="img" fileId={m.file_id} alt={m.title} example={m.is_example} />
              ) : (
                <div className="img" style={{ display: 'grid', placeItems: 'center' }}>
                  <FileText size={28} aria-hidden />
                </div>
              )}
              <div className="info col" style={{ gap: 4 }}>
                <span className="strong ellipsis">{m.title}</span>
                <div className="row wrap" style={{ gap: 4 }}>
                  <Pill>{KINDS[m.kind] ?? m.kind}</Pill>
                  {m.is_official && <Pill tone="green">Officiel</Pill>}
                  {m.is_example && !isImage(m.mime) && <Pill tone="amber">Exemple</Pill>}
                  {m.current_version > 1 && <Pill tone="sky">v{m.current_version}</Pill>}
                </div>
                <span className="small muted ellipsis">
                  {m.products?.length ? `${m.products.length} article${m.products.length > 1 ? 's' : ''}` : 'Non associé'}
                  {m.brand_name ? ` · ${m.brand_name}` : ''} · {fmtDate(m.created_at)}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {openId && <MediaDrawer id={openId} m={open} canWrite={canWrite} onClose={() => set({ m: null })} reload={reload} />}
      {uploading && <UploadModal internal={!me?.external} onClose={() => setUploading(false)} onDone={(id) => (setUploading(false), reload(), set({ m: id }))} />}
    </div>
  );
}

// ---------- Dépôt ----------
function UploadModal({ internal, onClose, onDone }: { internal: boolean; onClose: () => void; onDone: (id: string) => void }) {
  const refs = useApi<{ brands: { id: string; name: string }[] }>(internal ? '/refs' : null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('photo');
  const [tags, setTags] = useState('');
  const [brand, setBrand] = useState('');
  const [product, setProduct] = useState<{ id: string; label: string } | null>(null);
  const [main, setMain] = useState(false);
  const { run, busy } = useAction();
  const toast = useToast();
  const send = async () => {
    if (!file) return;
    const f = new FormData();
    f.set('file', file);
    f.set('title', title.trim() || file.name);
    f.set('kind', kind);
    f.set('tags', tags);
    if (brand) f.set('brand_id', brand);
    if (product) {
      f.set('entity_type', 'product');
      f.set('entity_id', product.id);
      if (main) f.set('role', 'principale');
    }
    const r = await run(() => api.upload<{ id: string; fileId: string; duplicate: boolean }>('/media', f), 'Média déposé.');
    if (r) {
      if (r.duplicate) toast('Ce fichier existait déjà : il n’a pas été stocké deux fois.', 'info');
      onDone(r.id);
    }
  };
  return (
    <Modal
      title="Déposer un média"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn primary" disabled={!file || busy} onClick={send}>
            Déposer
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Fichier *">
          <input className="input" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
        <Field label="Titre">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={file?.name ?? ''} maxLength={200} />
        </Field>
        <Field label="Type">
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(KINDS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Mots-clés" hint="Séparés par des virgules (20 maximum)">
          <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>
        {refs.data && (
          <Field label="Marque">
            <select className="select" value={brand} onChange={(e) => setBrand(e.target.value)}>
              <option value="">Aucune</option>
              {refs.data.brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <Field label="Associer à un article (facultatif)">
        <ProductSearch value={product} onChange={setProduct} />
      </Field>
      {product && (
        <label className="row small">
          <input type="checkbox" checked={main} onChange={(e) => setMain(e.target.checked)} /> En faire le visuel principal de l’article
        </label>
      )}
      <p className="small muted">Le fichier est contrôlé (antivirus, doublon) avant d’être enregistré.</p>
    </Modal>
  );
}

// ---------- Détail ----------
function MediaDrawer({ id, m, canWrite, onClose, reload }: { id: string; m?: MediaRow; canWrite: boolean; onClose: () => void; reload: () => void }) {
  const versions = useApi<Version[]>(`/media/${id}/versions`, [id]);
  const { run, busy } = useAction();
  const [newFile, setNewFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [linking, setLinking] = useState(false);
  const [product, setProduct] = useState<{ id: string; label: string } | null>(null);
  const [role, setRole] = useState('galerie');
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(m?.title ?? '');
  const [tags, setTags] = useState((m?.tags ?? []).join(', '));
  useEffect(() => {
    setTitle(m?.title ?? '');
    setTags((m?.tags ?? []).join(', '));
  }, [m]);

  const patch = async (body: Record<string, unknown>, ok: string) => {
    const r = await run(() => api.patch(`/media/${id}`, body), ok);
    if (r) reload();
    return !!r;
  };
  const uploadVersion = async () => {
    if (!newFile) return;
    const f = new FormData();
    f.set('file', newFile);
    if (note.trim()) f.set('note', note.trim());
    const r = await run(() => api.upload<{ version: number }>(`/media/${id}/versions`, f), 'Nouvelle version enregistrée (l’ancienne est conservée).');
    if (r) {
      setNewFile(null);
      setNote('');
      versions.reload();
      reload();
    }
  };
  const link = async () => {
    if (!product) return;
    const r = await run(() => api.post(`/media/${id}/links`, { entity_type: 'product', entity_id: product.id, role }), 'Média associé à l’article.');
    if (r) {
      setLinking(false);
      setProduct(null);
      reload();
    }
  };

  return (
    <Drawer
      title={m?.title ?? 'Média'}
      onClose={onClose}
      footer={
        m && canWrite ? (
          <div className="row wrap">
            <button className="btn" disabled={busy} onClick={() => patch({ is_official: !m.is_official }, m.is_official ? 'Le média n’est plus marqué officiel.' : 'Média marqué officiel.')}>
              {m.is_official ? 'Retirer « officiel »' : 'Marquer officiel'}
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={async () => {
                if (window.confirm('Archiver ce média ? Il ne sera plus proposé, mais reste conservé avec ses versions.') && (await patch({ status: 'archive' }, 'Média archivé.'))) onClose();
              }}
            >
              Archiver
            </button>
          </div>
        ) : undefined
      }
    >
      {!m ? (
        <div className="alert amber">Ce média n’apparaît pas dans la liste actuelle (filtre actif, archivé, ou au-delà des 300 plus récents).</div>
      ) : (
        <div className="col" style={{ gap: 16 }}>
          {isImage(m.mime) ? (
            <ApiImage className="hero-photo" fileId={m.file_id} alt={m.title} example={m.is_example} />
          ) : (
            <div className="hero-photo" style={{ display: 'grid', placeItems: 'center' }}>
              <FileText size={40} aria-hidden />
            </div>
          )}
          <div className="row wrap" style={{ gap: 6 }}>
            <Pill>{KINDS[m.kind] ?? m.kind}</Pill>
            {m.is_official && <Pill tone="green">Officiel</Pill>}
            {m.is_example && <Pill tone="amber">Exemple</Pill>}
            <DownloadButton fileId={m.file_id} label={`Télécharger v${m.current_version}`} />
          </div>
          {!editing ? (
            <dl className="kv">
              <dt>Fichier</dt>
              <dd className="small">{m.original_name ?? '—'}</dd>
              <dt>Taille</dt>
              <dd>{fmtSize(m.size_bytes)}</dd>
              <dt>Déposé le</dt>
              <dd>{fmtDateTime(m.created_at)}</dd>
              <dt>Marque</dt>
              <dd>{m.brand_name ?? '—'}</dd>
              <dt>Crédit</dt>
              <dd>{m.credit ?? '—'}</dd>
              <dt>Mots-clés</dt>
              <dd>{m.tags?.length ? m.tags.map((t) => `#${t}`).join(' ') : '—'}</dd>
            </dl>
          ) : (
            <div className="col" style={{ gap: 8 }}>
              <Field label="Titre">
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
              </Field>
              <Field label="Mots-clés" hint="Séparés par des virgules">
                <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} />
              </Field>
              <div className="row">
                <button className="btn" onClick={() => setEditing(false)}>
                  Annuler
                </button>
                <button
                  className="btn primary"
                  disabled={busy || !title.trim()}
                  onClick={async () =>
                    (await patch(
                      {
                        title: title.trim(),
                        tags: tags
                          .split(',')
                          .map((x) => x.trim())
                          .filter(Boolean)
                          .slice(0, 20),
                      },
                      'Média modifié.',
                    )) && setEditing(false)
                  }
                >
                  Enregistrer
                </button>
              </div>
            </div>
          )}
          {canWrite && !editing && (
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setEditing(true)}>
              Modifier le titre et les mots-clés
            </button>
          )}

          <div>
            <h3 className="small strong" style={{ margin: '0 0 6px' }}>
              Articles associés
            </h3>
            {m.products?.length ? (
              <div className="list">
                {m.products.map((p) => (
                  <Link key={p.id} to={`/catalogue/${p.id}?onglet=medias`} className="list-item">
                    <span className="mono small">{p.ref ?? '—'}</span> {p.name}
                  </Link>
                ))}
              </div>
            ) : (
              <span className="small muted">Aucun article associé.</span>
            )}
            {canWrite &&
              (!linking ? (
                <button className="btn sm" style={{ marginTop: 6 }} onClick={() => setLinking(true)}>
                  <Link2 size={14} /> Associer à un article
                </button>
              ) : (
                <div className="col" style={{ gap: 6, marginTop: 6 }}>
                  <ProductSearch value={product} onChange={setProduct} />
                  <select className="select" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Rôle du média">
                    {Object.entries(ROLES).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <div className="row">
                    <button className="btn sm" onClick={() => (setLinking(false), setProduct(null))}>
                      Annuler
                    </button>
                    <button className="btn sm primary" disabled={!product || busy} onClick={link}>
                      Associer
                    </button>
                  </div>
                </div>
              ))}
          </div>

          <div>
            <h3 className="small strong" style={{ margin: '0 0 6px' }}>
              Versions
            </h3>
            <ErrorBox error={versions.error} retry={versions.reload} />
            {!versions.data ? (
              <Loading rows={2} />
            ) : (
              <div className="list">
                {versions.data.map((v) => (
                  <div key={v.version} className="list-item row wrap">
                    <strong>v{v.version}</strong>
                    {v.version === m.current_version && <Pill tone="blue">Actuelle</Pill>}
                    <span className="small muted">
                      {fmtDateTime(v.created_at)}
                      {v.author ? ` · ${v.author}` : ''} · {fmtSize(v.size_bytes)}
                    </span>
                    <span className="spacer" />
                    <DownloadButton fileId={v.file_id} />
                    {v.note && <div className="small" style={{ width: '100%' }}>{v.note}</div>}
                  </div>
                ))}
              </div>
            )}
            {canWrite && (
              <div className="col" style={{ gap: 6, marginTop: 8 }}>
                <input className="input" type="file" onChange={(e) => setNewFile(e.target.files?.[0] ?? null)} aria-label="Fichier de la nouvelle version" />
                <input className="input" placeholder="Note de version (facultatif)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} aria-label="Note de version" />
                <button className="btn sm primary" style={{ alignSelf: 'flex-start' }} disabled={!newFile || busy} onClick={uploadVersion}>
                  <Upload size={14} /> Déposer une nouvelle version
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
