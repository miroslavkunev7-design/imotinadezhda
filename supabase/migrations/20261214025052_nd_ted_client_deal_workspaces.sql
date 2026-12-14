-- Client deal workspace. Existing staff authorization, no anonymous access.
create table public.nd_deal_spaces(
 deal_id text primary key references public.nd_deals(id) on delete cascade,
 client_id text not null references public.nd_clients(id) on delete cascade,
 version bigint not null default 0,
 state jsonb not null default '{"cards":[],"messages":[],"templates":[],"undo":[],"redo":[],"history":[]}'::jsonb,
 updated_at timestamptz not null default now(), updated_by uuid default auth.uid(),
 constraint valid_space check(jsonb_typeof(state)='object' and jsonb_typeof(state->'cards')='array'
   and jsonb_typeof(state->'messages')='array' and octet_length(state::text)<10000000)
);
create index nd_deal_spaces_client on public.nd_deal_spaces(client_id);
alter table public.nd_deal_spaces enable row level security;
revoke all on public.nd_deal_spaces from public,anon,authenticated;
grant select on public.nd_deal_spaces to authenticated;
create policy nd_deal_space_staff on public.nd_deal_spaces for select to authenticated using
 ((select public.nd_is_staff()) and exists(select 1 from public.nd_deals d join public.nd_clients c on c.id=d.client_id where d.id=nd_deal_spaces.deal_id and d.client_id=nd_deal_spaces.client_id));
alter publication supabase_realtime add table public.nd_deal_spaces;
create unique index nd_deal_docs_content on public.nd_documents(client_id,(data->>'deal_id'),(data->>'sha256')) where data->>'source'='ted_workspace';
create function public.nd_dw_open(p_client text,p_new uuid default null) returns text
language plpgsql security invoker set search_path='' as $$
declare cid text; did text; nm text; cat text;
begin
 if auth.uid() is null or not public.nd_is_staff() then raise exception 'not_staff' using errcode='42501';end if;
 select id,data->>'name',data->>'cat' into cid,nm,cat from public.nd_clients where id=p_client for update;
 if cid is null then raise exception 'invalid_client';end if;
 select id into did from public.nd_deals where client_id=cid and (p_new is null or id=replace(p_new::text,'-','')) order by created_at desc,id limit 1;
 if did is null then
  insert into public.nd_deals(id,data) values(replace(coalesce(p_new,gen_random_uuid())::text,'-',''),jsonb_build_object(
   'client_id',cid,'client',nm,'title','Нова сделка','stage','Нова','kind',case when cat='rent' then 'Наем' else 'Продажба' end,'workspaceDraft',true))
  returning id into did;
 end if;
 return did;
end $$;
revoke all on function public.nd_dw_open(text,uuid) from public,anon;
grant execute on function public.nd_dw_open(text,uuid) to authenticated;
create function public.nd_dw_commit(p_client text,p_deal text,p_version bigint,p_state jsonb,p_patch jsonb default '{}',p_doc jsonb default null,p_events jsonb default '[]',p_stamp timestamptz default null) returns bigint
language plpgsql security definer set search_path='' as $$
declare v bigint; d public.nd_deals; tick jsonb; eid text; docid text; prop jsonb; uid uuid:=auth.uid();
begin
 if uid is null or not public.nd_is_staff() then raise exception 'not_staff' using errcode='42501';end if;
 select * into d from public.nd_deals where id=p_deal and client_id=p_client for update;
 if not found or not exists(select 1 from public.nd_clients where id=p_client) then raise exception 'wrong_scope' using errcode='42501';end if;
 if p_stamp is not null and d.updated_at is distinct from p_stamp then raise exception 'stale_version'; end if;
 if jsonb_typeof(p_state->'cards') is distinct from 'array' or jsonb_typeof(p_state->'messages') is distinct from 'array' or jsonb_typeof(p_patch)<>'object'
 or (p_patch-array['title','property','amount','deadline','note','stage','kind'])<>'{}'::jsonb then raise exception 'invalid_state';end if;
 insert into public.nd_deal_spaces(deal_id,client_id) values(p_deal,p_client) on conflict do nothing;
 update public.nd_deal_spaces set state=p_state,version=version+1,updated_at=clock_timestamp(),updated_by=uid
 where deal_id=p_deal and client_id=p_client and version=p_version returning version into v;
 if not found then raise exception 'stale_version'; end if;
 if p_patch<>'{}' then update public.nd_deals set data=(data||p_patch)-'workspaceDraft' where id=p_deal and client_id=p_client;end if;
 if p_doc is not null then
  docid:=p_doc->>'docId';
  if docid is null or docid!~'^[a-f0-9-]{36}$' or coalesce(p_doc->>'sha256','')!~'^[a-f0-9]{64}$'
    or left(p_doc->>'path',length('workspaces/'||uid::text||'/'||p_deal||'/')) is distinct from 'workspaces/'||uid::text||'/'||p_deal||'/'
    or not exists(select 1 from storage.objects where bucket_id='nd-files' and name=p_doc->>'path' and owner_id=uid::text)
  then raise exception 'invalid_upload';end if;
  insert into public.nd_documents(id,data,created_by) values(docid,p_doc||jsonb_build_object('client_id',p_client,'deal_id',p_deal,'source','ted_workspace','at',now(),'by',uid),uid);
 end if;
 if jsonb_array_length(p_events)>80 then raise exception 'too_many_reminders';end if;
 for tick in select value from jsonb_array_elements(p_events) loop
  if coalesce(tick->>'node','')!~'^[a-zA-Z0-9_-]{1,80}$' then raise exception 'invalid_reminder';end if;
  eid:='nddw'||md5(jsonb_build_array(p_client,p_deal,tick->>'node',uid)::text);
  if tick->>'cancel'='true' then
   delete from public.nd_events where id=eid and created_by=uid and data->>'dw_deal'=p_deal and data->>'client_id'=p_client;
  else
   prop:=jsonb_build_object('type','task','date',(tick->>'date')::date,'from',to_char((tick->>'time')::time,'HH24:MI'),'title',left(tick->>'label',160),'dw_deal',p_deal,'dw_task',tick->>'node','client_id',p_client,'assignee',uid);
   insert into public.nd_events(id,created_by,data) values(eid,uid,prop) on conflict(id) do update set data=public.nd_events.data||excluded.data
   where public.nd_events.created_by=uid and public.nd_events.data->>'dw_deal'=p_deal and public.nd_events.data->>'client_id'=p_client;
  end if;
 end loop;
 return v;
end $$;
revoke all on function public.nd_dw_commit(text,text,bigint,jsonb,jsonb,jsonb,jsonb,timestamptz) from public,anon;
grant execute on function public.nd_dw_commit(text,text,bigint,jsonb,jsonb,jsonb,jsonb,timestamptz) to authenticated;
notify pgrst,'reload schema';