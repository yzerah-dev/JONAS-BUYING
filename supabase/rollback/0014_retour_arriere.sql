-- Retour arrière de 0014 (durcissement des accès) : remet exactement l'état de 0013.

drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select to authenticated using (
  ((select public.is_team()) and ((select public.sees_prices()) or collection not in ('products', 'proformas', 'containers', 'private', 'journal', 'settings')))
  or collection = 'brands'
  or ((select public.my_role()) = 'fournisseur' and collection in ('suppliers', 'products', 'proformas', 'containers') and supplier_id = (select public.my_supplier()))
  or ((select public.my_role()) = 'transitaire' and (
        (collection in ('containers', 'proformas') and forwarder = (select public.my_forwarder()))
        or collection = 'suppliers'
        or (collection = 'products' and coalesce(data ->> 'kind', '') <> 'quotation')))
  or (collection = 'users' and id = (select (public.my_member()).app_user_id))
);

drop trigger if exists docs_matrix_guard on public.docs;
drop function if exists public.docs_matrix_guard();
drop function if exists public.matrix_supplier_locked_codes();
drop trigger if exists docs_container_guard on public.docs;
drop function if exists public.docs_container_guard();

grant execute on function public.can_access_file(text) to public, anon;
grant execute on function public.can_write_doc(text, text, text) to public, anon;
grant execute on function public.is_team() to public, anon;
grant execute on function public.my_member() to public, anon;
grant execute on function public.my_role() to public, anon;
grant execute on function public.my_supplier() to public, anon;
grant execute on function public.my_forwarder() to public, anon;
grant execute on function public.my_forwarder_slug() to public, anon;
grant execute on function public.docs_private_split() to public, anon, authenticated;
grant execute on function public.docs_rights_guard() to public, anon, authenticated;
grant execute on function public.docs_supplier_guard() to public, anon, authenticated;
grant execute on function public.docs_team_guard() to public, anon, authenticated;
grant execute on function public.docs_temprole_guard() to public, anon, authenticated;
grant execute on function public.touch_docs() to public, anon, authenticated;

alter function public.touch_docs() reset search_path;
