# Annexe — Dimensionnement de l'infrastructure OVHcloud

> **Avertissement** : les gammes et prix cités sont des **ordres de grandeur indicatifs, hors
> taxes, à vérifier sur ovhcloud.com** au moment de la commande (offres, régions, promotions et
> tarifs évoluent souvent). Ce document n'engage aucune dépense : toute commande relève d'une
> **décision de Jonas France**.

## 1. Hypothèses de charge (année 1)

| Paramètre | Hypothèse |
|---|---|
| Utilisateurs | ≈ 50 comptes internes et externes, 15–25 simultanés aux heures de pointe |
| Articles | quelques dizaines de milliers de fiches (attributs, classifications V1, historique) |
| Base de données | 2–10 Go la première année (index et historique compris), croissance modérée |
| Documents (DAM/GED) | **50 à 200 Go** la première année (photos, fiches techniques, certificats, PDF) |
| Dépôt maximal | 250 Mo par fichier (`PILOT_TAILLE_MAX_DEPOT`) |
| Traitements lourds | imports/exports Excel, vignettes d'images, génération de PDF, appels IA (worker) |
| Disponibilité | heures ouvrées en priorité ; RPO ≤ 1 h, RTO ≤ 4 h (cf. `06-sauvegarde-restauration.md`) |

## 2. Besoins par service (production)

Limites fixées dans `docker-compose.yml` / `prod.env.example` :

| Service | Mémoire (limite) | CPU (limite) | Remarque |
|---|---|---|---|
| PostgreSQL 16 | 6 Go (`shared_buffers` 2 Go) | 3 | + cache disque du système (≈ 8 Go visés) |
| API | 1,5 Go | 3 | Node 22 |
| Worker | 1,5 Go | 2 | imports, vignettes, PDF, IA |
| ClamAV | 3 Go | 1 | la base de signatures est chargée en mémoire (doublée pendant les rechargements) |
| Caddy | 256 Mo | 1 | |
| Supervision (Prometheus, Grafana, Alertmanager, exporteurs) | ≈ 2 Go | ≈ 3 | rétention Prometheus 30 jours |
| Tâches de sauvegarde (jetables) | ≈ 1 Go | 1–2 | pgBackRest `process-max=2`, restic |
| **Total des limites** | **≈ 15 Go** | — | + cache disque PostgreSQL et système : **32 Go conseillés** |

Disque (production) :

| Usage | Taille année 1 | Remarque |
|---|---|---|
| Système, Docker (images, journaux) | 40–60 Go | |
| Base + WAL + file d'attente d'archivage | 20–40 Go | file pgBackRest bornée à 8 Go |
| Test de restauration mensuel | = taille de la base | volume jetable |
| Copie de sécurité avant restauration | = taille de la base | supprimée après validation |
| Exports logiques locaux (7 jours) | 5–15 Go | |
| Documents | 50–200 Go, **prévoir 500 Go** à 3 ans | disque ou partition dédiés recommandés |
| **Total** | **≈ 300 Go utiles minimum, 1 To confortable** | SSD/NVMe pour la base |

## 3. Option A — VPS (simplicité, coût d'entrée faible)

| Rôle | Gabarit visé | Exemple de gamme OVHcloud | Ordre de grandeur |
|---|---|---|---|
| Prod | 8 vCPU, 32 Go, ≥ 300 Go NVMe (+ disque additionnel pour les documents si besoin) | VPS de milieu/haut de gamme (vCores, NVMe, trafic illimité) | ≈ 30–60 €/mois |
| Beta | 4–6 vCPU, 8–16 Go, ≥ 150 Go | VPS d'entrée/milieu de gamme | ≈ 10–25 €/mois |

- **Avantages** : mise à disposition rapide, montée en gamme simple, console KVM, coût bas.
- **Limites** : ressources partagées (performances moins prévisibles), pas de RAID visible ni
  de choix fin des disques, espace disque limité par gabarit (documents à placer sur un disque
  additionnel), redimensionnement parfois avec redémarrage.

## 4. Option B — Serveur dédié (prod) + VPS (beta)

