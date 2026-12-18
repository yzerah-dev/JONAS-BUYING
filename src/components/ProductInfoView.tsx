import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { CONTAINER_CAPACITY, REAPPRO_TYPES, reapproLabel } from '../data/types';
import { Boxes, FlaskConical, IdCard, MonitorSmartphone, Plus, Tags, Trash2 } from 'lucide-react';
import { DisplayForm } from './DisplayPane';
import {
  brandOf,
  canEditProduct,
  currentUser,
  familleOptions,
  isProvisionalRef,
  listValues,
  sousFamilleOptions,
  sousSousFamilleOptions,
  productPatchErrors,
  purchasePrice,
  useStore,
  useAuth,
  trackStatus,
  PACK_TRACK_LABELS,
} from '../data/store';
import { DEV_STAGES, type Brand, type Currency, type Product, type ProductPatch } from '../data/types';
import { dec, fdate, money, num } from '../lib/format';
import { brandFor } from '../lib/productSheet';
import { PackPill } from './ui';
import { toast } from './ui-shared';

/** Valeur à compléter : vide, ou valeur d'attente posée à la création */
const missing = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && ['', 'à préciser', 'à définir'].includes(v.trim().toLowerCase()));
const NEW = '__autre__';
const toNum = (v: string) => Number(v.replace(',', '.').replace(/\s/g, ''));
const r4 = (n: number) => Math.round(n * 10000) / 10000;

interface Common {
  label: string;
  big?: boolean;
  wide?: boolean;
  optional?: boolean;
  hint?: ReactNode;
}

/** Champ en lecture seule */
function Field({ label, value, big, wide, optional, hint }: Common & { value: ReactNode }) {
  const empty = missing(value);
  return (
    <div className={`pi-field ${wide ? 'wide' : ''}`}>
      <div className="pi-label">{label}</div>
      <div className={`pi-value ${big ? 'big' : ''}`}>{empty ? optional ? <span className="muted">—</span> : <span className="pi-todo">À compléter</span> : value}</div>
      {hint && <div className="pi-hint">{hint}</div>}
    </div>
  );
}

/**
 * Champ modifiable sur place : texte, nombre ou date (enregistré en quittant le champ ou par Entrée, Échap annule),
 * liste déroulante (enregistrée au choix ; « Autre… » pour une nouvelle valeur).
 */
function Edit({
  id,
  label,
  value,
  kind = 'text',
  options = [],
  labels,
  allowNew = true,
  onSave,
  big,
  wide,
  optional,
  hint,
}: Common & {
  id: string;
  value: string;
  kind?: 'text' | 'num' | 'date' | 'list';
  options?: string[];
  /** Libellés affichés des options (sinon la valeur) */
  labels?: Record<string, string>;
  allowNew?: boolean;
  onSave: (v: string) => boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const [custom, setCustom] = useState(false);
  // Valeur changée ailleurs (autre utilisateur, import) : on la reprend
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  const commit = (v: string) => {
    setCustom(false);
    if (v.trim() === value.trim()) return setDraft(value);
    if (!v.trim() && !optional) {
      toast(`${label} : valeur obligatoire`);
      return setDraft(value);
    }
    if (!onSave(v.trim())) setDraft(value);
  };
  const todo = missing(draft) && !optional;
  const cls = `input pi-input ${big ? 'big' : ''} ${todo ? 'todo' : ''}`;
  const keys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
    if (e.key === 'Escape') {
      setDraft(value);
      setCustom(false);
    }
  };
  let control: ReactNode;
  if (kind === 'list' && !custom) {
    const opts = options.includes(draft) || !draft ? options : [draft, ...options];
    control = (
      <select
        id={id}
        className={cls}
        value={draft}
        onChange={(e) => {
          if (e.target.value === NEW) {
            setCustom(true);
            setDraft('');
          } else {
            setDraft(e.target.value);
            commit(e.target.value);
          }
        }}
      >
        {(!draft || optional) && <option value="">{optional ? '—' : 'À compléter'}</option>}
        {opts.map((o) => (
          <option key={o} value={o}>
            {labels?.[o] ?? o}
          </option>
        ))}
        {allowNew && <option value={NEW}>➕ Autre… (nouvelle valeur)</option>}
      </select>
    );
  } else {
    control = (
      <input
        id={id}
        className={cls}
        autoFocus={custom}
        type={kind === 'date' ? 'date' : 'text'}
        inputMode={kind === 'num' ? 'decimal' : undefined}
        placeholder={custom ? 'Nouvelle valeur' : optional ? '—' : 'À compléter'}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={keys}
      />
    );
  }
  return (
    <div className={`pi-field ${wide ? 'wide' : ''}`}>
      <label className="pi-label" htmlFor={id}>
        {label}
      </label>
      {control}
      {hint && <div className="pi-hint">{hint}</div>}
    </div>
  );
}

