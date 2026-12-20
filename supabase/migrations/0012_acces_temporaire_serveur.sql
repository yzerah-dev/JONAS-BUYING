-- JONAS BUYING · 0012 : l'accès temporaire (« Pilote jusqu'au … », fiche utilisateur tempRole) compte aussi pour le serveur,
-- jusqu'à sa date (heure de Paris, jour inclus) ; et il est protégé : seul « Gérer les utilisateurs » le donne,
-- pas sur soi-même, et seul le Pilote donne un accès temporaire Pilote.
create or replace function public.has_perm(p text) returns boolean
  language sql stable security definer set search_path = public as $$
  with me as (
    select m.role as base, (select d.data from public.docs d where d.collection = 'users' and d.id = m.app_user_id) as u
    from public.members m where m.user_id = auth.uid()
  ), r as (
    select u, case
      when base not in ('fournisseur', 'transitaire')
       and (u -> 'tempRole' ->> 'role') in ('pilote','direction','acheteur','designer','validateur','finance','logistique')
       and (u -> 'tempRole' ->> 'until') >= to_char((now() at time zone 'Europe/Paris')::date, 'YYYY-MM-DD')
      then u -> 'tempRole' ->> 'role' else base end as role
    from me
  )
  select coalesce((
    select coalesce((u ->> 'active')::boolean, true)
       and (
         p = any (case role
           when 'pilote' then array['proforma.sign','proforma.edit','finance.pay','finance.view','pack.design','pack.reject','pack.legal',
                                    'dev.advance','logistics.plan','logistics.booking','users.manage','pack.assign','logistics.correct']
           when 'direction' then array['proforma.sign','finance.view','pack.reject','pack.legal','pack.assign','logistics.plan','logistics.booking','users.manage']
           when 'acheteur' then array['proforma.edit','finance.view','dev.advance','logistics.plan','pack.reject','pack.assign']
           when 'designer' then array['pack.design']
           when 'validateur' then array['pack.reject']
           when 'finance' then array['finance.pay','finance.view']
           when 'logistique' then array['logistics.plan','logistics.booking']
           else array[]::text[] end)
         or coalesce(u -> 'extraPerms', '[]'::jsonb) ? p
       )
    from r), false)
$$;
revoke execute on function public.has_perm(text) from anon, public;

-- Garde-fou : tempRole protégé comme le rôle
create or replace function public.docs_temprole_guard() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else old.data end;
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else new.data end;
begin
  if coalesce(new.collection, old.collection) <> 'users' or public.my_role() is null then
    return coalesce(new, old);
  end if;
  if (n -> 'tempRole') is distinct from (o -> 'tempRole') then
    if not public.has_perm('users.manage') then
      raise exception 'JONAS BUYING : droit « Gérer les utilisateurs » nécessaire pour un accès temporaire (%)', coalesce(new.id, old.id);
    end if;
    if coalesce(new.id, old.id) = (public.my_member()).app_user_id then
      raise exception 'JONAS BUYING : on ne se donne pas soi-même un accès temporaire';
    end if;
    if public.my_role() <> 'pilote' and ((n -> 'tempRole' ->> 'role') = 'pilote' or (n ->> 'role') = 'pilote') then
      raise exception 'JONAS BUYING : seul le Pilote donne un accès Pilote ou modifie un compte Pilote';
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists docs_temprole_guard on public.docs;
create trigger docs_temprole_guard before insert or update on public.docs for each row execute function public.docs_temprole_guard();
