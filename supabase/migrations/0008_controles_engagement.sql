-- JONAS BUYING · 0008 : contrôles avant d'engager JONAS (lot 7), côté serveur
-- À exécuter une fois dans l'éditeur SQL de Supabase, APRÈS 0007. Rejouable sans effet de bord.
--
-- L'application applique déjà ces règles à l'écran ; cette migration les rend impossibles à contourner par un appel direct
-- à l'API (REST / PostgREST) avec un compte de l'équipe JONAS ou d'un fournisseur :
--
--  1. Suppression : une commande engagée (signée, bookée ou payée) ne peut pas être supprimée, seulement annulée (motif).
--  2. Commande signée (ou confirmée hors application : statut au-delà de « À signer », ex. commandes importées) :
--     prix et quantités figés pour l'équipe JONAS comme pour le fournisseur. Ils ne changent que si, dans la même écriture,
--       · une nouvelle version est signée (modification déposée par le fournisseur),
--       · ou une demande de modification du fournisseur / un avenant de JONAS passe « accepté » pour ces produits,
--       · ou une expédition partielle est créée ou acceptée, un prix proposé par le fournisseur est validé, la devise change,
--       · ou la marchandise est partie (correction de la réalité expédiée, droit « corriger » vérifié par l'application).
--  3. Signature : la version signée doit avoir les mêmes lignes que la commande (fichier = commande), aucun prix ni quantité
--     à 0, et chaque produit une réf. JONAS ou un EAN valide. Sinon, seule la Direction peut signer, avec un motif
--     (signature.forced.reason, 5 caractères minimum), et le motif est conservé sur la version signée.
--  4. Fournisseur : il peut accepter ou refuser un avenant proposé par JONAS (les lignes concernées changent alors),
--     mais il ne crée pas d'avenant au nom de JONAS et ne décide pas de ses propres demandes.
--
-- Les scripts avec la clé de service (rôle non membre) ne sont pas concernés, comme pour les migrations précédentes.

-- ---------------------------------------------------------------------------
-- Fonctions utilitaires

-- Produits dont la quantité ou le prix changent (ou qui apparaissent / disparaissent) entre deux versions de la proforma
create or replace function public.pf_changed_products(old_data jsonb, new_data jsonb) returns text[]
  language sql immutable set search_path = public as $$
  with o as (
    select l ->> 'productId' as pid, l -> 'qty' as qty, l -> 'price' as price
    from jsonb_array_elements(case when jsonb_typeof(old_data -> 'lines') = 'array' then old_data -> 'lines' else '[]'::jsonb end) l
  ), n as (
    select l ->> 'productId' as pid, l -> 'qty' as qty, l -> 'price' as price
    from jsonb_array_elements(case when jsonb_typeof(new_data -> 'lines') = 'array' then new_data -> 'lines' else '[]'::jsonb end) l
  )
  select coalesce(array_agg(distinct coalesce(o.pid, n.pid)), '{}')
  from o full join n on o.pid = n.pid
  where o.pid is null or n.pid is null or o.qty is distinct from n.qty or o.price is distinct from n.price
$$;

-- Produits dont une demande de modification (ou un avenant JONAS si only_jonas) passe de « pending » à « accepted » dans l'écriture
create or replace function public.pf_accepted_requests(old_data jsonb, new_data jsonb, only_jonas boolean) returns text[]
  language sql immutable set search_path = public as $$
  select coalesce(array_agg(distinct r ->> 'productId'), '{}')
  from jsonb_array_elements(coalesce(new_data -> 'changeRequests', '[]'::jsonb)) r
  join jsonb_array_elements(coalesce(old_data -> 'changeRequests', '[]'::jsonb)) o on o ->> 'id' = r ->> 'id'
  where r ->> 'status' = 'accepted' and o ->> 'status' = 'pending'
    and (not only_jonas or (o ->> 'side' = 'jonas' and r ->> 'side' = 'jonas'))
$$;

-- Proforma avec au moins une version signée
create or replace function public.pf_has_signed(d jsonb) returns boolean
  language sql immutable set search_path = public as $$
  select exists (select 1 from jsonb_array_elements(coalesce(d -> 'versions', '[]'::jsonb)) v where v ->> 'status' = 'signee')
$$;

-- Commande verrouillée : signée dans l'application, ou confirmée hors application (statut au-delà de « a_signer », commandes importées)
create or replace function public.pf_locked(d jsonb) returns boolean
  language sql immutable set search_path = public as $$
  select public.pf_has_signed(d) or coalesce(d ->> 'status', 'a_signer') <> 'a_signer'
$$;

-- Commande engagée : signée, bookée ou payée
create or replace function public.pf_engaged(d jsonb) returns boolean
  language sql immutable set search_path = public as $$
  select coalesce(d ->> 'status', 'a_signer') <> 'a_signer'
      or public.pf_has_signed(d)
      or coalesce(d -> 'booking' ->> 'answeredAt', '') <> ''
      or coalesce((d ->> 'depositPaid')::boolean, false)
      or coalesce((d ->> 'balancePaid')::boolean, false)
$$;

-- EAN-13 valide (13 chiffres, clé de contrôle)
create or replace function public.ean13_ok(e text) returns boolean
  language plpgsql immutable set search_path = public as $$
declare s int := 0; i int;
begin
  if e is null or e !~ '^[0-9]{13}$' then return false; end if;
  for i in 1..12 loop
    s := s + substr(e, i, 1)::int * (case when i % 2 = 0 then 3 else 1 end);
  end loop;
  return (10 - s % 10) % 10 = substr(e, 13, 1)::int;
end $$;

-- Produit identifié : réf. JONAS (pas provisoire) ou EAN valide, sur la fiche ou lus sur le document (attribués à la signature)
create or replace function public.product_identified(pid text) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.docs d
    where d.collection = 'products' and d.id = pid
      and (
        (coalesce(d.data ->> 'ref', '') <> '' and d.data ->> 'ref' !~* '^PROV-')
        or coalesce(d.data -> 'codesPending' ->> 'ref', '') <> ''
        or public.ean13_ok(d.data ->> 'ean')
        or public.ean13_ok(d.data -> 'codesPending' ->> 'ean')
      )
  )