/** Sélecteur de teinte : enregistré quand le nuancier se ferme (événement « change » natif) */
function ColorPick({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const cb = useRef(onPick);
  useEffect(() => {
    cb.current = onPick;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = () => cb.current(el.value);
    el.addEventListener('change', h);
    return () => el.removeEventListener('change', h);
  }, []);
  return <input ref={ref} type="color" aria-label="Teinte" defaultValue={value} key={value} />;
}

function Block({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="card pi-block" aria-label={title}>
      <h3 className="pi-title">
        <span className="pi-ic">{icon}</span> {title}
      </h3>
      <div className="pi-grid">{children}</div>
    </section>
  );
}

/** Display (PLV) du produit : ajout, modification, retrait ; fichiers et validations dans « Design & Pack » */
function DisplayField({ p }: { p: Product }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const d = p.display;
  const canSet = auth.allowed({ type: 'setDisplay', productId: p.id, display: { type: 'x' } });
  const canRemove = !!d && auth.allowed({ type: 'setDisplay', productId: p.id, display: null });
  const st = d ? trackStatus(p, 'display').status : undefined;
  return (
    <div className="pi-field wide pi-display" aria-label="Display (PLV)">
      <div className="pi-label">Display (PLV)</div>
      <div className="pi-value">
        {d ? (
          <span className="pi-dsp">
            <MonitorSmartphone size={18} />
            <b>
              {d.type}
              {d.qty ? ` × ${d.qty}` : ''}
            </b>
            {d.pcsPerDisplay ? <span className="muted">{d.pcsPerDisplay} pcs / display</span> : null}
            {d.note ? <span className="muted">{d.note}</span> : null}
            {st && <span className={`dsp-st ${st}`}>{PACK_TRACK_LABELS[st].replace('Pack', 'Display')}</span>}
            {canSet && !open && (
              <button type="button" className="btn sm" onClick={() => setOpen(true)}>
                Modifier
              </button>
            )}
            {canRemove && (
              <button
                type="button"
                className="icon-btn danger-ico"
                aria-label="Retirer le display"
                title="Retirer le display"
                onClick={() => {
                  if (!window.confirm(`Retirer le display de ${p.ref} ?`)) return;
                  dispatch({ type: 'setDisplay', productId: p.id, display: null });
                  toast('Display retiré');
                }}
              >
                <Trash2 size={16} />
              </button>
            )}
          </span>
        ) : open ? (
          <span className="muted">Nouveau display : choisissez le type ci-dessous</span>
        ) : canSet ? (
          <button type="button" className="btn sm" onClick={() => setOpen(true)}>
            <Plus size={14} /> Ajouter un display (PLV)
          </button>
        ) : (
          <span className="muted">Pas de display</span>
        )}
      </div>
      {open && <DisplayForm p={p} onDone={() => setOpen(false)} />}
      <div className="pi-hint">{d ? 'Die cut, fichier fini et validations : onglet « Design & Pack »' : 'Présentoir, box PDV, palette display… même circuit que le pack'}</div>
    </div>
  );
}

/** Onglet « Informations produit » : toute la fiche en grand, modifiable directement (Pilote, Direction, acheteurs) */
export default function ProductInfoView({ product: p }: { product: Product }) {
  const { state, dispatch } = useStore();
  const edit = canEditProduct(currentUser(state));
  const pa = purchasePrice(state, p.id);
  const supplier = state.suppliers.find((s) => s.id === p.supplierId);
  const brand = brandOf(state.brands, p.brandId);
  const perCtn = Math.floor(CONTAINER_CAPACITY['40HC'] / p.cbmCarton);
  const checks = [p.name, p.ref, p.ean, p.supplierRef, p.rayon, p.collection, p.gender, p.material, p.pack.type, p.pack.designer, p.nextAction];
  const todo = checks.filter(missing).length;
  const pct = Math.round(((checks.length - todo) / checks.length) * 100);
  const designers = state.users.filter((u) => u.role === 'designer' && u.designerName).map((u) => u.designerName!);

  /** Enregistre un champ ; refusé (réf. déjà prise, EAN invalide…) : message et valeur d'avant */
  const save = (label: string, patch: ProductPatch, brands: Brand[] = []) => {
    const items = [{ productId: p.id, patch }];
    const errs = productPatchErrors(state, items, brands);
    if (errs.length) {
      toast(errs[0]);
      return false;
    }
    dispatch({ type: 'updateProducts', items, brands, source: 'fiche' });
    toast(`${label} enregistré(e)`);
    return true;
  };
  const text = (k: 'name' | 'ref' | 'ean' | 'supplierRef' | 'nextAction' | 'devDeadline' | 'artworkDeadline', label: string) => (v: string) =>
    save(label, { [k]: k === 'ref' || k === 'supplierRef' ? v.toUpperCase() : k === 'ean' ? v.replace(/\s/g, '') : v });
  const list =
    (k: 'univers' | 'rayon' | 'famille' | 'sousFamille' | 'sousSousFamille' | 'collection' | 'saison' | 'gamme' | 'gender' | 'material' | 'sizes' | 'packType' | 'designer', label: string) =>
    (v: string) =>
      save(label, { [k]: v });
  /** Dimension du carton : les 3 connues → CBM carton recalculé */
  const dim = (k: 'cartonL' | 'cartonW' | 'cartonH' | 'cartonKg', label: string) => (v: string) => {
    const n = toNum(v);
    if (!Number.isFinite(n) || n <= 0) {
      toast(`${label} : nombre illisible`);
      return false;
    }
    const next = { cartonL: p.cartonL, cartonW: p.cartonW, cartonH: p.cartonH, [k]: n };
    const cbm = k !== 'cartonKg' && next.cartonL && next.cartonW && next.cartonH ? Math.round(((next.cartonL * next.cartonW * next.cartonH) / 1e6) * 10000) / 10000 : undefined;
    // Volume qui change de plus de 5 % : effet sur les commandes en cours et le plan de chargement, à confirmer
    if (cbm && p.cbmCarton > 0 && Math.abs(cbm - p.cbmCarton) / p.cbmCarton > 0.05) {
      const open = state.proformas.filter((pf) => !['en_transit', 'arrive'].includes(pf.status) && pf.lines.some((l) => l.productId === p.id));
      if (
        !window.confirm(
          `Le CBM carton passe de ${dec(p.cbmCarton, 3)} à ${dec(cbm, 3)} m³ (${Math.round(((cbm - p.cbmCarton) / p.cbmCarton) * 100)} %).${open.length ? ` Commandes en cours touchées : ${open.map((x) => x.id).join(', ')} (volume et plan de chargement à revoir).` : ''} Confirmer ?`,
        )
      )
        return false;
    }
    return save(label, { [k]: n, ...(cbm ? { cbmCarton: cbm } : {}) });
  };
  const netCtn = p.weight && p.pcb ? p.weight * p.pcb : 0;
  /** Poids net carton saisi → poids net produit = net carton ÷ PCB */
  const netCarton = (v: string) => {
    const n = toNum(v);
    if (!Number.isFinite(n) || n <= 0 || !p.pcb) {
      toast(!p.pcb ? 'Poids net carton : renseignez d’abord le PCB' : 'Poids net carton : nombre illisible');
      return false;
    }
    return save('Poids net carton', { weight: Math.round((n / p.pcb) * 100000) / 100000 });
  };
  const number = (k: 'pcb' | 'weight' | 'cbmCarton' | 'targetQty', label: string) => (v: string) => {
    const n = toNum(v);
    if (!Number.isFinite(n)) {
      toast(`${label} : nombre illisible`);
      return false;
    }
    return save(label, { [k]: k === 'pcb' || k === 'targetQty' ? Math.round(n) : n });
  };

  const ro = !edit;
  return (
    <div className="pi-view">
      <div className="pi-head card">
        <div className={`pi-ring ${todo ? 'warn' : 'ok'}`} style={{ '--pct': `${pct}%` } as CSSProperties} aria-hidden>
          <span>{pct} %</span>
        </div>
        <div>
          <div className="pi-label">Fiche produit</div>
          <div className={`pi-complete ${todo ? 'warn' : 'ok'}`}>{todo ? `Fiche complète à ${pct} % — ${todo} champ(s) à compléter` : 'Fiche complète'}</div>
        </div>
        <div className="grow" />
        {edit && <span className="muted small">Cliquez sur un champ pour le modifier : il s'enregistre dès que vous le quittez.</span>}
      </div>

      <div className="pi-blocks">
        <Block title="Identification" icon={<IdCard size={20} />}>
          {ro ? <Field label="Désignation" value={p.name} big wide /> : <Edit id="pi-name" label="Désignation" value={p.name} onSave={text('name', 'Désignation')} big wide />}
          {ro ? (
            <Field label="Ancienne réf." value={p.oldRef} big optional />
          ) : (
            <Edit id="pi-oldRef" label="Ancienne réf." value={p.oldRef ?? ''} onSave={(v) => save('Ancienne réf.', { oldRef: v.toUpperCase() })} big optional />
          )}
          {ro ? (
            <Field label="Réf. JONAS" value={isProvisionalRef(p.ref) ? '' : p.ref} big />
          ) : (
            <Edit id="pi-ref" label="Réf. JONAS" value={isProvisionalRef(p.ref) ? '' : p.ref} onSave={text('ref', 'Réf. JONAS')} big />
          )}
          {ro ? (
            <Field label="Réf. fournisseur" value={p.supplierRef} big />
          ) : (
            <Edit id="pi-supplierRef" label="Réf. fournisseur" value={p.supplierRef ?? ''} onSave={text('supplierRef', 'Réf. fournisseur')} big />
          )}
          {ro ? (
            <Field label="Gencode TCI (EAN)" value={p.ean && <span className="mono">{p.ean}</span>} big />
          ) : (
            <Edit id="pi-ean" label="Gencode TCI (EAN)" value={p.ean} onSave={text('ean', 'Gencode TCI')} big />
          )}
          {ro ? <Field label="Couleur" value={p.color} optional /> : <Edit id="pi-color" label="Couleur" value={p.color ?? ''} onSave={(v: string) => save('Couleur', { color: v })} optional />}
          <div className="pi-field">
            <label className="pi-label" htmlFor="pi-pantone">
              N° Pantone
            </label>
            <div className="pi-pantone">
              <label className="pi-swatch" style={{ background: p.colorHex || '#fff' }} title={ro ? undefined : 'Choisir la teinte affichée'}>
                {!ro && <ColorPick value={p.colorHex || '#ffffff'} onPick={(v) => save('Teinte', { colorHex: v })} />}
              </label>
              {ro ? (
                <span className="pi-value">{p.pantone || '—'}</span>
              ) : (
                <Edit id="pi-pantone" label="N° Pantone" value={p.pantone ?? ''} onSave={(v: string) => save('N° Pantone', { pantone: v })} optional />
              )}
            </div>
            <div className="pi-hint">ex. PMS 186 C · cliquez sur la pastille pour la teinte</div>
          </div>
          {/* Fournisseur : celui de la fiche (la proforma appartient déjà à ce fournisseur), pas de choix ici */}
          <Field label="Fournisseur" value={supplier?.name} />
        </Block>

        <Block title="Classement" icon={<Tags size={20} />}>
          {ro ? (
            <Field label="Marque" value={brand.tagline ? `${brand.name} ${brand.tagline}` : brand.name} big />
          ) : (
            <Edit
              id="pi-brand"
              label="Marque"
              kind="list"
              value={brand.name}
              options={[...new Set(['JONAS', ...state.brands.map((b) => b.name)])]}
              onSave={(v) => {
                const b = brandFor(state.brands, v);
                return save('Marque', { brandId: b.id }, state.brands.some((x) => x.id === b.id) || b.id === 'jonas' ? [] : [b]);
              }}
              big
            />
          )}
          {(
            [
              ['univers', 'Univers', p.univers ?? ''],
              ['rayon', 'Rayon', p.rayon],
              ['famille', 'Famille', p.famille ?? ''],
              ['sousFamille', 'Sous-famille', p.sousFamille ?? ''],
              ['sousSousFamille', 'Sous-sous-famille', p.sousSousFamille ?? ''],
              ['collection', 'Collection', p.collection],
              ['saison', 'Saison', p.saison ?? ''],
              ['gamme', 'Gamme', p.gamme ?? ''],
              ['gender', 'Genre', p.gender],
              ['material', 'Matière', p.material],
            ] as const
          ).map(([k, label, v]) => {
            // Nouveaux champs de classification : facultatifs (comptés « à compléter » seulement s'ils sont vides partout)
            const optional = k === 'univers' || k === 'famille' || k === 'sousFamille' || k === 'sousSousFamille' || k === 'saison' || k === 'gamme';
            return ro ? (
              <Field key={k} label={label} value={v} big optional={optional} />
            ) : (
              <Edit
                key={
                  k === 'famille'
                    ? `${k}-${p.rayon}`
                    : k === 'sousFamille'
                      ? `${k}-${p.rayon}-${p.famille ?? ''}`
                      : k === 'sousSousFamille'
                        ? `${k}-${p.rayon}-${p.famille ?? ''}-${p.sousFamille ?? ''}`
                        : k
                }
                id={`pi-${k}`}
                label={label}
                kind="list"
                value={v}
                // Famille : celles du rayon ; sous-famille : celles de la famille
                options={
                  k === 'famille'
                    ? familleOptions(state, p.rayon)
                    : k === 'sousFamille'
                      ? sousFamilleOptions(state, p.rayon, p.famille ?? '')
                      : k === 'sousSousFamille'
                        ? sousSousFamilleOptions(state, p.rayon, p.famille ?? '', p.sousFamille ?? '')
                        : listValues(state, k)
                }
                onSave={
                  k === 'rayon'
                    ? (val: string) =>
                        familleOptions(state, val).includes(p.famille ?? '') ? save(label, { rayon: val }) : save(label, { rayon: val, famille: '', sousFamille: '', sousSousFamille: '' })
                    : k === 'famille'
                      ? (val: string) =>
                          sousFamilleOptions(state, p.rayon, val).includes(p.sousFamille ?? '') ? save(label, { famille: val }) : save(label, { famille: val, sousFamille: '', sousSousFamille: '' })
                      : k === 'sousFamille'
                        ? (val: string) =>
                            sousSousFamilleOptions(state, p.rayon, p.famille ?? '', val).includes(p.sousSousFamille ?? '')
                              ? save(label, { sousFamille: val })
                              : save(label, { sousFamille: val, sousSousFamille: '' })
                        : list(k, label)
                }
                big
                optional={optional}
              />
            );
          })}
          {ro ? (
            <Field label="Codification (type réappro X3)" value={p.reappro ? reapproLabel(p.reappro) : ''} big optional wide />
          ) : (
            <Edit
              id="pi-reappro"
              label="Codification (type réappro X3)"
              kind="list"
              value={p.reappro ?? ''}
              options={REAPPRO_TYPES.map((t) => t.code)}
              labels={Object.fromEntries(REAPPRO_TYPES.map((t) => [t.code, reapproLabel(t.code)]))}
              allowNew={false}
              onSave={(v: string) => save('Codification', { reappro: v })}
              big
              optional
              wide
              hint="Enseigne 3 · Scenter — correspondance type rav entre parenthèses"
            />
          )}
        </Block>

        <Block title="Achat & conditionnement" icon={<Boxes size={20} />}>
          {ro ? (
            <Field label="PA unitaire" value={money(pa.price, pa.currency)} big hint={pa.from ? `d'après la proforma ${pa.from}` : p.paSupplier ? 'saisi sur la fiche' : 'PA en euros de la fiche'} />
          ) : (
            <div className="pi-field">
              <div className="row" style={{ gap: 6, alignItems: 'flex-end' }}>
                <div className="grow">
                  <Edit
                    id="pi-pa"
                    label="PA unitaire"
                    kind="num"
                    value={String(r4(pa.price))}
                    onSave={(v) => {
                      const n = toNum(v);
                      if (!(n >= 0)) {
                        toast('PA : nombre illisible');
                        return false;
                      }
                      return save('PA', { paSupplier: { price: n, currency: pa.currency } });
                    }}
                    big
                  />
                </div>
                <div style={{ width: 92 }}>
                  <Edit
                    id="pi-currency"
                    label="Devise"
                    kind="list"
                    allowNew={false}
                    value={pa.currency}
                    options={['EUR', 'USD', 'CNY']}
                    onSave={(v) => save('Devise', { paSupplier: { price: r4(pa.price), currency: v as Currency } })}
                    big
                  />
                </div>
              </div>
              <div className="pi-hint">{pa.from ? `d'après la proforma ${pa.from}` : p.paSupplier ? 'saisi sur la fiche' : 'PA en euros de la fiche'}</div>
            </div>
          )}
          {ro ? <Field label="PCB (pièces / carton)" value={num(p.pcb)} big /> : <Edit id="pi-pcb" label="PCB (pièces / carton)" kind="num" value={String(p.pcb)} onSave={number('pcb', 'PCB')} big />}
          {ro ? (
            <Field label="CBM carton" value={`${dec(p.cbmCarton, 3)} m³`} big />
          ) : (
            <Edit id="pi-cbm" label="CBM carton (m³)" kind="num" value={String(p.cbmCarton)} onSave={number('cbmCarton', 'CBM carton')} big />
          )}
          <div className="pi-field wide">
            <div className="pi-label">Dimensions carton (cm) — L × l × H</div>
            <div className="pi-dims">
              {(
                [
                  ['cartonL', 'Longueur'],
                  ['cartonW', 'Largeur'],
                  ['cartonH', 'Hauteur'],
                ] as const
              ).map(([k, label], i) => (
                <span key={k} className="pi-dim">
                  {i > 0 && <span className="pi-x">×</span>}
                  {ro ? (
                    <span className="pi-value">{p[k] ? dec(p[k]!, 1) : '—'}</span>
                  ) : (
                    <Edit id={`pi-${k}`} label={label} kind="num" value={p[k] ? String(p[k]) : ''} onSave={dim(k, `${label} carton`)} optional />
                  )}
                </span>
              ))}
            </div>
            <div className="pi-hint">
              {p.cartonL && p.cartonW && p.cartonH
                ? `= ${dec((p.cartonL * p.cartonW * p.cartonH) / 1e6, 3)} m³ — le CBM carton est recalculé à chaque modification`
                : 'Saisissez les 3 dimensions : le CBM carton se calcule tout seul'}
            </div>
          </div>
          <div className="pi-field wide">
            <div className="pi-label">Poids (kg)</div>
            <div className="pi-weights">
              {ro ? (
                <Field label="Poids net produit" value={p.weight > 0 ? `${dec(p.weight, 3)} kg` : 'Manquant'} />
              ) : (
                <Edit id="pi-weight" label="Poids net produit" kind="num" value={String(p.weight)} onSave={number('weight', 'Poids net produit')} />
              )}
              {ro ? (
                <Field label="Poids net carton" value={netCtn ? `${dec(netCtn, 2)} kg` : ''} optional />
              ) : (
                <Edit id="pi-netCarton" label="Poids net carton" kind="num" value={netCtn ? String(Math.round(netCtn * 1000) / 1000) : ''} onSave={netCarton} optional />
              )}
              {ro ? (
                <Field label="Poids brut carton" value={p.cartonKg ? `${dec(p.cartonKg, 2)} kg` : ''} optional />
              ) : (
                <Edit id="pi-cartonKg" label="Poids brut carton" kind="num" value={p.cartonKg ? String(p.cartonKg) : ''} onSave={dim('cartonKg', 'Poids brut carton')} optional />
              )}
            </div>
            <div className={`pi-hint${p.cartonKg && netCtn > p.cartonKg ? ' pi-warn' : ''}`}>
              {p.cartonKg && netCtn > p.cartonKg
                ? `Attention : le poids brut (${dec(p.cartonKg, 2)} kg) est inférieur au poids net carton (${dec(netCtn, 2)} kg)`
                : `Net carton = net produit × PCB (${num(p.pcb)})${p.cartonKg && netCtn ? ` · emballage ≈ ${dec(p.cartonKg - netCtn, 2)} kg` : ''} — modifier le net carton recalcule le net produit`}
            </div>
          </div>
          <Field label="Cartons / 40HC" value={num(perCtn)} hint="calculé" />
          <Field label="Pièces / 40HC" value={num(perCtn * p.pcb)} hint="calculé" />
        </Block>

        <Block title="Développement & pack" icon={<FlaskConical size={20} />}>
          {ro ? (
            <Field
              label="Étape de développement"
              value={`${p.devStage + 1} / ${DEV_STAGES.length} — ${DEV_STAGES[p.devStage]}`}
              big
              wide
              hint={p.developed ? 'Produit développé' : 'En développement'}
            />
          ) : (
            <Edit
              id="pi-devStage"
              label="Étape de développement"
              kind="list"
              allowNew={false}
              value={String(p.devStage)}
              options={DEV_STAGES.map((_, i) => String(i))}
              labels={Object.fromEntries(DEV_STAGES.map((st, i) => [String(i), `${i + 1} / ${DEV_STAGES.length} — ${st}`]))}
              onSave={(v) => save('Étape de développement', { devStage: Number(v) })}
              big
              wide
              hint={p.developed ? 'Produit développé' : 'En développement'}
            />
          )}
          {ro ? (
            <Field label="Date limite développement" value={fdate(p.devDeadline)} big />
          ) : (
            <Edit id="pi-devDeadline" label="Date limite développement" kind="date" value={p.devDeadline} onSave={text('devDeadline', 'Date limite développement')} big />
          )}
          {ro ? (
            <Field label="Quantité cible" value={num(p.targetQty)} big />
          ) : (
            <Edit id="pi-targetQty" label="Quantité cible" kind="num" value={String(p.targetQty)} onSave={number('targetQty', 'Quantité cible')} big />
          )}
          {ro ? (
            <Field label="Prochaine action" value={p.nextAction} wide />
          ) : (
            <Edit id="pi-nextAction" label="Prochaine action" value={p.nextAction} onSave={text('nextAction', 'Prochaine action')} wide />
          )}
          {ro ? (
            <Field label="Type de pack" value={p.pack.type} big />
          ) : (
            <Edit id="pi-packType" label="Type de pack" kind="list" value={p.pack.type} options={listValues(state, 'packType')} onSave={list('packType', 'Type de pack')} big />
          )}
          {ro ? (
            <Field label="Designer" value={p.pack.designer} big />
          ) : (
            <Edit id="pi-designer" label="Designer" kind="list" allowNew={false} value={p.pack.designer} options={designers} onSave={list('designer', 'Designer')} big />
          )}
          {ro ? (
            <Field label="Date limite artwork" value={fdate(p.pack.artworkDeadline)} />
          ) : (
            <Edit id="pi-artworkDeadline" label="Date limite artwork" kind="date" value={p.pack.artworkDeadline} onSave={text('artworkDeadline', 'Date limite artwork')} />
          )}
          <Field label="État du pack" value={<PackPill product={p} />} />
          <DisplayField p={p} />
        </Block>
      </div>
    </div>
  );
}
