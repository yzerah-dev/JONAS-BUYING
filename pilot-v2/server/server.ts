/** Démarrage de l'API (ou du worker avec --worker). La logique est dans node.ts, réutilisée par les scripts CLI. */
import { main } from './node';

main().catch((e) => {
  console.error('[pilot] arrêt :', e);
  process.exit(1);
});
