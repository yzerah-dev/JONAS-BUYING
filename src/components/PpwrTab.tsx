import { useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CircleDashed,
  FileCheck2,
  FileSpreadsheet,
  FlaskConical,
  Layers,
  Leaf,
  MinusCircle,
  Package,
  Plus,
  Recycle,
  Tag,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { canPpwr, currentUser, useStore } from '../data/store';
import type { Product } from '../data/types';
import { newFileId, putBlob, saveBlob } from '../lib/files';
import { TODAY, dec, fdate } from '../lib/format';
import {
  PPWR_DEADLINES,
  PPWR_DOC_TYPES,
  PPWR_GRADES,
  PPWR_LEVELS,
  PPWR_MARKS,
  PPWR_MATERIALS,
  PPWR_RESTRICTED,
  PPWR_ROLES,
  isPlastic,
  ppwrChecks,
  ppwrProgress,
  recycledTarget,
  weightByMaterial,
  type PpwrAnswer,
  type PpwrCheck,
  type PpwrComponent,
  type PpwrData,
  type PpwrGrade,
  type PpwrLevel,
  type PpwrMark,
  type PpwrRole,
  type PpwrStatus,
} from '../lib/ppwr';
import { DocList } from './ProductDocs';
import { toast } from './ui-shared';

const toNum = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.').replace(/\s/g, '')));
const uid = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const STATUS: Record<PpwrStatus, { label: string; cls: string; icon: ReactNode }> = {
  ok: { label: 'Conforme', cls: 'ok', icon: <CheckCircle2 size={17} /> },
  ko: { label: 'Non conforme', cls: 'ko', icon: <XCircle size={17} /> },
  todo: { label: 'À faire', cls: 'todo', icon: <CircleDashed size={17} /> },
  na: { label: 'Non concerné', cls: 'na', icon: <MinusCircle size={17} /> },
};

/** Champ numérique enregistré en le quittant (ou Entrée) */
export function NumIn({
  value,
  onSave,
  label,
  disabled,
  suffix,
  width,
}: {
  value?: number | null;
  onSave: (n: number | undefined) => void;
  label: string;
  disabled?: boolean;
  suffix?: string;
  width?: number;
}) {
  return (
    <span className="ppwr-num" style={width ? { width } : undefined}>
      <input
        key={String(value ?? '')}
        aria-label={label}
        inputMode="decimal"
        defaultValue={value == null ? '' : String(value).replace('.', ',')}
        disabled={disabled}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        onBlur={(e) => {
          const n = toNum(e.target.value);
          if (n !== undefined && !Number.isFinite(n)) {
            toast(`${label} : nombre illisible`);
            e.target.value = value == null ? '' : String(value);
            return;
          }
          if (n !== (value ?? undefined)) onSave(n);
        }}
      />
      {suffix && <small>{suffix}</small>}
    </span>
  );
}

/** Conforme / non conforme / à vérifier */
export function Answer({ value, onChange, label, disabled }: { value?: PpwrAnswer; onChange: (v: PpwrAnswer) => void; label: string; disabled?: boolean }) {
  return (
    <div className="ppwr-seg" role="radiogroup" aria-label={label}>
      {(
        [
          ['ok', 'Conforme'],
          ['ko', 'Non conforme'],
          ['', 'À vérifier'],
        ] as const
      ).map(([v, l]) => (
        <button
          key={v || 'x'}
          type="button"
          role="radio"
          aria-checked={(value ?? '') === v}
          className={`ppwr-seg-b ${(value ?? '') === v ? `on ${v || 'todo'}` : ''}`}
          disabled={disabled}
          onClick={() => onChange(v)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function Section({ title, icon, children, sub, action }: { title: string; icon: ReactNode; children: ReactNode; sub?: string; action?: ReactNode }) {
  return (
    <section className="card ppwr-card" aria-label={title}>
      <header className="ppwr-card-h">
        <span className="pi-ic">{icon}</span>
        <div>
          <h3>{title}</h3>
          {sub && <small className="muted">{sub}</small>}
        </div>
        <span className="grow" />
        {action}
      </header>
      {children}
    </section>
  );
}

/** Onglet PPWR de la fiche produit : emballage, substances, marquage, documents, check-list par échéance */
export default function PpwrTab({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const me = currentUser(state);
  const ro = !canPpwr(me);
  const d: PpwrData = p.ppwr ?? {};
  const company = state.settings.ppwr ?? {};
  const comps = d.components ?? [];
  const checks = ppwrChecks(d, company);
  const progress = ppwrProgress(checks);
  const [docType, setDocType] = useState<string>(PPWR_DOC_TYPES[0]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const put = (patch: Partial<PpwrData>, label: string) => {
    const rest = Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'docs' && k !== 'at' && k !== 'by')) as Omit<PpwrData, 'docs' | 'at' | 'by'>;
    dispatch({ type: 'setPpwr', productId: p.id, data: { ...rest, ...patch }, label });
    toast(`PPWR : ${label}`);
  };
  const setComp = (id: string, patch: Partial<PpwrComponent>, label: string) => put({ components: comps.map((c) => (c.id === id ? { ...c, ...patch } : c)) }, label);
  const netCtnKg = p.weight && p.pcb ? p.weight * p.pcb : 0;
  const cartonG = p.cartonKg && netCtnKg && p.cartonKg > netCtnKg ? Math.round((p.cartonKg - netCtnKg) * 1000) : undefined;
  const addComp = (c: Partial<PpwrComponent>) => put({ components: [...comps, { id: uid(), level: 'vente', name: '', material: '', ...c }] }, `composant ajouté${c.name ? ` (${c.name})` : ''}`);

  const byMat = weightByMaterial(comps, p.pcb);
  const totalG = byMat.reduce((a, m) => a + m.g, 0);
  const plasticG = byMat.filter((m) => isPlastic(m.material)).reduce((a, m) => a + m.g, 0);
  const now = progress[0];
  const blocking = checks.filter((c) => c.status === 'ko');

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      const docs = [];
      for (const [i, f] of [...files].entries()) {
        const id = newFileId('internal/ppwr', `${p.id}`, i);
        await putBlob(id, f);
        docs.push({ id, docType, name: f.name, size: f.size, type: f.type });
      }
      dispatch({ type: 'addPpwrDocs', productId: p.id, docs });
      toast(`${docs.length} document(s) PPWR ajouté(s) : ${docType}`);
    } catch {
      toast('Envoi impossible : espace de stockage insuffisant ou refusé.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function exportXlsx() {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    const head = [
      ['Dossier PPWR — règlement (UE) 2025/40', ''],
      ['Produit', `${p.ref} · ${p.name}`],
      ['EAN', p.ean ?? ''],
      ['Rôle de JONAS', d.role ? PPWR_ROLES[d.role].label : 'à définir'],
      ['Contact alimentaire', d.foodContact ? 'oui' : 'non'],
      ['Identifiant unique REP', company.uid ?? ''],
      ['Éco-organisme', company.ecoOrganisme ?? ''],
      ['Mis à jour', d.at ? `${d.at} · ${d.by ?? ''}` : ''],
      [],
      ['Exigence', 'Référence', 'Échéance', 'Statut', 'Détail'],
      ...checks.map((c) => [c.label, c.ref, fdate(c.from), STATUS[c.status].label, c.detail]),
    ];
    const ws1 = XLSX.utils.aoa_to_sheet(head);
    ws1['!cols'] = [{ wch: 70 }, { wch: 22 }, { wch: 14 }, { wch: 14 }, { wch: 60 }];
    XLSX.utils.book_append_sheet(wb, ws1, 'Synthèse');
    const ws2 = XLSX.utils.aoa_to_sheet([
      ['Niveau', 'Composant', 'Matériau', 'Poids (g)', 'Contenu recyclé (%)', 'Objectif 2030 (%)', 'Classe de recyclabilité', 'Réutilisable'],
      ...comps.map((c) => [
        PPWR_LEVELS[c.level],
        c.name,
        c.material,
        c.weightG ?? '',
        c.recycledPct ?? '',
        recycledTarget(c.material, !!d.foodContact) ?? '',
        c.grade ?? '',
        c.reusable ? 'oui' : 'non',
      ]),
    ]);
    ws2['!cols'] = [{ wch: 34 }, { wch: 28 }, { wch: 24 }, { wch: 10 }, { wch: 18 }, { wch: 16 }, { wch: 20 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Composants');
    const ws3 = XLSX.utils.aoa_to_sheet([['Matériau', 'Poids par unité vendue (g)'], ...byMat.map((m) => [m.material, m.g]), ['Total', Math.round(totalG * 100) / 100]]);
    ws3['!cols'] = [{ wch: 30 }, { wch: 26 }];
    XLSX.utils.book_append_sheet(wb, ws3, 'Déclaration REP');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const r = await saveBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${p.ref}_PPWR.xlsx`);
    if (r === 'unavailable') toast('Téléchargement non disponible dans cette vue.');
  }

  const groups = PPWR_DEADLINES.map((dl) => ({ ...dl, items: checks.filter((c) => c.from === dl.date) }));
  const docItems = (d.docs ?? []).map((x) => ({
    key: x.id,
    group: x.docType,
    name: x.name,
    sub: x.uploadedBy,
    type: x.type,
    size: x.size,
    at: x.uploadedAt,
    load: async () => (await import('../lib/files')).getBlob(x.id).catch(() => undefined),
  }));
  const missingDocs = (['Déclaration UE de conformité', 'Documentation technique', 'Déclaration fournisseur (matériaux & substances)'] as const).filter(
    (t) => !(d.docs ?? []).some((x) => x.docType === t),
  );

  return (
    <div className="ppwr">
      {/* En-tête : où en est-on, échéance par échéance */}
      <div className="card ppwr-hero">
        <div className="ppwr-hero-l">
          <div className="ppwr-kicker">
            <Recycle size={16} /> PPWR · règlement (UE) 2025/40 emballages
          </div>
          <h2>
            {blocking.length ? (
              <>
                <AlertTriangle size={22} className="red" /> {blocking.length} point{blocking.length > 1 ? 's' : ''} non conforme{blocking.length > 1 ? 's' : ''}
              </>
            ) : now.ok === now.total ? (
              <>
                <CheckCircle2 size={22} className="green" /> Conforme aux exigences en vigueur
              </>
            ) : (
              <>{now.total - now.ok} exigence(s) en vigueur à compléter</>
            )}
          </h2>
          <p className="muted small">En vigueur depuis le 12 août 2026. {d.at ? `Dernière mise à jour ${fdate(d.at.slice(0, 10))} par ${d.by}.` : 'Fiche emballage pas encore renseignée.'}</p>
          <div className="ppwr-actions">
            <button type="button" className="btn" onClick={() => void exportXlsx()}>
              <FileSpreadsheet size={16} /> Exporter le dossier PPWR
            </button>
          </div>
        </div>
        <div className="ppwr-steps">
          {progress.map((g, i) => (
            <div key={g.date} className={`ppwr-step ${g.ko ? 'ko' : g.pct === 100 ? 'ok' : ''} ${g.date <= TODAY ? 'now' : ''}`} aria-label={`Échéance ${g.label}`}>
              <div className="ppwr-ring" style={{ ['--p' as string]: `${g.pct}` }}>
                <b>{g.pct}%</b>
              </div>
              <div>
                <b>{g.label}</b>
                <small>{i === 0 ? 'en vigueur' : 'à préparer'}</small>
                <small className="muted">
                  {g.ok}/{g.total} conformes{g.ko ? ` · ${g.ko} non conforme(s)` : ''}
                </small>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="ppwr-grid">
        <Section title="Rôle de JONAS" icon={<Building2 size={18} />} sub="Qui porte les obligations">
          <div className="ppwr-roles" role="radiogroup" aria-label="Rôle de JONAS">
            {(Object.keys(PPWR_ROLES) as PpwrRole[]).map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={d.role === r}
                className={`ppwr-role ${d.role === r ? 'on' : ''}`}
                disabled={ro}
                onClick={() => put({ role: r }, `rôle : ${PPWR_ROLES[r].label}`)}
              >
                <b>{PPWR_ROLES[r].label}</b>
                <small>{PPWR_ROLES[r].hint}</small>
              </button>
            ))}
          </div>
          <label className="ppwr-check">
            <input
              type="checkbox"
              checked={!!d.foodContact}
              disabled={ro}
              onChange={(e) => put({ foodContact: e.target.checked }, e.target.checked ? 'contact alimentaire' : 'pas de contact alimentaire')}
            />
            <span>
              <b>Emballage en contact avec des aliments</b>
              <small className="muted">Active le contrôle PFAS et les objectifs de contenu recyclé « sensible au contact »</small>
            </span>
          </label>
        </Section>

        <Section title="Producteur (REP)" icon={<Leaf size={18} />} sub="Commun à tous les produits">
          <CompanyForm ro={ro} />
        </Section>
      </div>

      <Section
        title="Composants d’emballage"
        icon={<Layers size={18} />}
        sub="Un composant par élément : boîte, blister, film, étiquette, notice, calage, carton de transport…"
        action={
          !ro && (
            <div className="ppwr-quick">
              <button type="button" className="btn sm" onClick={() => addComp({ name: 'Boîte', material: 'Carton / papier' })}>
                <Plus size={14} /> Boîte carton
              </button>
              <button type="button" className="btn sm" onClick={() => addComp({ name: 'Film / sachet', material: 'Plastique PEBD' })}>
                <Plus size={14} /> Film plastique
              </button>
              <button type="button" className="btn sm" onClick={() => addComp({ level: 'transport', name: 'Carton de transport', material: 'Carton ondulé', weightG: cartonG })}>
                <Plus size={14} /> Carton de transport
              </button>
              <button type="button" className="btn sm primary" onClick={() => addComp({})}>
                <Plus size={14} /> Composant
              </button>
            </div>
          )
        }
      >
        {comps.length ? (
          <div className="ppwr-table-wrap">
            <table className="tbl ppwr-table">
              <thead>
                <tr>
                  <th>Niveau</th>
                  <th>Composant</th>
                  <th>Matériau</th>
                  <th className="num">Poids (g)</th>
                  <th className="num">Recyclé</th>
                  <th>Classe recyclabilité</th>
                  <th>Réutilisable</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {comps.map((c, i) => {
                  const target = recycledTarget(c.material, !!d.foodContact);
                  const low = target !== null && (c.recycledPct ?? 0) < target;
                  return (
                    <tr key={c.id}>
                      <td>
                        <select aria-label={`Niveau ${i + 1}`} value={c.level} disabled={ro} onChange={(e) => setComp(c.id, { level: e.target.value as PpwrLevel }, 'niveau du composant')}>
                          {(Object.keys(PPWR_LEVELS) as PpwrLevel[]).map((l) => (
                            <option key={l} value={l}>
                              {PPWR_LEVELS[l]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          key={c.name}
                          aria-label={`Composant ${i + 1}`}
                          defaultValue={c.name}
                          placeholder="ex. boîte"
                          disabled={ro}
                          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                          onBlur={(e) => e.target.value.trim() !== c.name && setComp(c.id, { name: e.target.value.trim() }, 'composant renommé')}
                        />
                      </td>
                      <td>
                        <select
                          aria-label={`Matériau ${i + 1}`}
                          value={c.material}
                          disabled={ro}
                          className={c.material ? '' : 'ppwr-missing'}
                          onChange={(e) => setComp(c.id, { material: e.target.value }, 'matériau')}
                        >
                          <option value="">— choisir —</option>
                          {PPWR_MATERIALS.map((m) => (
                            <option key={m}>{m}</option>
                          ))}
                        </select>
                      </td>
                      <td className="num">
                        <NumIn label={`Poids ${i + 1}`} value={c.weightG} disabled={ro} onSave={(n) => setComp(c.id, { weightG: n }, 'poids du composant')} width={86} />
                      </td>
                      <td className="num">
                        <NumIn label={`Recyclé ${i + 1}`} value={c.recycledPct} disabled={ro} suffix="%" onSave={(n) => setComp(c.id, { recycledPct: n }, 'contenu recyclé')} width={76} />
                        {target !== null && <small className={`ppwr-target ${low ? 'ko' : 'ok'}`}>objectif 2030 : {target} %</small>}
                      </td>
                      <td>
                        <select
                          aria-label={`Classe ${i + 1}`}
                          value={c.grade ?? ''}
                          disabled={ro}
                          className={c.grade === 'D' || c.grade === 'E' ? 'ppwr-bad' : ''}
                          onChange={(e) => setComp(c.id, { grade: e.target.value as PpwrGrade | '' }, 'classe de recyclabilité')}
                        >
                          <option value="">à évaluer</option>
                          {(Object.keys(PPWR_GRADES) as PpwrGrade[]).map((g) => (
                            <option key={g} value={g}>
                              {PPWR_GRADES[g]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="center">
                        <input type="checkbox" aria-label={`Réutilisable ${i + 1}`} checked={!!c.reusable} disabled={ro} onChange={(e) => setComp(c.id, { reusable: e.target.checked }, 'réemploi')} />
                      </td>
                      <td>
                        {!ro && (
                          <button
                            type="button"
                            className="icon-btn danger-ico"
                            aria-label={`Retirer le composant ${i + 1}`}
                            onClick={() => put({ components: comps.filter((x) => x.id !== c.id) }, 'composant retiré')}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="docs-empty">
            <Package size={28} />
            <span>Aucun composant. Ajoutez la boîte, les films, les étiquettes et le carton de transport, avec leur matériau et leur poids.</span>
          </div>
        )}
        {byMat.length > 0 && (
          <div className="ppwr-rep" aria-label="Poids par matériau">
            <div className="ppwr-rep-total">
              <small>Emballage par unité vendue</small>
              <b>{dec(totalG, 1)} g</b>
              <small className="muted">dont plastique {dec(plasticG, 1)} g</small>
            </div>
            {byMat.map((m) => (
              <div key={m.material} className="ppwr-rep-m">
                <span>{m.material}</span>
                <b>{dec(m.g, 2)} g</b>
                <i style={{ width: `${totalG ? Math.max(3, (m.g / totalG) * 100) : 0}%` }} className={isPlastic(m.material) ? 'pl' : ''} />
              </div>
            ))}
            <small className="muted ppwr-rep-note">Poids à déclarer à l’éco-organisme. Le carton de transport est réparti sur les {p.pcb} pièces qu’il contient.</small>
          </div>
        )}
      </Section>

      <div className="ppwr-grid">
        <Section title="Substances" icon={<FlaskConical size={18} />} sub="Article 5 — en vigueur">
          <div className="ppwr-q">
            <div>
              <b>Métaux lourds</b>
              <small className="muted">Plomb + cadmium + mercure + chrome VI ≤ 100 mg/kg</small>
            </div>
            <Answer label="Métaux lourds" value={d.heavyMetals} disabled={ro} onChange={(v) => put({ heavyMetals: v }, 'métaux lourds')} />
            <NumIn label="Métaux lourds mesurés" value={d.heavyMetalsMgKg} disabled={ro} suffix="mg/kg" onSave={(n) => put({ heavyMetalsMgKg: n }, 'mesure des métaux lourds')} width={110} />
          </div>
          <div className={`ppwr-q ${d.foodContact ? '' : 'off'}`}>
            <div>
              <b>PFAS</b>
              <small className="muted">{d.foodContact ? '25 ppb par PFAS · 250 ppb en somme · 50 ppm de fluor total' : 'Seulement pour un emballage en contact alimentaire'}</small>
            </div>
            <Answer label="PFAS" value={d.pfas} disabled={ro || !d.foodContact} onChange={(v) => put({ pfas: v }, 'PFAS')} />
          </div>
          <div className="ppwr-q">
            <div>
              <b>Substances préoccupantes (REACH / SVHC)</b>
              <small className="muted">Présence réduite au minimum, déclarée par le fournisseur</small>
            </div>
            <Answer label="Substances préoccupantes" value={d.svhc} disabled={ro} onChange={(v) => put({ svhc: v }, 'substances préoccupantes')} />
          </div>
        </Section>

        <Section title="Conception" icon={<Package size={18} />} sub="Articles 10, 24 et 25 — 1er janvier 2030">
          <div className="ppwr-q">
            <div>
              <b>Minimisation</b>
              <small className="muted">Poids et volume au minimum, sans double paroi ni faux fond</small>
            </div>
            <Answer label="Minimisation" value={d.minimised} disabled={ro} onChange={(v) => put({ minimised: v }, 'minimisation')} />
          </div>
          <div className="ppwr-q">
            <div>
              <b>Taux d’espace vide</b>
              <small className="muted">≤ 50 % pour l’emballage groupé, de transport ou e-commerce</small>
            </div>
            <NumIn
              label="Taux d’espace vide"
              value={d.emptySpacePct ?? undefined}
              disabled={ro || d.emptySpacePct === null}
              suffix="%"
              onSave={(n) => put({ emptySpacePct: n }, 'taux d’espace vide')}
              width={90}
            />
            <label className="ppwr-inline">
              <input
                type="checkbox"
                checked={d.emptySpacePct === null}
                disabled={ro}
                onChange={(e) => put({ emptySpacePct: e.target.checked ? null : undefined }, e.target.checked ? 'espace vide : non concerné' : 'espace vide à mesurer')}
              />
              non concerné
            </label>
          </div>
          <div className="ppwr-q col">
            <div>
              <b>Format d’emballage (annexe V)</b>
              <small className="muted">Formats interdits à partir de 2030</small>
            </div>
            <select
              aria-label="Format d’emballage"
              value={d.restricted === undefined ? '?' : d.restricted}
              disabled={ro}
              onChange={(e) => put({ restricted: e.target.value === '?' ? undefined : e.target.value }, 'format d’emballage')}
            >
              <option value="?">— à vérifier —</option>
              <option value="">Aucun format interdit</option>
              {PPWR_RESTRICTED.map((r) => (
                <option key={r} value={r}>
                  Interdit : {r}
                </option>
              ))}
            </select>
          </div>
        </Section>
      </div>

      <div className="ppwr-grid">
        <Section title="Marquage" icon={<Tag size={18} />} sub="Ce qui doit figurer sur l’emballage">
          {(Object.keys(PPWR_MARKS) as PpwrMark[]).map((k) => (
            <label key={k} className="ppwr-check">
              <input
                type="checkbox"
                checked={!!d.marks?.[k]}
                disabled={ro}
                onChange={(e) => put({ marks: { ...d.marks, [k]: e.target.checked } }, `${PPWR_MARKS[k].label} ${e.target.checked ? 'présent' : 'absent'}`)}
              />
              <span>
                <b>{PPWR_MARKS[k].label}</b>
                <small className="muted">
                  {PPWR_MARKS[k].hint} · {PPWR_MARKS[k].from === '2026-08-12' ? 'en vigueur' : `à partir du ${fdate(PPWR_MARKS[k].from)}`}
                </small>
              </span>
            </label>
          ))}
        </Section>

        <Section
          title="Documents PPWR"
          icon={<FileCheck2 size={18} />}
          sub={missingDocs.length ? `Manquant : ${missingDocs.join(' · ')}` : 'Documents obligatoires joints'}
          action={
            !ro && (
              <div className="ppwr-up">
                <select aria-label="Type de document PPWR" value={docType} onChange={(e) => setDocType(e.target.value)}>
                  {PPWR_DOC_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
                <button type="button" className="btn sm primary" disabled={busy} onClick={() => fileRef.current?.click()}>
                  <Upload size={14} /> Joindre
                </button>
                <input ref={fileRef} type="file" multiple hidden aria-label="Fichier PPWR" onChange={(e) => void upload(e.target.files)} />
              </div>
            )
          }
        >
          <DocList
            items={docItems}
            empty="Joignez la déclaration UE de conformité, la documentation technique, la déclaration du fournisseur et les rapports d’essai."
            onRemove={ro ? undefined : (x) => dispatch({ type: 'removePpwrDoc', productId: p.id, docId: x.key })}
          />
        </Section>
      </div>

      <Section title="Check-list de conformité" icon={<CheckCircle2 size={18} />} sub="Calculée à partir de la fiche, échéance par échéance">
        {groups.map((g) => (
          <div key={g.date} className="ppwr-cl">
            <div className="ppwr-cl-h">
              <b>{g.label}</b>
              <small className="muted">{g.what}</small>
            </div>
            {g.items.map((c) => (
              <CheckRow key={c.id} c={c} />
            ))}
          </div>
        ))}
      </Section>

      <Section title="Notes" icon={<Tag size={18} />}>
        <textarea
          key={d.notes ?? ''}
          className="ppwr-notes"
          aria-label="Notes PPWR"
          placeholder="Échanges avec le fournisseur, essais en cours, plan d’action…"
          defaultValue={d.notes ?? ''}
          disabled={ro}
          onBlur={(e) => e.target.value !== (d.notes ?? '') && put({ notes: e.target.value }, 'notes')}
        />
      </Section>
    </div>
  );
}

function CheckRow({ c }: { c: PpwrCheck }) {
  const st = STATUS[c.status];
  return (
    <div className={`ppwr-row ${st.cls}`}>
      <span className="ppwr-ico">{st.icon}</span>
      <span className="ppwr-row-t">
        <b>{c.label}</b>
        <small className="muted">
          {c.ref} · {c.detail}
        </small>
      </span>
      <span className={`ppwr-badge ${st.cls}`}>{st.label}</span>
    </div>
  );
}

/** UID REP, éco-organisme, registre des producteurs : réglages de l'entreprise */
function CompanyForm({ ro }: { ro: boolean }) {
  const { state, dispatch } = useStore();
  const c = state.settings.ppwr ?? {};
  const save = (k: keyof typeof c, v: string) => {
    if (v.trim() === (c[k] ?? '')) return;
    dispatch({ type: 'setPpwrCompany', company: { ...c, [k]: v } });
    toast('PPWR : données producteur enregistrées');
  };
  const field = (k: keyof typeof c, label: string, ph: string, hint: string) => (
    <label className="ppwr-field">
      <span>{label}</span>
      <input
        key={c[k] ?? ''}
        aria-label={label}
        defaultValue={c[k] ?? ''}
        placeholder={ph}
        disabled={ro}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        onBlur={(e) => save(k, e.target.value)}
      />
      <small className="muted">{hint}</small>
    </label>
  );
  return (
    <div className="ppwr-company">
      {field('uid', 'Identifiant unique (UID) emballages', 'FR000000_01XXXX', 'Délivré par l’ADEME (SYDEREP) à l’adhésion à l’éco-organisme')}
      {field('ecoOrganisme', 'Éco-organisme emballages', 'ex. Citeo, Léko', 'Contribution REP sur les emballages ménagers')}
      {field('registry', 'Registres producteurs autres pays (art. 44)', 'ex. BE: …, DE: LUCID …', 'Si JONAS vend directement dans d’autres pays de l’UE')}
    </div>
  );
}
