import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Download, FileSpreadsheet, Loader2, Package, Ship, Tags, Truck, X } from 'lucide-react';
import { can } from '../data/permissions';
import { canPriceGrid, classKey, currentUser, landedCost, useStore, type State } from '../data/store';
import type { Product } from '../data/types';
import {
  computePriceGrid,
  GRID_LABELS,
  GRIDS,
  PRICE_PARAM_LABELS,
  PRICE_PARAMS,
  priceParams,
  volumeQuantities,
  type GridCode,
  type PriceParams,
  type VolumeKey,
  type PriceKey,
  marginOf,
  priceForMargin,
  type PriceGridData,
  type PriceType,
} from '../lib/priceGrid';
import { readPriceGridFile, type PriceGridImport as Imported } from '../lib/priceGridImport';
import { saveBlob } from '../lib/files';
import { dec, num } from '../lib/format';
import FileDrop from './FileDrop';
import { gridOf } from '../lib/priceGridOf';
import { toast, backdrop } from './ui-shared';

const eur = (v?: number) => (v === undefined || !Number.isFinite(v) ? '—' : `${dec(v, 2)} €`);
const pct = (v?: number) => (v === undefined || !Number.isFinite(v) ? '—' : `${dec(v * 100, 1)} %`);
const toNum = (s: string) => {
  const n = Number(s.replace(',', '.').replace(/[^\d.-]/g, ''));
  return s.trim() && Number.isFinite(n) ? n : undefined;
};
const OPEN_KEY = 'jonas-buying-pricegrid-open';
const readOpen = () => {
  try {
    return localStorage.getItem(OPEN_KEY) === '1';
  } catch {
    return false;
  }
};

const checkColor = (c: string) => (c === 'OK' ? 'green' : c.startsWith('OK') || c.startsWith('TM magasin 25') ? 'orange' : 'red');