| Rôle | Gabarit visé | Exemple de gamme OVHcloud | Ordre de grandeur |
|---|---|---|---|
| Prod | 6–8 cœurs physiques, 32–64 Go ECC, **2 × 512 Go à 1 To NVMe en RAID 1** (+ disque documents) | dédiés « Rise » ou « Advance » | ≈ 70–150 €/mois (+ frais d'installation éventuels) |
| Beta | comme en option A | VPS | ≈ 10–25 €/mois |

- **Avantages** : ressources dédiées, RAID 1 (tolérance à la panne d'un disque), grands
  disques, KVM/IPMI, anti-DDoS, performances prévisibles pour la base.
- **Limites** : délai de livraison (de quelques minutes à plusieurs jours selon stock),
  engagement éventuel, remplacement matériel par intervention OVH.

## 5. Stockage objet (sauvegardes)

| Bucket | Région | Contenu | Volume estimé année 1 (prod) |
|---|---|---|---|
| A — pgBackRest | région 1 (ex. Gravelines) | base : 4 complètes + différentielles + WAL, compressés | 20–60 Go |
| B — restic (versionné, Object Lock) | région 2 (ex. Strasbourg) | documents dédupliqués + exports logiques + versions conservées par le verrouillage | 150–350 Go |
| Beta (A + B) | mêmes régions, buckets distincts | données d'essai | 20–100 Go |

Ordre de grandeur : stockage objet **standard** OVH de l'ordre de **0,01 €/Go/mois** (soit
quelques euros à une dizaine d'euros par mois pour ces volumes), trafic sortant vers Internet
éventuellement facturé (restaurations, copie hors ligne mensuelle) — **à vérifier sur
ovhcloud.com**. Les classes « archive à froid » sont exclues : délais de restauration
incompatibles avec le RTO.

## 6. Autres postes

| Poste | Ordre de grandeur | Remarque |
|---|---|---|
| Supervision externe (Uptime Kuma) | ≈ 5 €/mois (petit VPS, autre région) ou 0 € (NAS Jonas) | doit être **hors** du serveur Pilot |
| Disques hors ligne (2 × 1–2 To USB) | ≈ 100–200 € une fois | rotation mensuelle, un au coffre |
| Nom de domaine / sous-domaines | existant | |
| IP additionnelle | quelques €/mois | seulement si beta et prod partagent une machine (déconseillé) |
| Test d'intrusion externe | sur devis | recommandé avant la mise en production |

## 7. Synthèse et recommandation

| | Option A (2 VPS) | Option B (dédié + VPS) |
|---|---|---|
| Coût mensuel indicatif (serveurs + stockage objet + supervision externe) | **≈ 50–100 €** | **≈ 100–190 €** |
| Performance base / documents | correcte, variable | élevée, prévisible |
| Résilience matérielle locale | celle de l'hébergeur | RAID 1 + remplacement OVH |
| Mise en route | immédiate | rapide à quelques jours |

**Recommandation** : démarrer la **beta sur un VPS** dès maintenant (coût faible, réversible).
Pour la **production**, privilégier l'**option B** (dédié avec RAID 1 et disque documents) si le
budget le permet ; sinon l'option A avec un disque additionnel pour les documents, en gardant la
possibilité de migrer vers un dédié par simple restauration (procédure `06` §5.1, qui sert aussi
d'exercice annuel). Dans les deux cas, dimensionner la beta pour qu'elle puisse **accueillir la
production en secours** (mémoire suffisante, disque additionnel activable), ce qui sécurise le
RTO de 4 h. Les régions OVH (France) sont à confirmer à la commande.

## 8. Réglages correspondants (`/etc/pilot/<env>/pilot.env`)

| Machine | `PG_SHARED_BUFFERS` | `PG_EFFECTIVE_CACHE_SIZE` | `PG_WORK_MEM` | `PG_MEMOIRE` | `API_MEMOIRE` / `WORKER_MEMOIRE` | `CLAMAV_MEMOIRE` |
|---|---|---|---|---|---|---|
| 8 Go (beta) | 512MB | 2GB | 16MB | 2G | 768M / 768M | 3G |
| 16 Go | 1GB | 5GB | 16MB | 4G | 1G / 1G | 3G |
| 32 Go (prod) | 2GB | 8GB | 32MB | 6G | 1536M / 1536M | 3G |
| 64 Go | 8GB | 24GB | 64MB | 16G | 2G / 2G | 3G |

À ajuster après un mois d'observation dans Grafana (mémoire des conteneurs, taux de cache
PostgreSQL, latence p95 de l'API).
