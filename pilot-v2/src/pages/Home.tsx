/**
 * Accueil : cockpit direction (si droit dashboard.direction) ou espace personnel.
 * Tous les chiffres viennent de l'API (base de données) ; chaque indicateur mène à la liste qui le justifie.
 */
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Banknote, CalendarClock, CheckSquare, Factory, Package, Ship, Star, TrendingUp } from 'lucide-react';
import { useAuth } from '../auth';
import { CONTAINER_STATUS, DESIGN_STATUS, ENTITY_LINK, fmtDate, fmtMoney, fmtNum, fmtPct, ORDER_STATUS, PRIORITY, relDays, timeAgo } from '../format';
import { Bar, Card, Empty, ErrorBox, Loading, Pill, Reserved, StatusPill, useApi } from '../ui';

type Direction = {
  kpis: {
    engaged: { eur: number; unconverted: number; link: string } | null;
    activeOrders: { n: number; link: string };
    margin: { amount: number; rate: number; coverage: number; lines: number } | null;
    payments: { eur: number; n: number; unconverted: number; link: string } | null;
  };
  priorities: { level: 'critique' | 'urgent'; text: string; link: string; date?: string | null }[];
  activity: { at: string; user_label: string; action: string; entity_type: string | null; entity_id: string | null; entity_label: string | null }[];
  team: { user_label: string; actions: number }[];
  production: { id: string; code: string; status: string; etd: string | null; supplier_name: string; steps: { label: string; status: string; actual_on: string | null; planned_on: string | null }[] }[];
  upcoming: { id: string; code: string; number: string | null; status: string; size: string | null; loading_on: string | null; eta: string | null; pod: string | null; warehouse: string | null; orders: string | null }[];
  supplierPerf: { id: string; name: string; country: string | null; orders: number; disputes: number; onTime: number | null }[];
  months: { month: string; orders: number; amount: number | null }[];
  blocked: { packaging: number; validations: number; inspections: number; disputes: number; documentsExpiring: number };
  today: string;
};

const ACTION_LABEL: Record<string, string> = {
  'commande.signee': 'a signé la commande',
  'commande.validation': 'a validé la commande',
  'design.bat_depose': 'a déposé un BAT',
  'design.soumis': 'a soumis un BAT',
  'validation.approuve': 'a approuvé',
  'validation.correction': 'a demandé une correction',
  'validation.refuse': 'a refusé',
  'conteneur.modifie': 'a mis à jour le conteneur',
  'article.modifie': 'a modifié l’article',
  'article.creation': 'a créé l’article',
  'document.depot': 'a déposé un document',
  'commentaire': 'a commenté',
  'tache.creee': 'a créé une tâche',
  'tache.modifiee': 'a mis à jour une tâche',
  'portail.commande_confirmee': 'a confirmé la commande',
  'portail.production': 'a déclaré l’avancement',
};

export function HomePage() {
  const { can } = useAuth();
  return can('dashboard.direction') ? <DirectionCockpit /> : <MySpacePage />;
}

