-- JONAS BUYING · 0011 : la Direction gère aussi les utilisateurs (droit « users.manage »), comme dans l'application.
-- Création de comptes et mots de passe : fonction Supabase « acces-equipe » (Pilote et Direction).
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
           when 'direction' then array['proforma.sign','finance.view','pack.reject','pack.legal','pack.assign','logistics.plan','logistics.booking','users.manage']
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
