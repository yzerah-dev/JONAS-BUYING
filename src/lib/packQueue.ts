import { trackDone, trackOf, type State } from '../data/store';
import { VALIDATION_STEPS, type PackFile, type PackTarget, type Product } from '../data/types';

export type PackItem = { p: Product; target: PackTarget; file?: PackFile; files: PackFile[]; version: number; step: (typeof VALIDATION_STEPS)[number] };

/** Packs (et displays) dont la prochaine validation revient à l'utilisateur, avec les fichiers de la dernière version */
export function packsToValidate(s: State, allowed: (a: { type: 'validatePack'; productId: string; target?: PackTarget }) => boolean): PackItem[] {
  const out: PackItem[] = [];
  for (const p of s.products) {
    for (const target of ['pack', 'display'] as const) {
      if (target === 'display' && !p.display) continue;
      if (trackDone(p, target) || !allowed({ type: 'validatePack', productId: p.id, target })) continue;
      const tr = trackOf(p, target);
      const packs = (tr.files ?? []).filter((f) => f.kind === 'pack').sort((a, b) => (b.version ?? 0) - (a.version ?? 0));
      const file = packs[0];
      const version = Math.max(tr.artworkVersions, file?.version ?? 0);
      if (!version) continue;
      if (tr.rejection && tr.rejection.version >= version) continue; // modification demandée : en attente du designer
      const step = VALIDATION_STEPS.find((st) => tr.validations[st].state !== 'done')!;
      const files = file ? packs.filter((f) => (f.version ?? 0) === (file.version ?? 0)) : [];
      out.push({ p, target, file, files, version, step });
    }
  }
  return out;
}
