-- JONAS BUYING · 0007 : commande signée verrouillée (prix et quantités) pour le fournisseur
-- À exécuter une fois dans l'éditeur SQL de Supabase, après 0006. Rejouable sans effet de bord.
--
-- Une fois qu'une version de la proforma est signée par JONAS, le fournisseur ne peut plus modifier
-- les prix ni les quantités des lignes, même en appelant directement l'API (REST / PostgREST) :
--   · aucun produit ajouté ou retiré, mêmes quantité et prix unitaire pour chaque produit
--     (les autres informations de ligne, comme le CBM déclaré, restent libres) ;
--   · la version signée ne peut pas être retirée ni changer de statut (sinon le verrou serait contournable).
-- Toute modification passe par une demande de modification (nouvelle version « à signer », motif obligatoire)
-- validée par JONAS ; c'est la signature de JONAS qui applique les nouvelles lignes.
-- Le fournisseur garde la main sur le reste de la proforma (demande de modification, documents, booking…).
--
-- Seule exception : le fournisseur accepte une expédition partielle demandée par JONAS (splitRequest,
-- côté « jonas »). Les quantités de la proforma deviennent alors exactement les quantités « maintenant »
-- de la demande (prix inchangés, produits à 0 retirés) ; le reliquat part sur une nouvelle proforma
-- (création déjà contrôlée par 0005).
--
-- L'équipe JONAS et les transitaires ne sont pas concernés.
-- On étend le garde-fou existant (docs_supplier_guard, dernière version en 0005) : tout ce qu'il vérifiait
-- est conservé à l'identique, seul le bloc « commande signée » est ajouté.

-- ---------------------------------------------------------------------------
-- Lignes de proforma ramenées à produit + quantité + prix, dans un ordre stable (comparaison)

create or replace function public.pf_lines_locked(lines jsonb) returns jsonb
  language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('productId', l ->> 'productId', 'qty', l -> 'qty', 'price', l -> 'price')
                            order by l ->> 'productId', l -> 'qty', l -> 'price'), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(lines) = 'array' then lines else '[]'::jsonb end) l
$$;

-- Lignes attendues après acceptation d'une expédition partielle : quantité « maintenant » de la demande
-- (ou quantité d'origine si le produit n'y figure pas), produits à 0 retirés, prix inchangés
create or replace function public.pf_lines_after_split(lines jsonb, request jsonb) returns jsonb
  language sql immutable set search_path = public as $$
  select public.pf_lines_locked(coalesce(jsonb_agg(x.line), '[]'::jsonb))
  from (
    select jsonb_set(l, '{qty}', coalesce(
             (select r -> 'qtyNow' from jsonb_array_elements(coalesce(request -> 'lines', '[]'::jsonb)) r
               where r ->> 'productId' = l ->> 'productId' limit 1),
             l -> 'qty')) as line
    from jsonb_array_elements(case when jsonb_typeof(lines) = 'array' then lines else '[]'::jsonb end) l
  ) x
  where (x.line ->> 'qty')::numeric > 0
$$;

revoke execute on function public.pf_lines_locked(jsonb) from anon, public;
revoke execute on function public.pf_lines_after_split(jsonb, jsonb) from anon, public;

-- ---------------------------------------------------------------------------
-- Garde-fou fournisseur (reprise de 0005 + bloc « commande signée »)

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

    -- 0007 · Commande signée : prix et quantités figés pour le fournisseur
    if exists (
      select 1 from jsonb_array_elements(coalesce(old.data -> 'versions', '[]'::jsonb)) o
      where o ->> 'status' = 'signee'
    ) then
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
         ) then
        raise exception 'JONAS BUYING : Commande signée : prix et quantités non modifiables par le fournisseur (demande de modification à JONAS) (%)', new.id;
      end if;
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