/** Prix modifiable : saisie libre, la marge se recalcule ; ↺ revient au prix calculé */
function PriceInput({ label, value, pr, over, auto, onSet, big }: { label: string; value?: number; pr: number; over: boolean; auto?: number; onSet: (v: number | null) => void; big?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  void pr;
  return (
    <span className={`pg-in ${big ? 'big' : ''} ${over ? 'over' : ''}`}>
      <input
        aria-label={`Prix ${label}`}
        className="pg-num"
        inputMode="decimal"
        value={text ?? (value !== undefined ? dec(value, 2) : '')}
        onFocus={(e) => {
          setText(e.target.value);
          e.target.select();
        }}
        onChange={(e) => {
          setText(e.target.value);
          const n = toNum(e.target.value);
          if (n !== undefined && n > 0) onSet(n);
        }}
        onBlur={() => setText(null)}
      />
      <span className="pg-unit">€</span>
      {over && (
        <button
          type="button"
          className="pg-reset"
          title={`Revenir au prix calculé (${auto !== undefined ? dec(auto, 2) : '—'} €)`}
          aria-label={`Revenir au prix calculé ${label}`}
          onClick={() => onSet(null)}
        >
          ↺
        </button>
      )}
    </span>
  );
}

/** Marge sur le PR modifiable : le prix se recalcule (prix = PR ÷ (1 − marge)) */
function MarginInput({ label, value, pr, onSet }: { label: string; value?: number; pr: number; onSet: (v: number | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const m = value !== undefined ? marginOf(value, pr) : undefined;
  return (
    <span className={`pg-in pg-in-m ${m !== undefined && m < 0 ? 'neg' : ''}`}>
      <input
        aria-label={`Marge ${label}`}
        className="pg-num"
        inputMode="decimal"
        value={text ?? (m !== undefined ? dec(m * 100, 1) : '')}
        onFocus={(e) => {
          setText(e.target.value);
          e.target.select();
        }}
        onChange={(e) => {
          setText(e.target.value);
          const n = toNum(e.target.value);
          const price = n !== undefined && n < 100 ? priceForMargin(n / 100, pr) : undefined;
          if (price && price > 0) onSet(price);
        }}
        onBlur={() => setText(null)}
      />
      <span className="pg-unit">% marge</span>
    </span>
  );
}

const GRID_GROUPS: { title: string; codes: (GridCode | 'PVPRO' | 'PVMIN')[] }[] = [
  { title: 'Grande distribution', codes: ['PVPRO', '1MGSA', '2CGSA'] },
  { title: 'Bazars & discount', codes: ['3BAZR', '4BOOM', '5MDST', '6CDST'] },
  { title: 'Gros & spéciaux', codes: ['7GROS', '8DILY', 'BOM25', 'PVMIN'] },
];
const CODE_LABEL: Record<string, string> = { ...GRID_LABELS, PVPRO: 'PV HT de base (PV pro)', PVMIN: 'PV MIN' };
const VOLUME: { k: VolumeKey; label: string; icon: ReactNode; unit: (n: number) => string }[] = [
  { k: 'palette', label: 'Prix palette', icon: <Package size={18} />, unit: () => '1 palette' },
  { k: 'camion', label: 'Prix camion', icon: <Truck size={18} />, unit: (n) => `camion complet · ${n} palettes` },
  { k: 'conteneur', label: 'Prix conteneur', icon: <Ship size={18} />, unit: () => 'conteneur 40HC complet' },
];

/** Pavé repliable « Grille tarifaire » de la fiche produit : PVP, prix par grille (1MGSA → 8DILY, BOM25, PV MIN), prix volume, coefs et contrôle */
export function PriceGridCard({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const u = currentUser(state);
  const [open, setOpen] = useState(readOpen);
  const d = p.priceGrid ?? {};
  const [form, setForm] = useState<Record<string, string>>({});
  const [ov, setOv] = useState<Partial<Record<PriceKey, number | null>>>({});
  if (!canPriceGrid(u)) return null;
  const lc = landedCost(state, p).total;
  const P = priceParams(state.settings.priceParams);
  const field = (k: keyof PriceGridData, scale = 1) => (form[k] !== undefined ? form[k] : d[k] !== undefined ? String(dec((d[k] as number) * scale, scale === 100 ? 1 : 4)).replace(/\s/g, '') : '');
  const draft: PriceGridData = {
    ...d,
    pr: form.pr !== undefined ? toNum(form.pr) : d.pr,
    tva: form.tva !== undefined ? (toNum(form.tva) ?? 20) / 100 : d.tva,
    type: (form.type as PriceType) ?? d.type,
    coef1: form.coef1 !== undefined ? toNum(form.coef1) : d.coef1,
    coef7: form.coef7 !== undefined ? toNum(form.coef7) : d.coef7,
    pvpErp: form.pvpErp !== undefined ? toNum(form.pvpErp) : d.pvpErp,
    pvp: form.pvp !== undefined ? toNum(form.pvp) : d.pvp,
    cartonsPallet: form.cartonsPallet !== undefined ? toNum(form.cartonsPallet) : d.cartonsPallet,
    overrides: (() => {
      const o: Partial<Record<PriceKey, number>> = { ...d.overrides };
      for (const [k, x] of Object.entries(ov)) {
        if (x === null || x === undefined) delete o[k as PriceKey];
        else o[k as PriceKey] = x;
      }
      return Object.keys(o).length ? o : undefined;
    })(),
  };
  const g = computePriceGrid(draft, lc, P);
  const q = volumeQuantities(p, P, draft.cartonsPallet);
  const dirty = Object.keys(form).length > 0 || Object.keys(ov).length > 0;
  const setPrice = (k: PriceKey, price: number | null) => setOv({ ...ov, [k]: price });
  const isOver = (k: PriceKey) => draft.overrides?.[k] !== undefined;
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(OPEN_KEY, open ? '0' : '1');
    } catch {
      /* préférence non mémorisée */
    }
  };
  const save = () => {
    const clean = Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== undefined)) as PriceGridData;
    dispatch({ type: 'setPriceGrid', productId: p.id, data: clean });
    setForm({});
    setOv({});
    toast('Grille tarifaire enregistrée');
  };
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const valueOf = (k: GridCode | 'PVPRO' | 'PVMIN') => (k === 'PVPRO' ? g.pvPro : k === 'PVMIN' ? g.pvMin : g.grid[k]);
  const color = checkColor(g.check);
  const margin = (v?: number) => (v && g.pr ? 1 - g.pr / v : undefined);
  return (
    <div className={`card mb pg ${open ? 'is-open' : ''}`} role="region" aria-label="Grille tarifaire">
      <button type="button" className="pg-head" aria-expanded={open} onClick={toggle}>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <span className="pg-title">
          <Tags size={16} /> Grille tarifaire
        </span>
        <span className="pg-chips">
          <span className="pg-chip strong">PVP {eur(g.pvp)} TTC</span>
          <span className="pg-chip">1MGSA {eur(g.grid['1MGSA'])}</span>
          <span className="pg-chip">7GROS {eur(g.grid['7GROS'])}</span>
          <span className="pg-chip">Conteneur {eur(g.volume.conteneur)}</span>
        </span>
        <span className={`pill ${color}`}>{g.check}</span>
        <span className="grow" />
        <span className="xs green">{open ? 'Masquer' : 'Afficher la grille'}</span>
      </button>
      {open && (
        <div className="pg-body">
          <div className="pg-kpis">
            <div className="pg-kpi">
              <small>Prix de revient</small>
              <b>{eur(g.pr)}</b>
              <span>{draft.pr ? 'PR arrivage' : 'calculé sur la fiche'}</span>
            </div>
            <div className="pg-kpi accent">
              <small>PVP retenu TTC</small>
              <b>{eur(g.pvp)}</b>
              <span>{g.pvpStatus}</span>
            </div>
            <div className="pg-kpi">
              <small>Coef 1MGSA / PR</small>
              <b>{g.coef1Pr ? dec(g.coef1Pr, 2) : '—'}</b>
              <span>cible {dec(draft.coef1 ?? P.coef1, 2)}</span>
            </div>
            <div className="pg-kpi">
              <small>TM magasin 1MGSA</small>
              <b>{pct(g.tm1)}</b>
              <span className={color}>{g.check}</span>
            </div>
          </div>

          <div className="pg-section-title">Prix volume (par pièce, HT)</div>
          <div className="pg-volume">
            {VOLUME.map(({ k, label, icon, unit }) => {
              const v = g.volume[k];
              const pcs = q.pieces[k];
              return (
                <div key={k} className="pg-vol">
                  <div className="pg-vol-h">
                    <span className="pg-vol-ic">{icon}</span>
                    <div>
                      <b>{label}</b>
                      <small>{unit(Math.round(P.truckPallets))}</small>
                    </div>
                  </div>
                  <div className="pg-vol-price">
                    <PriceInput label={k} value={v} pr={g.pr} over={isOver(k)} auto={g.auto?.[k]} onSet={(x) => setPrice(k, x)} big />
                    <small> / pc</small>
                  </div>
                  <MarginInput label={k} value={v} pr={g.pr} onSet={(x) => setPrice(k, x)} />
                  <div className="pg-vol-facts">
                    <span>{pcs ? `${num(pcs)} pcs · ${num(q.cartons[k])} ctn` : 'CBM carton manquant'}</span>
                    <span>Total {v && pcs ? eur(v * pcs).replace(',00 €', ' €') : '—'}</span>
                    <span>Coef {v && g.pr ? dec(v / g.pr, 2) : '—'}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pg-section-title">Prix par grille (HT / pièce)</div>
          <div className="pg-groups">
            {GRID_GROUPS.map((grp) => (
              <div key={grp.title} className="pg-group">
                <div className="pg-group-title">{grp.title}</div>
                <table className="pg-table">
                  <tbody>
                    {grp.codes.map((k) => {
                      const v = valueOf(k);
                      const m = margin(v);
                      return (
                        <tr key={k}>
                          <td>
                            <span className="pg-code">{k === 'PVPRO' ? 'PV PRO' : k === 'PVMIN' ? 'PV MIN' : k}</span>
                            <small>{k === 'PVPRO' || k === 'PVMIN' ? '' : CODE_LABEL[k]}</small>
                          </td>
                          <td className="pg-price">
                            <PriceInput label={k} value={v} pr={g.pr} over={isOver(k)} auto={g.auto?.[k]} onSet={(x) => setPrice(k, x)} />
                          </td>
                          <td className="pg-margin" title={`Coef ${v && g.pr ? dec(v / g.pr, 2) : '—'}`}>
                            <MarginInput label={k} value={v} pr={g.pr} onSet={(x) => setPrice(k, x)} />
                            <span className="pg-bar">
                              <i style={{ width: `${Math.max(0, Math.min(100, (m ?? 0) * 100))}%` }} />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}
          </div>

          <div className="pg-section-title">Réglages du calcul</div>
          <div className="pg-params">
            <label>
              <small>PR arrivage € / pc</small>
              <input aria-label="PR arrivage" className="input" inputMode="decimal" placeholder={dec(lc, 4)} value={field('pr')} onChange={set('pr')} />
            </label>
            <label>
              <small>PVP ERP TTC</small>
              <input aria-label="PVP ERP TTC" className="input" inputMode="decimal" placeholder="—" value={field('pvpErp')} onChange={set('pvpErp')} />
            </label>
            <label>
              <small>PVP retenu TTC</small>
              <input aria-label="PVP retenu TTC" className="input" inputMode="decimal" placeholder={g.pvp !== undefined ? dec(g.pvp, 2) : '—'} value={field('pvp')} onChange={set('pvp')} />
            </label>
            <label>
              <small>TVA %</small>
              <input aria-label="TVA" className="input" inputMode="decimal" placeholder="20" value={field('tva', 100)} onChange={set('tva')} />
            </label>
            <label>
              <small>Origine</small>
              <select aria-label="Type de prix" className="input" value={draft.type ?? 'import'} onChange={set('type')}>
                <option value="import">Import</option>
                <option value="europe">Europe / Turquie</option>
              </select>
            </label>
            <label>
              <small>Coef cible 1MGSA</small>
              <input aria-label="Coef cible 1MGSA" className="input" inputMode="decimal" placeholder={String(P.coef1)} value={field('coef1')} onChange={set('coef1')} />
            </label>
            <label>
              <small>Coef cible 7GROS</small>
              <input aria-label="Coef cible 7GROS" className="input" inputMode="decimal" placeholder={String(P.coef7)} value={field('coef7')} onChange={set('coef7')} />
            </label>
            <label>
              <small>Cartons / palette</small>
              <input
                aria-label="Cartons par palette"
                className="input"
                inputMode="numeric"
                placeholder={String(q.cartons.palette || '—')}
                value={field('cartonsPallet')}
                onChange={set('cartonsPallet')}
              />
            </label>
          </div>
          <div className="pg-foot">
            <span className="xs muted">
              PVP théorique {eur(g.pvpTheo)} · PVP HT {eur(g.pvpHt)}
              {d.source ? ` · Source : ${d.source}${d.at ? ` · ${d.at.split('-').reverse().join('/')}` : ''}` : ''}
            </span>
            <span className="grow" />
            {dirty && (
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  setForm({});
                  setOv({});
                }}
              >
                Annuler
              </button>
            )}
            <button type="button" className="btn primary sm" disabled={!dirty} onClick={save}>
              Enregistrer la grille
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Export au format « Import GT ERP » : une ligne par grille et par produit */
async function exportErp(s: State, products: Product[]) {
  const XLSX = await import('xlsx');
  const rows: (string | number)[][] = [['GRILLE TARIFAIRE', 'REF', 'PRIX SPECIFIQUE DE LA GRILLE TARIFAIRE', 'PVP', 'CLASSIFICATION', 'PV MIN', 'PV HT DE BASE']];
  for (const p of products) {
    const g = gridOf(s, p);
    if (g.pvp === undefined || !g.grid['1MGSA']) continue;
    const code = s.settings.classCodes?.[classKey(...[p.rayon, p.famille, p.sousFamille, p.sousSousFamille].filter((x): x is string => !!x))] ?? '';
    for (const k of GRIDS) rows.push([k, p.ref, g.grid[k] ?? '', g.pvp, code, g.pvMin ?? '', g.pvPro ?? '']);
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Import GT ERP');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return { blob: new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), n: (rows.length - 1) / GRIDS.length };
}

/** Liste produits : import du fichier des grilles (onglet Prix) avec aperçu, et export au format d'import ERP */
export function PriceGridImport({ products }: { products: Product[] }) {
  const { state, dispatch } = useStore();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState('');
  const [res, setRes] = useState<Imported | null>(null);
  if (!canPriceGrid(currentUser(state))) return null;
  const close = () => {
    setOpen(false);
    setRes(null);
    setFile('');
  };
  const read = async (f: File) => {
    setBusy(true);
    setFile(f.name);
    setRes(await readPriceGridFile(f, state.products).catch(() => ({ items: [], notFound: [], rows: 0, problems: ['Fichier illisible : choisissez un Excel (.xlsx)'] })));
    setBusy(false);
  };
  const apply = () => {
    if (!res?.items.length) return;
    dispatch({ type: 'importPriceGrids', items: res.items, source: file });
    toast(`Grilles tarifaires importées : ${res.items.length} produit(s)`);
    close();
  };
  const doExport = async () => {
    const { blob, n } = await exportErp(state, products);
    if (!n) return toast('Aucune grille calculable (PR ou PVP manquant)');
    const name = `import-GT-ERP-JONAS-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const r = await saveBlob(blob, name);
    if (r === 'saved' || r === 'zipped') toast(`Grilles de ${n} produit(s) exportées : ${name}`);
  };
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <Tags size={16} /> Grilles tarifaires
      </button>
      {open && (
        <div className="palette-back" {...backdrop(close)}>
          <div className="card rc-dialog bk-dialog np-dialog" role="dialog" aria-label="Grilles tarifaires" onMouseDown={(e) => e.stopPropagation()}>
            <header className="rc-head">
              <div>
                <h2>Grilles tarifaires</h2>
                <span className="muted small">
                  Déposez l'Excel des prix (onglet « Prix » : Réf., PR arrivage, TVA, type, PVP ERP, grilles ERP). Chaque ligne est retrouvée par sa réf. JONAS ou son EAN ; les prix 1MGSA → 8DILY,
                  BOM25 et PV MIN sont recalculés dans la fiche avec les mêmes règles que le fichier.
                </span>
              </div>
              <button type="button" className="icon-btn" onClick={close} aria-label="Fermer">
                <X size={20} />
              </button>
            </header>
            <div className="bk-form">
              <div className="bk-wide">
                <FileDrop
                  accept=".xlsx,.xls"
                  ariaLabel="Fichier des grilles tarifaires"
                  label="Glissez-déposez l'Excel des prix ici"
                  hint="Choisir le fichier (xlsx)"
                  current={file || undefined}
                  onFile={read}
                />
              </div>
              {busy && (
                <span className="bk-wide small muted row" style={{ gap: 6 }}>
                  <Loader2 size={14} className="spin" /> Lecture…
                </span>
              )}
              {res && (
                <div className="bk-wide sheet-preview">
                  <p className="small bold">
                    {res.rows} réf. lue(s) · {res.items.length} produit(s) trouvé(s) dans l'appli{res.notFound.length ? ` · ${res.notFound.length} réf. absente(s) de l'appli` : ''}
                  </p>
                  {res.problems.map((e) => (
                    <p key={e} className="small red">
                      {e}
                    </p>
                  ))}
                  {res.items.length > 0 && (
                    <div className="pi-table">
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Produit</th>
                            <th className="num">PR</th>
                            <th className="num">PVP retenu</th>
                            <th className="num">1MGSA</th>
                            <th className="num">7GROS</th>
                            <th className="num">8DILY</th>
                            <th>Contrôle</th>
                          </tr>
                        </thead>
                        <tbody>
                          {res.items.map(({ productId, data }) => {
                            const p = state.products.find((x) => x.id === productId)!;
                            const g = computePriceGrid(data, landedCost(state, p).total, priceParams(state.settings.priceParams));
                            return (
                              <tr key={productId}>
                                <td className="small">
                                  <b>{p.ref}</b> {p.name}
                                </td>
                                <td className="num small">{eur(g.pr)}</td>
                                <td className="num small">{eur(g.pvp)}</td>
                                <td className="num small">{eur(g.grid['1MGSA'])}</td>
                                <td className="num small">{eur(g.grid['7GROS'])}</td>
                                <td className="num small">{eur(g.grid['8DILY'])}</td>
                                <td>
                                  <span className={`pill ${checkColor(g.check)}`}>{g.check}</span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {res.notFound.length > 0 && (
                    <p className="xs muted">
                      Absentes de l'appli : {res.notFound.slice(0, 40).join(', ')}
                      {res.notFound.length > 40 ? '…' : ''}
                    </p>
                  )}
                </div>
              )}
            </div>
            <footer className="rc-foot">
              <button type="button" className="btn" onClick={doExport}>
                <Download size={16} /> Exporter pour l'ERP (Import GT)
              </button>
              <span className="grow" />
              <button type="button" className="btn primary" disabled={!res?.items.length} onClick={apply}>
                <FileSpreadsheet size={16} /> Importer {res?.items.length ? `${res.items.length} grille(s)` : ''}
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}

/** Paramètres › coefficients des grilles tarifaires, appliqués à tous les produits (un coef saisi sur une fiche reste prioritaire) */
export function PriceParamsCard() {
  const { state, dispatch } = useStore();
  const u = currentUser(state);
  const edit = u.active && (can(u, 'proforma.sign') || can(u, 'finance.pay'));
  const saved = state.settings.priceParams ?? {};
  const [form, setForm] = useState<Record<string, string>>({});
  if (!canPriceGrid(u)) return null;
  const keys = Object.keys(PRICE_PARAMS) as (keyof PriceParams)[];
  const pctKey = (k: keyof PriceParams) => k === 'tolPvp';
  const shown = (k: keyof PriceParams) => (form[k] !== undefined ? form[k] : saved[k] !== undefined ? String(pctKey(k) ? +(saved[k]! * 100).toFixed(4) : saved[k]).replace('.', ',') : '');
  const save = () => {
    const params: Partial<PriceParams> = { ...saved };
    for (const k of keys) {
      if (form[k] === undefined) continue;
      const v = toNum(form[k]);
      if (v === undefined || v <= 0) delete params[k];
      else params[k] = pctKey(k) ? v / 100 : v;
    }
    dispatch({ type: 'setPriceParams', params });
    setForm({});
    toast('Paramètres des grilles tarifaires enregistrés');
  };
  const reset = () => {
    dispatch({ type: 'setPriceParams', params: {} });
    setForm({});
    toast('Grilles tarifaires : valeurs par défaut rétablies');
  };
  return (
    <div className="card pad mb" role="region" aria-label="Paramètres des grilles tarifaires">
      <div className="card-title">
        <Tags size={16} className="green" /> Grilles tarifaires · coefficients
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Appliqués à toutes les fiches produit. Un coef cible saisi sur une fiche reste prioritaire pour ce produit. Champ vide = valeur par défaut.
      </p>
      <div className="pg-params">
        {keys.map((k) => (
          <label key={k}>
            <small>
              {PRICE_PARAM_LABELS[k]}
              {pctKey(k) ? ' (%)' : ''}
            </small>
            <input
              aria-label={PRICE_PARAM_LABELS[k]}
              className="input"
              inputMode="decimal"
              disabled={!edit}
              placeholder={String(pctKey(k) ? PRICE_PARAMS[k] * 100 : PRICE_PARAMS[k]).replace('.', ',')}
              value={shown(k)}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {edit && (
        <div className="row mt" style={{ gap: 8 }}>
          <button type="button" className="btn primary sm" disabled={!Object.keys(form).length} onClick={save}>
            Enregistrer les coefficients
          </button>
          <button type="button" className="btn sm" disabled={!Object.keys(saved).length} onClick={reset}>
            Valeurs par défaut
          </button>
        </div>
      )}
      <p className="xs muted">
        Règles : 1MGSA = PVP HT × 0,70 (TM 30 %) si coef ≥ seuil 30 %, × 0,75 si ≥ seuil 25 %, sinon × 0,80 · 7GROS = coef × PR · 8DILY = coef × PR plafonné à 7GROS · BOM25 = PVP TTC ÷ diviseur · PV
        MIN = 7GROS. Modifiable par la Direction, la Finance et le Pilote.
      </p>
    </div>
  );
}
