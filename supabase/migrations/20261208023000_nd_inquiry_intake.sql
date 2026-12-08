-- Run intake changes with the caller's existing CRM policies. The row lock makes
-- mortgage conversion safe to retry after an interrupted request.
-- Ordinary site requests stay separate from mortgage applications so older CRM
-- clients can still show them through the activity they already understand.
create table if not exists public.nd_site_inquiries (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists nd_site_inquiries_request_id_uq
  on public.nd_site_inquiries ((data->>'request_id'))
  where data->>'request_id' is not null;

alter table public.nd_site_inquiries enable row level security;
revoke all on table public.nd_site_inquiries from public, anon, authenticated;
grant select, update on table public.nd_site_inquiries to authenticated;
grant all on table public.nd_site_inquiries to service_role;

drop policy if exists "nd site inquiries staff read" on public.nd_site_inquiries;
create policy "nd site inquiries staff read" on public.nd_site_inquiries for select to authenticated
  using ((select public.nd_is_staff()));
drop policy if exists "nd site inquiries staff update" on public.nd_site_inquiries;
create policy "nd site inquiries staff update" on public.nd_site_inquiries for update to authenticated
  using ((select public.nd_is_staff())) with check ((select public.nd_is_staff()));

create or replace function public.nd_convert_mortgage_inquiry(p_inquiry_id text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  inquiry public.nd_inquiries%rowtype;
  client_name text;
  client_id text;
  property jsonb;
  document jsonb;
  documents jsonb;
  accepted_documents jsonb;
  payment jsonb;
  saved_at timestamptz := statement_timestamp();
begin
  if auth.uid() is null or not coalesce(public.nd_is_staff(), false) then
    raise exception 'Нямате достъп до CRM.' using errcode = '42501';
  end if;

  select * into inquiry from public.nd_inquiries
  where id::text = p_inquiry_id
  for update;

  if not found or coalesce(inquiry.data ->> 'kind', '') <> 'mortgage' then
    raise exception 'Ипотечната кандидатура не е намерена.' using errcode = 'P0002';
  end if;

  client_id := nullif(inquiry.data ->> 'client_id', '');
  if client_id is not null then
    return jsonb_build_object('client_id', client_id, 'saved_at', inquiry.data -> 'saved_at', 'existing', true);
  end if;

  client_name := coalesce(nullif(inquiry.data ->> 'name', ''), 'Кандидат');
  property := inquiry.data -> 'property';
  payment := inquiry.data -> 'payment';
  documents := inquiry.data -> 'docs';
  if jsonb_typeof(documents) is distinct from 'array' then
    documents := '[]'::jsonb;
  end if;

  -- Keep rejected material on the original application. Copy each accepted file once.
  select coalesce(jsonb_agg(accepted.value), '[]'::jsonb) into accepted_documents
  from (
    select distinct on (d.value ->> 'path') d.value
    from jsonb_array_elements(documents) with ordinality as d(value, position)
    where d.value ->> 'status' = 'ok' and d.value ->> 'path' like 'inquiries/%'
    order by d.value ->> 'path', d.position
  ) accepted;

  insert into public.nd_clients (data) values (jsonb_build_object(
    'name', client_name,
    'phone', coalesce(inquiry.data ->> 'phone', ''),
    'email', coalesce(inquiry.data ->> 'email', ''),
    'cat', 'sales',
    'status', 'Потенциален',
    'source', 'Сайт / Ипотечен кредит',
    'city', coalesce(property ->> 'city', ''),
    'hood', coalesce(property ->> 'hood', ''),
    'type', '',
    'budget', case when jsonb_typeof(property -> 'price') = 'number' then nullif(property -> 'price', '0'::jsonb) end,
    'payment', 'Банков кредит',
    'priority', 'Горещ',
    'contact_at', saved_at,
    'notes', concat_ws(E'\n', 'Кандидатстване за ипотечен кредит', nullif(inquiry.data ->> 'typeLabel', ''),
      nullif(concat_ws(' · ', nullif(property ->> 'code', ''), nullif(property ->> 'title', '')), ''),
      case when nullif(payment ->> 'from', '0') is not null then concat('Вноска от € ', payment ->> 'from', ' до € ', payment ->> 'to', ' / месец') end,
      concat('Документи: ', jsonb_array_length(accepted_documents), ' приети от ', jsonb_array_length(documents), '.')),
    'prop', coalesce(property ->> 'code', ''),
    'property_id', nullif(property ->> 'id', ''),
    'interests', case when nullif(property ->> 'code', '') is not null then jsonb_build_array(property ->> 'code') else '[]'::jsonb end,
    'inquiry_id', inquiry.id,
    'log', jsonb_build_array(jsonb_build_object('icon', 'landmark', 'text', 'Кандидатура за ипотечен кредит от сайта', 'at', saved_at))
  )) returning id::text into client_id;

  for document in select value from jsonb_array_elements(accepted_documents) loop
    insert into public.nd_documents (data) values (jsonb_build_object(
      'client_id', client_id,
      'client', client_name,
      'name', coalesce(nullif(document ->> 'label', ''), nullif(document ->> 'name', ''), nullif(document ->> 'key', ''), 'Документ'),
      'folder', 'Ипотечен кредит',
      'path', document ->> 'path',
      'mime', coalesce(document ->> 'mime', ''),
      'size', case when jsonb_typeof(document -> 'size') = 'number' then document -> 'size' else '0'::jsonb end,
      'at', saved_at,
      'month', document -> 'month',
      'verified', true,
      'summary', coalesce(document ->> 'summary', '')
    ));
  end loop;

  update public.nd_inquiries
  set data = data || jsonb_build_object('status', 'Записан', 'client_id', client_id, 'saved_at', saved_at)
  where id = inquiry.id;

  insert into public.nd_activities (data) values (jsonb_build_object(
    'icon', 'user-round', 'client_id', client_id, 'client', client_name, 'inquiry_id', inquiry.id,
    'text', 'Записан клиент от кандидатура за ипотечен кредит', 'at', saved_at
  ));

  return jsonb_build_object('client_id', client_id, 'saved_at', saved_at, 'document_count', jsonb_array_length(accepted_documents), 'existing', false);
end;
$$;

create or replace function public.nd_review_site_inquiry(p_inquiry_id text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  reviewed_status text;
begin
  if auth.uid() is null or not coalesce(public.nd_is_staff(), false) then
    raise exception 'Нямате достъп до CRM.' using errcode = '42501';
  end if;

  update public.nd_site_inquiries
  set data = data || jsonb_build_object('status', 'Разгледано', 'reviewed_at', statement_timestamp())
  where id::text = p_inquiry_id and data ->> 'kind' in ('inquiry', 'viewing') and data ->> 'status' = 'Ново'
  returning data ->> 'status' into reviewed_status;

  if reviewed_status is null then
    select data ->> 'status' into reviewed_status from public.nd_site_inquiries
    where id::text = p_inquiry_id and data ->> 'kind' in ('inquiry', 'viewing');
    if not found then
      raise exception 'Запитването не е намерено.' using errcode = 'P0002';
    end if;
  end if;

  return reviewed_status;
end;
$$;

revoke all on function public.nd_convert_mortgage_inquiry(text), public.nd_review_site_inquiry(text) from public, anon;
grant execute on function public.nd_convert_mortgage_inquiry(text), public.nd_review_site_inquiry(text) to authenticated;
