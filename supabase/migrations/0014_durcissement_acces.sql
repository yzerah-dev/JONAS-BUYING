-- 0014 · Durcissement des accès (audit de sécurité du 22/12/2026)
--
-- 1. Marques : lisibles seulement par les comptes de JONAS BUYING (membre actif), plus par n'importe quel compte connecté.
-- 2. Matrice de référencement : un fournisseur ne remplit que sa part. Les champs JONAS (vert), les champs calculés
--    et la palette (remplie par l'entrepôt depuis le 21/12/2026) sont refusés par la base, comme dans l'écran ;
--    il ne peut ni valider une valeur à la place de JONAS, ni marquer une valeur « proposée ».
--    Liste des codes : celle de src/data/matrixRules.ts (isJonasCode / isAutoCode), recopiée et vérifiée par test.
-- 3. Fonctions : plus aucune n'est exécutable sans être connecté ; les fonctions de déclencheur ne sont plus
--    appelables directement (les déclencheurs continuent de s'exécuter).
-- 4. touch_docs : chemin de recherche figé (alerte du conseiller de sécurité Supabase).
-- 5. Conteneurs : la note épinglée, les écarts normaux et « CTN contrôlé » sont tenus par JONAS seul
--    (ni le fournisseur ni le transitaire ne les créent, modifient ou retirent).
--
-- Rejouable. Retour arrière : supabase/rollback/0014_retour_arriere.sql

-- ---------------------------------------------------------------------------
-- 1. Lecture directe : même règle que 0013, sauf les marques réservées aux membres actifs
drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select to authenticated using (
  ((select public.is_team()) and ((select public.sees_prices()) or collection not in ('products', 'proformas', 'containers', 'private', 'journal', 'settings')))
  or (collection = 'brands' and (select public.my_role()) is not null)
  or ((select public.my_role()) = 'fournisseur' and collection in ('suppliers', 'products', 'proformas', 'containers') and supplier_id = (select public.my_supplier()))
  or ((select public.my_role()) = 'transitaire' and (
        (collection in ('containers', 'proformas') and forwarder = (select public.my_forwarder()))
        or collection = 'suppliers'
        or (collection = 'products' and coalesce(data ->> 'kind', '') <> 'quotation')))
  or (collection = 'users' and id = (select (public.my_member()).app_user_id))
);

-- ---------------------------------------------------------------------------
-- 2. Matrice : codes que le fournisseur ne peut pas écrire (JONAS + calculés)
create or replace function public.matrix_supplier_locked_codes() returns text[]
  language sql immutable set search_path = public as $$
  select array[
    'AU03','BI05','BO04','CL01','CL02','CL03','CL04','CL05','CL06','CL07','CL08','CL09','CL10','CL11','CL12','CL13',
    'CO08','CO09','CO10','CO11','CO12','CO13','CP08','CS14','CS15','CT06','CT10','DG10','DP12',
    'GE01','GE02','GE03','GE04','GE05','GE06','GE07','GE08','GE09','GE11','GE12','GE15',
    'ID01','ID02','ID05','ID06','ID07','ID08','ID09','ID10','IN08',
    'PA01','PA02','PA03','PA04','PA05','PA06','PA10','PK07','PK08','PK14','PR13','TX03'
  ]::text[]
$$;

create or replace function public.docs_matrix_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb;
  n jsonb;
  ov jsonb;
  nv jsonb;
  bad text;
begin
  -- Seuls les fournisseurs, sur leurs produits (pas les offres de prix)
  if public.my_role() is distinct from 'fournisseur' or new.collection <> 'products'
     or coalesce(new.data ->> 'kind', '') = 'quotation'
     or (tg_op = 'UPDATE' and coalesce(old.data ->> 'kind', '') = 'quotation') then
    return new;
  end if;
  o := case when tg_op = 'UPDATE' then old.data -> 'matrix' end;
  n := new.data -> 'matrix';
  if jsonb_typeof(o) is distinct from 'object' then o := '{}'::jsonb; end if;
  if jsonb_typeof(n) is distinct from 'object' then n := '{}'::jsonb; end if;
  ov := case when jsonb_typeof(o -> 'values') = 'object' then o -> 'values' else '{}'::jsonb end;
  nv := case when jsonb_typeof(n -> 'values') = 'object' then n -> 'values' else '{}'::jsonb end;

  select k into bad from (select jsonb_object_keys(ov) k union select jsonb_object_keys(nv)) x
   where (ov -> k) is distinct from (nv -> k) and k = any (public.matrix_supplier_locked_codes())
   order by k limit 1;
  if bad is not null then
    raise exception 'JONAS BUYING : champ de la matrice « % » rempli par JONAS : non modifiable par un fournisseur (%)', bad, new.id;
  end if;

  -- Validation et valeurs « proposées » : JONAS seul les ajoute (le fournisseur peut seulement en retirer en modifiant la valeur)
  if not (case when jsonb_typeof(n -> 'checked') = 'object' then n -> 'checked' else '{}'::jsonb end
          <@ case when jsonb_typeof(o -> 'checked') = 'object' then o -> 'checked' else '{}'::jsonb end) then
    raise exception 'JONAS BUYING : validation de la matrice réservée à JONAS (%)', new.id;
  end if;
  if not (case when jsonb_typeof(n -> 'proposed') = 'object' then n -> 'proposed' else '{}'::jsonb end
          <@ case when jsonb_typeof(o -> 'proposed') = 'object' then o -> 'proposed' else '{}'::jsonb end) then
    raise exception 'JONAS BUYING : valeur proposée de la matrice réservée à JONAS (%)', new.id;
  end if;
  return new;
end $$;

drop trigger if exists docs_matrix_guard on public.docs;
create trigger docs_matrix_guard
  before insert or update on public.docs
  for each row execute function public.docs_matrix_guard();

-- ---------------------------------------------------------------------------
-- 5. Conteneurs : champs tenus par JONAS
create or replace function public.docs_container_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  if coalesce(public.my_role(), '') not in ('fournisseur', 'transitaire') or new.collection <> 'containers' then
    return new;
  end if;
  foreach k in array array['note', 'knownGaps', 'checked'] loop
    if (new.data -> k) is distinct from (case when tg_op = 'UPDATE' then old.data -> k end) then
      raise exception 'JONAS BUYING : « % » du conteneur tenu par JONAS : non modifiable par un fournisseur ou un transitaire (%)', k, new.id;
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists docs_container_guard on public.docs;
create trigger docs_container_guard
  before insert or update on public.docs
  for each row execute function public.docs_container_guard();

-- ---------------------------------------------------------------------------
-- 3. Droits d'exécution
-- Fonctions utilisées par les règles d'accès (lecture, écriture, fichiers) : comptes connectés seulement
revoke execute on function public.can_access_file(text) from public, anon;
revoke execute on function public.can_write_doc(text, text, text) from public, anon;
revoke execute on function public.is_team() from public, anon;
revoke execute on function public.my_member() from public, anon;
revoke execute on function public.my_role() from public, anon;
revoke execute on function public.my_supplier() from public, anon;
revoke execute on function public.my_forwarder() from public, anon;
revoke execute on function public.my_forwarder_slug() from public, anon;
revoke execute on function public.matrix_supplier_locked_codes() from public, anon;
grant execute on function public.can_access_file(text) to authenticated, service_role;
grant execute on function public.can_write_doc(text, text, text) to authenticated, service_role;
grant execute on function public.is_team() to authenticated, service_role;
grant execute on function public.my_member() to authenticated, service_role;
grant execute on function public.my_role() to authenticated, service_role;
grant execute on function public.my_supplier() to authenticated, service_role;
grant execute on function public.my_forwarder() to authenticated, service_role;
grant execute on function public.my_forwarder_slug() to authenticated, service_role;
grant execute on function public.matrix_supplier_locked_codes() to authenticated, service_role;

-- Fonctions de déclencheur : jamais appelées directement (PostgreSQL ne vérifie pas ce droit quand le déclencheur s'exécute)
revoke execute on function public.docs_private_split() from public, anon, authenticated;
revoke execute on function public.docs_rights_guard() from public, anon, authenticated;
revoke execute on function public.docs_supplier_guard() from public, anon, authenticated;
revoke execute on function public.docs_team_guard() from public, anon, authenticated;
revoke execute on function public.docs_temprole_guard() from public, anon, authenticated;
revoke execute on function public.docs_matrix_guard() from public, anon, authenticated;
revoke execute on function public.docs_container_guard() from public, anon, authenticated;
revoke execute on function public.touch_docs() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. touch_docs : chemin de recherche figé
alter function public.touch_docs() set search_path = public;
