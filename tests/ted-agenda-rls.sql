-- In a test database with an administrator and no imported schedules.
begin;
do $test$
declare a uuid; id1 uuid; tk uuid; j jsonb; n int; stamp timestamp:=date_trunc('minute',now() at time zone 'Europe/Sofia');
begin
 if nd_dot_internal.agenda_slot('hourly','00:00',null,'2026-12-20 09:44')<>'2026-12-20 09:00'::timestamp
 or nd_dot_internal.agenda_slot('daily','23:00',null,'2026-12-20 22:59') is not null
 or nd_dot_internal.agenda_slot('twice','10:00','19:00','2026-12-20 09:59') is not null
 or nd_dot_internal.agenda_slot('twice','10:00','19:00','2026-12-20 10:00')<>'2026-12-20 10:00'::timestamp
 or nd_dot_internal.agenda_slot('twice','10:00','19:00','2026-12-20 19:00')<>'2026-12-20 19:00'::timestamp then raise exception 'time';end if;
 select user_id into a from public.nd_staff where role='admin' and not exists(select from public.nd_dot_daily t where t.owner_id=user_id and t.kind='matches') limit 1;
 insert into public.nd_dot_daily(owner_id,source_key,title,prompt,original_schedule,timing,starts_on,at_time,mode,kind,rules,approved_hash,enabled)
 values(a,'test-agenda','Example','Example criteria','test','exact',stamp::date,stamp::time,'external','matches','Test','digest',true) returning id into id1;
 perform nd_dot_internal.daily_tick(); perform nd_dot_internal.daily_tick();
 select ticket into strict tk from nd_dot_internal.agenda_jobs where item=id1;
 j:=public.nd_agenda_claim(tk);
 if j is null or j->>'kind'<>'matches' or (j->>'owner')::uuid<>a or j->>'rules'<>'Test' or j->'clients' is null or
    j->'properties' is null or public.nd_agenda_claim(tk) is not null then raise exception 'claim';end if;
 if exists(select from jsonb_array_elements(j->'clients') x where x->'data' ?| array['name','phone','notes','egn']) then raise exception 'too much';end if;
 if has_function_privilege('authenticated','public.nd_agenda_claim(uuid)','execute') or
   has_column_privilege('authenticated','public.nd_dot_daily','run_state','select') or
   has_column_privilege('authenticated','public.nd_dot_daily','rules','update') then raise exception 'scope';end if;
 if not public.nd_agenda_finish(tk,'partial','Example','{"n":1}',true) or public.nd_agenda_finish(tk,'done','wrong','{}',true) then raise exception 'finish';end if;
 perform nd_dot_internal.daily_tick();
 if exists(select from nd_dot_internal.agenda_jobs where item=id1) then raise exception 'duplicate slot';end if;
 perform nd_dot_internal.queue_agenda(id1,stamp,true);
 select ticket into strict tk from nd_dot_internal.agenda_jobs where item=id1;
 j:=public.nd_agenda_claim(tk);
 if (j->>'dry')::boolean is distinct from true or j#>>'{state,n}'<>'1' or not public.nd_agenda_finish(tk,'done','dry example','{}',true)
  or not exists(select from public.nd_dot_daily where id=id1 and latest_text='Example' and run_state->>'n'='1')
  or (select count(*) from nd_dot_internal.daily_notices where daily_id=id1)<>1 then raise exception 'test leaked';end if;
 perform nd_dot_internal.queue_agenda(id1,stamp+interval '1 hour',false);
 select ticket into strict tk from nd_dot_internal.agenda_jobs where item=id1;
 j:=public.nd_agenda_claim(tk);
 perform set_config('request.jwt.claim.sub',a::text,true);
 set local role authenticated;
 update public.nd_dot_daily set enabled=false where id=id1;
 if not found then raise exception 'pause failed';end if;
 reset role;
 if public.nd_agenda_finish(tk,'done','ignored','{}',true) then raise exception 'pause not enforced';end if;
end $test$;
select true as passed; rollback;
