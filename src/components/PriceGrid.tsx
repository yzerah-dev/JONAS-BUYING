import { useState } from 'react';
import { ChevronDown, ChevronRight, Download, FileSpreadsheet, Loader2, Tags, X } from 'lucide-react';
import { canPriceGrid, classKey, currentUser, landedCost, useStore, type State } from '../data/store';
import type { Product } from '../data/types';
import { computePriceGrid, GRID_LABELS, GRIDS, PRICE_PARAMS, type PriceGridData, type PriceType } from '../lib/priceGrid';
import { readPriceGridFile, type PriceGridImport as Imported } from '../lib/priceGridImport';
import { saveBlob } from '../lib/files';
import { dec } from '../lib/format';
import FileDrop from './FileDrop';
import { toast } from './ui-shared';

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

/** PR de la grille : PR arrivage importé, sinon prix de revient calculé de la fiche */
const gridOf = (s: State, p: Product) => computePriceGrid(p.priceGrid ?? {}, landedCost(s, p).total);
const checkColor = (c: string) => (c === 'OK' ? 'green' : c.startsWith('OK') || c.startsWith('TM magasin 25') ? 'orange' : 'red');

/** Pavé repliable « Grille tarifaire » de la fiche produit : PVP, prix par grille (1MGSA → 8DILY, BOM25, PV MIN), coefs et contrôle */
export function PriceGridCard({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const u = currentUser(state);
  const [open, setOpen] = useState(readOpen);
  const d = p.priceGrid ?? {};
  const [form, setForm] = useState<Record<string, string>>({});
  if (!canPriceGrid(u)) return null;
  const lc = landedCost(state, p).total;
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
  };
  const g = computePriceGrid(draft, lc);
  const dirty = Object.keys(form).length > 0;
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(OPEN_KEY, open ? '0' : '1');
    } catch {
      /* préférence non mémorisée */
    }
  };
  const save = () => {
    const { source, at, erp, ...rest } = draft;
    const clean = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as PriceGridData;
    dispatch({ type: 'setPriceGrid', productId: p.id, data: { ...clean, ...(erp ? { erp } : {}), ...(source ? { source } : {}), ...(at ? { at } : {}) } });
    setForm({});
    toast('Grille tarifaire enregistrée');
  };
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const erp = d.erp ?? {};
  const rows: { k: string; label: string; v?: number; erp?: number }[] = [
    { k: 'PVPRO', label: 'PV HT de base (PV pro)', v: g.pvPro, erp: erp.PVPRO },
    ...GRIDS.map((k) => ({ k, label: `${k} · ${GRID_LABELS[k]}`, v: g.grid[k], erp: erp[k] })),
    { k: 'PVMIN', label: 'PV MIN', v: g.pvMin, erp: erp.PVMIN },
  ];
  return (
    <div className="card pad mb pg" role="region" aria-label="Grille tarifaire">
      <button type="button" className="air-h air-toggle" aria-expanded={open} onClick={toggle}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} <Tags size={15} className="green" /> Grille tarifaire
        <span className="xs muted" style={{ textTransform: 'none', fontWeight: 400 }}>
          {' '}
          · PVP {eur(g.pvp)} TTC · 1MGSA {eur(g.grid['1MGSA'])} · 7GROS {eur(g.grid['7GROS'])}
        </span>
        <span className={`pill ${checkColor(g.check)}`} style={{ marginLeft: 8 }}>
          {g.check}
        </span>
        <span className="grow" />
        <span className="xs green" style={{ textTransform: 'none' }}>
          {open ? 'Masquer' : 'Afficher la grille'}
        </span>
      </button>
      {open && (
        <div className="pg-body">
          <div className="pg-params">
            <label>
              <small>PR arrivage € / pc</small>
              <input aria-label="PR arrivage" className="input" inputMode="decimal" placeholder={dec(lc, 4)} value={field('pr')} onChange={set('pr')} />
            </label>
            <label>
              <small>TVA %</small>
              <input aria-label="TVA" className="input" inputMode="decimal" placeholder="20" value={field('tva', 100)} onChange={set('tva')} />
            </label>
            <label>
              <small>Type</small>
              <select aria-label="Type de prix" className="input" value={draft.type ?? 'import'} onChange={set('type')}>
                <option value="import">Import (8DILY × {PRICE_PARAMS.dilyImport})</option>
                <option value="europe">Europe / Turquie (8DILY × {PRICE_PARAMS.dilyEurope})</option>
              </select>
            </label>
            <label>
              <small>Coef cible 1MGSA</small>
              <input aria-label="Coef cible 1MGSA" className="input" inputMode="decimal" placeholder={String(PRICE_PARAMS.coef1)} value={field('coef1')} onChange={set('coef1')} />
            </label>
            <label>
              <small>Coef cible 7GROS</small>
              <input aria-label="Coef cible 7GROS" className="input" inputMode="decimal" placeholder={String(PRICE_PARAMS.coef7)} value={field('coef7')} onChange={set('coef7')} />
            </label>
            <label>
              <small>PVP ERP TTC</small>
              <input aria-label="PVP ERP TTC" className="input" inputMode="decimal" placeholder="—" value={field('pvpErp')} onChange={set('pvpErp')} />
            </label>
            <label>
              <small>PVP retenu TTC</small>
              <input aria-label="PVP retenu TTC" className="input" inputMode="decimal" placeholder={g.pvp !== undefined ? dec(g.pvp, 2) : '—'} value={field('pvp')} onChange={set('pvp')} />
            </label>
            <button type="button" className="btn primary sm" disabled={!dirty} onClick={save}>
              Enregistrer la grille
            </button>
          </div>
          <p className="small muted">
            {d.pr ? 'PR arrivage saisi / importé' : `PR = prix de revient calculé de la fiche (${eur(lc)})`} · PVP théorique {eur(g.pvpTheo)} · PVP retenu <b>{eur(g.pvp)}</b> ({g.pvpStatus}) · PVP HT{' '}
            {eur(g.pvpHt)}
          </p>
          <div className="pi-table">
            <table className="table pg-table">
              <thead>
                <tr>
                  <th>Grille</th>
                  <th className="num">Prix HT calculé</th>
                  <th className="num">Coef / PR</th>
                  <th className="num">Marge / PR</th>
                  <th className="num">ERP actuel</th>
                  <th className="num">Écart</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.k}>
                    <td className="small bold">{r.label}</td>
                    <td className="num bold">{eur(r.v)}</td>
                    <td className="num small">{r.v && g.pr ? dec(r.v / g.pr, 2) : '—'}</td>
                    <td className="num small">{r.v ? pct(1 - g.pr / r.v) : '—'}</td>
                    <td className="num small muted">{eur(r.erp)}</td>
                    <td className={`num small ${r.v && r.erp ? (r.v > r.erp + 0.001 ? 'green' : r.v < r.erp - 0.001 ? 'red' : 'muted') : 'muted'}`}>
                      {r.v && r.erp ? `${r.v - r.erp > 0 ? '+' : ''}${dec(r.v - r.erp, 2)} €` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small">
            Coef 1MGSA / PR <b>{g.coef1Pr ? dec(g.coef1Pr, 2) : '—'}</b> · TM magasin 1MGSA <b>{pct(g.tm1)}</b> · Coef 7GROS / PR <b>{g.coef7Pr ? dec(g.coef7Pr, 2) : '—'}</b> · Contrôle{' '}
            <span className={`pill ${checkColor(g.check)}`}>{g.check}</span>
          </p>
          {d.source && (
            <p className="xs muted">
              Source : {d.source}
              {d.at ? ` · ${d.at.split('-').reverse().join('/')}` : ''}
            </p>
          )}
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
        <div className="palette-back" onMouseDown={close}>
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
                            const g = computePriceGrid(data, landedCost(state, p).total);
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
