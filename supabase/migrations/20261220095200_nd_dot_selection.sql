-- Owner-specific choices are separate from agency data. Updating a client's
-- eligibility or identity invalidates the previous selection confirmation.
create table nd_dot_internal.selection_choices (
 task uuid not null references public.nd_dot_daily(id) on delete cascade,
 client_id text not null references public.nd_clients(id) on delete cascade,
 mode text not null check(mode in ('yes','no','ask')),
 fingerprint text not null,
 primary key(task,client_id)
);
revoke all on nd_dot_internal.selection_choices from public,anon,authenticated;
create function nd_dot_internal.selection_fingerprint(data jsonb) returns text
 language sql immutable set search_path='' as $fn$
 select encode(sha256(convert_to(jsonb_build_array(data->'num',data->'name',data->'phone',data->'cat',
 data->'city',data->'isOwner',data->'leadType',data->'stage',data->'status',data->'excluded',data->'credit')::text,'UTF8')),'hex')
$fn$;
revoke all on function nd_dot_internal.selection_fingerprint(jsonb) from public,anon,authenticated;

create function public.nd_agenda_clients() returns jsonb language sql stable security definer set search_path='' as $fn$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'rent',c.data->>'cat'='rent',
  'num',case when c.data->>'num' ~ '^[0-9]{1,8}$' then c.data->>'num' end,
  'mode',coalesce(sc.mode,'ask'))),'[]'::jsonb)
 from public.nd_dot_daily d
 join public.nd_staff s on s.user_id=d.owner_id and s.role='admin'
 join public.nd_clients c on coalesce(c.data->>'tenant_id','7e0d4a11-0d01-4e0d-8ade-000000000001')='7e0d4a11-0d01-4e0d-8ade-000000000001'
 left join nd_dot_internal.selection_choices sc on sc.task=d.id and sc.client_id=c.id
   and sc.fingerprint=nd_dot_internal.selection_fingerprint(c.data)
 where d.owner_id=auth.uid() and d.kind='matches' and c.data->>'cat' in ('sales','rent')
 and coalesce(c.data->>'isOwner','false')<>'true' and coalesce(c.data->>'excluded','false')<>'true'
 and lower(coalesce(c.data->>'leadType','')) not in ('продава се','отдава','собственик')
 and lower(coalesce(c.data->>'status','')) in ('','активен','в процес','подбор','потвърден','потенциален')
 and lower(coalesce(c.data->>'stage','')) in ('','подбор','подбор на имот','подбор на имоти','selection')
 and regexp_replace(lower(trim(coalesce(c.data->>'region',''))),'^(обл[.]?|област) +','') in ('','шумен')
 and regexp_replace(lower(trim(c.data->>'city')),'^(гр[.]?|град|с[.]?|село) +','')=any(string_to_array(lower('Байково|Беджене|Белокопитово|Близнаци|Браничево|Буховци|Васил Друмев|Велики Преслав|Велино|Венец|Ветрище|Вехтово|Войвода|Върбица|Градище|Дибич|Друмево|Енево|Жилино|Зайчино ореше|Златар|Златна нива|Ивански|Избул|Илия Блъсково|Имренчево|Каолиново|Каспичан|Кладенец|Коньовец|Косово|Кочово|Ловец|Лозево|Мадара|Мараш|Мировци|Могила|Мътница|Никола Козлево|Нови пазар|Новосел|Осмар|Памукчии|Панайот Волово|Пет могили|Писарево|Плиска|Правенци|Радко Димитриево|Преселка|Риш|Ружица|Салманово|Смядово|Средня|Стан|Стоян Михайловски|Струйно|Съединение|Троица|Тръница|Хитрино|Царев брод|Църквица|Черенча|Шумен|Област Шумен|Шумен и областта|Шуменска област|Обл. Шумен'),'|'))
 and (regexp_replace(lower(trim(c.data->>'city')),'^(гр[.]?|град|с[.]?|село) +','') not in ('близнаци','венец','съединение') or lower(c.data->>'region') like '%шумен%')
