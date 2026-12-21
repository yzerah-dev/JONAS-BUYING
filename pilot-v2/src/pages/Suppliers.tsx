/**
 * Fournisseurs : liste (articles, commandes actives, litiges ouverts) et fiche fournisseur
 * (identité, contacts, usines, coordonnées bancaires masquées, commandes, documents, échanges, historique).
 * Lecture seule : aucune modification n'est proposée depuis cet écran dans la Beta.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Building2, Factory, FileText, Landmark, Lock, Mail, Phone, Search, ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '../auth';
import { DOC_STATUS, ORDER_STATUS, daysFromToday, fmtDate, fmtDateTime, fmtMoney, fmtNum, relDays } from '../format';
import { Card, Empty, ErrorBox, Loading, Missing, Pill, Reserved, StatusPill, Tabs, V, useApi } from '../ui';
import { CommentsThread, HistoryList } from './Orders';

interface SupplierRow {
  id: string;
  code: string;
  name: string;
  country: string | null;
  city: string | null;
  currency: string;
  incoterm: string | null;
  status: string;
  families: string[];
  certifications: string[];
  products: number;
  active_orders: number;
  open_disputes: number;
}
interface SupplierDetail {
  supplier: SupplierRow & { address: string | null; website: string | null; payment_terms: string | null; credit_limit: string | null; notes: string | null; v1_id: string | null; updated_at: string };
  contacts: { id: string; name: string; role: string | null; email: string | null; phone: string | null; wechat: string | null; is_main: boolean }[];
  factories: { id: string; name: string; country: string | null; address: string | null; audit_status: string | null }[];
  bank: { id: string; iban_or_account: string; swift: string | null; bank_name: string | null; beneficiary: string | null; status: string; verified_at: string | null }[] | null;
  orders: { id: string; code: string; status: string; etd: string | null; eta: string | null }[];
  documents: { id: string; title: string; type_code: string; status: string; expires_on: string | null }[];
}

const SUPPLIER_STATUS = {
  prospect: { label: 'Prospect', tone: 'violet' },
  actif: { label: 'Actif', tone: 'green' },
  suspendu: { label: 'Suspendu', tone: 'red' },
  archive: { label: 'Archivé', tone: '' },
} as const;
const BANK_STATUS = {
  a_verifier: { label: 'À vérifier', tone: 'amber' },
  verifie: { label: 'Vérifié', tone: 'green' },
  refuse: { label: 'Refusé', tone: 'red' },
  remplace: { label: 'Remplacé', tone: '' },
} as const;
const isDemoCode = (code: string) => code.startsWith('DEMO-');
const ACTIVE_ORDER = ['valide', 'envoye', 'confirme', 'en_production', 'pret', 'charge', 'en_transit', 'arrive', 'a_valider'];

// ====================================================================================================
// Liste
// ====================================================================================================
export function SuppliersPage() {
  const nav = useNavigate();
  const { data, error, loading, reload } = useApi<{ suppliers: SupplierRow[] }>('/suppliers');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [country, setCountry] = useState('');
  const all = data?.suppliers ?? [];
  const countries = useMemo(() => [...new Set(all.map((s) => s.country).filter((c): c is string => !!c))].sort(), [all]);
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return all.filter(
      (s) =>
        (!status || s.status === status) &&
        (!country || s.country === country) &&
        (!n || [s.code, s.name, s.city, ...(s.families ?? []), ...(s.certifications ?? [])].some((v) => v && v.toLowerCase().includes(n))),
    );
  }, [all, q, status, country]);
  const totals = useMemo(
    () => ({
      active: all.filter((s) => s.status === 'actif').length,
      orders: all.reduce((a, s) => a + s.active_orders, 0),
      disputes: all.reduce((a, s) => a + s.open_disputes, 0),
    }),
    [all],
  );

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Fournisseurs</h1>
          <div className="sub">
            {data ? `${fmtNum(totals.active)} fournisseurs actifs · ${fmtNum(totals.orders)} commandes en cours · ${fmtNum(totals.disputes)} litiges ouverts` : 'Référentiel fournisseurs et usines.'}
          </div>
        </div>
      </div>

      <div className="toolbar">
        <div className="row" style={{ position: 'relative', flex: '1 1 260px', maxWidth: 380 }}>
          <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} aria-hidden />
          <input className="input" style={{ paddingLeft: 32 }} placeholder="Nom, code, ville, famille, certification…" aria-label="Rechercher un fournisseur" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="select" aria-label="Filtrer par statut" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les statuts</option>
          {(['prospect', 'actif', 'suspendu'] as const).map((s) => (
            <option key={s} value={s}>
              {SUPPLIER_STATUS[s].label}
            </option>
          ))}
        </select>
        {countries.length > 1 && (
          <select className="select" aria-label="Filtrer par pays" value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value="">Tous les pays</option>
            {countries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
      </div>

      <section className="card">
        {error ? (
          <div className="card-body">
            <ErrorBox error={error} retry={reload} />
          </div>
        ) : loading && !data ? (
          <Loading rows={6} />
        ) : !rows.length ? (
          <Empty icon={<Building2 size={22} />}>Aucun fournisseur ne correspond à ces critères.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Fournisseur</th>
                  <th>Localisation</th>
                  <th>Statut</th>
                  <th>Familles</th>
                  <th>Devise · incoterm</th>
                  <th className="num">Articles</th>
                  <th className="num">Commandes en cours</th>
                  <th className="num">Litiges ouverts</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id} className="clickable" onClick={() => nav(`/fournisseurs/${s.id}`)}>
                    <td>
                      <Link to={`/fournisseurs/${s.id}`} className="strong" onClick={(e) => e.stopPropagation()}>
                        {s.name}
                      </Link>
                      <div className="row" style={{ gap: 6 }}>
                        <span className="muted small mono">{s.code}</span>
                        {isDemoCode(s.code) && <Pill tone="amber">Démo</Pill>}
                      </div>
                    </td>
                    <td className="small">{[s.city, s.country].filter(Boolean).join(', ') || <Missing />}</td>
                    <td>
                      <StatusPill map={SUPPLIER_STATUS} value={s.status} />
                    </td>
                    <td className="small" style={{ maxWidth: 220 }}>
                      {s.families?.length ? s.families.join(', ') : <span className="muted">—</span>}
                    </td>
                    <td className="small">
                      {s.currency} · {s.incoterm ?? <Missing />}
                    </td>
                    <td className="num">{fmtNum(s.products)}</td>
                    <td className="num">{fmtNum(s.active_orders)}</td>
                    <td className="num">{s.open_disputes ? <Pill tone="red">{s.open_disputes}</Pill> : <span className="muted">0</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {data && (
        <p className="muted small" style={{ margin: 0 }}>
          {rows.length} fournisseur{rows.length > 1 ? 's' : ''} affiché{rows.length > 1 ? 's' : ''} (les fournisseurs archivés ne sont pas listés).
        </p>
      )}
    </div>
  );
}

// ====================================================================================================
// Fiche fournisseur
// ====================================================================================================
type TabKey = 'apercu' | 'commandes' | 'documents' | 'echanges' | 'historique';

export function SupplierPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<SupplierDetail>(id ? `/suppliers/${id}` : null);
  // Litiges ouverts : compteur de la liste (pas de route de détail dédiée dans la Beta)
  const list = useApi<{ suppliers: SupplierRow[] }>(id ? '/suppliers' : null);
  const { data: docTypes } = useApi<{ code: string; label: string }[]>(can('ged.read') ? '/document-types' : null);
  const [tab, setTab] = useState<TabKey>('apercu');

  if (error)
    return (
      <div className="page">
        <Crumb name={null} />
        <ErrorBox error={error} retry={reload} />
      </div>
    );
  if (loading && !data)
    return (
      <div className="page">
        <Loading rows={8} />
      </div>
    );
  if (!data) return null;
  const s = data.supplier;
  const summary = list.data?.suppliers.find((x) => x.id === s.id);
  const typeLabel = (code: string) => docTypes?.find((d) => d.code === code)?.label ?? code;
  const activeOrders = data.orders.filter((o) => ACTIVE_ORDER.includes(o.status));
  const expiring = data.documents.filter((d) => {
    const n = daysFromToday(d.expires_on);
    return n != null && n <= 30;
  });
  const main = data.contacts.find((c) => c.is_main) ?? data.contacts[0];

  return (
    <div className="page">
      <div>
        <Crumb name={s.name} />
        <div className="page-head">
          <div>
            <div className="row wrap" style={{ gap: 10 }}>
              <h1>{s.name}</h1>
              <StatusPill map={SUPPLIER_STATUS} value={s.status} />
              {isDemoCode(s.code) && <Pill tone="amber">Donnée de démonstration</Pill>}
            </div>
            <div className="sub">
              <span className="mono">{s.code}</span>
              {[s.city, s.country].some(Boolean) ? ` · ${[s.city, s.country].filter(Boolean).join(', ')}` : ''}
              {s.families?.length ? ` · ${s.families.join(', ')}` : ''}
            </div>
          </div>
        </div>
      </div>

      {expiring.length > 0 && (
        <div className="alert amber" role="note">
          <AlertTriangle size={18} />
          <span>
            {expiring.length} document{expiring.length > 1 ? 's' : ''} expiré{expiring.length > 1 ? 's' : ''} ou expirant sous 30 jours :{' '}
            {expiring.map((d, i) => (
              <span key={d.id}>
                {i > 0 && ', '}
                <Link to={`/documents?d=${d.id}`}>{d.title}</Link> ({fmtDate(d.expires_on)})
              </span>
            ))}
            .
          </span>
        </div>
      )}

      <div className="grid g4">
        <Stat label="Commandes en cours" value={summary ? summary.active_orders : activeOrders.length} />
        <Stat label="Articles référencés" value={summary?.products ?? null} />
        <Stat label="Litiges ouverts" value={summary?.open_disputes ?? null} tone={summary?.open_disputes ? 'var(--red)' : undefined} />
        <Stat label="Documents" value={data.documents.length} note={data.documents.length >= 50 ? '50 plus récents' : undefined} />
      </div>

      <Tabs<TabKey>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'apercu', label: 'Aperçu' },
          { key: 'commandes', label: 'Commandes', count: data.orders.length },
          { key: 'documents', label: 'Documents', count: data.documents.length },
          { key: 'echanges', label: 'Échanges' },
          { key: 'historique', label: 'Historique' },
        ]}
      />

      {tab === 'apercu' && (
        <div className="grid g2">
          <Card title="Identité et conditions" icon={<Building2 size={16} />}>
            <dl className="kv">
              <dt>Raison sociale</dt>
              <dd>{s.name}</dd>
              <dt>Adresse</dt>
              <dd>
                <V v={s.address} />
              </dd>
              <dt>Site web</dt>
              <dd>
                {s.website ? (
                  <a href={/^https?:\/\//.test(s.website) ? s.website : `https://${s.website}`} target="_blank" rel="noopener noreferrer">
                    {s.website}
                  </a>
                ) : (
                  <Missing />
                )}
              </dd>
              <dt>Devise</dt>
              <dd>{s.currency}</dd>
              <dt>Incoterm</dt>
              <dd>
                <V v={s.incoterm} />
              </dd>
              <dt>Conditions de paiement</dt>
              <dd>
                <V v={s.payment_terms} />
              </dd>
              <dt>Encours autorisé</dt>
              <dd>{can('finance.read') ? s.credit_limit == null ? <Missing /> : fmtMoney(s.credit_limit, s.currency) : <Reserved />}</dd>
              <dt>Certifications</dt>
              <dd>{s.certifications?.length ? <span className="row wrap" style={{ gap: 4 }}>{s.certifications.map((c) => <Pill key={c}>{c}</Pill>)}</span> : <span className="muted">Aucune déclarée</span>}</dd>
              {s.v1_id && (
                <>
                  <dt>Identifiant V1</dt>
                  <dd className="muted mono">{s.v1_id}</dd>
                </>
              )}
              <dt>Mis à jour</dt>
              <dd className="muted">{fmtDateTime(s.updated_at)}</dd>
            </dl>
            {s.notes && <p className="small" style={{ margin: '12px 0 0', whiteSpace: 'pre-wrap' }}>{s.notes}</p>}
          </Card>

          <div className="col" style={{ gap: 16 }}>
            <Card title="Contacts" icon={<Users size={16} />} flush>
              {!data.contacts.length ? (
                <Empty icon={<Users size={22} />}>Aucun contact enregistré.</Empty>
              ) : (
                <div className="list">
                  {data.contacts.map((c) => (
                    <div key={c.id} className="list-item">
                      <div className="col" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                        <div className="row wrap" style={{ gap: 6 }}>
                          <span className="title">{c.name}</span>
                          {c === main && c.is_main && <Pill tone="blue">Principal</Pill>}
                        </div>
                        {c.role && <span className="meta">{c.role}</span>}
                        <div className="row wrap small" style={{ gap: 12 }}>
                          {c.email && (
                            <a href={`mailto:${c.email}`} className="row" style={{ gap: 4 }}>
                              <Mail size={13} /> {c.email}
                            </a>
                          )}
                          {c.phone && (
                            <a href={`tel:${c.phone.replace(/\s/g, '')}`} className="row" style={{ gap: 4 }}>
                              <Phone size={13} /> {c.phone}
                            </a>
                          )}
                          {c.wechat && <span className="muted">WeChat : {c.wechat}</span>}
                          {!c.email && !c.phone && !c.wechat && <Missing what="coordonnées" />}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Usines" icon={<Factory size={16} />} flush>
              {!data.factories.length ? (
                <Empty icon={<Factory size={22} />}>Aucune usine enregistrée.</Empty>
              ) : (
                <div className="list">
                  {data.factories.map((f) => (
                    <div key={f.id} className="list-item">
                      <div className="col" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                        <span className="title">{f.name}</span>
                        <span className="meta">{[f.address, f.country].filter(Boolean).join(' · ') || 'Adresse non renseignée'}</span>
                      </div>
                      {f.audit_status ? <Pill tone={/ok|valid|conforme/i.test(f.audit_status) ? 'green' : 'amber'}>Audit : {f.audit_status}</Pill> : <span className="muted small">Pas d'audit</span>}
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Coordonnées bancaires" icon={<Landmark size={16} />} flush={!!data.bank?.length}>
              {data.bank === null ? (
                <div className="row muted small" style={{ gap: 8 }}>
                  <Lock size={14} /> Réservé à la Finance.
                </div>
              ) : !data.bank.length ? (
                <Empty icon={<Landmark size={22} />}>Aucun compte enregistré.</Empty>
              ) : (
                <div className="list">
                  {data.bank.map((b) => (
                    <div key={b.id} className="list-item">
                      <div className="col" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                        <span className="title mono">{b.iban_or_account}</span>
                        <span className="meta">{[b.bank_name, b.swift && `SWIFT ${b.swift}`, b.beneficiary].filter(Boolean).join(' · ') || 'Banque non renseignée'}</span>
                        {b.verified_at && <span className="meta">Vérifié le {fmtDate(b.verified_at)}</span>}
                      </div>
                      <StatusPill map={BANK_STATUS} value={b.status} />
                    </div>
                  ))}
                  <div className="list-item small muted">
                    <ShieldCheck size={14} style={{ flex: 'none', marginTop: 2 }} /> Numéro masqué (4 derniers caractères). Toute nouvelle coordonnée est vérifiée par rappel du fournisseur, par une autre personne que celle qui l'a saisie.
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {tab === 'commandes' && (
        <section className="card">
          {!data.orders.length ? (
            <Empty icon={<FileText size={22} />}>Aucune commande visible pour ce fournisseur.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Commande</th>
                    <th>Statut</th>
                    <th>ETD</th>
                    <th>ETA</th>
                  </tr>
                </thead>
                <tbody>
                  {data.orders.map((o) => (
                    <tr key={o.id}>
                      <td>
                        {can('commandes.read') ? (
                          <Link to={`/commandes/${o.id}`} className="strong">
                            {o.code}
                          </Link>
                        ) : (
                          <span className="strong">{o.code}</span>
                        )}
                      </td>
                      <td>
                        <StatusPill map={ORDER_STATUS} value={o.status} />
                      </td>
                      <td className="small">{fmtDate(o.etd)}</td>
                      <td className="small">
                        {fmtDate(o.eta)}
                        {o.eta && ACTIVE_ORDER.includes(o.status) && <div className="muted">{relDays(o.eta)}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.orders.length >= 30 && <p className="muted small" style={{ margin: 12 }}>Les 30 commandes les plus récentes sont affichées.</p>}
        </section>
      )}

      {tab === 'documents' && (
        <section className="card">
          {!data.documents.length ? (
            <Empty icon={<FileText size={22} />}>Aucun document visible pour ce fournisseur.</Empty>
          ) : (
            <div className="list">
              {data.documents.map((d) => {
                const n = daysFromToday(d.expires_on);
                return (
                  <Link key={d.id} to={`/documents?d=${d.id}`} className="list-item">
                    <FileText size={18} style={{ marginTop: 2, color: 'var(--muted)', flex: 'none' }} aria-hidden />
                    <div className="col" style={{ gap: 2, flex: 1, minWidth: 0 }}>
                      <span className="title">{d.title}</span>
                      <span className="meta">
                        {typeLabel(d.type_code)}
                        {d.expires_on ? ` · expire le ${fmtDate(d.expires_on)}` : ''}
                      </span>
                    </div>
                    <div className="row" style={{ gap: 6, flex: 'none' }}>
                      {n != null && n < 0 && <Pill tone="red">Expiré</Pill>}
                      {n != null && n >= 0 && n <= 30 && <Pill tone="amber">Expire {relDays(d.expires_on)}</Pill>}
                      <StatusPill map={DOC_STATUS} value={d.status} />
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === 'echanges' && <CommentsThread entityType="supplier" entityId={s.id} allowPartner />}
      {tab === 'historique' && <HistoryList entityType="supplier" entityId={s.id} />}
    </div>
  );
}

function Crumb({ name }: { name: string | null }) {
  return (
    <nav className="breadcrumb" aria-label="Fil d'Ariane">
      <Link to="/fournisseurs">Fournisseurs</Link>
      {name && (
        <>
          <span aria-hidden>›</span>
          <span>{name}</span>
        </>
      )}
    </nav>
  );
}

function Stat({ label, value, tone, note }: { label: string; value: number | null; tone?: string; note?: string }) {
  return (
    <div className="card kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value" style={tone ? { color: tone } : undefined}>
        {value == null ? <span className="muted" style={{ fontSize: 16 }}>—</span> : fmtNum(value)}
      </div>
      {note && <div className="kpi-note">{note}</div>}
    </div>
  );
}
