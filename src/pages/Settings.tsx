import ProductLists from '../components/ProductLists';
import { VisualPromptsCard } from '../components/VisualPrompts';
import { DriveSettingsCard } from '../components/DriveDocs';
import { LandedSettingsCard } from '../components/LandedCost';
import { PriceParamsCard } from '../components/PriceGrid';
import { usePricesHidden } from '../data/usePricesHidden';
import { useState } from 'react';
import { CompanyStamp } from '../components/ProformaVersions';
import { Check, Download, KeyRound, Lock, RefreshCw, RotateCcw, Upload, UserPlus, Users, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getBlob, newFileId, putBlob, saveBlob } from '../lib/files';
import { canPortalAccess, currentUser, useAuth, useStore } from '../data/store';
import { MODULE_LABELS, PERM_LABELS, ROLE_DEFS, ROLES, type Module, type Perm } from '../data/permissions';
import { VALIDATION_LABELS, VALIDATION_STEPS, type Role, type User, type ValidationStep } from '../data/types';
import { Pill, Seg } from '../components/ui';
import { ZOOMS, applyZoom, readZoom, type Zoom } from '../lib/zoom';
import { toast } from '../components/ui-shared';
import { remoteEnabled } from '../data/remote';
import { teamAccess } from '../lib/teamAccess';
import { newPassword } from '../lib/portalAccess';
import { TODAY, fdate, initials } from '../lib/format';

