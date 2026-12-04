// Plan de chargement d'un conteneur en Excel : en-tête (conteneur, fournisseur, dates) puis une ligne par produit, avec totaux.
import { byId, containerCapacity, containerCbm, containerEta, containerEtd, containerQty, type State } from '../data/store';
import type { Container } from '../data/types';
import { weekLabel } from './format';

export const loadingPlanFileName = (c: Container) => `Plan de chargement ${c.number ?? c.id}.xlsx`;

type Xlsx = typeof import('xlsx');

export async function loadingPlanXlsx(s: State, c: Container): Promise<Blob> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, containerSheet(XLSX, s, c), 'Plan de chargement');
  return toBlob(XLSX, wb);
}

const toBlob = (XLSX: Xlsx, wb: import('xlsx').WorkBook) => {
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
};

export const globalPlanFileName = (pfId: string) => `Plan de chargement global ${pfId}.xlsx`;

/**
 * Plan de chargement global d'une proforma : une feuille « Récapitulatif » (tous les conteneurs : n°, références,
 * client, ports, date de chargement, remplissage, pièces, cartons, CBM, poids), puis une feuille par conteneur.
 */
export async function globalLoadingPlanXlsx(s: State, containers: Container[], pfId: string): Promise<Blob> {
  const XLSX = await import('xlsx');
  const sup = byId(s.suppliers, containers[0]?.supplierId ?? '');
  const kg = (c: Container) => c.allocations.reduce((t, a) => t + a.qty * (byId(s.products, a.productId).weight ?? 0), 0);
  const ctn = (c: Container) =>
    c.allocations.reduce((t, a) => {
      const p = byId(s.products, a.productId);
      return t + (p.pcb ? a.qty / p.pcb : 0);
    }, 0);
  const r2 = (n: number, d = 100) => Math.round(n * d) / d;
  const head: (string | number)[][] = [
    ['JONAS INTERNATIONAL – PLAN DE CHARGEMENT GLOBAL / GLOBAL LOADING PLAN'],
    [],
    ['Proforma', pfId, '', 'Fournisseur / Supplier', sup.name],
    ['Conteneurs / Containers', containers.length],
    [],
    [
      'N°',
      'Conteneur / Container',
      'Type',
      'Réf. fournisseur / Supplier ref',
      'Réf. JONAS / client',
      'Client',
      'Port départ / From',
      'Port arrivée / To',
      'Chargement / Loading',
      'Transitaire / Forwarder',
      'Remplissage / Fill',
      'Quantité / QTY (pcs)',
      'Cartons / CTNS',
      'CBM',
      'Poids brut / G.W. (kg)',
    ],
  ];
  const rows = containers.map((c, i) => {
    const cbm = containerCbm(s, c);
    return [
      `C${i + 1}`,
      c.label ? `${c.label} (${c.number ?? c.id})` : (c.number ?? c.id),
      c.type,
      c.supplierRef ?? '',
      c.clientRef ?? '',
      c.client ?? '',
      c.portFrom ?? '',
      c.portTo ?? '',
      `${c.loading?.date ?? containerEtd(c)} (${weekLabel(c.loading?.date ?? containerEtd(c))})`,
      c.forwarder ?? '—',
      `${Math.round((cbm / containerCapacity(c)) * 100)} %`,
      containerQty(c),
      r2(ctn(c)),
      r2(cbm, 1000),
      r2(kg(c), 10),
    ];
  });
  const sum = (k: number) => rows.reduce((t, r) => t + Number(r[k]), 0);
  const total = ['TOTAL', '', '', '', '', '', '', '', '', '', '', sum(11), r2(sum(12)), r2(sum(13), 1000), r2(sum(14), 10)];
  const ws = XLSX.utils.aoa_to_sheet([...head, ...rows, total]);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 15 },
    { wch: 6 },
    { wch: 18 },
    { wch: 18 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 20 },
    { wch: 15 },
    { wch: 11 },
    { wch: 14 },
    { wch: 12 },
    { wch: 10 },
    { wch: 14 },
  ];
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 8 } }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Récapitulatif');
  containers.forEach((c, i) => XLSX.utils.book_append_sheet(wb, containerSheet(XLSX, s, c), `C${i + 1} ${(c.number ?? c.id).slice(0, 24)}`));
  return toBlob(XLSX, wb);
}

/** Feuille d'un conteneur : en-tête puis une ligne par produit, avec totaux */
function containerSheet(XLSX: Xlsx, s: State, c: Container) {
  const sup = byId(s.suppliers, c.supplierId);
  const cbm = containerCbm(s, c);
  const head: (string | number)[][] = [
    ['JONAS INTERNATIONAL – PLAN DE CHARGEMENT / LOADING PLAN'],
    ...(c.client || c.supplierRef || c.clientRef ? [['Client', c.client ?? '', '', 'Réf. fournisseur / JONAS', [c.supplierRef, c.clientRef].filter(Boolean).join(' / ')]] : []),
    [],
    ['Conteneur / Container', c.number ?? c.id, '', 'Type', c.type],
    ['Fournisseur / Supplier', sup.name, '', 'Booking', c.bookingNo ?? '—'],
    ['Chargement / Loading (ETD)', `${containerEtd(c)} (${weekLabel(containerEtd(c))})`, '', 'Arrivée / ETA', `${containerEta(c)} (${weekLabel(containerEta(c))})`],
    ['Port départ / From', c.portFrom ?? '', '', 'Port arrivée / To', c.portTo ?? ''],
    ['Transitaire / Forwarder', c.forwarder ?? '—', '', 'Remplissage / Fill', `${Math.round((cbm / containerCapacity(c)) * 100)} %`],
    [],
    [
      'Réf. JONAS',
      'Réf. fournisseur / Supplier ref',
      'EAN',
      'Désignation / Description',
      'Proforma',
      'Colisage / PCS per CTN',
      'Quantité / QTY (pcs)',
      'Cartons / CTNS',
      'm³ / carton',
      'CBM total',
      'Poids brut / G.W. (kg)',
    ],
  ];
  const rows = c.allocations.map((a) => {
    const p = byId(s.products, a.productId);
    const ctns = p.pcb ? a.qty / p.pcb : 0;
    return [
      p.ref,
      p.supplierRef ?? '',
      p.ean ?? '',
      p.description?.en || p.name,
      a.proformaId,
      p.pcb,
      a.qty,
      Math.round(ctns * 100) / 100,
      p.cbmCarton,
      Math.round(ctns * p.cbmCarton * 1000) / 1000,
      Math.round(a.qty * (p.weight ?? 0) * 10) / 10,
    ];
  });
  const totCtn = rows.reduce((t, r) => t + Number(r[7]), 0);
  const totKg = rows.reduce((t, r) => t + Number(r[10]), 0);
  const total = ['TOTAL', '', '', '', '', '', containerQty(c), Math.round(totCtn * 100) / 100, '', Math.round(cbm * 1000) / 1000, Math.round(totKg * 10) / 10];
  const ws = XLSX.utils.aoa_to_sheet([...head, ...rows, total, [], [`Capacité / Capacity : ${containerCapacity(c)} m³`]]);
  ws['!cols'] = [{ wch: 14 }, { wch: 18 }, { wch: 15 }, { wch: 46 }, { wch: 15 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 11 }, { wch: 11 }, { wch: 14 }];
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }];
  return ws;
}
