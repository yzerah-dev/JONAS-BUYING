/** Paramètres : taux de change de référence (Finance), état réel des intégrations (jamais simulé). */
import { useEffect, useState } from 'react';
import { Link2, Percent } from 'lucide-react';
import { api } from '../api';
import { fmtDateTime } from '../format';
import { Card, ErrorBox, Field, Loading, Pill, useAction, useApi } from '../ui';

type Fx = { rates: Record<string, number>; currencies: string[]; updatedAt: string | null; updatedBy: string | null; example: boolean; canEdit: boolean };
type Integ = { code: string; label: string; status: string; last_sync_at: string | null; last_error: string | null };
const INTEG_STATUS: Record<string, { label: string; tone: 'green' | 'amber' | 'red' | '' }> = {
  non_connecte: { label: 'Non connecté', tone: '' },
  configure: { label: 'Configuré', tone: 'amber' },
  actif: { label: 'Actif', tone: 'green' },
  erreur: { label: 'Erreur', tone: 'red' },
};
const INTEG_HELP: Record<string, string> = {
  google_auth: 'Connexion avec les comptes Google Workspace Jonas : identifiant OAuth à créer dans la console Google Cloud de Jonas France.',
  google_drive: 'Lecture des dossiers Drive partagés (portée minimale, lecture seule) : à activer après validation.',
  gmail: 'Rattachement de messages aux commandes : non activé (décision à prendre).',
  google_calendar: 'Échéances clés dans l’agenda : non activé.',
  google_sheets: 'Exports vers Google Sheets : non activé.',
  tci: 'ERP TCI : accès et format d’échange à obtenir auprès de l’éditeur.',
  ia: 'Assistant IA (extraction de documents) : clé API à fournir dans un fichier secret du serveur.',
};

export function SettingsPage() {
  const fx = useApi<Fx>('/settings/fx');
  const integ = useApi<{ integrations: Integ[] }>('/integrations');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const { run, busy } = useAction();
  useEffect(() => {
    if (fx.data) setDraft(Object.fromEntries(fx.data.currencies.map((c) => [c, fx.data!.rates[c] != null ? String(fx.data!.rates[c]) : ''])));
  }, [fx.data]);
  const save = () => {
    const rates: Record<string, number> = {};
    for (const [k, v] of Object.entries(draft)) if (v.trim()) rates[k] = Number(v.replace(',', '.'));
    return run(() => api.put('/settings/fx', { rates }), 'Taux enregistrés : les prix de revient et marges sont recalculés').then(fx.reload);
  };
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Paramètres</h1>
          <div className="sub">Valeurs de référence décidées par Jonas France : le logiciel ne les devine jamais.</div>
        </div>
      </div>
      <div className="grid g2">
        <Card title="Taux de change de référence" icon={<Percent size={18} />}>
          <ErrorBox error={fx.error} />
          {fx.loading ? (
            <Loading />
          ) : fx.data ? (
            <div className="col" style={{ gap: 14 }}>
              {fx.data.example && <div className="alert amber">Taux d’exemple de l’aperçu : ils ne sont pas validés par la Finance et ne servent qu’à la démonstration.</div>}
              <p className="muted small" style={{ margin: 0 }}>
                Valeur en euros d’une unité de devise (ex. 1 USD = 0,92 €). Sans taux, les montants dans cette devise ne sont pas convertis et les écrans affichent « Manquant ».
                {fx.data.updatedAt && ` Dernière mise à jour : ${fmtDateTime(fx.data.updatedAt)}${fx.data.updatedBy ? ` par ${fx.data.updatedBy}` : ''}.`}
              </p>
              <div className="form-grid">
                {fx.data.currencies.map((c) => (
                  <Field key={c} label={`1 ${c} =`}>
                    <div className="row">
                      <input className="input" inputMode="decimal" value={draft[c] ?? ''} disabled={!fx.data!.canEdit} onChange={(e) => setDraft((d) => ({ ...d, [c]: e.target.value }))} placeholder="Non défini" aria-label={`Taux ${c}`} />
                      <span className="muted">€</span>
                    </div>
                  </Field>
                ))}
              </div>
              {fx.data.canEdit ? (
                <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={save}>Enregistrer les taux</button>
              ) : (
                <span className="muted small">Modification réservée à la Finance.</span>
              )}
            </div>
          ) : null}
        </Card>
        <Card title="Intégrations" icon={<Link2 size={18} />} flush>
          <ErrorBox error={integ.error} />
          {integ.loading ? (
            <Loading />
          ) : (
            <div className="list">
              {integ.data?.integrations.map((i) => (
                <div key={i.code} className="list-item">
                  <div className="col" style={{ gap: 2 }}>
                    <span className="title">{i.label}</span>
                    <span className="meta">{INTEG_HELP[i.code] ?? ''}</span>
                    {i.last_error && <span className="small" style={{ color: 'var(--red)' }}>{i.last_error}</span>}
                  </div>
                  <span style={{ marginLeft: 'auto' }}>
                    <Pill tone={INTEG_STATUS[i.status]?.tone ?? ''}>{INTEG_STATUS[i.status]?.label ?? i.status}</Pill>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
