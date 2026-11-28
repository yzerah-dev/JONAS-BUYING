import { useEffect, useRef, useState, type ReactNode } from 'react';

function useWidth<T extends HTMLElement>(fallback = 600) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || fallback));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fallback]);
  return [ref, w] as const;
}

/** Compteur à palettes (chiffres dans des tuiles sombres) */
export function Flip({ value, label, sub }: { value: string; label: string; sub?: string }) {
  return (
    <div className="flip" aria-label={`${label} : ${value}`}>
      <div className="flip-label">{label}</div>
      <div className="flip-tiles" aria-hidden>
        {[...value].map((ch, i) =>
          ch === ' ' ? (
            <span key={i} className="flip-gap" />
          ) : (
            <span key={i} className={`flip-tile ${/\d/.test(ch) ? '' : 'sym'}`}>
              {ch}
            </span>
          ),
        )}
      </div>
      {sub && <div className="flip-sub">{sub}</div>}
    </div>
  );
}

/** Carte du cockpit : titre, sous-titre, actions à droite */
export function Panel({ title, sub, right, children, dark, className = '' }: { title: string; sub?: string; right?: ReactNode; children: ReactNode; dark?: boolean; className?: string }) {
  return (
    <section className={`ck-panel ${dark ? 'dark' : ''} ${className}`} aria-label={title}>
      <header className="ck-ph">
        <div>
          <h3>{title}</h3>
          {sub && <div className="ck-sub">{sub}</div>}
        </div>
        {right}
      </header>
      {children}
    </section>
  );
}

const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= v) ?? v;
};

