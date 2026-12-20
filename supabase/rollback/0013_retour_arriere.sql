-- Retour arrière de 0013 : prix de nouveau lisibles par toute l'équipe (état 0012, tel qu'en base avant 0013).
-- Aucune donnée n'est modifiée : 0013 n'a fait que masquer à la lecture et remettre les prix à l'enregistrement.
drop trigger if exists docs_0_restore_prices on public.docs;

drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select to authenticated using (
  public.is_team()
  or collection in ('brands','settings')
  or (public.my_role() = 'fournisseur' and collection in ('suppliers','products','proformas','containers') and supplier_id = public.my_supplier())
  or (public.my_role() = 'transitaire' and (
        (collection in ('containers','proformas') and forwarder = public.my_forwarder())
        or collection = 'suppliers'
        or (collection = 'products' and coalesce(data ->> 'kind', '') <> 'quotation')))
  or (collection = 'users' and id = (public.my_member()).app_user_id)
);

create or replace function public.can_write_doc(c text, sup text, fwd text) returns boolean
  language sql stable security definer set search_path = public as $$
  select c <> 'journal' and (
    public.is_team()
    or (public.my_role() = 'fournisseur' and c in ('products','proformas','containers') and sup = public.my_supplier())
    or (public.my_role() = 'transitaire' and c in ('containers','proformas') and fwd = public.my_forwarder())
  )
$$;

drop function if exists public.save_docs(jsonb);
drop function if exists public.delete_docs(jsonb);
drop function if exists public.docs_light(timestamptz, text, text[], text, text, int);
drop function if exists public.docs_restore_prices();
drop function if exists public.restore_prices(text, jsonb, jsonb);
drop function if exists public.restore_items(jsonb, jsonb, text[], text[]);
drop function if exists public.restore_lines(jsonb, jsonb);
drop function if exists public.merge_history(jsonb, jsonb);
drop function if exists public.strip_prices(text, jsonb);
drop function if exists public.strip_history(jsonb);
drop function if exists public.strip_lines(jsonb);
drop function if exists public.matrix_price_codes();
drop function if exists public.price_keys(text);
drop function if exists public.money_text(text);
drop function if exists public.sees_prices();
