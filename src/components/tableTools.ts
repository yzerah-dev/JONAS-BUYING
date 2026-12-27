// Tri et filtre sur chaque colonne de TOUS les tableaux de l'application (écrans internes, portail fournisseur, portail
// transitaire, fenêtres), sans réécrire chaque écran :
// - clic sur l'en-tête = tri (texte A → Z, dates de la plus ancienne à la plus récente, nombres du plus grand au plus petit),
//   2e clic = sens inverse, 3e clic = retour à l'ordre de l'écran ; les cases vides restent en dernier ;
// - entonnoir = petite fenêtre de filtre : « contient… » et, s'il y a peu de valeurs différentes, une case par valeur.
// L'ordre voulu par l'écran (React) est suivi à partir des modifications du tableau, pour pouvoir y revenir à tout moment,
// et les lignes ne sont jamais recréées : boutons, liens et cases continuent de fonctionner.
// Un tableau peut être exclu avec l'attribut data-no-tools (ou une colonne : th data-no-tools) ; une cellule peut donner
// sa valeur de tri avec data-sort. Les tableaux qui ont déjà leurs propres en-têtes triables (ColumnHead) ne sont pas touchés.

type Dir = 'asc' | 'desc';
type Kind = 'num' | 'date' | 'text';
interface Filter {
  text: string;
  values: Set<string> | null;
}
interface TState {
  table: HTMLTableElement;
  sort: { col: number; dir: Dir } | null;
  filters: Map<number, Filter>;
  /** Ordre des lignes voulu par l'écran, par corps de tableau */
  natural: WeakMap<HTMLTableSectionElement, HTMLTableRowElement[]>;
  obs: MutationObserver;
  raf: number;
  moved: boolean;
  hidden: boolean;
}
interface Group {
  rows: HTMLTableRowElement[];
  /** Ligne pleine largeur en tête (« Aucun résultat », titre) : jamais triée ni masquée */
  pinned: boolean;
}

/** Événement envoyé quand un tri ou un filtre de colonne est posé : les listes « Afficher plus » montrent alors tout */
export const TT_ACTIVE = 'tabletools:active';
/** Grilles qui ne sont pas des listes (matrices, plannings, cartes de chaleur) */
const EXCLUDED = ['mx-pieces', 'mxd', 'ck-heat', 'pk-plan'];

const TXT = {
  fr: {
    sortBy: 'Trier par {c}',
    filter: 'Filtre de colonne : {c}',
    title: 'Filtrer : {c}',
    contains: 'Contient…',
    asc: '▲ Croissant',
    desc: '▼ Décroissant',
    natural: 'Ordre d’origine',
    clear: 'Effacer',
    rows: '{n} / {t} lignes',
    empty: '(vide)',
  },
  en: {
    sortBy: 'Sort by {c}',
    filter: 'Column filter: {c}',
    title: 'Filter: {c}',
    contains: 'Contains…',
    asc: '▲ Ascending',
    desc: '▼ Descending',
    natural: 'Original order',
    clear: 'Clear',
    rows: '{n} / {t} rows',
    empty: '(empty)',
  },
  zh: {
    sortBy: '按{c}排序',
    filter: '列筛选：{c}',
    title: '筛选：{c}',
    contains: '包含…',
    asc: '▲ 升序',
    desc: '▼ 降序',
    natural: '原始顺序',
    clear: '清除',
    rows: '{n} / {t} 行',
    empty: '（空）',
  },
};
const lang = (): keyof typeof TXT => {
  const l = (typeof document !== 'undefined' && document.documentElement.lang) || 'fr';
  return l.startsWith('zh') ? 'zh' : l.startsWith('en') ? 'en' : 'fr';
};
const tx = (k: keyof (typeof TXT)['fr'], vars: Record<string, string | number> = {}) => TXT[lang()][k].replace(/\{(\w+)\}/g, (_, v) => String(vars[v] ?? ''));

const states = new Map<HTMLTableElement, TState>();
const boundTh = new WeakSet<HTMLTableCellElement>();

// ---------------------------------------------------------------------------------------------------------------------
// Lecture des valeurs

export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const isEmpty = (s: string) => /^[—–-]?$/.test(s.trim());