export default function Settings() {
  const { state, dispatch } = useStore();
  const noPrices = usePricesHidden();
  const auth = useAuth();
  const admin = auth.can('users.manage');
  const internalRoles = ROLES.filter((r) => r !== 'fournisseur');
  const me = currentUser(state);
  // Activer / désactiver un compte : dans l'application, et dans la base partagée (accès réellement coupé)
  const toggleAccount = async (userId: string, active: boolean) => {
    const err = await teamAccess({ action: 'active', appUserId: userId, active });
    if (err) return toast(`Compte non modifié : ${err}`);
    dispatch({ type: 'toggleUser', userId });
  };
  // Changer le rôle : dans l'application et dans la base (le rôle qui donne les droits)
  const changeRole = async (u: User, role: Role) => {
    if (remoteEnabled()) {
      const err = await teamAccess({ action: 'role', appUserId: u.id, role });
      if (err && !/n’existe pas encore/.test(err)) return toast(`Rôle non modifié : ${err}`);
    }
    dispatch({ type: 'setUserRole', userId: u.id, role });
    toast(`${u.name} → ${ROLE_DEFS[role].label}`);
  };
  // Mot de passe affiché une seule fois (création ou réinitialisation)
  const [shown, setShown] = useState<{ name: string; email: string; password: string } | null>(null);
  const [creating, setCreating] = useState(false);
  // Nouveau mot de passe : choisi (ou proposé), visible, puis affiché avec le vrai identifiant pour le transmettre
  const [pwFor, setPwFor] = useState<User | null>(null);

  return (
    <>
      <div className="page-head">
        <h1>Paramètres</h1>
      </div>

      {canPortalAccess(currentUser(state)) && (
        <div className="card pad mb" aria-label="Accès fournisseurs">
          <div className="card-title">
            <KeyRound size={18} className="green" /> Accès fournisseurs (identifiant + mot de passe)
          </div>
          <p className="small muted">Cliquez sur un fournisseur pour lui créer un identifiant et un mot de passe, ou lui en donner un nouveau.</p>
          <div className="row wrap" style={{ gap: 8 }}>
            {[...state.suppliers]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((sp) => {
                const n = state.users.filter((u) => u.supplierId === sp.id && u.login).length;
                return (
                  <Link key={sp.id} to={`/fournisseurs/${sp.id}?onglet=acces`} className={`pill ${n ? 'green' : 'grey'}`}>
                    <KeyRound size={12} /> {sp.shortName || sp.name} {n ? `· ${n} accès` : '· aucun accès'}
                  </Link>
                );
              })}
          </div>
        </div>
      )}

      <div className="card pad mb">
        <div className="card-title">
          <Users size={18} className="green" /> Utilisateurs & rôles
          <div className="grow" />
          {!admin && (
            <Pill color="grey" icon={<Lock size={12} />}>
              Lecture seule – réservé au Pilote et à la Direction
            </Pill>
          )}
          {admin && (
            <button type="button" className="btn primary" onClick={() => setCreating(true)}>
              <UserPlus size={16} /> Nouvel utilisateur
            </button>
          )}
        </div>
        {creating && (
          <NewUserForm
            pilote={me.role === 'pilote'}
            onClose={() => setCreating(false)}
            onCreated={(x) => {
              setCreating(false);
              setShown(x);
            }}
          />
        )}
        {pwFor && (
          <PasswordForm
            u={pwFor}
            onClose={() => setPwFor(null)}
            onDone={(x) => {
              setPwFor(null);
              setShown(x);
            }}
          />
        )}
        {shown && (
          <div className="card pad mb pw-shown" role="region" aria-label="Mot de passe à transmettre">
            <b>
              {shown.name} · identifiant <span className="mono">{shown.email}</span> · mot de passe{' '}
              <span className="mono" data-k="password">
                {shown.password}
              </span>
            </b>
            <span className="small muted">
              Copiez-le et transmettez-le à la personne : il ne sera plus affiché après « Fermer » (personne ne peut relire un mot de passe, on peut seulement en donner un nouveau).
            </span>
            <div className="row" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(`Identifiant : ${shown.email}\nMot de passe : ${shown.password}\nAdresse : https://jonas-buying.vercel.app`);
                  toast('Copié');
                }}
              >
                Copier
              </button>
              <button type="button" className="btn sm" onClick={() => setShown(null)}>
                Fermer
              </button>
            </div>
          </div>
        )}
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Utilisateur</th>
                <th>Fonction</th>
                <th>Rôle</th>
                <th>Étape de validation pack</th>
                <th>Rattachement</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {state.users.map((u) => {
                const sup = u.supplierId ? state.suppliers.find((s) => s.id === u.supplierId) : undefined;
                const self = u.id === auth.user.id;
                return (
                  <tr key={u.id} style={{ opacity: u.active ? 1 : 0.5 }}>
                    <td>
                      <div className="row">
                        <div className="avatar sm" style={sup ? { background: sup.color } : undefined}>
                          {initials(u.name)}
                        </div>
                        <div>
                          <div className="bold">
                            {u.name} {self && <span className="xs green">(vous)</span>}
                          </div>
                          <div className="xs muted">{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="small">{u.title}</td>
                    <td>
                      {u.role === 'fournisseur' ? (
                        <Pill color="blue">Fournisseur</Pill>
                      ) : (
                        <select
                          className="input"
                          disabled={!admin || self || (u.role === 'pilote' && me.role !== 'pilote')}
                          value={u.role}
                          onChange={(e) => void changeRole(u, e.target.value as Role)}
                        >
                          {internalRoles
                            .filter((r) => r !== 'pilote' || me.role === 'pilote' || u.role === 'pilote')
                            .map((r) => (
                              <option key={r} value={r}>
                                {ROLE_DEFS[r].label}
                              </option>
                            ))}
                        </select>
                      )}
                      {u.role !== 'fournisseur' && u.role !== 'transitaire' && <TempAccess u={u} admin={admin && !self} roles={internalRoles} />}
                    </td>
                    <td>
                      {u.role === 'fournisseur' ? (
                        <span className="small muted">Fournisseur</span>
                      ) : (
                        <select
                          className="input"
                          disabled={!admin}
                          value={u.validationStep ?? ''}
                          onChange={(e) => dispatch({ type: 'setUserRole', userId: u.id, role: u.role, validationStep: (e.target.value || null) as ValidationStep | null })}
                        >
                          <option value="">—</option>
                          {VALIDATION_STEPS.filter((s) => s !== 'fournisseur').map((s) => (
                            <option key={s} value={s}>
                              {VALIDATION_LABELS[s]}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="small">{sup ? sup.name : u.designerName ? `Packs de ${u.designerName}` : 'JONAS'}</td>
                    <td>
                      {admin && !self && (u.role !== 'pilote' || me.role === 'pilote') ? (
                        <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                          <button className="btn sm" onClick={() => void toggleAccount(u.id, !u.active)}>
                            {u.active ? 'Actif · désactiver' : 'Inactif · réactiver'}
                          </button>
                          <button className="btn sm" onClick={() => (setShown(null), setPwFor(u))} aria-label={`Nouveau mot de passe pour ${u.name}`}>
                            <KeyRound size={13} /> Mot de passe
                          </button>
                        </div>
                      ) : (
                        <Pill color={u.active ? 'green' : 'grey'}>{u.active ? 'Actif' : 'Inactif'}</Pill>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid2 mb">
        <div className="card pad">
          <div className="card-title">Capacité des designers</div>
          <p className="small muted" style={{ marginTop: 0 }}>
            Nombre de packs qu’un designer peut traiter par semaine. Sert au planning de charge (Design) et aux compteurs du Développement.
          </p>
          <div className="set-row">
            <label htmlFor="cap-default">Par défaut</label>
            <input
              id="cap-default"
              className="input"
              type="number"
              min={1}
              max={200}
              disabled={!admin}
              value={state.settings.defaultCapacity}
              onChange={(e) => +e.target.value > 0 && dispatch({ type: 'setDefaultCapacity', capacity: +e.target.value })}
            />
            <span className="small muted">packs / semaine</span>
          </div>
          {[...new Set(state.products.map((p) => p.pack.designer))].sort().map((d) => {
            const own = state.settings.capacity[d];
            return (
              <div key={d} className="set-row">
                <label htmlFor={`cap-${d}`}>{d}</label>
                <input
                  id={`cap-${d}`}
                  className="input"
                  type="number"
                  min={1}
                  max={200}
                  disabled={!admin}
                  placeholder={String(state.settings.defaultCapacity)}
                  value={own ?? ''}
                  onChange={(e) => dispatch({ type: 'setCapacity', designer: d, capacity: e.target.value ? Math.max(1, +e.target.value) : null })}
                />
                <span className="small muted">{own ? 'capacité propre' : 'par défaut'}</span>
              </div>
            );
          })}
        </div>
        <div className="card pad">
          <div className="card-title">Devises</div>
          <p className="small muted" style={{ marginTop: 0 }}>
            Cours utilisés pour convertir les proformas en dollars ou en yuans. Tous les totaux de l’application sont affichés en euros.
          </p>
          {(['USD', 'CNY'] as const).map((c) => (
            <div key={c} className="set-row">
              <label htmlFor={`fx-${c}`}>1 {c} =</label>
              <input
                id={`fx-${c}`}
                className="input"
                type="number"
                step="0.0001"
                min={0}
                disabled={!auth.can('finance.pay')}
                value={state.settings.fx[c]}
                onChange={(e) => +e.target.value > 0 && dispatch({ type: 'setFx', currency: c, rate: +e.target.value })}
              />
              <span className="small muted">€</span>
            </div>
          ))}
          <p className="xs muted">Modifiable par la Finance et le Pilote. À brancher plus tard sur un cours du jour automatique.</p>
        </div>
      </div>

      <ZoomCard />

      <CompanyCard />
      {!noPrices && <LandedSettingsCard />}
      {!noPrices && <PriceParamsCard />}
      <VisualPromptsCard />
      {admin && <DriveSettingsCard />}
      <ProductLists />

      <div className="card pad mb">
        <div className="card-title">Matrice des droits</div>
        <div className="tbl-wrap">
          <table className="tbl matrix">
            <thead>
              <tr>
                <th />
                {ROLES.map((r) => (
                  <th key={r} title={ROLE_DEFS[r].description}>
                    {ROLE_DEFS[r].label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={ROLES.length + 1} className="bold green small">
                  Modules visibles
                </td>
              </tr>
              {(Object.keys(MODULE_LABELS) as Module[]).map((m) => (
                <tr key={m}>
                  <td className="small">{MODULE_LABELS[m]}</td>
                  {ROLES.map((r) => (
                    <td key={r}>{ROLE_DEFS[r].modules.includes(m) ? <Check size={16} className="green" /> : ''}</td>
                  ))}
                </tr>
              ))}
              <tr>
                <td colSpan={ROLES.length + 1} className="bold green small">
                  Actions
                </td>
              </tr>
              {(Object.keys(PERM_LABELS) as Perm[]).map((p) => (
                <tr key={p}>
                  <td className="small">{PERM_LABELS[p]}</td>
                  {ROLES.map((r) => (
                    <td key={r}>{ROLE_DEFS[r].perms.includes(p) ? <Check size={16} className="green" /> : ''}</td>
                  ))}
                </tr>
              ))}
              <tr>
                <td className="small">Valider une étape pack</td>
                {ROLES.map((r) => (
                  <td key={r} className="xs">
                    {r === 'pilote' ? 'Toutes (arbitrage)' : r === 'fournisseur' ? 'Fournisseur' : 'Selon l’étape attribuée'}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="xs muted mt">
          Le portail fournisseur ne montre que les données du fournisseur connecté : ses produits, proformas, packs à valider, die cuts, plans de chargement, conteneurs, documents et paiements.
        </div>
      </div>

      <div className="grid2">
        <div className="card pad">
          <div className="card-title">Données de démonstration</div>
          <p className="small">
            Les données sont stockées localement dans le navigateur. Le changement d’utilisateur (menu en haut à droite) simule la connexion ; il sera remplacé par une vraie authentification.
          </p>
          <button
            className="btn danger"
            onClick={() => {
              dispatch({ type: 'reset' });
              toast('Données réinitialisées');
            }}
          >
            <RotateCcw size={16} /> Réinitialiser les données
          </button>
        </div>
        <div className="card pad">
          <div className="card-title">Règles de calcul</div>
          <ul className="small" style={{ paddingLeft: 18, margin: 0, lineHeight: 1.8 }}>
            <li>Capacité de référence : 69 m³ par 40HC (pilotage volumétrique, ne remplace pas une vérification physique).</li>
            <li>CBM d’une ligne = (quantité ÷ PCB) × CBM carton ; équivalent 40HC = CBM ÷ 69.</li>
            <li>
              Un pack uploadé part directement en validation : Direction → Moinard → Fournisseur. Il est terminé après ces 3 validations. Pour le moment, la validation Moinard est désactivée : validé
              par la Direction, le pack part directement chez le fournisseur.
            </li>
            <li>Quantités suivies par commande, conteneur et réception (pas de double comptage).</li>
            <li>Vue conteneurs par ETA : arrivée prévue, révisée ou réelle dans la période, même si l’ETD est antérieure.</li>
            <li>Les changements de dates et de statuts sont historisés.</li>
          </ul>
        </div>
      </div>
    </>
  );
}

/** Société portée sur le tampon des proformas signées (Direction / Pilote) */
function CompanyCard() {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const edit = auth.can('proforma.sign');
  const saved = state.settings.company;
  const [c, setC] = useState(saved);
  const dirty = JSON.stringify({ ...c, cga: undefined }) !== JSON.stringify({ ...saved, cga: undefined });
  type Field = Exclude<keyof typeof c, 'cga'>;
  const set = (k: Field, v: string) => setC({ ...c, [k]: v });
  const fields: { k: Field; label: string; ph: string }[] = [
    { k: 'name', label: 'Raison sociale', ph: 'JONAS INTERNATIONAL' },
    { k: 'address', label: 'Adresse', ph: 'N° et rue' },
    { k: 'city', label: 'Code postal et ville', ph: '75000 Paris' },
    { k: 'vat', label: 'N° de TVA intracommunautaire', ph: 'FR00 000000000' },
    { k: 'gs1Prefix', label: 'Préfixe GS1 des codes-barres EAN JONAS', ph: '370157' },
    { k: 'phone', label: 'Téléphone (bons de commande)', ph: '+33 1 00 00 00 00' },
    { k: 'email', label: 'E-mail (bons de commande)', ph: 'contact@…' },
    { k: 'website', label: 'Site web (bons de commande)', ph: 'www.…' },
  ];
  return (
    <div className="card pad mb">
      <div className="card-title">Tampon de la société</div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Porté sur chaque proforma signée, avec la date, la signature de la Direction et la date d’expédition demandée. Modifiable par la Direction et le Pilote.
      </p>
      <div className="co-grid">
        <div className="co-fields">
          {fields.map((f) => (
            <label key={f.k} htmlFor={`co-${f.k}`}>
              {f.label}
              <input id={`co-${f.k}`} className="input" disabled={!edit} placeholder={f.ph} value={c[f.k] ?? ''} onChange={(e) => set(f.k, e.target.value)} />
            </label>
          ))}
        </div>
        <div className="pv-stamp-preview">
          <CompanyStamp company={c} />
        </div>
      </div>
      {edit && (
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button
            className="btn primary"
            disabled={!dirty}
            onClick={() => {
              dispatch({
                type: 'setCompany',
                company: {
                  name: c.name.trim(),
                  address: c.address.trim(),
                  city: c.city.trim(),
                  vat: c.vat.trim().toUpperCase(),
                  gs1Prefix: (c.gs1Prefix ?? '').replace(/\D/g, '') || undefined,
                  phone: c.phone?.trim() || undefined,
                  email: c.email?.trim() || undefined,
                  website: c.website?.trim() || undefined,
                },
              });
              toast('Tampon de la société enregistré');
            }}
          >
            <Check size={16} /> Enregistrer le tampon
          </button>
        </div>
      )}
      <CgaBox edit={edit} />
    </div>
  );
}

/** Conditions générales d'achat (PDF) : ajoutées à la fin de chaque bon de commande (téléchargé ou envoyé) */
function CgaBox({ edit }: { edit: boolean }) {
  const { state, dispatch } = useStore();
  const cga = state.settings.company.cga;
  const [busy, setBusy] = useState(false);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (!/pdf/i.test(f.type) && !/\.pdf$/i.test(f.name)) return toast('Déposez vos CGA au format PDF');
    setBusy(true);
    try {
      const fileId = newFileId('internal', 'cga', 0);
      await putBlob(fileId, f);
      dispatch({ type: 'setCompanyCga', file: { fileId, name: f.name, size: f.size, type: 'application/pdf' } });
      toast(`CGA enregistrées : ${f.name} · jointes à chaque bon de commande`);
    } catch {
      toast('Envoi impossible : réessayez.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="cga-box mt">
      <div className="bold">Conditions générales d’achat (CGA)</div>
      <p className="small muted" style={{ margin: '4px 0 8px' }}>
        Votre PDF de CGA est ajouté à la fin de chaque bon de commande (téléchargé ou envoyé au fournisseur).
      </p>
      <div className="row wrap" style={{ gap: 8 }}>
        {cga ? (
          <button
            type="button"
            className="btn sm"
            onClick={async () => {
              const b = await getBlob(cga.fileId);
              if (b) await saveBlob(b, cga.name);
              else toast('Fichier introuvable');
            }}
          >
            <Download size={13} /> {cga.name}
          </button>
        ) : (
          <span className="small orange">Aucune CGA déposée</span>
        )}
        {edit && (
          <label className={`btn sm ${cga ? '' : 'primary'}`} style={{ cursor: 'pointer' }} aria-disabled={busy}>
            <Upload size={13} /> {cga ? 'Remplacer' : 'Déposer mes CGA (PDF)'}
            <input type="file" hidden accept=".pdf,application/pdf" aria-label="Déposer les CGA" onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} />
          </label>
        )}
        {edit && cga && (
          <button type="button" className="btn sm ghost" onClick={() => dispatch({ type: 'setCompanyCga', file: null })}>
            Retirer
          </button>
        )}
      </div>
    </div>
  );
}

/** Taille d'affichage, propre à chaque utilisateur (navigateur) */
function ZoomCard() {
  const [z, setZ] = useState<Zoom>(readZoom);
  return (
    <div className="card pad mb">
      <div className="card-title">Taille d’affichage</div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Automatique : légèrement réduite sur les grands écrans (80 % à partir de 1800 px de large, 85 % puis 90 % sur les écrans plus petits, 100 % sur téléphone). Réglage propre à ce navigateur.
      </p>
      <Seg
        value={z}
        onChange={(v) => {
          setZ(v);
          applyZoom(v);
        }}
        options={ZOOMS.map((id) => ({ id, label: id === 'auto' ? 'Automatique' : `${id} %` }))}
      />
    </div>
  );
}

/** Accès temporaire : un autre rôle (ex. les droits du Pilote) jusqu'à une date incluse, puis retour au rôle habituel */
function TempAccess({ u, admin, roles }: { u: User; admin: boolean; roles: Role[] }) {
  const { dispatch } = useStore();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<Role>('pilote');
  const [until, setUntil] = useState('');
  const t = u.tempRole;
  const live = !!t && t.until >= TODAY;
  return (
    <div className="xs temp-access">
      {t && (
        <span className={live ? 'green' : 'muted'}>
          {live ? 'Accès temporaire' : 'Accès temporaire terminé'} : {ROLE_DEFS[t.role].label} jusqu’au {fdate(t.until)}
          {admin && (
            <button
              type="button"
              className="btn xs ghost"
              onClick={() => {
                dispatch({ type: 'setTempRole', userId: u.id });
                toast(`${u.name} : accès temporaire retiré`);
              }}
            >
              Retirer
            </button>
          )}
        </span>
      )}
      {admin && !live && !open && (
        <button type="button" className="btn xs ghost" onClick={() => setOpen(true)}>
          + Accès temporaire
        </button>
      )}
      {admin && open && (
        <span className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
          <select className="input" aria-label={`Rôle temporaire de ${u.name}`} value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {ROLE_DEFS[r].label}
              </option>
            ))}
          </select>
          <input type="date" className="input" aria-label={`Jusqu’au (${u.name})`} min={TODAY} value={until} onChange={(e) => setUntil(e.target.value)} />
          <button
            type="button"
            className="btn xs primary"
            disabled={!until}
            onClick={() => {
              dispatch({ type: 'setTempRole', userId: u.id, role, until });
              toast(`${u.name} : ${ROLE_DEFS[role].label} jusqu’au ${fdate(until)}`);
              setOpen(false);
            }}
          >
            Donner
          </button>
        </span>
      )}
    </div>
  );
}

/** Nouvel utilisateur de l'équipe JONAS : compte réel créé dans la base (e-mail + mot de passe affiché une fois) */
function NewUserForm({ pilote, onClose, onCreated }: { pilote: boolean; onClose: () => void; onCreated: (x: { name: string; email: string; password: string }) => void }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState('');
  const [role, setRole] = useState<Role>('acheteur');
  const [password, setPassword] = useState(newPassword);
  const [busy, setBusy] = useState(false);
  const roles = ROLES.filter((r) => r !== 'fournisseur' && r !== 'transitaire' && (r !== 'pilote' || pilote));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const base =
      name
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'utilisateur';
    let id = base;
    for (let i = 2; state.users.some((u) => u.id === id); i++) id = `${base}-${i}`;
    const a = { type: 'addUser' as const, user: { id, name, email: email.trim().toLowerCase(), title: title || ROLE_DEFS[role].label, role } };
    if (!auth.allowed(a)) return toast('Vérifiez le nom et l’e-mail (déjà utilisé, ou adresse @jonas.example refusée).');
    if (password.length < 10 || password.length > 72) return toast('Mot de passe : 10 caractères minimum.');
    setBusy(true);
    const out: { email?: string } = {};
    const err = await teamAccess({ action: 'create', appUserId: id, email: a.user.email, password, role }, out);
    setBusy(false);
    if (err) return toast(`Compte non créé : ${err}`);
    dispatch(a);
    toast(`${name.trim()} créé(e)`);
    onCreated({ name: name.trim(), email: out.email || a.user.email, password });
  };
  return (
    <form className="card pad mb nu-form" onSubmit={submit} aria-label="Nouvel utilisateur">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>Nouvel utilisateur</b>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
          <X size={18} />
        </button>
      </div>
      <div className="nu-grid">
        <label>
          Nom *
          <input className="input" required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          E-mail (identifiant) *
          <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Fonction
          <input className="input" value={title} placeholder="Ex. Acheteur, Logistique…" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Rôle *
          <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {ROLE_DEFS[r].label}
              </option>
            ))}
          </select>
        </label>
        <PasswordInput value={password} onChange={setPassword} />
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
        <button type="button" className="btn" onClick={onClose}>
          Annuler
        </button>
        <button type="submit" className="btn primary" disabled={busy}>
          <UserPlus size={15} /> Créer le compte
        </button>
      </div>
    </form>
  );
}

/** Mot de passe visible : proposé automatiquement, modifiable, ou regénéré */
function PasswordInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label>
      Mot de passe * (10 caractères min.)
      <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
        <input className="input mono" type="text" required minLength={10} maxLength={72} autoComplete="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="btn sm" onClick={() => onChange(newPassword())} aria-label="Proposer un autre mot de passe" title="Proposer un autre mot de passe">
          <RefreshCw size={14} />
        </button>
      </span>
    </label>
  );
}

/** Nouveau mot de passe d'un compte existant : choisi par le Pilote / la Direction, puis affiché avec l'identifiant réel */
function PasswordForm({ u, onClose, onDone }: { u: User; onClose: () => void; onDone: (x: { name: string; email: string; password: string }) => void }) {
  const { dispatch } = useStore();
  const [password, setPassword] = useState(newPassword);
  // Compte sans accès dans la base (ex. créé avant la mise en ligne) : l'accès est créé avec un vrai e-mail
  const [noAccount, setNoAccount] = useState(false);
  const [email, setEmail] = useState(/@jonas\.example$/i.test(u.email) ? '' : u.email);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 10 || password.length > 72) return toast('Mot de passe : 10 caractères minimum.');
    const mail = email.trim().toLowerCase();
    if (noAccount && (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) || /@jonas\.example$/.test(mail))) return toast('Indiquez le vrai e-mail de connexion (les adresses @jonas.example sont refusées).');
    setBusy(true);
    const out: { email?: string } = {};
    const err = noAccount
      ? await teamAccess({ action: 'create', appUserId: u.id, email: mail, password, role: u.role }, out)
      : await teamAccess({ action: 'password', appUserId: u.id, password }, out);
    setBusy(false);
    if (err && /n’existe pas encore/.test(err)) {
      setNoAccount(true);
      return toast(`${u.name} n’a pas encore d’accès : indiquez son e-mail de connexion puis validez.`);
    }
    if (err) return toast(`Mot de passe non changé : ${err}`);
    const login = out.email || (noAccount ? mail : '');
    dispatch({ type: 'logPassword', userId: u.id, ...(login ? { login } : {}) });
    onDone({ name: u.name, email: login || u.login || u.email, password });
  };
  return (
    <form className="card pad mb nu-form" onSubmit={submit} aria-label={`Mot de passe de ${u.name}`}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>
          {noAccount ? 'Créer l’accès' : 'Nouveau mot de passe'} · {u.name}
        </b>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
          <X size={18} />
        </button>
      </div>
      <span className="small muted">
        {noAccount
          ? 'Ce compte n’a pas encore d’accès à la plateforme : il sera créé avec cet e-mail et ce mot de passe.'
          : 'Tapez le mot de passe de votre choix ou gardez celui proposé. L’ancien ne marchera plus.'}
      </span>
      <div className="nu-grid">
        {noAccount && (
          <label>
            E-mail de connexion *
            <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
        )}
        <PasswordInput value={password} onChange={setPassword} />
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
        <button type="button" className="btn" onClick={onClose}>
          Annuler
        </button>
        <button type="submit" className="btn primary" disabled={busy}>
          <KeyRound size={15} /> {noAccount ? 'Créer l’accès' : 'Enregistrer le mot de passe'}
        </button>
      </div>
    </form>
  );
}
