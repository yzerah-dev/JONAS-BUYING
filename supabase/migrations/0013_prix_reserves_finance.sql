-- JONAS BUYING · 0013 : prix réservés aux personnes qui ont « Voir la finance » (Pilote, Direction, Acheteur, Finance,
-- ou droit ajouté sur la fiche, accès temporaire compris).
-- Équipe sans ce droit (Designer, Validation pack, Logistique…) :
--   · la base ne lui envoie plus directement produits, commandes, conteneurs, données réservées, journal ni paramètres ;
--     elle les reçoit par docs_light(), sans prix d'achat, prix de revient, grille / paramètres de prix, douane, client,
--     ni prix des lignes, acomptes, règlements, preuves de virement, offres de prix, ni ligne d'historique / journal d'argent ;
--   · ce qu'elle enregistre (save_docs, ou écriture directe) ne change aucun prix : ils reprennent leur valeur d'avant.
-- Fournisseurs et transitaires : inchangé, sauf les paramètres (coût de revient, prix de vente) qui ne leur sont plus envoyés.
-- Miroir exact de src/lib/prices.ts (même liste de champs, même texte « d'argent »). Rejouable.

-- 1. Qui voit les prix
create or replace function public.sees_prices() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce(public.is_team() and public.has_perm('finance.view'), false)
$$;

-- 2. Texte qui parle d'argent (miroir de MONEY_RX)
create or replace function public.money_text(t text) returns boolean
  language sql immutable set search_path = public as $$
  select coalesce(t ~* '\d\s?(€|\$|\y(eur|usd|cny|rmb)\y)|(€|\yus\$|\y(eur|usd|cny|rmb)\y)\s?\d|\y(prix|price|acompte|paiement|payment|montant|tarif|fob)\y', false)
$$;

-- 3. Champs « prix » par collection (miroir de PRICE_KEYS) et champs prix de la matrice
create or replace function public.price_keys(c text) returns text[]
  language sql immutable set search_path = public as $$
  select case c when 'products' then array['pa','paSupplier','priceGrid','customs','aiResearch']
                when 'proformas' then array['depositAmount','payments','priceReview','depositProof','balanceProof']
                when 'containers' then array['fob','client','clientRef','label']
                when 'settings' then array['landed','priceParams']
                else array[]::text[] end
$$;
create or replace function public.matrix_price_codes() returns text[]
  language sql immutable set search_path = public as $$ select array['CO01','CO08','CO09','CO10'] $$;

-- 4. Masquer
create or replace function public.strip_lines(a jsonb) returns jsonb
  language sql immutable set search_path = public as $$
  select case when coalesce(jsonb_typeof(a), '') <> 'array' then a else coalesce((
    select jsonb_agg(case when jsonb_typeof(e) = 'object' then e - 'price' - 'priceBefore' else e end order by i)
    from jsonb_array_elements(a) with ordinality x(e, i)), '[]'::jsonb) end
$$;
create or replace function public.strip_history(a jsonb) returns jsonb
  language sql immutable set search_path = public as $$
  select case when coalesce(jsonb_typeof(a), '') <> 'array' then a else coalesce((
    select jsonb_agg(e order by i) from jsonb_array_elements(a) with ordinality x(e, i)
    where not public.money_text(case when jsonb_typeof(e) = 'object' then e ->> 'text' end)), '[]'::jsonb) end
$$;
create or replace function public.strip_prices(c text, d jsonb) returns jsonb
  language plpgsql immutable set search_path = public as $$
declare
  r jsonb := d;
begin
  if d is null or jsonb_typeof(d) <> 'object' then
    return d;
  end if;
  r := r - public.price_keys(c);
  if c = 'products' then
    if jsonb_typeof(r -> 'matrix' -> 'values') = 'object' then
      r := jsonb_set(r, '{matrix,values}', (r -> 'matrix' -> 'values') - public.matrix_price_codes());
    end if;
    if r ? 'history' then r := jsonb_set(r, '{history}', public.strip_history(r -> 'history')); end if;
  elsif c = 'proformas' then
    if r ? 'lines' then r := jsonb_set(r, '{lines}', public.strip_lines(r -> 'lines')); end if;
    if jsonb_typeof(r -> 'versions') = 'array' then
      r := jsonb_set(r, '{versions}', coalesce((
        select jsonb_agg(case when jsonb_typeof(v) = 'object' and v ? 'lines' then jsonb_set(v, '{lines}', public.strip_lines(v -> 'lines')) else v end order by i)
        from jsonb_array_elements(r -> 'versions') with ordinality x(v, i)), '[]'::jsonb));
    end if;
    if r ? 'cancelledLines' then r := jsonb_set(r, '{cancelledLines}', public.strip_lines(r -> 'cancelledLines')); end if;
    if r ? 'changeRequests' then r := jsonb_set(r, '{changeRequests}', public.strip_lines(r -> 'changeRequests')); end if;
    if r ? 'history' then r := jsonb_set(r, '{history}', public.strip_history(r -> 'history')); end if;
  end if;
  return r;
end $$;

-- 5. Remettre les prix d'avant (miroir de restoreProduct / restoreProforma / restoreContainer / paramètres)
-- Historique : celui d'avant (complet) + les nouvelles entrées qui ne parlent pas d'argent
create or replace function public.merge_history(o jsonb, n jsonb) returns jsonb
  language sql immutable set search_path = public as $$
  select coalesce(case when jsonb_typeof(o) = 'array' then o else '[]'::jsonb end, '[]'::jsonb) || coalesce((
    select jsonb_agg(e order by i) from jsonb_array_elements(case when jsonb_typeof(n) = 'array' then n else '[]'::jsonb end) with ordinality x(e, i)
    where not public.money_text(case when jsonb_typeof(e) = 'object' then e ->> 'text' end)
      and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(o) = 'array' then o else '[]'::jsonb end) oe where oe = e)), '[]'::jsonb)
