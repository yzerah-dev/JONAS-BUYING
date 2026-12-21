/**
 * Paramètres de référence (table app_settings). Les taux de change sont fixés par la Finance :
 * sans taux, aucune conversion n'est faite et l'écran affiche « Manquant ».
 */
import type { Db } from './db';

export const CURRENCIES = ['USD', 'CNY', 'GBP', 'HKD', 'JPY', 'CHF', 'TRY', 'INR', 'VND', 'BDT'] as const;

/** Charge les taux enregistrés dans l'objet `target` (modifié sur place : l'application garde la même référence) */
export async function loadFx(db: Db, target: Record<string, number>): Promise<Record<string, number>> {
  const row = (await db.query<{ value: { rates?: Record<string, number> } }>("select value from app_settings where key = 'fx'")).rows[0];
  for (const k of Object.keys(target)) delete target[k];
  for (const [k, v] of Object.entries(row?.value?.rates ?? {})) if (typeof v === 'number' && v > 0) target[k] = v;
  return target;
}