/** Valeur d'une cellule : data-sort, sinon la valeur d'un champ, sinon son texte */
export function cellText(td: Element | null | undefined): string {
  if (!td) return '';
  const ds = td.getAttribute('data-sort');
  if (ds != null) return ds;
  const f = td.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    'input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]), select, textarea',
  );
  if (f) return f instanceof HTMLSelectElement ? (f.selectedOptions[0]?.textContent ?? '').trim() : f.value.trim();
  // Textes des éléments séparés par un espace (« JONAS BEAUTY » + « SEOUL » → « JONAS BEAUTY SEOUL »)
  const parts: string[] = [];
  const w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) parts.push(n.nodeValue ?? '');
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** Première date d'un texte (31/12/2026, « lun. 28/12/2026 », 2026-12-31, 2026年12月31日, 31 Dec 2026) → 20261231 */
export function dateKey(s: string): number | null {
  const t = s.trim().slice(0, 40);
  let m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (m) return +m[3] * 10000 + +m[2] * 100 + +m[1];
  m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/) ?? t.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (m) return +m[1] * 10000 + +m[2] * 100 + +m[3];
  m = t.match(/\b(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})\b/);
  if (m && MONTHS[m[2].toLowerCase()]) return +m[3] * 10000 + MONTHS[m[2].toLowerCase()] * 100 + +m[1];
  return null;
}
/** Nombre en tête de texte : « 3 024 USD », « 1 042 752,50 € », « 32 % », « 1,234 » (anglais) → nombre */
export function numKey(s: string, decimalComma = lang() === 'fr'): number | null {
  let t = s.replace(/[\s\u00a0\u202f]/g, '');
  t = t.replace(/^(€|\$|£|¥|EUR|USD|CNY|RMB|GBP)/i, '');
  const m = t.match(/^([-+−]?)(\d[\d.,]*)/);
  if (!m) return null;
  let d = m[2].replace(/[.,]$/, '');
  const lc = d.lastIndexOf(',');
  const ld = d.lastIndexOf('.');
  if (lc >= 0 && ld >= 0) d = lc > ld ? d.replace(/\./g, '').replace(',', '.') : d.replace(/,/g, '');
  else if (lc >= 0) {
    const thousands = d.indexOf(',') !== lc || (!decimalComma && d.length - lc - 1 === 3);
    d = thousands ? d.replace(/,/g, '') : d.replace(',', '.');
  } else if (ld >= 0 && d.indexOf('.') !== ld) d = d.replace(/\./g, '');
  const n = parseFloat(d);
  if (Number.isNaN(n)) return null;
  return m[1] === '-' || m[1] === '−' ? -n : n;
}
/** Nature d'une colonne d'après ses valeurs : dates, nombres, sinon texte */
export function kindOf(values: string[]): Kind {
  const ne = values.filter((v) => !isEmpty(v));
  if (!ne.length) return 'text';
  if (ne.filter((v) => dateKey(v) != null).length / ne.length >= 0.7) return 'date';
  if (ne.filter((v) => numKey(v) != null).length / ne.length >= 0.7) return 'num';
  return 'text';
}

// ---------------------------------------------------------------------------------------------------------------------
// Structure du tableau