/** Courbe mensuelle (une série) : passé en trait plein, à venir en pointillé (prévision), réticule et infobulle au survol */
export function MonthLine({
  points,
  format,
  axisFormat,
}: {
  points: { label: string; v: number; future: boolean; current: boolean }[];
  format: (v: number) => string;
  axisFormat: (v: number) => string;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 230;
  const m = { l: 52, r: 14, t: 14, b: 26 };
  const max = niceMax(Math.max(...points.map((p) => p.v)) * 1.1);
  const x = (i: number) => m.l + (i * (W - m.l - m.r)) / Math.max(1, points.length - 1);
  const y = (v: number) => m.t + (1 - v / max) * (H - m.t - m.b);
  const cur = Math.max(
    0,
    points.findIndex((p) => p.current),
  );
  const line = (a: number, b: number) =>
    points
      .slice(a, b + 1)
      .map((p, k) => `${k ? 'L' : 'M'}${x(a + k).toFixed(1)},${y(p.v).toFixed(1)}`)
      .join('');
  const area = `${line(0, cur)}L${x(cur)},${y(0)}L${x(0)},${y(0)}Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  return (
    <div className="ck-chart" ref={ref}>
      <svg
        width={W}
        height={H}
        role="img"
        aria-label="Achats par semaine"
        onMouseMove={(e) => {
          const b = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const i = Math.round(((e.clientX - b.left - m.l) / (W - m.l - m.r)) * (points.length - 1));
          setHover(i >= 0 && i < points.length ? i : null);
        }}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="ck-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#12896c" stopOpacity="0.22" />
            <stop offset="1" stopColor="#12896c" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect x={x(cur)} y={m.t} width={W - m.r - x(cur)} height={H - m.t - m.b} fill="#f6efd9" opacity="0.55" />
        <text x={W - m.r - 4} y={H - m.b - 6} textAnchor="end" className="ck-axis">
          À venir
        </text>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} stroke="#e4eae8" />
            <text x={m.l - 8} y={y(t) + 4} textAnchor="end" className="ck-axis">
              {axisFormat(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => (
          <text key={p.label} x={x(i)} y={H - 6} textAnchor="middle" className={`ck-axis ${p.current ? 'strong' : ''}`}>
            {p.label}
          </text>
        ))}
        <path d={area} fill="url(#ck-area)" />
        <path d={line(0, cur)} fill="none" stroke="#12896c" strokeWidth="2" strokeLinejoin="round" />
        <path d={line(cur, points.length - 1)} fill="none" stroke="#12896c" strokeWidth="2" strokeDasharray="5 5" opacity="0.7" />
        <circle cx={x(cur)} cy={y(points[cur].v)} r="5" fill="#12896c" stroke="#fff" strokeWidth="2" />
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={m.t} y2={H - m.b} stroke="#0c6e56" strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(points[hover].v)} r="5" fill="#fff" stroke="#12896c" strokeWidth="2" />
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="ck-tip" style={{ left: Math.min(W - 150, Math.max(0, x(hover) - 70)), top: Math.max(0, y(points[hover].v) - 58) }}>
          <b>{points[hover].label}</b>
          <span>
            {format(points[hover].v)}
            {points[hover].future ? ' · départ à venir' : ''}
          </span>
        </div>
      )}
    </div>
  );
}

/** Barres horizontales (une série), valeur écrite au bout ; le survol met la barre en avant */
export function HBars({ rows }: { rows: { id: string; label: string; sub?: string; v: number; value: string; extra?: string }[] }) {
  const max = Math.max(...rows.map((r) => r.v), 1);
  return (
    <div className="ck-bars" role="table">
      {rows.map((r) => (
        <div key={r.id} className="ck-bar" role="row" title={`${r.label} : ${r.value}${r.extra ? ` · ${r.extra}` : ''}`}>
          <span className="ck-bar-l" role="cell">
            <b>{r.label}</b>
            {r.sub && <small>{r.sub}</small>}
          </span>
          <span className="ck-bar-track" role="cell">
            <span className="ck-bar-fill" style={{ width: `${Math.max(2, (r.v / max) * 100)}%` }} />
          </span>
          <span className="ck-bar-v" role="cell">
            {r.value}
            {r.extra && <small>{r.extra}</small>}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Carte de chaleur : lignes × semaines, une teinte (clair → foncé) ; infobulle par case */
export function Heatmap({ cols, rows, legend }: { cols: string[]; rows: { label: string; sub?: string; cells: { v: number; text: string; title: string; over?: boolean }[] }[]; legend: string }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.cells.map((c) => c.v)));
  const shade = (v: number) => {
    if (!v) return { background: '#f2f5f4', color: '#9aa5a1' };
    const t = 0.18 + 0.82 * (v / max);
    const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
    return { background: `rgb(${mix(214, 12)}, ${mix(240, 110)}, ${mix(230, 86)})`, color: t > 0.55 ? '#fff' : '#0c3f34' };
  };
  return (
    <div className="ck-heat-wrap">
      <table className="ck-heat">
        <thead>
          <tr>
            <th />
            {cols.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">
                {r.label}
                {r.sub && <small>{r.sub}</small>}
              </th>
              {r.cells.map((c, i) => (
                <td key={i} title={c.title}>
                  <span className={`ck-cell ${c.over ? 'over' : ''}`} style={shade(c.v)}>
                    {c.text}
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ck-legend small muted">
        <span>{legend}</span>
        <span className="ck-scale">
          {[0.15, 0.35, 0.55, 0.75, 1].map((f) => (
            <i key={f} style={shade(f * max)} />
          ))}
        </span>
      </div>
    </div>
  );
}

/** Remplissage d'un conteneur : une case par m³ (chargé / libre) */
export function ContainerFill({ cbm, capacity }: { cbm: number; capacity: number }) {
  const n = Math.round(capacity);
  const filled = Math.min(n, Math.round(cbm));
  return (
    <div className="ck-fill" role="img" aria-label={`${Math.round(cbm)} m³ chargés sur ${n} m³`}>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < filled ? 'on' : ''} />
      ))}
    </div>
  );
}

/** Anneau de pourcentage */
export function RingPct({ v, label }: { v: number; label: string }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <div className="ck-ring">
      <svg width="76" height="76" viewBox="0 0 76 76" aria-hidden>
        <circle cx="38" cy="38" r={r} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="7" />
        <circle cx="38" cy="38" r={r} fill="none" stroke="#f2b134" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${c * Math.min(1, v)} ${c}`} transform="rotate(-90 38 38)" />
      </svg>
      <b>{Math.round(v * 100)} %</b>
      <small>{label}</small>
    </div>
  );
}
