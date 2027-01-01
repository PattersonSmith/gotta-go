-- Checks the Plus lock. Run on a scratch database: see tests/database.sh
\set ON_ERROR_STOP on
insert into private.official_places (source, name, lat, lon) values ('nyc', 'Near', 40.001, -74), ('nyc', 'Mid', 40.02, -74), ('nyc', 'Far', 40.2, -74), ('nyc', 'Too far', 42, -74);
insert into private.members (pass, status, paid_until) values
  (private.pass_of('TEST1'), 'tester', null), (private.pass_of('PAID1'), 'active', now() + interval '20 days'),
  (private.pass_of('LATE1'), 'past_due', now() - interval '2 days'), (private.pass_of('GONE1'), 'active', now() - interval '5 days'), (private.pass_of('QUIT1'), 'ended', now() + interval '20 days');
create function pg_temp.fails(q text, want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlstate = want then return; end if; raise exception '% gave %, not %', q, sqlstate, want; end;
  raise exception 'Should have failed: %', q;
end $$;
set role anon;
do $$ begin
  assert (select count(*) from public.plus_places('te-st 1', 40, -74)) = 3, 'code works however it is typed';
  assert (select count(*) from public.plus_places('PAID1', 40, -74)) = 3;
  assert (select count(*) from public.plus_places('LATE1', 40, -74)) = 3, 'grace period';
  assert (select array_agg(name) from public.emergency_places(40, -74)) = array['Near', 'Mid'], 'emergency is free and close by';
  assert (public.plus_check('QUIT1') ->> 'member')::boolean = false;
end $$;
select pg_temp.fails($q$select public.plus_places('GONE1', 40, -74)$q$, '42501');
select pg_temp.fails($q$select public.plus_places('QUIT1', 40, -74)$q$, '42501');
select pg_temp.fails($q$select public.plus_places('', 40, -74)$q$, '42501');
select pg_temp.fails($q$select public.plus_places(null, 40, -74)$q$, '42501');
select pg_temp.fails($q$select public.plus_best('NOPE', array['node/1'])$q$, '42501');
select pg_temp.fails($q$select public.plus_share('NOPE', 'Spot', '', 40, -74)$q$, '42501');
select pg_temp.fails($q$select public.plus_set_member('x', 'active', 'c', 's', now())$q$, '42501');
select pg_temp.fails($q$select public.plus_customer('PAID1')$q$, '42501');
select pg_temp.fails($q$select * from private.official_places$q$, '42501');
select pg_temp.fails($q$select private.pass_of('A')$q$, '42501');
select public.plus_share('TEST1', 'Hidden gem', 'Third floor', 40.0005, -74);
do $$ begin assert (select count(*) from public.plus_places('TEST1', 40, -74) where kind = 'secret') = 0, 'waits for approval'; end $$;
reset role; update private.secret_spots set approved = true; set role anon;
do $$ begin assert (select note from public.plus_places('PAID1', 40, -74) where kind = 'secret') = 'Third floor'; end $$;
select public.plus_report('PAID1', 1); select public.plus_report('PAID1', 1);
do $$ begin assert (select count(*) from public.plus_places('TEST1', 40, -74) where kind = 'secret') = 1, 'one person cannot hide it alone'; end $$;
select public.plus_report('LATE1', 1);
do $$ begin assert (select count(*) from public.plus_places('TEST1', 40, -74) where kind = 'secret') = 0, 'two reports hide it'; end $$;
select public.rate_place('node/1', gen_random_uuid(), 5);
select public.rate_place('official/1', gen_random_uuid(), 5) from generate_series(1, 4);
select public.rate_place('node/3', gen_random_uuid(), 2);
do $$ begin assert (select array_agg(place) from public.plus_best('PAID1', array['node/1', 'node/3', 'official/1'])) = array['official/1', 'node/1'], 'many good beats one perfect'; end $$;
select pg_temp.fails($q$select public.plus_share('TEST1', 'Spot ' || i, '', 40, -74) from generate_series(1, 10) i$q$, '54000');
reset role; set role service_role;
select public.plus_set_member('p', 'active', 'cus', 'sub_new', now() + interval '30 days');
select public.plus_set_member('p', 'ended', 'cus', 'sub_old', now());
reset role;
do $$ begin assert (select status from private.members where pass = 'p') = 'active', 'an old subscription ending leaves the new one alone'; end $$;
set role service_role; select public.plus_set_member('p', 'ended', 'cus', 'sub_new', now()); reset role;
do $$ begin assert (select status from private.members where pass = 'p') = 'ended'; end $$;
\echo ok   Plus lock