const headRow = (t: HTMLTableElement) => {
  const rows = t.tHead?.rows;
  return rows && rows.length ? rows[rows.length - 1] : null;
};
function headCells(t: HTMLTableElement) {
  const hr = headRow(t);
  if (!hr) return [];
  let col = 0;
  return [...hr.cells].map((th) => {
    const x = { th, col };
    col += th.colSpan || 1;
    return x;
  });
}
const nCols = (t: HTMLTableElement) => headCells(t).reduce((n, x) => n + (x.th.colSpan || 1), 0);
function cellAt(tr: HTMLTableRowElement, col: number): HTMLTableCellElement | null {
  let c = 0;
  for (const td of tr.cells) {
    const span = td.colSpan || 1;
    if (col < c + span) return td;
    c += span;
  }
  return null;
}
/** Libellé de la colonne (sans les flèches de tri de l'écran) */
const thLabel = (th: HTMLTableCellElement) =>
  (
    [...th.childNodes]
      .filter((n) => !(n instanceof Element && n.classList.contains('tt-ctl')))
      .map((n) => n.textContent ?? '')
      .join(' ') ||
    th.getAttribute('aria-label') ||
    th.title ||
    ''
  )
    .replace(/[↕↑↓▲▼⇅]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
/** L'en-tête a déjà son propre bouton (tri de l'écran) : on n'ajoute que l'entonnoir */
const ownControl = (th: HTMLTableCellElement) => [...th.querySelectorAll('button, [role=button], a')].some((b) => !b.closest('.tt-ctl'));
/** Colonne de boutons (« Action ») : rien à trier ni à filtrer */
const ACTION_COL = /^(actions?|操作)$/i;
const eligibleTh = (th: HTMLTableCellElement) => !!thLabel(th) && !ACTION_COL.test(thLabel(th)) && !th.hasAttribute('data-no-tools') && !th.querySelector('input[type=checkbox]');

function groupsOf(rows: HTMLTableRowElement[], ncols: number): Group[] {
  const out: Group[] = [];
  for (const r of rows) {
    // Ligne pleine largeur : détail de la ligne au-dessus (elle la suit partout), ou ligne de tête
    const full = r.cells.length === 1 && (r.cells[0].colSpan || 1) >= Math.max(2, ncols - 1);
    if (full && out.length) out[out.length - 1].rows.push(r);
    else out.push({ rows: [r], pinned: full });
  }
  return out;
}

/** Suit l'ordre voulu par l'écran : chaque ajout / déplacement / retrait de ligne fait par React est rejoué sur la liste */
function track(st: TState, recs: MutationRecord[]) {
  for (const r of recs) {
    if (r.type !== 'childList' || !(r.target instanceof HTMLTableSectionElement) || r.target.tagName !== 'TBODY') continue;
    const list = st.natural.get(r.target);
    if (!list) continue;
    r.removedNodes.forEach((n) => {
      const i = list.indexOf(n as HTMLTableRowElement);
      if (i >= 0) list.splice(i, 1);
    });
    r.addedNodes.forEach((n) => {
      if (!(n instanceof HTMLTableRowElement)) return;
      const old = list.indexOf(n);
      if (old >= 0) list.splice(old, 1);
      const j = r.nextSibling instanceof HTMLTableRowElement ? list.indexOf(r.nextSibling) : -1;
      if (j >= 0) list.splice(j, 0, n);
      else list.push(n);
    });
  }
}

function bodiesGroups(st: TState) {
  const ncols = nCols(st.table);
  return [...st.table.tBodies].map((tb) => {
    let list = st.natural.get(tb);
    if (!list) {
      list = [...tb.rows];
      st.natural.set(tb, list);
    }
    // Garde-fou : la liste ne contient que les lignes présentes, et toutes
    const here = new Set(tb.rows);
    const kept = list.filter((r) => here.has(r));
    const inList = new Set(kept);
    for (const r of tb.rows) if (!inList.has(r)) kept.push(r);
    st.natural.set(tb, kept);
    return { tb, groups: groupsOf(kept, ncols) };
  });
}

function sortGroups(gs: Group[], col: number, dir: Dir, kind: Kind): Group[] {
  const collator = new Intl.Collator(lang() === 'zh' ? 'zh' : lang(), { numeric: true, sensitivity: 'base' });
  const key = (g: Group) => {
    const v = cellText(cellAt(g.rows[0], col));
    if (isEmpty(v)) return null;
    return kind === 'date' ? dateKey(v) : kind === 'num' ? numKey(v) : v;
  };
  const keys = new Map(gs.map((g, i) => [g, { k: key(g), i }]));
  return [...gs].sort((a, b) => {
    const x = keys.get(a)!;
    const y = keys.get(b)!;
    if (a.pinned || b.pinned) return a.pinned === b.pinned ? x.i - y.i : a.pinned ? -1 : 1;
    // Cases vides toujours en dernier, quel que soit le sens
    if (x.k == null || y.k == null) return x.k == null && y.k == null ? x.i - y.i : x.k == null ? 1 : -1;
    let c = typeof x.k === 'number' && typeof y.k === 'number' ? x.k - y.k : collator.compare(String(x.k), String(y.k));
    if (dir === 'desc') c = -c;
    return c || x.i - y.i;
  });
}

const columnValues = (st: TState, col: number) =>
  bodiesGroups(st)
    .flatMap((b) => b.groups)
    .filter((g) => !g.pinned)
    .map((g) => cellText(cellAt(g.rows[0], col)));

// ---------------------------------------------------------------------------------------------------------------------
// Application du tri et des filtres

const FUNNEL =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/></svg>';

function ensureHeader(st: TState, show: boolean) {
  for (const { th, col } of headCells(st.table)) {
    let ctl = th.querySelector<HTMLElement>(':scope > .tt-ctl');
    const label = thLabel(th);
    if (!show || !eligibleTh(th)) {
      ctl?.remove();
      th.removeAttribute('data-tt');
      th.removeAttribute('data-tt-sort');
      continue;
    }
    const own = ownControl(th);
    if (!ctl) {
      ctl = document.createElement('span');
      ctl.className = 'tt-ctl';
      ctl.innerHTML = `<span class="tt-ar" aria-hidden="true"></span><button type="button" class="tt-f">${FUNNEL}</button>`;
      th.appendChild(ctl);
      ctl.querySelector('button')!.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const t = th.closest('table');
        const s = t && states.get(t);
        const c = t ? headCells(t).find((x) => x.th === th)?.col : undefined;
        if (s && c != null) togglePop(s, th, c);
      });
    }
    const f = st.filters.get(col);
    const btn = ctl.querySelector('button')!;
    const name = tx('filter', { c: label });
    if (btn.getAttribute('aria-label') !== name) btn.setAttribute('aria-label', name);
    btn.title = name;
    btn.classList.toggle('on', !!f);
    btn.setAttribute('aria-pressed', f ? 'true' : 'false');
    th.setAttribute('data-tt', own ? 'f' : 's');
    const sorted = st.sort?.col === col ? st.sort.dir : '';
    if (th.getAttribute('data-tt-sort') !== sorted) th.setAttribute('data-tt-sort', sorted);
    if (!own) {
      const aria = sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none';
      if (th.getAttribute('aria-sort') !== aria) th.setAttribute('aria-sort', aria);
      if (th.title !== tx('sortBy', { c: label })) th.title = tx('sortBy', { c: label });
    }
    if (!boundTh.has(th)) {
      boundTh.add(th);
      th.addEventListener('click', onThClick);
    }
  }
}

