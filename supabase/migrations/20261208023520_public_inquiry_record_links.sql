-- Keep client IDs as the RPC result for existing callers. The intake row and
-- client activity are committed together, with public listing references only.
create or replace function public.nd_public_inquiry(p jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  nm text := left(coalesce(nullif(trim(p->>'name'), ''), 'Запитване от сайта'), 200);
  ph text := left(coalesce(trim(p->>'phone'), ''), 40);
  em text := left(coalesce(trim(p->>'email'), ''), 200);
  digits text := regexp_replace(ph, '[^0-9]', '', 'g');
  email_valid boolean := em ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$';
  kind text := case when p->>'kind' = 'viewing' then 'viewing' else 'inquiry' end;
  prop text := left(coalesce(p->>'property', ''), 300);
  msg text := left(coalesce(p->>'message', ''), 2000);
  req text := lower(left(p->>'request_id', 37));
  pid text := nullif(left(p->>'property_id', 64), '');
  project text := nullif(left(p->>'project_id', 64), '');
  project_slug text := nullif(left(p->>'project_slug', 64), '');
  unit text := nullif(left(p->>'unit_id', 64), '');
  unit_no text := nullif(left(p->>'unit_number', 7), '');
  date_pref text := case when kind = 'viewing' then left(p->>'viewing_date', 10) end;
  time_pref text := case when kind = 'viewing' then nullif(left(p->>'viewing_time', 80), '') end;
  listing jsonb;
  linked_project text;
  cid text;
  iid text;
  links jsonb;
begin
  if length(digits) < 6 and not email_valid then
    raise exception 'Въведете телефон или имейл';
  end if;
  if length(digits) < 6 then ph := ''; end if;
  if not email_valid then em := ''; end if;

  -- Serialize retries for the same submission. Existing clients can omit the ID.
  if req ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    perform pg_advisory_xact_lock(hashtextextended('nd-public-inquiry:' || req, 0));
    select case when data->>'source' = 'site' and data->>'phone' = ph and data->>'email' = em then data->>'client_id' end
    into cid from public.nd_site_inquiries where data->>'request_id' = req;
    if found then
      if cid is not null then return cid; end if;
      raise exception 'Заявката вече е обработена. Обновете страницата.';
    end if;
  else
    req := null;
  end if;

  if (select count(*) from public.nd_activities
      where data->>'source' = 'site' and created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'Твърде много запитвания, опитайте по-късно';
  end if;

  if pid is not null then
    select data into listing from public.nd_properties
    where id = pid and data->>'status' = 'Публикуван';
    if not found then raise exception 'Обявата вече не е налична. Обновете страницата.'; end if;
    prop := left(coalesce(nullif(concat_ws(' · ', nullif(listing->>'code', ''), nullif(listing->>'title', '')), ''), prop), 300);
    project := null;
    project_slug := null;
    unit := null;
    unit_no := null;
  elsif project_slug is not null or project is not null or unit is not null then
    select x.id::text, x.slug into linked_project, project_slug from public.nd_projects x
    where x.status = 'published'
      and (project_slug is null or x.slug = project_slug)
      and (project is null or x.id::text = project)
      and (project_slug is not null or project is not null);
    if not found then
      -- This published standalone project predates the project tables.
      if project is not null or unit is not null or p->>'project_slug' is distinct from 'shumen-kv-366' then
        raise exception 'Проектът вече не е наличен. Обновете страницата.';
      end if;
      project_slug := 'shumen-kv-366';
    end if;
    project := linked_project;
    if unit is not null and not exists (
      select 1 from public.nd_units x where x.id::text = unit and x.project_id::text = project
    ) then
      raise exception 'Апартаментът не принадлежи към този проект.';
    end if;
    if project_slug is distinct from 'shumen-kv-366' or unit_no !~ '^[1-6]$' then unit_no := null; end if;
  else
    unit_no := null;
  end if;
  if date_pref !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then date_pref := null; end if;

  select id into cid from public.nd_clients
  where (ph <> '' and regexp_replace(coalesce(data->>'phone', ''), '[^0-9]', '', 'g') = digits)
     or (em <> '' and lower(trim(data->>'email')) = lower(em))
  order by case when ph <> '' and regexp_replace(coalesce(data->>'phone', ''), '[^0-9]', '', 'g') = digits then 0 else 1 end,
           created_at, id
  limit 1;

  if cid is null then
    insert into public.nd_clients(data)
    values (jsonb_build_object('name', nm, 'phone', ph, 'email', em,
      'cat', case when coalesce(listing->>'deal', p->>'deal') = 'rent' then 'rent' else 'sales' end,
      'type', coalesce(listing->>'type', p->>'type', ''), 'city', coalesce(listing->>'city', p->>'city', ''),
      'hood', coalesce(listing->>'hood', p->>'hood', ''), 'status', 'Потенциален',
      'source', 'Сайт / Запитване', 'contact_at', now()))
    returning id into cid;
  end if;

  links := jsonb_strip_nulls(jsonb_build_object(
    'property_id', pid, 'project_id', project, 'project_slug', project_slug,
    'unit_id', unit, 'unit_number', unit_no, 'viewing_date', date_pref, 'viewing_time', time_pref));
  insert into public.nd_site_inquiries(data)
  values (jsonb_strip_nulls(jsonb_build_object('kind', kind, 'status', 'Ново', 'source', 'site',
    'client_id', cid, 'name', nm, 'phone', ph, 'email', em, 'property', prop, 'message', msg,
    'city', left(coalesce(listing->>'city', p->>'city', ''), 100),
    'hood', left(coalesce(listing->>'hood', p->>'hood', ''), 100),
    'preferred_contact', case
      when ph <> '' and (em = '' or p->>'preferred_contact' = 'phone') then 'phone'
      when em <> '' and (ph = '' or p->>'preferred_contact' = 'email') then 'email'
    end,
    'request_id', req, 'at', now())) || links)
  returning id into iid;

  insert into public.nd_activities(data)
  values (jsonb_build_object('client_id', cid, 'client', nm, 'source', 'site', 'kind', kind, 'site_inquiry_id', iid,
    'icon', case when kind = 'viewing' then 'calendar-check' else 'mail' end,
    'text', (case when kind = 'viewing' then 'Заявка за оглед от сайта' else 'Запитване от сайта' end)
      || case when prop <> '' then ': ' || prop else '' end
      || case when msg <> '' then ' – ' || msg else '' end,
    'at', now()) || links);
  return cid;
end
$function$;
