-- JONAS BUYING · 0009 : données réservées à JONAS et droits contrôlés par la base (livraison 1, sécurité)
-- À exécuter une fois dans l'éditeur SQL de Supabase, APRÈS 0008, en même temps que la mise en ligne de l'application
-- qui lit la collection « private ». Rejouable sans effet de bord. Retour arrière : 0009_retour_arriere.sql.
--
-- 1. Données réservées : jusqu'ici, un fournisseur (et un transitaire) recevait la fiche produit complète, avec les
--    éléments du prix de revient (douane, fret), la grille de prix de vente et la recherche IA ; et le conteneur complet,
--    avec le client destinataire (« RAVATE »…), le nom donné par JONAS et les documents de vente FOB.
--    Ces champs sont maintenant rangés dans des documents à part (collection « private », id « products:REF » ou
--    « containers:ID »), que les règles d'accès ne donnent qu'à l'équipe JONAS (lecture et écriture).
--    Un déclencheur les retire de tout document produit / conteneur écrit : envoyés par l'équipe (ancienne version de
--    l'application), ils sont rangés dans « private » ; envoyés par un fournisseur ou un transitaire, ils sont ignorés.
-- 2. Droits de la matrice contrôlés par la base pour ce qui engage JONAS (rôle du compte + droits donnés en plus) :
--      signer une proforma (proforma.sign), enregistrer un paiement ou une copie de virement (finance.pay),
--      demander un booking (logistics.booking ou logistics.plan), supprimer une proforma (proforma.sign),
--      changer le rôle, les droits, l'activité ou le rattachement d'un utilisateur (users.manage).

-- ---------------------------------------------------------------------------
-- Droits : miroir de la matrice de l'application (src/data/permissions.ts, ROLE_DEFS) + droits donnés en plus

create or replace function public.has_perm(p text) returns boolean
  language sql stable security definer set search_path = public as $$
  with me as (
    select m.role, (select d.data from public.docs d where d.collection = 'users' and d.id = m.app_user_id) as u
    from public.members m where m.user_id = auth.uid()
  )
  select coalesce((
    select coalesce((u ->> 'active')::boolean, true)
       and (
         p = any (case role
           when 'pilote' then array['proforma.sign','proforma.edit','finance.pay','finance.view','pack.design','pack.reject','pack.legal',
                                    'dev.advance','logistics.plan','logistics.booking','users.manage','pack.assign','logistics.correct']
           when 'direction' then array['proforma.sign','finance.view','pack.reject','pack.legal','pack.assign','logistics.plan','logistics.booking']
           when 'acheteur' then array['proforma.edit','finance.view','dev.advance','logistics.plan','pack.reject','pack.assign']
           when 'designer' then array['pack.design']
           when 'validateur' then array['pack.reject']
           when 'finance' then array['finance.pay','finance.view']
           when 'logistique' then array['logistics.plan','logistics.booking']
           else array[]::text[] end)
         or coalesce(u -> 'extraPerms', '[]'::jsonb) ? p
       )
    from me), false)
$$;
revoke execute on function public.has_perm(text) from anon, public;

-- ---------------------------------------------------------------------------
-- Données réservées : rangées dans « private »

-- Nouvelle collection autorisée (les règles de lecture / écriture de 0005 ne la donnent qu'à l'équipe JONAS)
alter table public.docs drop constraint if exists docs_collection_check;
alter table public.docs add constraint docs_collection_check
  check (collection in ('suppliers','brands','products','proformas','containers','users','journal','settings','private'));

create or replace function public.private_keys(c text) returns text[]
  language sql immutable set search_path = public as $$
  select case c when 'products' then array['customs','priceGrid','aiResearch']
                when 'containers' then array['client','clientRef','label','fob']
                else array[]::text[] end
$$;
revoke execute on function public.private_keys(text) from anon, public;

create or replace function public.docs_private_split() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ks text[];
  moved jsonb;