function visibleGroup(st: TState, g: Group) {
  if (g.pinned) return true;
  for (const [col, f] of st.filters) {
    const v = cellText(cellAt(g.rows[0], col));
    if (f.text && !norm(v).includes(norm(f.text))) return false;
    if (f.values && !f.values.has(norm(v))) return false;
  }
  return true;
}

function apply(st: TState) {
  st.raf = 0;
  track(st, st.obs.takeRecords());
  const t = st.table;
  if (!t.isConnected || !headRow(t)) return;
  const bodies = bodiesGroups(st);
  const dataRows = bodies.reduce((n, b) => n + b.groups.filter((g) => !g.pinned).length, 0);
  ensureHeader(st, dataRows >= 2 || !!st.sort || st.filters.size > 0);
  // Ordre : tri demandé, sinon celui de l'écran (après un tri annulé)
  if (st.sort || st.moved) {
    const kind = st.sort ? kindOf(columnValues(st, st.sort.col)) : 'text';
    for (const { tb, groups } of bodies) {
      const want = (st.sort ? sortGroups(groups, st.sort.col, st.sort.dir, kind) : groups).flatMap((g) => g.rows);
      const cur = [...tb.rows];
      if (cur.length !== want.length || cur.some((r, i) => r !== want[i])) for (const r of want) tb.appendChild(r);
    }
    st.moved = !!st.sort;
  }
  // Filtres
  if (st.filters.size || st.hidden) {
    let hidden = false;
    for (const { groups } of bodies)
      for (const g of groups) {
        const show = visibleGroup(st, g);
        if (!show) hidden = true;
        for (const r of g.rows) {
          if (show) r.removeAttribute('data-tt-hide');
          else if (!r.hasAttribute('data-tt-hide')) r.setAttribute('data-tt-hide', '');
        }
      }
    st.hidden = hidden;
  }
  if (pop?.st === st) pop.refresh();
  // Nos propres modifications ne sont pas des changements de l'écran
  st.obs.takeRecords();
}
const schedule = (st: TState) => {
  if (!st.raf) st.raf = requestAnimationFrame(() => apply(st));
};
const announce = () => document.dispatchEvent(new CustomEvent(TT_ACTIVE));

