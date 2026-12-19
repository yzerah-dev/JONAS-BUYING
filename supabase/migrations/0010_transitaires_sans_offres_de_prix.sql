-- JONAS BUYING · 0010 : les transitaires ne lisent plus les offres de prix (appliquée en production le 19/12/2026)
-- Cette partie de 0005 n'avait pas été installée : la règle de lecture leur donnait tous les documents « products »,
-- offres de prix comprises (kind = quotation). Les données réservées (prix de revient, grille de vente) sont déjà à part (0009).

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