$fn$;
create function public.nd_agenda_client(p_id text,p_mode text,p_expected text) returns boolean language plpgsql security definer set search_path='' as $fn$
declare task_id uuid; previous text; mark text;
begin
 if p_mode is null or p_mode not in ('ask','yes','no') or p_expected is null or p_id is null then return false;end if;
 select d.id into task_id from public.nd_dot_daily d where d.kind='matches' and d.owner_id=auth.uid()
  and exists(select from public.nd_staff s where s.user_id=d.owner_id and s.role='admin') for update;
 if not found then return false;end if;
 select nd_dot_internal.selection_fingerprint(c.data) into mark from public.nd_clients c where c.id=p_id for share;
 if not found then return false;end if;
 select x->>'mode' into previous from jsonb_array_elements(public.nd_agenda_clients()) x where x->>'id'=p_id;
 if previous is distinct from p_expected then return false;end if;
 insert into nd_dot_internal.selection_choices(task,client_id,mode,fingerprint) values(task_id,p_id,p_mode,mark)
 on conflict (task,client_id) do update set mode=excluded.mode,fingerprint=excluded.fingerprint;
 -- Invalidate an in-flight older selection if the user excludes a client.
 delete from nd_dot_internal.agenda_jobs where item=task_id;
 update public.nd_dot_daily set last_status='waiting',details='Промяната е записана за следващия подбор.' where id=task_id;
 return true;
end $fn$;
revoke all on function public.nd_agenda_clients(),public.nd_agenda_client(text,text,text) from public,anon,authenticated;
grant execute on function public.nd_agenda_clients(),public.nd_agenda_client(text,text,text) to authenticated;
create or replace function public.nd_agenda_claim(p_ticket uuid) returns jsonb
 language plpgsql security definer set search_path='' as $fn$
declare a public.nd_dot_daily%rowtype; lease nd_dot_internal.agenda_jobs%rowtype;
 included jsonb; excluded jsonb; clients jsonb; props jsonb; profile jsonb; cols text[]; scope_id text:='7e0d4a11-0d01-4e0d-8ade-000000000001';
begin
 select t.* into a from public.nd_dot_daily t join nd_dot_internal.agenda_jobs j on j.item=t.id
 where j.ticket=p_ticket and not j.claimed and j.expires>now() and t.enabled and t.ready and t.kind is not null
 and exists (select from public.nd_staff s where s.user_id=t.owner_id and s.role='admin') for update of t;
 if not found then return null;end if;
 update nd_dot_internal.agenda_jobs set claimed=true,rule_hash=a.approved_hash
  where ticket=p_ticket and not claimed and expires>now() returning * into lease;
 if not found then return null;end if;
 select jsonb_build_object('instructions',payload#>>'{profile,instructions}','note',payload#>>'{profile,note}')
 into profile from public.nd_ted_spaces where owner_id=a.owner_id and space='dot';
 if a.kind='matches' then
   select jsonb_agg(jsonb_build_object('id',c.id,'data',nd_dot_internal.pick_keys(c.data,
    string_to_array('num cat city region hood type budget rooms areaMin floorPref must status stage confirmed selectionConfirmed excluded isOwner leadType',' '))))
    into clients from public.nd_clients c where coalesce(c.data->>'tenant_id',scope_id)=scope_id;
   clients:=coalesce(clients,'[]'::jsonb);
   select coalesce(jsonb_agg(client_id) filter (where mode='yes'),'[]'::jsonb),
     coalesce(jsonb_agg(client_id) filter (where mode='no'),'[]'::jsonb) into included,excluded
   from nd_dot_internal.selection_choices sc join public.nd_clients c on c.id=sc.client_id
   where sc.task=a.id and sc.fingerprint=nd_dot_internal.selection_fingerprint(c.data);
 end if;
 if a.kind in ('campaign','audit','matches') then
   cols:=string_to_array('code num deal status archived city region hood type price area rooms floor cond elevator terraces parking act available availability stage',' ');
   if a.kind in ('campaign','audit') then
      cols:=cols||string_to_array('title desc place exclusive pics cover videos tour fb portals address ownerPhone thumbnail linkPreview poster preview instagram tiktok',' ');
   end if;
   select jsonb_agg(jsonb_build_object('id',p.id,'data',
    nd_dot_internal.pick_keys(p.data,cols)||
    case when a.kind in ('audit','campaign') and jsonb_typeof(p.data->'docs')='array'
    then jsonb_build_object('docs',(select jsonb_agg(jsonb_build_object('path',doc->>'path')) from jsonb_array_elements(p.data->'docs') doc))
    else '{}'::jsonb end) order by p.id) into props from public.nd_properties p
    where coalesce(p.data->>'tenant_id',scope_id)=scope_id and (a.kind='matches' or p.data->>'status'='Публикуван');
   props:=coalesce(props,'[]'::jsonb);
 end if;
 return jsonb_build_object('owner',a.owner_id,'id',a.id,'kind',a.kind,'title',a.title,'dry',lease.dry,
 'slot',lease.slot,'rules',a.rules,'prompt',a.prompt,'expected',a.approved_hash,'profile',profile,'state',a.run_state,
 'confirmedClientIds',included,'excludedClientIds',excluded,'clients',clients,'properties',props,'invitation',a.delivery_text);
end $fn$;

notify pgrst,'reload schema';