function onThClick(e: MouseEvent) {
  const th = e.currentTarget as HTMLTableCellElement;
  const target = e.target as Element;
  // Un lien, un bouton ou un champ de l'en-tête garde son rôle (seulement ceux de l'en-tête : le tableau peut être dans une carte cliquable)
  const hit = target.closest('a, button, input, select, textarea, label, [role=button]');
  if (target.closest('.tt-ctl') || (hit && th.contains(hit))) return;
  if (ownControl(th)) return;
  const t = th.closest('table');
  const st = t && states.get(t);
  const col = t ? headCells(t).find((x) => x.th === th)?.col : undefined;
  if (!st || col == null) return;
  const first: Dir = kindOf(columnValues(st, col)) === 'num' ? 'desc' : 'asc';
  if (st.sort?.col !== col) st.sort = { col, dir: first };
  else if (st.sort.dir === first) st.sort = { col, dir: first === 'asc' ? 'desc' : 'asc' };
  else st.sort = null;
  setSort(st, st.sort);
}
function setSort(st: TState, sort: TState['sort']) {
  st.sort = sort;
  if (sort) {
    st.moved = true;
    announce();
  }
  apply(st);
}

// ---------------------------------------------------------------------------------------------------------------------
// Fenêtre de filtre

let pop: { el: HTMLElement; st: TState; th: HTMLTableCellElement; refresh: () => void; close: () => void } | null = null;

function togglePop(st: TState, th: HTMLTableCellElement, col: number) {
  const same = pop?.th === th;
  pop?.close();
  if (!same) openPop(st, th, col);
}

function openPop(st: TState, th: HTMLTableCellElement, col: number) {
  const label = thLabel(th);
  const el = document.createElement('div');
  el.className = 'colh-pop tt-pop';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', tx('title', { c: label }));
  const own = ownControl(th);
  // Valeurs de la colonne : une case par valeur s'il y en a peu
  const counts = new Map<string, { label: string; n: number }>();
  for (const v of columnValues(st, col)) {
    const k = norm(v);
    const x = counts.get(k) ?? { label: isEmpty(v) ? tx('empty') : v.length > 70 ? `${v.slice(0, 68)}…` : v, n: 0 };
    x.n++;
    counts.set(k, x);
  }
  const vals = [...counts.entries()].sort((a, b) => a[1].label.localeCompare(b[1].label, undefined, { numeric: true }));
  const get = (): Filter => st.filters.get(col) ?? { text: '', values: null };
  const set = (f: Filter) => {
    if (!f.text && !f.values) st.filters.delete(col);
    else {
      const had = st.filters.size;
      st.filters.set(col, f);
      if (!had) announce();
    }
    apply(st);
  };

  const title = document.createElement('div');
  title.className = 'colh-pop-title';
  title.textContent = tx('title', { c: label });
  el.appendChild(title);
  if (!own) {
    const row = document.createElement('div');
    row.className = 'tt-sortrow';
    for (const dir of ['asc', 'desc'] as Dir[]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.dir = dir;
      b.textContent = tx(dir);
      b.addEventListener('click', () => setSort(st, st.sort?.col === col && st.sort.dir === dir ? null : { col, dir }));
      row.appendChild(b);
    }
    el.appendChild(row);
  }
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'input tt-search';
  input.placeholder = tx('contains');
  input.setAttribute('aria-label', tx('contains'));
  input.value = get().text;
  input.addEventListener('input', () => set({ ...get(), text: input.value }));
  el.appendChild(input);
  let list: HTMLElement | null = null;
  if (vals.length > 1 && vals.length <= 60) {
    list = document.createElement('div');
    list.className = 'tt-vals';
    for (const [k, v] of vals) {
      const lab = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = k;
      cb.addEventListener('change', () => {
        const cur = get().values ?? new Set(vals.map(([x]) => x));
        const next = new Set(cur);
        if (cb.checked) next.add(k);
        else next.delete(k);
        set({ ...get(), values: next.size === vals.length ? null : next });
      });
      const span = document.createElement('span');
      span.textContent = v.label;
      const n = document.createElement('small');
      n.textContent = String(v.n);
      lab.append(cb, span, n);
      list.appendChild(lab);
    }
    el.appendChild(list);
  }
  const foot = document.createElement('div');
  foot.className = 'tt-foot';
  const count = document.createElement('span');
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'pr-clear';
  clear.textContent = tx('clear');
  clear.addEventListener('click', () => {
    st.filters.delete(col);
    input.value = '';
    if (st.sort?.col === col) st.sort = null;
    apply(st);
  });
  foot.append(count, clear);
  el.appendChild(foot);

  const refresh = () => {
    const f = get();
    list?.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((cb) => (cb.checked = !f.values || f.values.has(cb.value)));
    el.querySelectorAll<HTMLButtonElement>('.tt-sortrow button').forEach((b) => b.classList.toggle('on', st.sort?.col === col && st.sort.dir === b.dataset.dir));
    const all = bodiesGroups(st).flatMap((b) => b.groups.filter((g) => !g.pinned));
    count.textContent = tx('rows', { n: all.filter((g) => visibleGroup(st, g)).length, t: all.length });
  };
  document.body.appendChild(el);
  const r = th.querySelector('.tt-f')!.getBoundingClientRect();
  const w = el.offsetWidth || 270;
  el.style.top = `${Math.min(r.bottom + 6, window.innerHeight - Math.min(el.offsetHeight, window.innerHeight - 16) - 8)}px`;
  el.style.left = `${Math.max(8, Math.min(r.left - 8, window.innerWidth - w - 8))}px`;
  th.querySelector('.tt-f')!.classList.add('open');

  const away = (e: Event) => {
    const n = e.target as Node;
    if (!el.contains(n) && !th.querySelector('.tt-ctl')?.contains(n)) close();
  };
  const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
  const scroll = (e: Event) => {
    if (!el.contains(e.target as Node)) close();
  };
  const close = () => {
    el.remove();
    th.querySelector('.tt-f')?.classList.remove('open');
    document.removeEventListener('mousedown', away, true);
    document.removeEventListener('keydown', esc);
    window.removeEventListener('resize', close);
    window.removeEventListener('scroll', scroll, true);
    if (pop?.el === el) pop = null;
  };
  document.addEventListener('mousedown', away, true);
  document.addEventListener('keydown', esc);
  window.addEventListener('resize', close);
  window.addEventListener('scroll', scroll, true);
  pop = { el, st, th, refresh, close };
  refresh();
  input.focus();
}

