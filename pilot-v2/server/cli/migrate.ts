/**
 * Migration de la base (service « migration » du déploiement) : schéma, référentiels, classification V1.
 * Idempotent : peut être relancé sans risque.
 */
import { connect, prepareDatabase } from '../node';

const { db, pool } = await connect();
try {
  await prepareDatabase(db);
  console.log('[pilot] base à jour');
} finally {
  await pool.end();
}
