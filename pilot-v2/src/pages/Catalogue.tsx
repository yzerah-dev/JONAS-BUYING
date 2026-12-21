/**
 * Catalogue PIM : arborescence de la classification V1 (lecture seule, jamais modifiée ici), recherche, filtres,
 * facettes, vues tableau / grille, sélection multiple et modification groupée, création d'un article
 * (toujours rangé dans un nœud existant et actif de la classification).
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Boxes, ChevronDown, ChevronRight, FolderTree, Grid3x3, List, Plus, Search, X } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { fmtDate, fmtMoney, PRODUCT_STATUS } from '../format';
import { ApiImage, Bar, Card, Empty, ErrorBox, Field, Loading, Missing, Modal, Pill, Reserved, StatusPill, useAction, useApi } from '../ui';

// ---------- Classification (partagée avec la fiche article) ----------
export interface ClassNode {
  id: string;
  parent_id: string | null;
  level: number;
  label: string;
  code_tci: string | null;
  source: string;
  active: boolean;
  direct: number;
}
export interface ClassIndex {
  nodes: ClassNode[];
  byId: Map<string, ClassNode>;
  children: Map<string | null, ClassNode[]>;
  total: Map<string, number>;
  path: (id: string | null | undefined) => string;
}
export const SEP = ' › ';

export function buildClassIndex(nodes: ClassNode[]): ClassIndex {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string | null, ClassNode[]>();
  for (const n of nodes) children.set(n.parent_id, [...(children.get(n.parent_id) ?? []), n]);
  const total = new Map<string, number>();
  const sum = (n: ClassNode): number => {
    const t = n.direct + (children.get(n.id) ?? []).reduce((s, c) => s + sum(c), 0);
    total.set(n.id, t);
    return t;
  };
  for (const r of children.get(null) ?? []) sum(r);
  const path = (id: string | null | undefined) => {
    const parts: string[] = [];
    let cur = id ? byId.get(id) : undefined;
    while (cur) {
      parts.unshift(cur.label);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return parts.join(SEP);
  };
  return { nodes, byId, children, total, path };
}

export function useClassification() {
  const { data, error, loading, reload } = useApi<{ nodes: ClassNode[]; lists: { list_key: string; value: string }[] }>('/classification');
  const index = useMemo(() => (data ? buildClassIndex(data.nodes) : null), [data]);
  return { index, lists: data?.lists ?? [], error, loading, reload };
}

/** Choix d'un nœud ACTIF de la classification V1 (recherche plein texte sur le chemin complet) */
export function ClassificationPicker({ index, value, onChange }: { index: ClassIndex; value: string | null; onChange: (id: string | null) => void }) {
  const [q, setQ] = useState('');
  const options = useMemo(() => {
    const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const nq = norm(q.trim());
    return index.nodes
      .filter((n) => n.active)
      .map((n) => ({ id: n.id, path: index.path(n.id), level: n.level, code: n.code_tci }))
      .filter((o) => !nq || norm(o.path).includes(nq) || (o.code ?? '').includes(nq))
      .sort((a, b) => a.path.localeCompare(b.path, 'fr'))
      .slice(0, 200);
  }, [index, q]);
  return (
    <div className="col" style={{ gap: 6 }}>
      {value && (
        <div className="row wrap small">
          <Pill tone="blue">{index.path(value)}</Pill>
          <button type="button" className="btn ghost sm" onClick={() => onChange(null)} aria-label="Retirer la classification choisie">
            <X size={14} />
          </button>
        </div>
      )}
      <input className="input" placeholder="Filtrer : rayon, famille, sous-famille ou code TCI…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filtrer la classification" />
      <select className="select" size={7} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} aria-label="Nœud de classification">
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.path}
            {o.code ? ` (${o.code})` : ''}
          </option>
        ))}
      </select>
      <span className="hint muted small">Classification V1 conservée à l’identique : seuls les nœuds existants et actifs sont proposés.</span>
    </div>
  );
}