// ---------------------------------------------------------------------------------------------------------------------
// Installation

function eligibleTable(t: HTMLTableElement) {
  if (t.hasAttribute('data-no-tools') || t.closest('[data-no-tools]') || EXCLUDED.some((c) => t.classList.contains(c))) return false;
  if (t.querySelector('thead .colh')) return false;
  return !!headRow(t)?.cells.length;
}

function enhance(t: HTMLTableElement) {
  const st: TState = { table: t, sort: null, filters: new Map(), natural: new WeakMap(), obs: null as unknown as MutationObserver, raf: 0, moved: false, hidden: false };
  st.obs = new MutationObserver((recs) => {
    track(st, recs);
    schedule(st);
  });
  st.obs.observe(t, { childList: true, subtree: true, characterData: true });
  // Un bouton de tri propre à l'écran : on lui rend d'abord l'ordre d'origine (avant que l'écran ne trie à son tour)
  t.addEventListener(
    'click',
    (e) => {
      const el = e.target as Element;
      if (!st.sort || !el.closest('thead') || el.closest('.tt-ctl')) return;
      const th = el.closest('th');
      if (el.closest('button, [role=button], a') && th && ownControl(th)) setSort(st, null);
    },
    true,
  );
  states.set(t, st);
  apply(st);
}

let installed = false;
/** Pose le tri et le filtre sur tous les tableaux, présents et à venir (à appeler une fois au démarrage) */
export function installTableTools() {
  if (installed || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  installed = true;
  let raf = 0;
  const scan = () => {
    raf = 0;
    for (const [t, st] of states)
      if (!t.isConnected) {
        st.obs.disconnect();
        states.delete(t);
        if (pop?.st === st) pop.close();
      }
    document.querySelectorAll('table').forEach((t) => {
      if (!states.has(t) && eligibleTable(t)) enhance(t);
    });
  };
  new MutationObserver(() => {
    if (!raf) raf = requestAnimationFrame(scan);
  }).observe(document.body, { childList: true, subtree: true });
  scan();
}
