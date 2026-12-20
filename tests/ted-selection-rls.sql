-- Test in a database with a configured match task, clients and two staff members.
begin;
do $test$
declare a uuid; b uuid; r jsonb; k text; tk uuid; j jsonb; item uuid; m text;
begin
 select owner_id,id into a,item from public.nd_dot_daily where kind='matches' limit 1;
 select user_id into b from public.nd_staff where user_id<>a and not exists(select from public.nd_dot_daily where owner_id=user_id and kind='matches') limit 1;
 if b is null or a is null then raise exception 'test data needed';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 set local role authenticated;
 r:=public.nd_agenda_clients();
 if jsonb_array_length(r)=0 or r->0 ?| array['name','phone','notes'] then raise exception 'list';end if;
 k:=r#>>'{0,id}';m:=r#>>'{0,mode}';
 perform set_config('request.jwt.claim.sub',b::text,true);
 if public.nd_agenda_clients()<>'[]'::jsonb or public.nd_agenda_client(k,'yes',m) then raise exception 'isolation';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if not public.nd_agenda_client(k,'yes',m) or public.nd_agenda_client(k,'no','ask') or public.nd_agenda_client(k,'all','yes') then raise exception 'write';end if;
 reset role;
 perform nd_dot_internal.queue_agenda(item,now()::timestamp,true);
 select ticket into strict tk from nd_dot_internal.agenda_jobs where agenda_jobs.item=(select id from public.nd_dot_daily where owner_id=a and kind='matches');
 j:=public.nd_agenda_claim(tk);
 if not (j->'confirmedClientIds' ? k) then raise exception 'missing selection';end if;
 set local role authenticated;
 if not public.nd_agenda_client(k,'no','yes') then raise exception 'exclude';end if;
 reset role;
 if public.nd_agenda_finish(tk,'done','test','{}',true) then raise exception 'stale';end if;
end $test$;
select true as passed; rollback;