$$;
-- Lignes : le prix de la même ligne d'avant (même produit, même rang parmi les lignes de ce produit)
create or replace function public.restore_lines(o jsonb, n jsonb) returns jsonb
  language sql immutable set search_path = public as $$
  with nl as (
    select e, i, row_number() over (partition by e ->> 'productId' order by i) rk
    from jsonb_array_elements(case when jsonb_typeof(n) = 'array' then n else '[]'::jsonb end) with ordinality x(e, i)
  ), ol as (
    select e, row_number() over (partition by e ->> 'productId' order by i) rk
    from jsonb_array_elements(case when jsonb_typeof(o) = 'array' then o else '[]'::jsonb end) with ordinality x(e, i)
  )
  select coalesce(jsonb_agg(
    case when jsonb_typeof(nl.e) <> 'object' then nl.e
         else (nl.e - 'price') || case when jsonb_typeof(ol.e) = 'object' and ol.e ? 'price' then jsonb_build_object('price', ol.e -> 'price') else '{}'::jsonb end end
    order by nl.i), '[]'::jsonb)
  from nl left join ol on ol.e ->> 'productId' = nl.e ->> 'productId' and ol.rk = nl.rk
$$;
-- Éléments repris par clé (avenants : même id ; produits annulés : même produit et même date) : seuls `keys` viennent d'avant
create or replace function public.restore_items(o jsonb, n jsonb, match text[], keys text[]) returns jsonb
  language sql immutable set search_path = public as $$
  select case when coalesce(jsonb_typeof(n), '') <> 'array' then n else coalesce((
    select jsonb_agg(
      case when jsonb_typeof(e) <> 'object' then e
           else (e - 'price' - 'priceBefore') || coalesce((
             select jsonb_object_agg(k, oe -> k)
             from (select oe from jsonb_array_elements(case when jsonb_typeof(o) = 'array' then o else '[]'::jsonb end) oe
                   where jsonb_typeof(oe) = 'object' and not exists (select 1 from unnest(match) m where (oe -> m) is distinct from (e -> m))
                   limit 1) f, unnest(keys) k
             where f.oe ? k), '{}'::jsonb) end
      order by i)
    from jsonb_array_elements(n) with ordinality x(e, i)), '[]'::jsonb) end
