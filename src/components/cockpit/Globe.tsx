import { useEffect, useMemo, useRef, useState } from 'react';
import { geoEquirectangular, geoGraticule10, geoOrthographic, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import landTopo from 'world-atlas/land-110m.json';
import { densify, pointAt, portCoords, seaRoute, type LonLat } from '../../lib/geo';

export interface GlobeShip {
  id: string;
  label: string;
  route: LonLat[];
  /** Avancement sur la route (0 → 1) */
  t: number;
  late?: boolean;
}
export interface GlobePort {
  name: string;
  n: number;
}

// Terres en points (grille de 2°), calculées une fois : les terres sont dessinées sur une petite image
// équirectangulaire (1 px = 1°), puis on lit les pixels — quelques millisecondes au lieu de milliers de tests de polygones
let LAND_DOTS: LonLat[] | null = null;
function landDots(): LonLat[] {
  if (LAND_DOTS) return LAND_DOTS;
  const topo = landTopo as unknown as Topology<{ land: GeometryCollection }>;
  const land = feature(topo, topo.objects.land) as unknown as GeoPermissibleObjects;
  const W = 360;
  const H = 180;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const out: LonLat[] = [];
  if (!ctx) return (LAND_DOTS = out);
  const proj = geoEquirectangular()
    .scale(W / (2 * Math.PI))
    .translate([W / 2, H / 2]);
  ctx.fillStyle = '#000';
  ctx.beginPath();
  geoPath(proj, ctx)(land);
  ctx.fill();
  const px = ctx.getImageData(0, 0, W, H).data;
  for (let lat = -58; lat <= 78; lat += 2) {
    // Espacement en longitude corrigé par la latitude : densité régulière à la surface
    const step = 2 / Math.max(0.35, Math.cos((lat * Math.PI) / 180));
    for (let lon = -180; lon < 180; lon += step) {
      const x = Math.min(W - 1, Math.floor(lon + 180));
      const y = Math.min(H - 1, Math.floor(90 - lat));
      if (px[(y * W + x) * 4 + 3] > 127) out.push([lon, lat]);
    }
  }
  LAND_DOTS = out;
  return out;
}

const HUB = 'Le Havre';
const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Globe des flux : ports de chargement, route maritime vers Le Havre, conteneurs en mer placés d'après leurs dates.
 * Glisser pour tourner ; survol / clic sur un conteneur pour son détail.
 */
export default function Globe({ ships, ports, selected, onSelect }: { ships: GlobeShip[]; ports: GlobePort[]; selected?: string; onSelect: (id: string) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const rot = useRef<[number, number]>([-62, -24]);
  const spin = useRef(!reduced);
  const drag = useRef<{ x: number; y: number; r: [number, number]; moved: boolean } | null>(null);
  const [size, setSize] = useState(420);
  const [hover, setHover] = useState<{ x: number; y: number; ship: GlobeShip } | null>(null);
  const dots = useMemo(() => landDots(), []);
  const routes = useMemo(() => {
    const seen = new Map<string, LonLat[]>();
    for (const p of ports) seen.set(p.name, densify(seaRoute(p.name, HUB)));
    return [...seen.values()];
  }, [ports]);
  const shipPos = useMemo(() => ships.map((s) => ({ s, at: pointAt(s.route, s.t) })), [ships]);
  const projRef = useRef<ReturnType<typeof geoOrthographic> | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize(Math.max(240, Math.min(el.clientWidth, el.clientHeight || el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = size * dpr;
    cv.height = size * dpr;
    const ctx = cv.getContext('2d')!;
    const proj = geoOrthographic()
      .translate([size / 2, size / 2])
      .scale(size / 2 - 6)
      .clipAngle(90);
    projRef.current = proj;
    const path = geoPath(proj, ctx);
    let raf = 0;
    let last = performance.now();
    const visible = (p: LonLat) => {
      const r = proj.rotate();
      const c: LonLat = [-r[0], -r[1]];
      const toRad = Math.PI / 180;
      return Math.sin(c[1] * toRad) * Math.sin(p[1] * toRad) + Math.cos(c[1] * toRad) * Math.cos(p[1] * toRad) * Math.cos((p[0] - c[0]) * toRad) > 0;
    };
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (spin.current && !drag.current) rot.current = [rot.current[0] + dt * 4, rot.current[1]];
      proj.rotate(rot.current);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      // Sphère
      const g = ctx.createRadialGradient(size * 0.38, size * 0.32, size * 0.05, size / 2, size / 2, size / 2);
      g.addColorStop(0, '#2b8a7c');
      g.addColorStop(1, '#0d4a42');
      ctx.beginPath();
      path({ type: 'Sphere' });
      ctx.fillStyle = g;
      ctx.fill();
      ctx.beginPath();
      path(geoGraticule10());
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Terres
      ctx.fillStyle = 'rgba(214, 245, 235, 0.8)';
      for (const d of dots) {
        if (!visible(d)) continue;
        const p = proj(d);
        if (p) ctx.fillRect(p[0] - 1.1, p[1] - 1.1, 2.2, 2.2);
      }
      // Routes
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(242, 177, 52, 0.85)';
      ctx.setLineDash([4, 4]);
      for (const r of routes) {
        ctx.beginPath();
        path({ type: 'LineString', coordinates: r });
        ctx.stroke();
      }
      ctx.setLineDash([]);
      // Ports
      const portDot = (ll: LonLat, label: string, hub: boolean) => {
        if (!visible(ll)) return;
        const p = proj(ll);
        if (!p) return;
        ctx.beginPath();
        ctx.arc(p[0], p[1], hub ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = hub ? '#f2b134' : '#fff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0d4a42';
        ctx.stroke();
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillText(label.toUpperCase(), p[0] + 7, p[1] - 6);
      };
      for (const p of ports) portDot(portCoords(p.name), p.name, false);
      portDot(portCoords(HUB), HUB, true);
      // Conteneurs en mer
      for (const { s, at } of shipPos) {
        if (!visible(at)) continue;
        const p = proj(at);
        if (!p) continue;
        const sel = s.id === selected;
        ctx.beginPath();
        ctx.arc(p[0], p[1], sel ? 7 : 5, 0, Math.PI * 2);
        ctx.fillStyle = s.late ? '#ff8a65' : '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = sel ? '#f2b134' : '#0d4a42';
        ctx.stroke();
      }
      if (spin.current || drag.current) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    const kick = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      raf = requestAnimationFrame(draw);
    };
    (cv as HTMLCanvasElement & { kick?: () => void }).kick = kick;
    return () => cancelAnimationFrame(raf);
  }, [size, dots, routes, ports, shipPos, selected]);

  const hit = (x: number, y: number) => {
    const proj = projRef.current;
    if (!proj) return undefined;
    let best: { d: number; s: GlobeShip; p: [number, number] } | undefined;
    for (const { s, at } of shipPos) {
      const p = proj(at);
      if (!p) continue;
      // côté caché du globe : ignoré
      const r = proj.rotate();
      const c = [-r[0], -r[1]];
      const toRad = Math.PI / 180;
      if (Math.sin(c[1] * toRad) * Math.sin(at[1] * toRad) + Math.cos(c[1] * toRad) * Math.cos(at[1] * toRad) * Math.cos((at[0] - c[0]) * toRad) <= 0) continue;
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < 16 && (!best || d < best.d)) best = { d, s, p };
    }
    return best;
  };
  const local = (e: React.PointerEvent) => {
    const b = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const kick = () => (canvas.current as (HTMLCanvasElement & { kick?: () => void }) | null)?.kick?.();

  return (
    <div className="glb" ref={wrap}>
      <canvas
        ref={canvas}
        style={{ width: size, height: size, cursor: hover ? 'pointer' : 'grab', touchAction: 'none' }}
        role="img"
        aria-label={`Globe : ${ships.length} conteneur(s) en mer vers ${HUB}`}
        onPointerDown={(e) => {
          spin.current = false;
          drag.current = { ...local(e), r: [...rot.current] as [number, number], moved: false };
          (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
          kick();
        }}
        onPointerMove={(e) => {
          const { x, y } = local(e);
          const d = drag.current;
          if (d) {
            if (Math.abs(x - d.x) + Math.abs(y - d.y) > 3) d.moved = true;
            rot.current = [d.r[0] + (x - d.x) * 0.35, Math.max(-60, Math.min(60, d.r[1] - (y - d.y) * 0.35))];
            setHover(null);
            return;
          }
          const h = hit(x, y);
          setHover(h ? { x: h.p[0], y: h.p[1], ship: h.s } : null);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved) {
            const { x, y } = local(e);
            const h = hit(x, y);
            if (h) onSelect(h.s.id);
          }
          kick();
        }}
        onPointerLeave={() => setHover(null)}
      />
      {hover && (
        <div className="glb-tip" style={{ left: hover.x, top: hover.y }}>
          {hover.ship.label}
        </div>
      )}
    </div>
  );
}
