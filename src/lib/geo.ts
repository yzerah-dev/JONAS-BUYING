// Géographie du cockpit : ports, route maritime Asie → Le Havre (par Singapour, Suez et Gibraltar),
// position d'un conteneur sur sa route d'après ses dates de départ et d'arrivée.
import { geoDistance, geoInterpolate } from 'd3-geo';
import type { Container, ISODate } from '../data/types';
import { diffDays } from './format';

export type LonLat = [number, number];

/** Ports de chargement et de destination [longitude, latitude] */
export const PORTS: Record<string, LonLat> = {
  ningbo: [121.85, 29.93],
  shanghai: [121.8, 31.2],
  xiamen: [118.07, 24.45],
  yantian: [114.27, 22.57],
  shenzhen: [114.27, 22.57],
  nansha: [113.6, 22.75],
  guangzhou: [113.6, 22.75],
  hongkong: [114.17, 22.3],
  qingdao: [120.38, 36.07],
  tianjin: [117.8, 38.98],
  busan: [129.04, 35.1],
  'ho chi minh': [106.75, 10.77],
  'le havre': [0.11, 49.49],
};

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Coordonnées d'un port (par défaut : côte chinoise) */
export const portCoords = (name?: string): LonLat => PORTS[norm(name ?? '')] ?? [118, 26];

/** Points de passage de la route maritime Asie → Europe du Nord (après le détroit de Taïwan) */
const SEA_LANE: LonLat[] = [
  [110.5, 12.5], // mer de Chine méridionale
  [104.3, 1.2], // Singapour
  [95.3, 5.9], // pointe de Sumatra
  [80.6, 5.6], // sud du Sri Lanka
  [51.5, 12.3], // golfe d'Aden
  [43.4, 12.6], // Bab-el-Mandeb
  [38.6, 20.5], // mer Rouge
  [32.55, 29.9], // Suez
  [32.3, 31.4], // Port-Saïd
  [15.5, 36.0], // Malte
  [-5.6, 35.95], // Gibraltar
  [-9.6, 38.8], // Lisbonne
  [-5.6, 48.6], // Ouessant
  [-1.0, 50.0], // Manche
];

/** Route complète d'un port de chargement au port d'arrivée */
export function seaRoute(from?: string, to?: string): LonLat[] {
  const a = portCoords(from);
  const b = portCoords(to ?? 'Le Havre');
  // Ports au nord (Corée, Qingdao, Shanghai) : descente le long de la côte avant la mer de Chine
  const coast: LonLat[] =
    a[1] > 27
      ? [
          [123.5, 27.5],
          [119.6, 23.2],
        ]
      : a[1] > 23
        ? [[118.8, 22.6]]
        : [];
  return [a, ...coast, ...SEA_LANE, b];
}

/** Longueur d'une route (radians), et point à une fraction t ∈ [0, 1] de son parcours */
export function routeLength(route: LonLat[]) {
  let d = 0;
  for (let i = 1; i < route.length; i++) d += geoDistance(route[i - 1], route[i]);
  return d;
}

export function pointAt(route: LonLat[], t: number): LonLat {
  const total = routeLength(route);
  let left = Math.max(0, Math.min(1, t)) * total;
  for (let i = 1; i < route.length; i++) {
    const seg = geoDistance(route[i - 1], route[i]);
    if (left <= seg || i === route.length - 1) return geoInterpolate(route[i - 1], route[i])(seg ? Math.min(1, left / seg) : 0);
    left -= seg;
  }
  return route[route.length - 1];
}

/** Route découpée en petits segments (tracé lisse sur le globe) */
export function densify(route: LonLat[], step = 0.02): LonLat[] {
  const out: LonLat[] = [route[0]];
  for (let i = 1; i < route.length; i++) {
    const n = Math.max(1, Math.ceil(geoDistance(route[i - 1], route[i]) / step));
    const f = geoInterpolate(route[i - 1], route[i]);
    for (let k = 1; k <= n; k++) out.push(f(k / n));
  }
  return out;
}

/** Avancement d'un conteneur en mer : 0 au départ, 1 à l'arrivée (d'après ETD réel/prévu et ETA) */
export function voyageProgress(c: Container, today: ISODate) {
  const etd = c.etdReal ?? c.etdPlanned;
  const eta = c.etaReal ?? c.etaRevised ?? c.etaPlanned;
  const total = Math.max(1, diffDays(eta, etd));
  return Math.max(0, Math.min(1, diffDays(today, etd) / total));
}