function DirectionCockpit() {
  const { me } = useAuth();
  const { data: d, error, loading, reload } = useApi<Direction>('/dashboard/direction');
  const nav = useNavigate();
  if (error) return <div className="page"><ErrorBox error={error} retry={reload} /></div>;
  if (loading || !d) return <div className="page"><Loading rows={8} /></div>;
  const k = d.kpis;
  const maxMonth = Math.max(1, ...d.months.map((m) => (m.amount ?? m.orders) || 0));
  const showAmount = d.months.some((m) => m.amount != null);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Bonjour {me?.name.split(' ')[0]}</h1>
          <div className="sub">Cockpit direction · {fmtDate(d.today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
        <div className="actions">
          <Link className="btn" to="/commandes?actives=1">Commandes actives</Link>
          <Link className="btn" to="/taches">Mes tâches</Link>
        </div>
      </div>

      <div className="grid g4">
        <Kpi
          label="Achats engagés"
          icon={<Banknote size={18} />}
          tone="var(--primary)"
          to={k.engaged?.link ?? '/commandes'}
          value={k.engaged ? fmtMoney(k.engaged.eur, 'EUR', 0) : <Reserved />}
          note={k.engaged ? (k.engaged.unconverted ? `${k.engaged.unconverted} commande(s) non converties en € (taux ou prix manquant)` : 'Commandes validées à arrivées, converties en €') : 'Réservé'}
        />
        <Kpi label="Commandes actives" icon={<Package size={18} />} tone="var(--violet)" to={k.activeOrders.link} value={fmtNum(k.activeOrders.n)} note="De validée à arrivée" />
        <Kpi
          label="Marge prévisionnelle"
          icon={<TrendingUp size={18} />}
          tone="var(--green)"
          to="/commandes?actives=1"
          value={k.margin ? (k.margin.coverage ? fmtMoney(k.margin.amount, 'EUR', 0) : '—') : <Reserved />}
          note={k.margin ? (k.margin.coverage ? `Taux de marque ${fmtPct(k.margin.rate)} · calculée sur ${fmtPct(k.margin.coverage, 0)} des lignes` : 'Non calculable : prix de vente, colisage ou taux de change manquants') : 'Réservé'}
        />
        <Kpi
          label="Paiements à 30 jours"
          icon={<CalendarClock size={18} />}
          tone="var(--amber)"
          to={k.payments?.link ?? '/commandes'}
          value={k.payments ? fmtMoney(k.payments.eur, 'EUR', 0) : <Reserved />}
          note={k.payments ? `${k.payments.n} échéance(s)${k.payments.unconverted ? ` · ${k.payments.unconverted} non convertie(s) en €` : ''}` : 'Réservé'}
        />
      </div>

      <div className="grid g3">
        <Card title="Actions prioritaires et blocages" icon={<AlertTriangle size={18} color="var(--red)" />} flush className="span2">
          {!d.priorities.length ? (
            <Empty>Aucun blocage : tout est dans les temps.</Empty>
          ) : (
            <div className="list" style={{ maxHeight: 360, overflowY: 'auto' }}>
              {d.priorities.map((p, i) => (
                <Link key={i} to={p.link} className="list-item">
                  <Pill tone={p.level === 'critique' ? 'red' : 'amber'}>{p.level === 'critique' ? 'Critique' : 'Urgent'}</Pill>
                  <div className="col" style={{ gap: 2, minWidth: 0 }}>
                    <span className="title">{p.text}</span>
                    {p.date && <span className="meta">Échéance {fmtDate(p.date)} · {relDays(p.date)}</span>}
                  </div>
                  <ArrowRight size={16} className="muted" style={{ marginLeft: 'auto', flex: 'none' }} />
                </Link>
              ))}
            </div>
          )}
        </Card>
        <Card title="En attente" icon={<CheckSquare size={18} />}>
          <div className="col" style={{ gap: 12 }}>
            <Blocked label="Packagings en cours" n={d.blocked.packaging} to="/design" />
            <Blocked label="Validations ouvertes" n={d.blocked.validations} to="/documents?status=en_validation" />
            <Blocked label="Inspections sous 14 jours" n={d.blocked.inspections} to="/commandes?actives=1" />
            <Blocked label="Litiges ouverts" n={d.blocked.disputes} to="/fournisseurs" />
            <Blocked label="Documents expirés ou à renouveler" n={d.blocked.documentsExpiring} to="/documents?expiring=1" />
          </div>
        </Card>
      </div>

      <div className="grid g2">
        <Card title="Production en cours" icon={<Factory size={18} />} more={<Link to="/commandes?actives=1">Toutes les commandes</Link>} flush>
          {!d.production.length ? (
            <Empty>Aucune commande en production.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Commande</th>
                    <th>Fournisseur</th>
                    <th>Avancement</th>
                    <th>Chargement</th>
                  </tr>
                </thead>
                <tbody>
                  {d.production.map((o) => (
                    <tr key={o.id} className="clickable" onClick={() => nav(`/commandes/${o.id}`)}>
                      <td>
                        <div className="strong">{o.code}</div>
                        <StatusPill map={ORDER_STATUS} value={o.status} />
                      </td>
                      <td className="ellipsis" style={{ maxWidth: 180 }}>{o.supplier_name}</td>
                      <td>
                        <StepsMini steps={o.steps} today={d.today} />
                      </td>
                      <td className="small">
                        {fmtDate(o.etd)}
                        <div className="muted">{relDays(o.etd)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Chargements et arrivées (45 jours)" icon={<Ship size={18} />} more={<Link to="/logistique">Logistique</Link>} flush>
          {!d.upcoming.length ? (
            <Empty>Aucun mouvement prévu.</Empty>
          ) : (
            <div className="list">
              {d.upcoming.map((c) => (
                <Link key={c.id} to={`/logistique?c=${c.id}`} className="list-item">
                  <div className="col" style={{ gap: 2, minWidth: 0 }}>
                    <span className="title">
                      {c.code} {c.number && <span className="mono muted">{c.number}</span>}
                    </span>
                    <span className="meta ellipsis">{[c.orders, c.size, c.pod, c.warehouse].filter(Boolean).join(' · ') || '—'}</span>
                  </div>
                  <div className="col" style={{ marginLeft: 'auto', alignItems: 'flex-end', gap: 2 }}>
                    <StatusPill map={CONTAINER_STATUS} value={c.status} />
                    <span className="meta">{c.eta ? `ETA ${fmtDate(c.eta)}` : c.loading_on ? `Chargement ${fmtDate(c.loading_on)}` : '—'}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid g3">
        <Card title={showAmount ? 'Achats par mois (€)' : 'Commandes par mois'} icon={<TrendingUp size={18} />}>
          {!d.months.length ? (
            <Empty>Pas encore d’historique.</Empty>
          ) : (
            <>
              <div className="chart-bars" role="img" aria-label="Histogramme des achats par mois">
                {d.months.map((m) => {
                  const v = showAmount ? (m.amount ?? 0) : m.orders;
                  const label = showAmount ? `${fmtMoney(m.amount, 'EUR', 0)} · ${m.orders} commande(s)` : `${m.orders} commande(s)`;
                  return (
                    <div className="b" key={m.month} title={`${fmtDate(`${m.month}-01`, { month: 'long', year: 'numeric' })} : ${label}`}>
                      <i style={{ height: `${(v / maxMonth) * 100}%`, background: 'var(--primary)', borderRadius: '4px 4px 0 0' }} />
                      <span>{fmtDate(`${m.month}-01`, { month: 'short' })}</span>
                    </div>
                  );
                })}
              </div>
              <details className="small" style={{ marginTop: 8 }}>
                <summary className="muted">Voir les valeurs</summary>
                <table className="tbl">
                  <tbody>
                    {d.months.map((m) => (
                      <tr key={m.month}>
                        <td>{fmtDate(`${m.month}-01`, { month: 'long', year: 'numeric' })}</td>
                        <td className="num">{m.orders} cde</td>
                        {showAmount && <td className="num">{fmtMoney(m.amount, 'EUR', 0)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          )}
        </Card>
        <Card title="Performance fournisseurs" icon={<Star size={18} />} more={<Link to="/fournisseurs">Fournisseurs</Link>}>
          {!d.supplierPerf.length ? (
            <Empty>Pas encore de commande.</Empty>
          ) : (
            <div className="col" style={{ gap: 12 }}>
              {d.supplierPerf.map((s) => (
                <Link key={s.id} to={`/fournisseurs/${s.id}`} className="col" style={{ gap: 4, color: 'inherit', textDecoration: 'none' }}>
                  <div className="row">
                    <span className="strong ellipsis" style={{ minWidth: 0 }}>{s.name}</span>
                    <span className="muted small" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                      {s.orders} cde{s.disputes ? ` · ${s.disputes} litige(s)` : ''}
                    </span>
                  </div>
                  {s.onTime == null ? (
                    <span className="muted small">Ponctualité : pas encore mesurable</span>
                  ) : (
                    <div className="row">
                      <div style={{ flex: 1 }}>
                        <Bar value={s.onTime} tone={s.onTime >= 90 ? 'green' : s.onTime >= 70 ? 'amber' : 'red'} />
                      </div>
                      <span className="small strong" style={{ width: 92, textAlign: 'right' }}>{s.onTime} % à l’heure</span>
                    </div>
                  )}
                </Link>
              ))}
            </div>
          )}
        </Card>
        <Card title="Activité récente" flush>
          {!d.activity.length ? (
            <Empty>Aucune activité enregistrée.</Empty>
          ) : (
            <div className="list" style={{ maxHeight: 330, overflowY: 'auto' }}>
              {d.activity.map((a, i) => {
                const link = ENTITY_LINK(a.entity_type, a.entity_id);
                const body = (
                  <div className="col" style={{ gap: 1 }}>
                    <span>
                      <strong>{a.user_label}</strong> {ACTION_LABEL[a.action] ?? a.action.replace(/[._]/g, ' ')} {a.entity_label && <span className="strong">{a.entity_label}</span>}
                    </span>
                    <span className="meta">{timeAgo(a.at)}</span>
                  </div>
                );
                return link ? (
                  <Link key={i} to={link} className="list-item">
                    {body}
                  </Link>
                ) : (
                  <div key={i} className="list-item">
                    {body}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function Kpi({ label, value, note, icon, tone, to }: { label: string; value: ReactNode; note: string; icon: ReactNode; tone: string; to: string }) {
  return (
    <Link to={to} className="card kpi">
      <div className="kpi-label">
        {label}
        <span className="kpi-icon" style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }}>
          {icon}
        </span>
      </div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-note">{note}</div>
    </Link>
  );
}
function Blocked({ label, n, to }: { label: string; n: number; to: string }) {
  return (
    <Link to={to} className="row" style={{ color: 'inherit', textDecoration: 'none' }}>
      <span>{label}</span>
      <span className={`pill ${n ? 'amber' : 'green'}`} style={{ marginLeft: 'auto' }}>{n}</span>
    </Link>
  );
}
export function StepsMini({ steps, today }: { steps: { label: string; status: string; actual_on: string | null; planned_on: string | null }[]; today: string }) {
  if (!steps.length) return <span className="muted small">Pas de planning</span>;
  const done = steps.filter((s) => s.status === 'fait' || s.actual_on).length;
  return (
    <div className="col" style={{ gap: 4 }}>
      <div className="steps-mini" aria-label={`${done} étapes faites sur ${steps.length}`}>
        {steps.map((s, i) => {
          const isDone = s.status === 'fait' || !!s.actual_on;
          const late = !isDone && (s.status === 'en_retard' || (!!s.planned_on && s.planned_on < today));
          return <i key={i} className={isDone ? 'done' : late ? 'late' : ''} title={`${s.label} · ${isDone ? 'fait' : late ? 'en retard' : `prévu ${fmtDate(s.planned_on)}`}`} />;
        })}
      </div>
      <span className="muted" style={{ fontSize: 11.5 }}>{done}/{steps.length} étapes</span>
    </div>
  );
}

// ---------- Espace personnel ----------
type MySpace = {
  tasks: { id: string; title: string; status: string; priority: string; due_on: string | null; entity_type: string | null; entity_id: string | null; role_code: string | null; pool: boolean }[];
  validations: { id: string; entity_type: string; entity_id: string; title: string | null; step: string; created_at: string }[];
  unread: number;
  design: { status: string; n: number }[];
  recent: { entity_type: string; entity_id: string; ref: string | null; name: string | null; viewed_at: string }[];
  favorites: { entity_type: string; entity_id: string; ref: string | null; name: string | null }[];
  today: string;
};

export function MySpacePage() {
  const { me } = useAuth();
  const { data: d, error, loading, reload } = useApi<MySpace>('/dashboard/me');
  if (error) return <div className="page"><ErrorBox error={error} retry={reload} /></div>;
  if (loading || !d) return <div className="page"><Loading rows={8} /></div>;
  const late = d.tasks.filter((t) => t.due_on && t.due_on < d.today).length;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Bonjour {me?.name.split(' ')[0]}</h1>
          <div className="sub">{me?.roleLabels.join(', ')} · {fmtDate(d.today, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        </div>
      </div>
      <div className="grid g4">
        <div className="card kpi">
          <div className="kpi-label">Tâches ouvertes</div>
          <div className="kpi-value">{d.tasks.length}</div>
          <div className="kpi-note">{late ? `${late} en retard` : 'Aucune en retard'}</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Validations attendues de moi</div>
          <div className="kpi-value">{d.validations.length}</div>
          <div className="kpi-note">BAT et documents</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Notifications non lues</div>
          <div className="kpi-value">{d.unread}</div>
          <div className="kpi-note">Cloche en haut à droite</div>
        </div>
        {d.design.length > 0 ? (
          <Link to="/design" className="card kpi">
            <div className="kpi-label">Mes projets design</div>
            <div className="kpi-value">{d.design.reduce((s, x) => s + x.n, 0)}</div>
            <div className="kpi-note">{d.design.map((x) => `${x.n} ${DESIGN_STATUS[x.status]?.label.toLowerCase() ?? x.status}`).join(' · ')}</div>
          </Link>
        ) : (
          <div className="card kpi">
            <div className="kpi-label">Favoris</div>
            <div className="kpi-value">{d.favorites.length}</div>
            <div className="kpi-note">Étoile sur une fiche article</div>
          </div>
        )}
      </div>
      <div className="grid g3">
        <Card title="Mes tâches" icon={<CheckSquare size={18} />} more={<Link to="/taches">Toutes</Link>} flush className="span2">
          {!d.tasks.length ? (
            <Empty>Rien à faire pour le moment.</Empty>
          ) : (
            <div className="list">
              {d.tasks.slice(0, 12).map((t) => {
                const link = ENTITY_LINK(t.entity_type, t.entity_id) ?? '/taches';
                return (
                  <Link key={t.id} to={link} className="list-item">
                    <StatusPill map={PRIORITY} value={t.priority} />
                    <div className="col" style={{ gap: 2, minWidth: 0 }}>
                      <span className="title">{t.title}</span>
                      <span className="meta">
                        {t.pool ? 'Tâche d’équipe' : 'Assignée à moi'}
                        {t.due_on && ` · échéance ${fmtDate(t.due_on)} (${relDays(t.due_on)})`}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </Card>
        <div className="col" style={{ gap: 16 }}>
          <Card title="À valider par moi" flush>
            {!d.validations.length ? (
              <Empty>Aucune validation en attente.</Empty>
            ) : (
              <div className="list">
                {d.validations.map((v) => (
                  <Link key={v.id} to={`/documents?d=${v.entity_id}`} className="list-item">
                    <div className="col" style={{ gap: 2 }}>
                      <span className="title">{v.title ?? 'Document'}</span>
                      <span className="meta">Étape : {v.step} · {timeAgo(v.created_at)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Card>
          <Card title="Consultés récemment" flush>
            {!d.recent.length ? (
              <Empty>Aucune fiche consultée.</Empty>
            ) : (
              <div className="list">
                {d.recent.map((r) => (
                  <Link key={r.entity_id} to={ENTITY_LINK(r.entity_type, r.entity_id) ?? '/'} className="list-item">
                    <span className="mono muted">{r.ref ?? '—'}</span>
                    <span className="ellipsis">{r.name ?? 'Élément'}</span>
                  </Link>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