$$;
create or replace function public.restore_prices(c text, o jsonb, n jsonb) returns jsonb
  language plpgsql immutable set search_path = public as $$
declare
  r jsonb;
  k text;
  ov jsonb;
  vals jsonb;
begin
  if n is null or jsonb_typeof(n) <> 'object' then
    return n;
  end if;
  if o is null or jsonb_typeof(o) <> 'object' then
    return public.strip_prices(c, n);
  end if;
  r := n - public.price_keys(c);
  foreach k in array public.price_keys(c) loop
    if o ? k then r := r || jsonb_build_object(k, o -> k); end if;
  end loop;
  if c = 'products' then
    if jsonb_typeof(r -> 'matrix' -> 'values') = 'object' or jsonb_typeof(o -> 'matrix' -> 'values') = 'object' then
      vals := coalesce(case when jsonb_typeof(r -> 'matrix' -> 'values') = 'object' then r -> 'matrix' -> 'values' end, '{}'::jsonb) - public.matrix_price_codes();
      ov := case when jsonb_typeof(o -> 'matrix' -> 'values') = 'object' then o -> 'matrix' -> 'values' else '{}'::jsonb end;
      vals := vals || coalesce((select jsonb_object_agg(key, value) from jsonb_each(ov) where key = any (public.matrix_price_codes())), '{}'::jsonb);
      r := jsonb_set(r, '{matrix}', coalesce(case when jsonb_typeof(r -> 'matrix') = 'object' then r -> 'matrix' end, o -> 'matrix') || jsonb_build_object('values', vals));
    end if;
    if o ? 'history' then r := jsonb_set(r, '{history}', public.merge_history(o -> 'history', r -> 'history')); end if;
  elsif c = 'proformas' then
    r := jsonb_set(r, '{lines}', public.restore_lines(o -> 'lines', r -> 'lines'));
    -- Versions (fichiers de PI) : les lignes de la même version d'avant (même numéro, même rang parmi les versions de ce numéro)
    if jsonb_typeof(r -> 'versions') = 'array' then
      r := jsonb_set(r, '{versions}', coalesce((
        with nv as (
          select v, i, row_number() over (partition by v -> 'version' order by i) rk
          from jsonb_array_elements(r -> 'versions') with ordinality x(v, i)
        ), ov as (
          select v, row_number() over (partition by v -> 'version' order by i) rk
          from jsonb_array_elements(case when jsonb_typeof(o -> 'versions') = 'array' then o -> 'versions' else '[]'::jsonb end) with ordinality x(v, i)
        ), z as (
          select nv.v, nv.i, coalesce(case when jsonb_typeof(ov.v -> 'lines') = 'array' then ov.v -> 'lines' end, public.strip_lines(nv.v -> 'lines')) lines
          from nv left join ov on (ov.v -> 'version') = (nv.v -> 'version') and ov.rk = nv.rk
        )
        select jsonb_agg(case when jsonb_typeof(z.v) <> 'object' or z.lines is null then z.v else z.v || jsonb_build_object('lines', z.lines) end order by z.i)
        from z), '[]'::jsonb));
    end if;
    if r ? 'cancelledLines' then r := jsonb_set(r, '{cancelledLines}', public.restore_items(o -> 'cancelledLines', r -> 'cancelledLines', array['productId','at'], array['price'])); end if;
    if r ? 'changeRequests' then r := jsonb_set(r, '{changeRequests}', public.restore_items(o -> 'changeRequests', r -> 'changeRequests', array['id'], array['price','priceBefore'])); end if;
    r := jsonb_set(r, '{history}', public.merge_history(o -> 'history', r -> 'history'));
  end if;
  return r;
end $$;

