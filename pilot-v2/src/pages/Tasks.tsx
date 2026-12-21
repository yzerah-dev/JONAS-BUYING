/** Tâches : les miennes, celles de mon équipe, celles que j'ai créées, toutes (responsables). Création et suivi. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckSquare, Plus } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { ENTITY_LINK, fmtDate, PRIORITY, relDays, TASK_STATUS } from '../format';
import { Card, Empty, ErrorBox, Field, Loading, Modal, Pill, StatusPill, useAction, useApi } from '../ui';

type Task = { id: string; title: string; description: string | null; entity_type: string | null; entity_id: string | null; assignee_id: string | null; assignee: string | null; role_code: string | null; due_on: string | null; priority: string; status: string; source: string; late: boolean };
type Refs = { users: { id: string; display_name: string; roles: string[] }[]; roles: { code: string; label: string; kind: string }[] };

export function TasksPage() {
  const { can, me } = useAuth();
  const [view, setView] = useState<'mine' | 'created' | 'all'>('mine');
  const [status, setStatus] = useState('open');
  const { data, error, loading, reload } = useApi<{ tasks: Task[] }>(`/tasks?view=${view}&status=${status}`);
  const refs = useApi<Refs>('/refs');
  const { run, busy } = useAction();
  const [creating, setCreating] = useState(false);
  const roleLabel = (c: string | null) => refs.data?.roles.find((r) => r.code === c)?.label ?? c;

  const update = (t: Task, patch: Record<string, unknown>, ok: string) => run(() => api.patch(`/tasks/${t.id}`, patch), ok).then(reload);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Tâches</h1>
          <div className="sub">Les tâches automatiques naissent des règles de workflow (commande validée, BAT déposé, retard signalé…).</div>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => setCreating(true)}>
            <Plus size={16} /> Nouvelle tâche
          </button>
        </div>
      </div>
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Vue">
          <button className={view === 'mine' ? 'on' : ''} onClick={() => setView('mine')}>Moi et mon équipe</button>
          <button className={view === 'created' ? 'on' : ''} onClick={() => setView('created')}>Créées par moi</button>
          {can('taches.manage') && (
            <button className={view === 'all' ? 'on' : ''} onClick={() => setView('all')}>Toutes</button>
          )}
        </div>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut">
          <option value="open">Ouvertes</option>
          {Object.entries(TASK_STATUS).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
          <option value="">Toutes</option>
        </select>
      </div>
      <ErrorBox error={error} retry={reload} />
      <Card flush>
        {loading ? (
          <Loading />
        ) : !data?.tasks.length ? (
          <Empty icon={<CheckSquare size={24} />}>Aucune tâche dans cette vue.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Tâche</th>
                  <th>Pour</th>
                  <th>Priorité</th>
                  <th>Échéance</th>
                  <th>Statut</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.tasks.map((t) => {
                  const link = ENTITY_LINK(t.entity_type, t.entity_id);
                  return (
                    <tr key={t.id}>
                      <td style={{ maxWidth: 420 }}>
                        <div className="strong">{link ? <Link to={link}>{t.title}</Link> : t.title}</div>
                        <div className="muted small">{t.source === 'workflow' ? 'Automatique (workflow)' : 'Manuelle'}{t.description ? ` · ${t.description}` : ''}</div>
                      </td>
                      <td className="small">{t.assignee ?? <Pill tone="sky">Équipe {roleLabel(t.role_code)}</Pill>}</td>
                      <td><StatusPill map={PRIORITY} value={t.priority} /></td>
                      <td className="small" style={{ color: t.late ? 'var(--red)' : undefined }}>
                        {fmtDate(t.due_on)}
                        <div className="muted">{relDays(t.due_on)}</div>
                      </td>
                      <td><StatusPill map={TASK_STATUS} value={t.status} /></td>
                      <td className="num">
                        <div className="row" style={{ justifyContent: 'flex-end' }}>
                          {!t.assignee_id && t.status === 'a_faire' && (
                            <button className="btn sm" disabled={busy} onClick={() => update(t, { status: 'en_cours' }, 'Tâche prise en charge')}>Je m’en occupe</button>
                          )}
                          {t.assignee_id && t.status === 'a_faire' && (
                            <button className="btn sm" disabled={busy} onClick={() => update(t, { status: 'en_cours' }, 'Tâche démarrée')}>Démarrer</button>
                          )}
                          {!['fait', 'annule'].includes(t.status) && (t.assignee_id === me?.id || can('taches.manage')) && (
                            <button className="btn sm success" disabled={busy} onClick={() => update(t, { status: 'fait' }, 'Tâche terminée')}>Terminer</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && refs.data && <NewTask refs={refs.data} onClose={() => setCreating(false)} onDone={() => (setCreating(false), reload())} />}
    </div>
  );
}

function NewTask({ refs, onClose, onDone }: { refs: Refs; onClose: () => void; onDone: () => void }) {
  const { me } = useAuth();
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState(me?.id ?? '');
  const [role, setRole] = useState('');
  const [due, setDue] = useState('');
  const [priority, setPriority] = useState('normale');
  const [description, setDescription] = useState('');
  const { run, busy } = useAction();
  const save = () =>
    run(
      () =>
        api.post('/tasks', {
          title,
          description: description || undefined,
          assignee_id: role ? undefined : assignee || undefined,
          role_code: role || undefined,
          due_on: due || undefined,
          priority,
        }),
      'Tâche créée',
    ).then((r) => r && onDone());
  return (
    <Modal
      title="Nouvelle tâche"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Annuler</button>
          <button className="btn primary" disabled={busy || title.trim().length < 2} onClick={save}>Créer</button>
        </>
      }
    >
      <Field label="Intitulé">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      </Field>
      <div className="form-grid">
        <Field label="Confier à une personne">
          <select className="select" value={assignee} onChange={(e) => (setAssignee(e.target.value), setRole(''))} disabled={!!role}>
            {refs.users.map((u) => (
              <option key={u.id} value={u.id}>{u.display_name}</option>
            ))}
          </select>
        </Field>
        <Field label="… ou à une équipe" hint="La première personne qui la prend la reçoit.">
          <select className="select" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">—</option>
            {refs.roles.filter((r) => r.kind === 'interne').map((r) => (
              <option key={r.code} value={r.code}>{r.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Échéance">
          <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <Field label="Priorité">
          <select className="select" value={priority} onChange={(e) => setPriority(e.target.value)}>
            {Object.entries(PRIORITY).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Détail (facultatif)">
        <textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
    </Modal>
  );
}
