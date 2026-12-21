-- Run with a DB admin in a test instance with two staff identities.
-- Roll back every queued notice and fixture.
begin;

do $test$
declare a uuid; b uuid; job uuid; pending uuid; ticket_id uuid; item jsonb; hits int;
begin
 select user_id into a from public.nd_staff order by user_id limit 1;
 select user_id into b from public.nd_staff where user_id<>a limit 1;
 if b is null then raise exception 'missing two test scopes'; end if;
 insert into public.nd_dot_daily(owner_id,source_key,title,prompt,original_schedule,timing,starts_on,at_time,enabled,mode,delivery_text)
 values(a,'test-one','Test','Private text','test','exact',current_date-2,'00:00',true,'conversation','Example question') returning id into job;
 insert into public.nd_dot_daily(owner_id,source_key,title,prompt,original_schedule,timing,starts_on,at_time,mode)
 values(a,'test-two','Paused','Example only','test','flexible',current_date-2,'00:00','external') returning id into pending;
 insert into public.nd_dot_daily(owner_id,source_key,title,prompt,original_schedule,timing,starts_on,ends_on,at_time,enabled,mode,delivery_text)
 values(a,'test-old','Ended','Example only','test','flexible',current_date-4,current_date-2,'00:00',true,'conversation','Old');
 perform set_config('request.jwt.claim.sub',b::text,true);
 set local role authenticated;
 if exists(select id from public.nd_dot_daily where owner_id=a) then raise exception 'wrong viewer';end if;
 update public.nd_dot_daily set enabled=false where id=job;
 if found then raise exception 'wrong owner';end if;
 if has_function_privilege('authenticated','public.nd_dot_notice_claim(uuid)','execute') or
   has_column_privilege('authenticated','public.nd_dot_daily','delivery_text','select') or
   has_column_privilege('authenticated','public.nd_dot_daily','prompt','update') then raise exception 'privilege';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 select count(id) into hits from public.nd_dot_daily where owner_id=a;
 if hits<3 then raise exception 'owner read';end if;
 update public.nd_dot_daily set enabled=true where id=pending;
 if found then raise exception 'invalid resume';end if;
 update public.nd_dot_daily set enabled=false where id=job;
 if not found then raise exception 'pause';end if;
 reset role;
 perform nd_dot_internal.daily_tick();
 if exists(select 1 from public.nd_dot_daily where source_key like 'test-%' and owner_id=a and latest_at is not null) then raise exception 'paused run';end if;
 set local role authenticated;
 update public.nd_dot_daily set enabled=true where id=job;
 if not found then raise exception 'resume';end if;
 reset role;
 perform nd_dot_internal.daily_tick();
 perform nd_dot_internal.daily_tick();
 if (select count(*) from public.nd_dot_runs where owner_id=a and schedule_id=job and result='Example question')<>1 then raise exception 'delivery/replay';end if;
 select ticket into ticket_id from nd_dot_internal.daily_notices where daily_id=job;
 select public.nd_dot_notice_claim(ticket_id) into item;
 if (item->>'owner')::uuid is distinct from a or item ? 'prompt' or item ? 'title' then raise exception 'wrong claim';end if;
 if public.nd_dot_notice_claim(ticket_id) is not null then raise exception 'replayed';end if;
 if not public.nd_dot_notice_finish(ticket_id,'sent',1) or public.nd_dot_notice_finish(ticket_id,'sent',1) then raise exception 'duplicate write';end if;
end $test$;
select true as passed; rollback;