$$;

revoke execute on function public.pf_changed_products(jsonb, jsonb) from anon, public;
revoke execute on function public.pf_accepted_requests(jsonb, jsonb, boolean) from anon, public;
revoke execute on function public.pf_has_signed(jsonb) from anon, public;
revoke execute on function public.pf_locked(jsonb) from anon, public;
revoke execute on function public.pf_engaged(jsonb) from anon, public;
revoke execute on function public.ean13_ok(text) from anon, public;
revoke execute on function public.product_identified(text) from anon, public;

-- ---------------------------------------------------------------------------
-- Garde-fou fournisseur (reprise de 0007 + avenants JONAS)

create or replace function public.docs_supplier_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  locked text[];
  k text;
  parent jsonb;
begin
  if public.my_role() is distinct from 'fournisseur' then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    -- Seule exception : ses propres conteneurs prévisionnels pas encore bookés
    if old.collection = 'containers' and old.data ->> 'status' in ('a_booker', 'booking_demande') and coalesce(old.data ->> 'bookingNo', '') = '' then
      return old;
    end if;
    raise exception 'JONAS BUYING : un fournisseur ne peut pas supprimer de données (%/%)', old.collection, old.id;
  end if;

  if new.collection = 'suppliers' then
    -- Sa propre fiche : seul le logo peut changer, et il ne peut pas en créer
    if tg_op = 'INSERT' then
      raise exception 'JONAS BUYING : un fournisseur ne peut pas créer de fiche fournisseur';
    end if;
    if (new.data - 'logo') is distinct from (old.data - 'logo') then
      raise exception 'JONAS BUYING : un fournisseur ne peut modifier que son logo (%)', new.id;
    end if;
    return new;
  elsif new.collection = 'proformas' then
    -- Aucune version ne peut passer « signée » par le fournisseur
    if exists (
      select 1 from jsonb_array_elements(coalesce(new.data -> 'versions', '[]'::jsonb)) v
      where v ->> 'status' = 'signee'
        and not exists (
          select 1 from jsonb_array_elements(case when tg_op = 'UPDATE' then coalesce(old.data -> 'versions', '[]'::jsonb) else '[]'::jsonb end) o
          where o ->> 'version' = v ->> 'version' and o ->> 'status' = 'signee'
        )
    ) then
      raise exception 'JONAS BUYING : un fournisseur ne peut pas signer une proforma (%)', new.id;
    end if;
    locked := array['supplierId', 'depositPaid', 'balancePaid', 'depositProof', 'balanceProof', 'cancelled'];
    if tg_op = 'INSERT' then
      if new.data ? 'cancelled' or coalesce((new.data ->> 'balancePaid')::boolean, false) then
        raise exception 'JONAS BUYING : proforma créée par un fournisseur avec un paiement ou une annulation';
      end if;
      if coalesce((new.data ->> 'depositPaid')::boolean, false) then
        -- Reliquat d'une expédition partielle : il garde l'acompte payé de la proforma d'origine (même fournisseur)
        select d.data into parent from public.docs d
          where d.collection = 'proformas' and d.id = new.data -> 'split' ->> 'root' and d.supplier_id = new.supplier_id;
        if parent is null or not coalesce((parent ->> 'depositPaid')::boolean, false) then
          raise exception 'JONAS BUYING : proforma créée par un fournisseur avec un acompte payé';
        end if;
      end if;
      return new;
    end if;

    -- 0007 · Commande signée : prix et quantités figés pour le fournisseur (0008 : signée ou confirmée hors application)
    if public.pf_locked(old.data) then
      -- La (les) version(s) signée(s) doivent rester présentes et signées
      if exists (
        select 1 from jsonb_array_elements(coalesce(old.data -> 'versions', '[]'::jsonb)) o
        where o ->> 'status' = 'signee'
          and not exists (
            select 1 from jsonb_array_elements(coalesce(new.data -> 'versions', '[]'::jsonb)) v
            where v ->> 'version' = o ->> 'version' and v ->> 'status' = 'signee'
          )
      ) then
        raise exception 'JONAS BUYING : Commande signée : la version signée ne peut pas être retirée ni modifiée par le fournisseur (%)', new.id;
      end if;
      -- Mêmes produits, mêmes quantités, mêmes prix (sauf acceptation d'une expédition partielle demandée par JONAS)
      if public.pf_lines_locked(new.data -> 'lines') is distinct from public.pf_lines_locked(old.data -> 'lines')
         and not (
           old.data -> 'splitRequest' ->> 'side' = 'jonas'
           and jsonb_typeof(coalesce(new.data -> 'splitRequest', 'null'::jsonb)) = 'null'
           and public.pf_lines_locked(new.data -> 'lines') = public.pf_lines_after_split(old.data -> 'lines', old.data -> 'splitRequest')
         )
         -- 0008 · Avenant proposé par JONAS et accepté par le fournisseur dans cette écriture : seules ses lignes changent
         and not (public.pf_changed_products(old.data, new.data) <@ public.pf_accepted_requests(old.data, new.data, true)) then
        raise exception 'JONAS BUYING : Commande signée : prix et quantités non modifiables par le fournisseur (demande de modification à JONAS) (%)', new.id;
      end if;
    end if;
    -- 0008 · Avenants et demandes de modification : le fournisseur ne crée pas d'avenant « JONAS » et ne décide que des avenants JONAS
    if tg_op = 'UPDATE' and exists (
      select 1 from jsonb_array_elements(coalesce(new.data -> 'changeRequests', '[]'::jsonb)) r
      where r ->> 'side' = 'jonas'
        and not exists (select 1 from jsonb_array_elements(coalesce(old.data -> 'changeRequests', '[]'::jsonb)) o where o ->> 'id' = r ->> 'id')
    ) then
      raise exception 'JONAS BUYING : un fournisseur ne peut pas créer d''avenant au nom de JONAS (%)', new.id;
    end if;
    if tg_op = 'UPDATE' and exists (
      select 1 from jsonb_array_elements(coalesce(new.data -> 'changeRequests', '[]'::jsonb)) r
      join jsonb_array_elements(coalesce(old.data -> 'changeRequests', '[]'::jsonb)) o on o ->> 'id' = r ->> 'id'
      where r ->> 'status' is distinct from o ->> 'status' and coalesce(o ->> 'side', '') <> 'jonas'
    ) then
      raise exception 'JONAS BUYING : une demande de modification du fournisseur est décidée par JONAS (%)', new.id;
    end if;
  elsif new.collection = 'products' then
    if coalesce(new.data ->> 'kind', '') = 'quotation' or (tg_op = 'UPDATE' and coalesce(old.data ->> 'kind', '') = 'quotation') then
      -- Offres de prix : le fournisseur répond, décline, propose ; JONAS seul accepte
      if tg_op = 'UPDATE' and old.data ->> 'status' in ('acceptee', 'refusee') and new.data is distinct from old.data then
        raise exception 'JONAS BUYING : offre de prix close, non modifiable par un fournisseur (%)', new.id;
      end if;
      if new.data ->> 'status' = 'acceptee' and (tg_op = 'INSERT' or old.data ->> 'status' is distinct from 'acceptee') then
        raise exception 'JONAS BUYING : un fournisseur ne peut pas accepter une offre de prix (%)', new.id;
      end if;
      locked := array['supplierId', 'kind', 'origin', 'productId', 'sourceProductId'];
      if tg_op = 'INSERT' then
        return new;
      end if;
    else
      locked := array['ref', 'ean', 'brandId', 'supplierId'];
      if tg_op = 'INSERT' then
        return new;
      end if;
    end if;
  else
    return new;
  end if;

  foreach k in array locked loop
    if (new.data -> k) is distinct from (old.data -> k) then
      raise exception 'JONAS BUYING : champ « % » non modifiable par un fournisseur (%/%)', k, new.collection, new.id;
    end if;
  end loop;
  return new;
end $$;


drop trigger if exists docs_supplier_guard on public.docs;
create trigger docs_supplier_guard
  before insert or update or delete on public.docs
  for each row execute function public.docs_supplier_guard();

-- ---------------------------------------------------------------------------
-- Garde-fou équipe JONAS : suppression, commande signée, signature

create or replace function public.docs_team_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  first_sign boolean;
  forced text;
begin
  -- Fournisseurs (garde-fou précédent), transitaires et clé de service : non concernés ici
  if not public.is_team() then
    return coalesce(new, old);
  end if;
  if coalesce(new.collection, old.collection) <> 'proformas' then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    if public.pf_engaged(old.data) then
      raise exception 'JONAS BUYING : commande signée, bookée ou payée : elle ne peut pas être supprimée, seulement annulée avec un motif (%)', old.id;
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    return new;
  end if;

  -- Commande signée : prix et quantités figés, sauf avenant / demande acceptés, nouvelle version signée, expédition partielle…
  if public.pf_locked(old.data)
     and public.pf_lines_locked(new.data -> 'lines') is distinct from public.pf_lines_locked(old.data -> 'lines')
     and not exists (
       select 1 from jsonb_array_elements(coalesce(new.data -> 'versions', '[]'::jsonb)) nv
       where nv ->> 'status' = 'signee'
         and not exists (select 1 from jsonb_array_elements(coalesce(old.data -> 'versions', '[]'::jsonb)) ov
                         where ov ->> 'version' = nv ->> 'version' and ov ->> 'status' = 'signee'))
     and not (public.pf_changed_products(old.data, new.data) <@ public.pf_accepted_requests(old.data, new.data, false))
     and (new.data -> 'split') is not distinct from (old.data -> 'split')
     and (new.data -> 'splitRequest') is not distinct from (old.data -> 'splitRequest')
     and (new.data -> 'priceReview') is not distinct from (old.data -> 'priceReview')
     and (new.data ->> 'currency') is not distinct from (old.data ->> 'currency')
     and coalesce(old.data ->> 'status', '') not in ('en_transit', 'arrive') then
    raise exception 'JONAS BUYING : commande signée : prix et quantités modifiables seulement par avenant accepté par le fournisseur (%)', new.id;
  end if;

  -- Signature : contrôles bloquants, ou forçage motivé de la Direction
  first_sign := not public.pf_has_signed(old.data);
  for v in
    select nv from jsonb_array_elements(coalesce(new.data -> 'versions', '[]'::jsonb)) nv
    where nv ->> 'status' = 'signee'
      and not exists (select 1 from jsonb_array_elements(coalesce(old.data -> 'versions', '[]'::jsonb)) ov
                      where ov ->> 'version' = nv ->> 'version' and ov ->> 'status' = 'signee')
  loop
    forced := nullif(trim(coalesce(v -> 'signature' -> 'forced' ->> 'reason', '')), '');
    if forced is not null then
      if public.my_role() is distinct from 'direction' then
        raise exception 'JONAS BUYING : seule la Direction peut forcer une signature (%)', new.id;
      end if;
      if length(forced) < 5 then
        raise exception 'JONAS BUYING : signature forcée sans motif suffisant (%)', new.id;
      end if;
      continue;
    end if;
    if first_sign and jsonb_typeof(v -> 'lines') = 'array' and jsonb_array_length(v -> 'lines') > 0
       and public.pf_lines_locked(v -> 'lines') is distinct from public.pf_lines_locked(new.data -> 'lines') then
      raise exception 'JONAS BUYING : lignes différentes du fichier de la PI : signature impossible (v2 à demander, ou forçage Direction motivé) (%)', new.id;
    end if;
    if exists (
      select 1 from jsonb_array_elements(coalesce(new.data -> 'lines', '[]'::jsonb)) l
      where coalesce((l ->> 'price')::numeric, 0) <= 0 or coalesce((l ->> 'qty')::numeric, 0) <= 0
    ) then
      raise exception 'JONAS BUYING : prix ou quantité à 0 : signature impossible (forçage Direction motivé) (%)', new.id;
    end if;
    if exists (
      select 1 from jsonb_array_elements(coalesce(new.data -> 'lines', '[]'::jsonb)) l
      where not public.product_identified(l ->> 'productId')
    ) then
      raise exception 'JONAS BUYING : produit sans réf. JONAS ni EAN : signature impossible (forçage Direction motivé) (%)', new.id;
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists docs_team_guard on public.docs;
create trigger docs_team_guard
  before update or delete on public.docs
  for each row execute function public.docs_team_guard();
