# Sécurité applicative de Jonas Pilot V2

Ce document décrit ce que **le code** garantit. La sécurité du serveur (pare-feu, mises à jour, sauvegardes, supervision) est décrite dans les documents de déploiement OVH.

## 1. Connexion

| Mesure | Détail |
|---|---|
| Google Workspace | OpenID Connect avec PKCE (S256), `state` et `nonce` à usage unique, signature du jeton vérifiée avec les clés publiques Google, domaine limité aux domaines Jonas (`GOOGLE_HOSTED_DOMAINS`). Portées demandées : `openid email profile` uniquement. |
| Mot de passe | PBKDF2-SHA256, 600 000 itérations, sel aléatoire. Même délai et même message que le compte existe ou non. |
| Double facteur | Code TOTP à 6 chiffres (application d'authentification), obligatoire pour les comptes qui l'exigent. |
| Tentatives | Blocage après plusieurs échecs sur 15 minutes, par e-mail et par adresse IP. Toutes les tentatives sont tracées. |
| Session | Jeton aléatoire ; seule son empreinte SHA-256 est en base. Cookie `HttpOnly`, `Secure`, `SameSite=Lax`. Durée : 12 h (interne), 8 h (externe). Expiration après 120 minutes d'inactivité. Révocable. |
| Démonstration | La connexion par profil de démonstration n'existe qu'en aperçu et en dev. **En production, l'API refuse de démarrer** si elle est activée. Le jeu de démonstration refuse de se charger en beta et en production. |

## 2. Droits

- **Rôles (RBAC)** : 20 rôles (13 internes, 7 externes), 58 permissions, définis dans `shared/permissions.ts`. Les permissions sensibles (prix d'achat, banque, taux de change, administration) sont signalées.
- **Périmètres (ABAC)** : un compte peut être limité à des marques, des branches de classification, des fournisseurs. Chaque liste et chaque fiche applique le périmètre côté serveur (`productScopeSql`, `orderScopeSql`, `containerScopeSql`, `documentScopeSql`, `mediaScopeSql`).
- **Comptes externes** (fournisseur, usine, transitaire, laboratoire…) : ils ne gardent que les permissions `portail.*`, quel que soit le rôle attribué par erreur. Un fournisseur ne voit que ses commandes, jamais les brouillons ni celles en attente de validation interne, et jamais les commandes des autres.
- **Élément invisible = introuvable** : un élément hors périmètre répond 404 (pas 403), pour ne pas révéler son existence.
- **Masquage des champs** : prix d'achat, prix de revient, marge, coordonnées bancaires (affichées « •••• 1234 ») ne sortent de l'API que pour les permissions correspondantes. Le journal retire aussi ces champs.

## 3. Écritures

| Mesure | Détail |
|---|---|
| Protection CSRF | Toute écriture doit porter l'en-tête `X-Pilot: 1`, impossible à poser depuis un autre site. |
| Validation | Toute entrée est vérifiée (zod) : types, longueurs, formats (numéro de conteneur ISO 6346, EAN…). |
| Conflits | Chaque fiche porte un numéro de version ; une écriture sur une version périmée est refusée (« quelqu'un a modifié cette fiche entre-temps »). |
| Séparation des tâches | Paiement : demandeur, valideur et confirmateur sont trois personnes différentes (API et base). |
| Journal | Chaque action est enregistrée (qui, quand, quoi, avant / après), en ajout seul. |
| Erreurs | Aucun détail technique n'est renvoyé à l'écran ; l'erreur est enregistrée côté serveur. |

## 4. Fichiers

- Le type réel est lu dans le contenu (signature binaire), pas dans le nom : un exécutable renommé en PDF est refusé.
- Taille maximale : 250 Mo.
- Stockage par empreinte SHA-256 : pas de doublon, chemin sans nom utilisateur.
- Antivirus ClamAV en tâche de fond. Tant que l'analyse n'est pas faite, le fichier n'est diffusé qu'à la personne qui l'a déposé ; un fichier infecté est bloqué pour tous (quarantaine). Sans antivirus configuré (aperçu, dev), le fichier est marqué « Non analysé ». Un fichier refusé par l'antivirus pour sa taille reste bloqué et la tâche échoue avec un motif lisible.
- Une version de document validée est verrouillée en base.
- Chaque consultation d'un document confidentiel est tracée (`document_access_log`).

## 5. En-têtes et transport

- HTTPS obligatoire (Caddy), HSTS, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` sur l'API, politique de sécurité du contenu stricte sur le front.
- Les secrets (base, Google, Anthropic) sont lus dans des fichiers montés en lecture seule, jamais dans le code ni dans les journaux.

## 6. Tests automatiques

Les règles d'argent, de droits et de dates sont couvertes par `tests/api/` :

- `droits.test.ts` : 15 tests (périmètres, comptes externes, masquage des prix, des coûts de transport, de l'encours de crédit et de la banque, 404 hors périmètre, CSRF, sessions, connexion démo interdite en production).
- `pim.test.ts` : 4 tests (création et modification en masse : droits, classification active, périmètre, tout ou rien, journal).
- `ged.test.ts` : 2 tests (journal des consultations ; diffusion selon l'antivirus).
- `antivirus.test.ts` : 3 tests du worker face à un faux serveur clamd (verdict enregistré ; fichier trop gros pour l'antivirus : bloqué, échec immédiat avec motif ; antivirus injoignable : nouvel essai, fichier toujours bloqué).
- `liens.test.ts` : 4 tests (aucun lien mort dans les notifications, le cockpit et la recherche ; filtre des paiements réservé).
- `circuits.test.ts` : 10 tests (validation de commande, portail fournisseur, circuit BAT, projet validé non réouvrable, paiements à trois personnes, conflit de version et EAN, prix d'achat interdit au designer, contrôle du type de fichier et doublon, tâche automatique sur certificat, tâches jamais confiées à un externe).
- `migration.test.ts` : 9 tests de la reprise V1.
- `socle.test.ts` (4) et `seed.test.ts` (1) : schéma et référentiels, classification V1 identique et protégée, valeurs V1 d'un article résolues sans rien inventer, jeu de démonstration fictif et refusé en production.
- Tests des écrans : `tests/e2e/beta.spec.ts`, 9 parcours (Playwright, sur l'aperçu).

Total au 21/12/2026 : **52 tests d'API et 9 parcours d'écran, tous au vert.**
