-- Retour arrière de 0017 : la règle de 0016 (intitulé et validation réservés à « Modifier les proformas »)
create or replace function public.docs_pf_title_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'UPDATE' or new.collection <> 'proformas' or public.my_role() is null then
    return new;
  end if;
  if ((new.data -> 'title') is distinct from (old.data -> 'title') or (new.data -> 'autoValidated') is distinct from (old.data -> 'autoValidated'))
     and not public.has_perm('proforma.edit') then
    raise exception 'JONAS BUYING : droit « Modifier les proformas » nécessaire pour changer l''intitulé (%)', new.id;
  end if;
  return new;
end $$;
revoke execute on function public.docs_pf_title_guard() from public, anon, authenticated;
