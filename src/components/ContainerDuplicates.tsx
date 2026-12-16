// Deux fiches avec le même n° de conteneur (même fournisseur) : on propose de les fusionner, ou de les garder séparées
import { useState } from 'react';
import { Combine } from 'lucide-react';
import { CONTAINER_STATUS_LABEL, containerQty, duplicateContainers, useAuth, useStore } from '../data/store';
import type { Container } from '../data/types';
import { num } from '../lib/format';
import { toast } from './ui-shared';

const KEY = 'jb-ctn-not-duplicates';
const ORDER: Container['status'][] = ['a_booker', 'booking_demande', 'booke', 'en_transit', 'arrive'];
/** Celui qu'on garde : le plus avancé (booké, en transit…), sinon celui qui a le plus de lignes */
const keepOf = (g: Container[]) => [...g].sort((a, b) => ORDER.indexOf(b.status) - ORDER.indexOf(a.status) || b.allocations.length - a.allocations.length)[0];

export default function ContainerDuplicates() {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [ignored, setIgnored] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[];
    } catch {
      return [];
    }
  });
  const groups = duplicateContainers(state).filter(
    (g) =>
      !ignored.includes(
        g
          .map((c) => c.id)
          .sort()
          .join('+'),
      ),
  );
  if (!groups.length) return null;
  return (
    <div className="ctn-dups" role="region" aria-label="Conteneurs en double">
      {groups.map((g) => {
        const keep = keepOf(g);
        const id = g
          .map((c) => c.id)
          .sort()
          .join('+');
        const can = g.every((c) => c === keep || auth.allowed({ type: 'mergeContainers', keepId: keep.id, dropId: c.id }));
        return (
          <div key={id} className="ctn-dup">
            <Combine size={18} className="orange" />
            <span className="grow">
              <b>{keep.number}</b> est sur {g.length} fiches : {g.map((c) => `${c.id} (${CONTAINER_STATUS_LABEL[c.status]} · ${num(containerQty(c))} pcs)`).join(' · ')}. Même conteneur ?
            </span>
            {can && (
              <button
                type="button"
                className="btn sm primary"
                onClick={() => {
                  for (const c of g) if (c !== keep) dispatch({ type: 'mergeContainers', keepId: keep.id, dropId: c.id });
                  toast(`Conteneurs fusionnés dans ${keep.id} (${keep.number})`);
                }}
              >
                Fusionner dans {keep.id}
              </button>
            )}
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                const next = [...ignored, id];
                setIgnored(next);
                try {
                  localStorage.setItem(KEY, JSON.stringify(next));
                } catch {
                  /* choix non mémorisé */
                }
              }}
            >
              Ce sont 2 conteneurs différents
            </button>
          </div>
        );
      })}
    </div>
  );
}