begin
  if new.collection not in ('products', 'containers') or coalesce(new.data ->> 'kind', '') = 'quotation' then
    return new;
  end if;
  ks := public.private_keys(new.collection);
  if not (new.data ?| ks) then
    return new;
  end if;
  -- Équipe JONAS ou clé de service (scripts, migration) : rangés dans « private » ; fournisseur / transitaire : ignorés
  if public.my_role() is null or public.is_team() then
    select coalesce(jsonb_object_agg(k, new.data -> k), '{}'::jsonb) into moved
    from unnest(ks) k where new.data ? k and jsonb_typeof(new.data -> k) <> 'null';
    if moved <> '{}'::jsonb then
      insert into public.docs (collection, id, data) values ('private', new.collection || ':' || new.id, moved)
      on conflict (collection, id) do update set data = public.docs.data || excluded.data;
    end if;
  end if;
  new.data := new.data - ks;
  return new;
end $$;

drop trigger if exists docs_private_split on public.docs;
create trigger docs_private_split
  before insert or update on public.docs
  for each row execute function public.docs_private_split();

-- Reprise des données existantes : chaque document concerné est réécrit, le déclencheur range ses champs réservés
update public.docs set data = data
where collection in ('products', 'containers') and coalesce(data ->> 'kind', '') <> 'quotation'
  and data ?| public.private_keys(collection);

-- ---------------------------------------------------------------------------
-- Droits contrôlés par la base (équipe JONAS ; la clé de service n'est pas concernée)

create or replace function public.docs_rights_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else old.data end;
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else new.data end;
  c text := coalesce(new.collection, old.collection);
begin
  if public.my_role() is null or not public.is_team() then
    return coalesce(new, old);
  end if;
  if c = 'proformas' then
    if tg_op = 'DELETE' then
      if not public.has_perm('proforma.sign') then
        raise exception 'JONAS BUYING : droit « Signer les proformas » nécessaire pour supprimer une proforma (%)', old.id;
      end if;
      return old;
    end if;
    -- Nouvelle version signée
    if exists (
      select 1 from jsonb_array_elements(coalesce(n -> 'versions', '[]'::jsonb)) nv
      where nv ->> 'status' = 'signee'
        and not exists (select 1 from jsonb_array_elements(coalesce(o -> 'versions', '[]'::jsonb)) ov
                        where ov ->> 'version' = nv ->> 'version' and ov ->> 'status' = 'signee'))
       and not public.has_perm('proforma.sign') then
      raise exception 'JONAS BUYING : droit « Signer les proformas » nécessaire (%)', new.id;
    end if;
    -- Paiements et copies de virement
    if ((n -> 'depositPaid') is distinct from (o -> 'depositPaid') or (n -> 'balancePaid') is distinct from (o -> 'balancePaid')
        or (n -> 'depositProof') is distinct from (o -> 'depositProof') or (n -> 'balanceProof') is distinct from (o -> 'balanceProof'))
       and tg_op = 'UPDATE' and not public.has_perm('finance.pay') then
      raise exception 'JONAS BUYING : droit « Enregistrer les paiements » nécessaire (%)', new.id;
    end if;
    -- Demande de booking (création de la demande)
    if jsonb_typeof(coalesce(n -> 'booking', 'null'::jsonb)) = 'object' and jsonb_typeof(coalesce(o -> 'booking', 'null'::jsonb)) <> 'object'
       and not (public.has_perm('logistics.booking') or public.has_perm('logistics.plan')) then
      raise exception 'JONAS BUYING : droit de booking nécessaire pour demander un booking (%)', new.id;
    end if;
  elsif c = 'users' and coalesce(n ->> 'kind', o ->> 'kind', '') <> 'cart' then
    if (tg_op <> 'UPDATE'
        or (n -> 'role') is distinct from (o -> 'role') or (n -> 'extraPerms') is distinct from (o -> 'extraPerms')
        or (n -> 'active') is distinct from (o -> 'active') or (n -> 'supplierId') is distinct from (o -> 'supplierId')
        or (n -> 'forwarder') is distinct from (o -> 'forwarder') or (n -> 'validationStep') is distinct from (o -> 'validationStep'))
       and not public.has_perm('users.manage') then
      raise exception 'JONAS BUYING : droit « Gérer les utilisateurs » nécessaire (%)', coalesce(new.id, old.id);
    end if;
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists docs_rights_guard on public.docs;
create trigger docs_rights_guard
  before insert or update or delete on public.docs
  for each row execute function public.docs_rights_guard();