-- 6. À l'enregistrement par quelqu'un de l'équipe sans « Voir la finance » : aucun prix ne change.
-- Nommé « docs_0_… » : passe avant les autres déclencheurs (ordre alphabétique), donc avant la mise à part des données réservées
-- et avant les contrôles (signature, verrou, paiements), qui voient les prix remis.
create or replace function public.docs_restore_prices() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is null or not public.is_team() or public.sees_prices() then
    return new;
  end if;
  if new.collection not in ('products', 'proformas', 'containers', 'settings') then
    return new;
  end if;
  if new.collection = 'products' and (coalesce(new.data ->> 'kind', '') = 'quotation' or (tg_op = 'UPDATE' and coalesce(old.data ->> 'kind', '') = 'quotation')) then
    raise exception 'JONAS BUYING : offres de prix réservées aux personnes qui ont accès à la Finance (%)', new.id;
  end if;
  -- Une commande se crée avec ses prix (nouvelle commande, reliquat d'une expédition partielle) : pas sans eux
  if tg_op = 'INSERT' and new.collection = 'proformas' then
    raise exception 'JONAS BUYING : création de commande réservée aux personnes qui ont accès à la Finance (%)', new.id;
  end if;
  if tg_op = 'INSERT' then
    new.data := public.strip_prices(new.collection, new.data);
  else
    new.data := public.restore_prices(new.collection, old.data, new.data);
  end if;
  return new;
end $$;
drop trigger if exists docs_0_restore_prices on public.docs;
create trigger docs_0_restore_prices before insert or update on public.docs
  for each row execute function public.docs_restore_prices();

-- 7. Lecture directe : produits, commandes, conteneurs, données réservées, journal et paramètres réservés à qui voit les prix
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

-- Données réservées (douane, grille de prix, client…) : écrites seulement par qui voit les prix.
-- Fournisseur : sa fiche aussi (le garde-fou fournisseur n'y autorise que le logo) — prévu en 0005, absent de la base.
create or replace function public.can_write_doc(c text, sup text, fwd text) returns boolean
  language sql stable security definer set search_path = public as $$
  select c <> 'journal' and (c <> 'private' or public.sees_prices()) and (
    public.is_team()
    or (public.my_role() = 'fournisseur' and c in ('suppliers','products','proformas','containers') and sup = public.my_supplier())
    or (public.my_role() = 'transitaire' and c in ('containers','proformas') and fwd = public.my_forwarder())
  )
$$;

-- 8. Lecture sans prix : équipe sans « Voir la finance » (produits hors offres, commandes, conteneurs, paramètres, journal sans argent) ;
-- fournisseurs et transitaires : les paramètres seulement. Par pages (après collection / id), ou depuis une date (mises à jour), ou par ids.
create or replace function public.docs_light(since timestamptz default null, only_collection text default null, only_ids text[] default null,
                                             after_collection text default '', after_id text default '', lim int default 1000)
  returns table (collection text, id text, data jsonb, updated_at timestamptz)
  language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  team boolean := public.is_team();
  role text := public.my_role();
begin
  if role is null or (team and public.sees_prices()) then
    return;
  end if;
  return query
    select d.collection, d.id, public.strip_prices(d.collection, d.data), d.updated_at
    from public.docs d
    where (since is null or d.updated_at > since)
      and (only_collection is null or d.collection = only_collection)
      and (only_ids is null or d.id = any (only_ids))
      and (d.collection, d.id) > (coalesce(after_collection, ''), coalesce(after_id, ''))
      and case when team then
            (d.collection = 'products' and coalesce(d.data ->> 'kind', '') <> 'quotation')
            or d.collection in ('proformas', 'containers', 'settings')
            or (d.collection = 'journal' and not public.money_text(d.data ->> 'text'))
          else d.collection = 'settings' end
    order by d.collection, d.id
    limit least(greatest(coalesce(lim, 1000), 1), 1000);
end $$;

-- 9. Enregistrer / supprimer sans prix (équipe sans « Voir la finance ») : mêmes droits que l'écriture directe,
-- les prix reprennent leur valeur d'avant (déclencheur ci-dessus), tous les contrôles s'appliquent.
create or replace function public.save_docs(rows jsonb) returns void
  language plpgsql security definer set search_path = public as $$
declare
  x jsonb;
  c text;
  i text;
  o public.docs;
begin
  if public.my_role() is null or not public.is_team() or public.sees_prices() then
    raise exception 'JONAS BUYING : enregistrement réservé à l''équipe sans accès Finance (les autres enregistrent directement)';
  end if;
  for x in select * from jsonb_array_elements(case when jsonb_typeof(rows) = 'array' then rows else '[]'::jsonb end) loop
    c := x ->> 'collection';
    i := x ->> 'id';
    if c is null or c not in ('products', 'proformas', 'containers', 'settings') or coalesce(i, '') = '' or jsonb_typeof(x -> 'data') <> 'object' then
      raise exception 'JONAS BUYING : document non prévu (%/%)', c, i;
    end if;
    -- Mise à jour d'un document existant, création sinon (pas d'« upsert » : les contrôles voient une vraie mise à jour)
    select * into o from public.docs d where d.collection = c and d.id = i for update;
    if found then
      if not public.can_write_doc(o.collection, o.supplier_id, o.forwarder) then
        raise exception 'JONAS BUYING : modification non autorisée (%/%)', c, i;
      end if;
      update public.docs d set data = x -> 'data' where d.collection = c and d.id = i returning * into o;
    else
      insert into public.docs (collection, id, data) values (c, i, x -> 'data') returning * into o;
    end if;
    if not public.can_write_doc(o.collection, o.supplier_id, o.forwarder) then
      raise exception 'JONAS BUYING : modification non autorisée (%/%)', c, i;
    end if;
  end loop;
end $$;

create or replace function public.delete_docs(keys jsonb) returns void
  language plpgsql security definer set search_path = public as $$
declare
  x jsonb;
  c text;
  i text;
  o public.docs;
begin
  if public.my_role() is null or not public.is_team() or public.sees_prices() then
    raise exception 'JONAS BUYING : suppression réservée à l''équipe sans accès Finance (les autres suppriment directement)';
  end if;
  for x in select * from jsonb_array_elements(case when jsonb_typeof(keys) = 'array' then keys else '[]'::jsonb end) loop
    c := x ->> 'collection';
    i := x ->> 'id';
    if c is null or c not in ('products', 'proformas', 'containers') then
      raise exception 'JONAS BUYING : suppression non prévue (%/%)', c, i;
    end if;
    select * into o from public.docs d where d.collection = c and d.id = i;
    if not found then
      continue;
    end if;
    if c = 'products' and coalesce(o.data ->> 'kind', '') = 'quotation' then
      raise exception 'JONAS BUYING : offres de prix réservées aux personnes qui ont accès à la Finance (%)', i;
    end if;
    if not public.can_write_doc(o.collection, o.supplier_id, o.forwarder) then
      raise exception 'JONAS BUYING : suppression non autorisée (%/%)', c, i;
    end if;
    delete from public.docs d where d.collection = c and d.id = i;
    if c in ('products', 'containers') then
      delete from public.docs d where d.collection = 'private' and d.id = c || ':' || i;
    end if;
  end loop;
end $$;

-- 10. Appels : utilisateurs connectés seulement
revoke execute on function public.sees_prices() from anon, public;
revoke execute on function public.docs_light(timestamptz, text, text[], text, text, int) from anon, public;
revoke execute on function public.save_docs(jsonb) from anon, public;
revoke execute on function public.delete_docs(jsonb) from anon, public;
revoke execute on function public.docs_restore_prices() from anon, authenticated, public;
grant execute on function public.sees_prices() to authenticated;
grant execute on function public.docs_light(timestamptz, text, text[], text, text, int) to authenticated;
grant execute on function public.save_docs(jsonb) to authenticated;
grant execute on function public.delete_docs(jsonb) to authenticated;
