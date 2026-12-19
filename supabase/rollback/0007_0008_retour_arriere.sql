-- JONAS BUYING · retour arrière de 0007 et 0008 (à n'exécuter qu'en cas de problème après leur mise en place)
-- Remet le garde-fou fournisseur de 0005 et retire le garde-fou équipe de 0008. Aucune donnée n'est modifiée.

drop trigger if exists docs_team_guard on public.docs;
drop function if exists public.docs_team_guard();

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