// ---------- Arbre ----------
function TreeNode({ node, index, selected, onSelect, open, toggle, match }: { node: ClassNode; index: ClassIndex; selected: string | null; onSelect: (id: string) => void; open: Set<string>; toggle: (id: string) => void; match: Set<string> | null }) {
  if (match && !match.has(node.id)) return null;
  const kids = (index.children.get(node.id) ?? []).filter((k) => !match || match.has(k.id));
  const isOpen = open.has(node.id) || !!match;
  const total = index.total.get(node.id) ?? 0;
  return (
    <div>
      <div className={`tree-node ${selected === node.id ? 'on' : ''}`} style={{ opacity: node.active ? 1 : 0.55 }}>
        {kids.length ? (
          <button type="button" className="caret btn ghost" style={{ padding: 0, border: 0 }} onClick={() => toggle(node.id)} aria-label={isOpen ? `Replier ${node.label}` : `Déplier ${node.label}`} aria-expanded={isOpen}>
            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : (
          <span className="caret" />
        )}
        <span className="ellipsis" role="button" tabIndex={0} onClick={() => onSelect(node.id)} onKeyDown={(e) => e.key === 'Enter' && onSelect(node.id)} title={`${index.path(node.id)}${node.code_tci ? ` — code TCI ${node.code_tci}` : ''}`} style={{ flex: 1 }}>
          {node.label}
        </span>
        <span className="cnt">{total || ''}</span>
      </div>
      {isOpen && kids.length > 0 && (
        <div className="tree-children">
          {kids.map((k) => (
            <TreeNode key={k.id} node={k} index={index} selected={selected} onSelect={onSelect} open={open} toggle={toggle} match={match} />
          ))}
        </div>
      )}
    </div>
  );
}

function ClassTree({ index, selected, unclassified, onSelect, onUnclassified, onAll }: { index: ClassIndex; selected: string | null; unclassified: boolean; onSelect: (id: string) => void; onUnclassified: () => void; onAll: () => void }) {
  const [open, setOpen] = useState<Set<string>>(() => {
    const s = new Set<string>();
    let cur = selected ? index.byId.get(selected) : undefined;
    while (cur?.parent_id) {
      s.add(cur.parent_id);
      cur = index.byId.get(cur.parent_id);
    }
    return s;
  });
  const [filter, setFilter] = useState('');
  const toggle = (id: string) => setOpen((o) => (o.has(id) ? (o.delete(id), new Set(o)) : new Set(o).add(id)));
  const roots = index.children.get(null) ?? [];
  // Filtre : on garde les nœuds dont le libellé (ou le code TCI) contient le texte, avec leurs ancêtres
  const match = useMemo(() => {
    const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const f = norm(filter.trim());
    if (!f) return null;
    const s = new Set<string>();
    for (const n of index.nodes)
      if (norm(n.label).includes(f) || (n.code_tci ?? '').includes(f)) {
        let cur: ClassNode | undefined = n;
        while (cur && !s.has(cur.id)) {
          s.add(cur.id);
          cur = cur.parent_id ? index.byId.get(cur.parent_id) : undefined;
        }
      }
    return s;
  }, [filter, index]);
  const allTotal = roots.reduce((s, r) => s + (index.total.get(r.id) ?? 0), 0);
  return (
    <div className="tree col" style={{ gap: 2 }}>
      <input className="input" placeholder="Filtrer l’arborescence…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtrer l’arborescence" style={{ marginBottom: 6 }} />
      <div className={`tree-node ${!selected && !unclassified ? 'on' : ''}`} role="button" tabIndex={0} onClick={onAll} onKeyDown={(e) => e.key === 'Enter' && onAll()}>
        <span className="caret">
          <Boxes size={14} />
        </span>
        Tous les articles
        <span className="cnt" title="Articles rangés dans l’arborescence">{allTotal}</span>
      </div>
      <div className={`tree-node ${unclassified ? 'on' : ''}`} role="button" tabIndex={0} onClick={onUnclassified} onKeyDown={(e) => e.key === 'Enter' && onUnclassified()}>
        <span className="caret">
          <FolderTree size={14} />
        </span>
        À classer (hors arborescence)
      </div>
      <div style={{ borderTop: '1px solid var(--border)', margin: '6px 0' }} />
      {roots.map((r) => (
        <TreeNode key={r.id} node={r} index={index} selected={selected} onSelect={onSelect} open={open} toggle={toggle} match={match} />
      ))}
      {match && !match.size && <span className="small muted">Aucun nœud ne correspond.</span>}
    </div>
  );
}

// ---------- Catalogue ----------
interface Row {
  id: string;
  ref: string | null;
  ean: string | null;
  name: string;
  status: string;
  kind: string;
  parent_id: string | null;
  updated_at: string;
  classification_id: string | null;
  brand_id: string | null;
  brand_name: string | null;
  brand_color: string | null;
  class_labels: string[] | null;
  supplier_name: string | null;
  supplier_count: number;
  variant_count: number;
  buyer_name: string | null;
  designer_name: string | null;
  is_demo: boolean;
  pa?: string | null;
  pa_currency?: string | null;
  photo: { file_id: string; is_example: boolean; credit: string | null } | null;
  completeness: number;
}
interface ListResp {
  total: number;
  page: number;
  size: number;
  rows: Row[];
  facets: { status: { status: string; n: number }[]; brands: { id: string; name: string; n: number }[] };
  pricesVisible: boolean;
}
interface Refs {
  brands: { id: string; code: string; name: string; kind: string; color: string | null }[];
  users: { id: string; display_name: string; title: string | null; roles: string[] }[];
}

const SORTS: [string, string][] = [
  ['updated', 'Dernières modifications'],
  ['ref', 'Référence'],
  ['name', 'Désignation'],
  ['status', 'Statut'],
  ['brand', 'Marque'],
];

export function CataloguePage() {
  const { can, me } = useAuth();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const get = (k: string) => sp.get(k) ?? '';
  const set = (patch: Record<string, string | null>, resetPage = true) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) v ? n.set(k, v) : n.delete(k);
    if (resetPage && !('page' in patch)) n.delete('page');
    setSp(n, { replace: true });
  };
  const view = get('vue') === 'grille' ? 'grille' : 'tableau';
  const page = Math.max(1, Number(get('page')) || 1);
  const size = 50;

  const [qInput, setQInput] = useState(get('q'));
  useEffect(() => {
    const id = setTimeout(() => qInput !== get('q') && set({ q: qInput.trim() || null }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    for (const k of ['q', 'classification', 'brand', 'status', 'supplier', 'sort']) if (get(k)) p.set(k, get(k));
    if (get('unclassified') === '1') p.set('unclassified', '1');
    if (get('designer') === 'me') p.set('designer', 'me');
    p.set('page', String(page));
    p.set('size', String(size));
    return p.toString();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]);
  const list = useApi<ListResp>(`/products?${query}`);
  const cls = useClassification();
  const refs = useApi<Refs>(me?.external ? null : '/refs');
  const suppliers = useApi<{ suppliers: { id: string; name: string; code: string }[] }>(can('fournisseurs.read') ? '/suppliers' : null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  useEffect(() => setSelected(new Set()), [query]);

  const rows = list.data?.rows ?? [];
  const pricesVisible = !!list.data?.pricesVisible;
  const canEdit = can('pim.write');
  const isDesigner = !!me?.roles.includes('designer');
  const classId = get('classification') || null;
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.size)) : 1;
  const toggleSel = (id: string) => setSelected((s) => (s.has(id) ? (s.delete(id), new Set(s)) : new Set(s).add(id)));
  const allSel = rows.length > 0 && rows.every((r) => selected.has(r.id));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Catalogue articles</h1>
          <div className="sub">
            {list.data ? `${list.data.total} article${list.data.total > 1 ? 's' : ''}` : 'Chargement…'}
            {classId && cls.index ? ` · ${cls.index.path(classId)}` : get('unclassified') === '1' ? ' · à classer' : ''}
          </div>
        </div>
        <div className="actions">
          <div className="seg" role="group" aria-label="Affichage">
            <button className={view === 'tableau' ? 'on' : ''} onClick={() => set({ vue: null }, false)} aria-label="Vue tableau" title="Vue tableau">
              <List size={16} />
            </button>
            <button className={view === 'grille' ? 'on' : ''} onClick={() => set({ vue: 'grille' }, false)} aria-label="Vue grille" title="Vue grille">
              <Grid3x3 size={16} />
            </button>
          </div>
          {canEdit && cls.index && (
            <button className="btn primary" onClick={() => setCreating(true)}>
              <Plus size={16} /> Nouvel article
            </button>
          )}
        </div>
      </div>

      <div className="split">
        <Card title="Classification V1" icon={<FolderTree size={16} />}>
          {cls.error ? (
            <ErrorBox error={cls.error} retry={cls.reload} />
          ) : !cls.index ? (
            <Loading rows={8} />
          ) : (
            <ClassTree
              index={cls.index}
              selected={classId}
              unclassified={get('unclassified') === '1'}
              onSelect={(id) => set({ classification: id, unclassified: null })}
              onUnclassified={() => set({ classification: null, unclassified: '1' })}
              onAll={() => set({ classification: null, unclassified: null })}
            />
          )}
        </Card>

        <div className="col" style={{ gap: 12, minWidth: 0 }}>
          <div className="toolbar">
            <div className="row" style={{ position: 'relative', flex: '1 1 240px' }}>
              <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} aria-hidden />
              <input className="input" style={{ paddingLeft: 32, width: '100%' }} placeholder="Référence, EAN, désignation, code TCI…" value={qInput} onChange={(e) => setQInput(e.target.value)} aria-label="Rechercher dans le catalogue" />
            </div>
            <select className="select" value={get('status')} onChange={(e) => set({ status: e.target.value || null })} aria-label="Statut">
              <option value="">Tous les statuts</option>
              {Object.entries(PRODUCT_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            {refs.data && (
              <select className="select" value={get('brand')} onChange={(e) => set({ brand: e.target.value || null })} aria-label="Marque">
                <option value="">Toutes les marques</option>
                {refs.data.brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
            {suppliers.data && (
              <select className="select" value={get('supplier')} onChange={(e) => set({ supplier: e.target.value || null })} aria-label="Fournisseur">
                <option value="">Tous les fournisseurs</option>
                {suppliers.data.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            <select className="select" value={get('sort') || 'updated'} onChange={(e) => set({ sort: e.target.value === 'updated' ? null : e.target.value }, false)} aria-label="Trier par">
              {SORTS.map(([k, l]) => (
                <option key={k} value={k}>
                  Tri : {l}
                </option>
              ))}
            </select>
            {isDesigner && (
              <label className="row small" style={{ gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={get('designer') === 'me'} onChange={(e) => set({ designer: e.target.checked ? 'me' : null })} />
                Mes articles (designer)
              </label>
            )}
          </div>

          {list.data && (
            <div className="row wrap">
              {list.data.facets.status
                .sort((a, b) => b.n - a.n)
                .map((f) => (
                  <button key={f.status} className="btn sm" style={get('status') === f.status ? { borderColor: 'var(--primary)', color: 'var(--primary)' } : undefined} onClick={() => set({ status: get('status') === f.status ? null : f.status })}>
                    {PRODUCT_STATUS[f.status]?.label ?? f.status} <span className="muted">{f.n}</span>
                  </button>
                ))}
              {list.data.facets.brands.length > 1 &&
                list.data.facets.brands.slice(0, 6).map((b) => (
                  <button key={b.id} className="btn sm ghost" onClick={() => set({ brand: get('brand') === b.id ? null : b.id })} title="Filtrer sur cette marque">
                    {b.name} <span className="muted">{b.n}</span>
                  </button>
                ))}
            </div>
          )}

          {canEdit && selected.size > 0 && refs.data && cls.index && <BulkBar ids={[...selected]} refs={refs.data} index={cls.index} onDone={() => (setSelected(new Set()), list.reload())} onClear={() => setSelected(new Set())} />}

          <ErrorBox error={list.error} retry={list.reload} />
          {list.loading && !list.data ? (
            <Card>
              <Loading rows={8} />
            </Card>
          ) : !rows.length ? (
            <Card>
              <Empty icon={<Boxes size={26} />}>Aucun article ne correspond à ces critères (ou ils ne sont pas accessibles avec vos droits).</Empty>
            </Card>
          ) : view === 'tableau' ? (
            <Card flush>
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      {canEdit && (
                        <th style={{ width: 36 }}>
                          <input type="checkbox" checked={allSel} onChange={() => setSelected(allSel ? new Set() : new Set(rows.map((r) => r.id)))} aria-label="Tout sélectionner sur cette page" />
                        </th>
                      )}
                      <th />
                      <th>Référence</th>
                      <th>Désignation</th>
                      <th>Marque</th>
                      <th>Fournisseur</th>
                      <th>Statut</th>
                      <th>Complétude</th>
                      <th className="num">Prix d’achat</th>
                      <th>Modifié</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="clickable" onClick={() => nav(`/catalogue/${r.id}`)}>
                        {canEdit && (
                          <td onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggleSel(r.id)} aria-label={`Sélectionner ${r.ref ?? r.name}`} />
                          </td>
                        )}
                        <td>
                          <ApiImage fileId={r.photo?.file_id} alt={r.name} example={r.photo?.is_example} />
                        </td>
                        <td className="mono">{r.ref ?? <Missing />}</td>
                        <td style={{ minWidth: 220 }}>
                          <Link to={`/catalogue/${r.id}`} onClick={(e) => e.stopPropagation()} className="strong" style={{ color: 'var(--text)' }}>
                            {r.name}
                          </Link>
                          <div className="muted small ellipsis" style={{ maxWidth: 360 }}>
                            {r.class_labels?.length ? r.class_labels.join(SEP) : <span className="missing">À classer</span>}
                            {r.variant_count > 0 && ` · ${r.variant_count} variante${r.variant_count > 1 ? 's' : ''}`}
                            {r.parent_id && ' · variante'}
                          </div>
                        </td>
                        <td>{r.brand_name ? <Pill>{r.brand_name}</Pill> : <Missing />}</td>
                        <td className="small">{r.supplier_name ?? <Missing />}</td>
                        <td>
                          <StatusPill map={PRODUCT_STATUS} value={r.status} />
                        </td>
                        <td style={{ minWidth: 110 }}>
                          <div className="row small" title={`Complétude ${r.completeness} %`}>
                            <div style={{ flex: 1 }}>
                              <Bar value={r.completeness} tone={r.completeness >= 80 ? 'green' : r.completeness >= 50 ? 'amber' : 'red'} />
                            </div>
                            {r.completeness}%
                          </div>
                        </td>
                        <td className="num">{!pricesVisible ? <Reserved /> : r.pa == null ? <Missing /> : fmtMoney(r.pa, r.pa_currency ?? 'USD', 2)}</td>
                        <td className="muted small">{fmtDate(r.updated_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : (
            <div className="media-grid">
              {rows.map((r) => (
                <div key={r.id} className="media-card" style={selected.has(r.id) ? { borderColor: 'var(--primary)' } : undefined}>
                  <Link to={`/catalogue/${r.id}`} style={{ color: 'inherit' }} aria-label={`Ouvrir ${r.name}`}>
                    <ApiImage className="img" fileId={r.photo?.file_id} alt={r.name} example={r.photo?.is_example} />
                  </Link>
                  {canEdit && (
                    <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggleSel(r.id)} aria-label={`Sélectionner ${r.ref ?? r.name}`} style={{ position: 'absolute', top: 8, left: 8, width: 18, height: 18 }} />
                  )}
                  <div className="info col" style={{ gap: 4 }}>
                    <span className="mono muted">{r.ref ?? '—'}</span>
                    <Link to={`/catalogue/${r.id}`} className="strong" style={{ color: 'var(--text)' }}>
                      {r.name}
                    </Link>
                    <div className="row wrap" style={{ gap: 4 }}>
                      <StatusPill map={PRODUCT_STATUS} value={r.status} />
                      {r.brand_name && <Pill>{r.brand_name}</Pill>}
                    </div>
                    <div className="row small">
                      <div style={{ flex: 1 }}>
                        <Bar value={r.completeness} tone={r.completeness >= 80 ? 'green' : r.completeness >= 50 ? 'amber' : 'red'} />
                      </div>
                      {r.completeness}%
                    </div>
                    <div className="small">{!pricesVisible ? <Reserved /> : r.pa == null ? <Missing what="prix d’achat" /> : `PA ${fmtMoney(r.pa, r.pa_currency ?? 'USD', 2)}`}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {list.data && pages > 1 && (
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn sm" disabled={page <= 1} onClick={() => set({ page: String(page - 1) }, false)}>
                Précédent
              </button>
              <span className="small muted">
                Page {page} / {pages}
              </span>
              <button className="btn sm" disabled={page >= pages} onClick={() => set({ page: String(page + 1) }, false)}>
                Suivant
              </button>
            </div>
          )}
        </div>
      </div>

      {creating && cls.index && <CreateProduct index={cls.index} refs={refs.data} suppliers={suppliers.data?.suppliers ?? null} defaultClass={classId} onClose={() => setCreating(false)} onCreated={(id) => nav(`/catalogue/${id}`)} />}
    </div>
  );
}

// ---------- Modification groupée ----------
function BulkBar({ ids, refs, index, onDone, onClear }: { ids: string[]; refs: Refs; index: ClassIndex; onDone: () => void; onClear: () => void }) {
  const [field, setField] = useState<'status' | 'brand_id' | 'buyer_id' | 'designer_id' | 'classification_id'>('status');
  const [value, setValue] = useState<string>('');
  const [picking, setPicking] = useState(false);
  const { run, busy } = useAction();
  const buyers = refs.users.filter((u) => u.roles.some((r) => ['acheteur', 'direction_achats'].includes(r)));
  const designers = refs.users.filter((u) => u.roles.includes('designer'));
  const apply = async () => {
    if (!value && field === 'status') return;
    const patch = { [field]: value || null };
    const r = await run(() => api.patch<{ updated: number }>('/products-bulk', { ids, patch }), `Modification appliquée à ${ids.length} article${ids.length > 1 ? 's' : ''}.`);
    if (r) {
      onDone();
    }
  };
  return (
    <div className="alert blue row wrap" role="region" aria-label="Modification groupée">
      <strong>
        {ids.length} article{ids.length > 1 ? 's' : ''} sélectionné{ids.length > 1 ? 's' : ''}
      </strong>
      <select className="select" style={{ width: 'auto' }} value={field} onChange={(e) => (setField(e.target.value as typeof field), setValue(''))} aria-label="Champ à modifier">
        <option value="status">Statut</option>
        <option value="brand_id">Marque</option>
        <option value="buyer_id">Acheteur</option>
        <option value="designer_id">Designer</option>
        <option value="classification_id">Classification</option>
      </select>
      {field === 'status' && (
        <select className="select" style={{ width: 'auto' }} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Nouveau statut">
          <option value="">Choisir…</option>
          {Object.entries(PRODUCT_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
      )}
      {field === 'brand_id' && (
        <select className="select" style={{ width: 'auto' }} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Nouvelle marque">
          <option value="">Aucune marque</option>
          {refs.brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      )}
      {(field === 'buyer_id' || field === 'designer_id') && (
        <select className="select" style={{ width: 'auto' }} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Personne">
          <option value="">Personne (retirer)</option>
          {(field === 'buyer_id' ? buyers : designers).map((u) => (
            <option key={u.id} value={u.id}>
              {u.display_name}
            </option>
          ))}
        </select>
      )}
      {field === 'classification_id' && (
        <button className="btn sm" onClick={() => setPicking(true)}>
          {value ? index.path(value) : 'Choisir un nœud…'}
        </button>
      )}
      <button className="btn primary sm" disabled={busy || (field === 'status' && !value) || (field === 'classification_id' && !value)} onClick={apply}>
        Appliquer à la sélection
      </button>
      <button className="btn ghost sm" onClick={onClear}>
        Annuler
      </button>
      <span className="muted small">Tout ou rien : si un article n’est pas accessible, rien n’est modifié. Chaque changement est tracé.</span>
      {picking && (
        <Modal
          title="Classer la sélection"
          onClose={() => setPicking(false)}
          footer={
            <button className="btn primary" onClick={() => setPicking(false)} disabled={!value}>
              Valider ce nœud
            </button>
          }
        >
          <ClassificationPicker index={index} value={value || null} onChange={(id) => setValue(id ?? '')} />
        </Modal>
      )}
    </div>
  );
}

// ---------- Création ----------
function CreateProduct({ index, refs, suppliers, defaultClass, onClose, onCreated }: { index: ClassIndex; refs: Refs | null; suppliers: { id: string; name: string }[] | null; defaultClass: string | null; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [classId, setClassId] = useState<string | null>(defaultClass && index.byId.get(defaultClass)?.active ? defaultClass : null);
  const [brand, setBrand] = useState('');
  const [ref, setRef] = useState('');
  const [ean, setEan] = useState('');
  const [kind, setKind] = useState('article');
  const [status, setStatus] = useState('developpement');
  const [supplier, setSupplier] = useState('');
  const { run, busy } = useAction();
  const submit = async () => {
    if (!classId) return;
    const r = await run(
      () => api.post<{ id: string }>('/products', { name: name.trim(), classification_id: classId, brand_id: brand || null, ref: ref.trim() || null, ean: ean.trim() || null, kind, status, supplier_id: supplier || null }),
      'Article créé.',
    );
    if (r) onCreated(r.id);
  };
  return (
    <Modal
      title="Nouvel article"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn primary" disabled={busy || name.trim().length < 2 || !classId} onClick={submit}>
            Créer l’article
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Désignation *">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Référence interne">
          <input className="input" value={ref} onChange={(e) => setRef(e.target.value)} />
        </Field>
        <Field label="EAN" hint="13 chiffres, clé de contrôle vérifiée par le serveur">
          <input className="input mono" value={ean} onChange={(e) => setEan(e.target.value.replace(/\s/g, ''))} inputMode="numeric" />
        </Field>
        <Field label="Type">
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
            {['article', 'display', 'assortiment', 'multipack', 'coffret', 'lot'].map((k) => (
              <option key={k} value={k}>
                {k[0].toUpperCase() + k.slice(1)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Statut">
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            {Object.entries(PRODUCT_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        {refs && (
          <Field label="Marque">
            <select className="select" value={brand} onChange={(e) => setBrand(e.target.value)}>
              <option value="">Aucune</option>
              {refs.brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {suppliers && (
          <Field label="Fournisseur principal">
            <select className="select" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              <option value="">Plus tard</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <Field label="Classification V1 *">
        <ClassificationPicker index={index} value={classId} onChange={setClassId} />
      </Field>
    </Modal>
  );
}
