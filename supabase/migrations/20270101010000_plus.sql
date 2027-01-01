-- Gotta Go Plus. Tables are private; everything goes through the functions below.
create table private.members (
  pass text primary key, -- hash of the member's code
  status text not null check (status in ('active', 'past_due', 'ended', 'tester')),
  stripe_customer text,
  stripe_subscription text unique,
  paid_until timestamptz,
  created_at timestamptz not null default now()
);
create table private.official_places (
  id bigint generated always as identity primary key,
  source text not null,
  name text not null,
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  wheelchair boolean, changing boolean, hours text,
  seasonal boolean not null default false,
  unique (source, name, lat, lon)
);
create index on private.official_places (lat, lon);
create table private.secret_spots (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 2 and 60),
  note text not null default '' check (length(note) <= 140),
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  approved boolean not null default false, -- the owner turns this on after checking it
  shared_by text not null references private.members (pass) on delete cascade,
  shared_at timestamptz not null default now()
);
create index on private.secret_spots (lat, lon) where approved;
create table private.spot_reports (
  spot bigint not null references private.secret_spots (id) on delete cascade,
  reporter text not null references private.members (pass) on delete cascade,
  primary key (spot, reporter)
);
alter table private.members enable row level security;
alter table private.official_places enable row level security;
alter table private.secret_spots enable row level security;
alter table private.spot_reports enable row level security;
revoke all on all tables in schema private from public, anon, authenticated;

-- Ratings now cover Plus places too.
alter table private.ratings drop constraint ratings_place_check;
alter table private.ratings add constraint ratings_place_check check (place ~ '^(node|way|relation|official|spot)/[0-9]{1,20}$');
create or replace function public.rate_place(place text, secret uuid, stars integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if place is null or secret is null or stars is null
     or stars not between 1 and 5 or place !~ '^(node|way|relation|official|spot)/[0-9]{1,20}$' then
    raise exception 'Not a valid rating' using errcode = '22023';
  end if;
  insert into private.ratings as r (place, rater, stars)
  values (rate_place.place, sha256(convert_to(secret::text, 'UTF8')), rate_place.stars)
  on conflict on constraint ratings_pkey
  do update set stars = excluded.stars, rated_at = now();
end;
$$;

create function private.pass_of(code text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex');
$$;
-- Three days' grace, so a slow renewal doesn't lock anyone out.
create function private.is_member(pass text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from private.members m where m.pass = is_member.pass
    and (m.status = 'tester' or (m.status in ('active', 'past_due') and m.paid_until + interval '3 days' > now())));
$$;
create function private.member_pass(code text) returns text
language plpgsql stable set search_path = '' as $$
declare p text := private.pass_of(code);
begin
  if p is null or not private.is_member(p) then raise exception 'Plus members only' using errcode = '42501'; end if;
  return p;
end;
$$;

create type private.spot as (id text, name text, lat double precision, lon double precision, kind text, wheelchair boolean, changing boolean, hours text, seasonal boolean, note text);
create function private.spots_near(lat double precision, lon double precision, degrees double precision, most integer)
returns setof private.spot language sql stable set search_path = '' as $$
  select s.id, s.name, s.lat, s.lon, s.kind, s.wheelchair, s.changing, s.hours, s.seasonal, s.note from (
    select 'official/' || o.id as id, o.name, o.lat, o.lon, o.source as kind, o.wheelchair, o.changing, o.hours, o.seasonal, '' as note
    from private.official_places o
    where o.lat between spots_near.lat - degrees and spots_near.lat + degrees
      and o.lon between spots_near.lon - degrees * 1.5 and spots_near.lon + degrees * 1.5
    union all
    select 'spot/' || t.id, t.name, t.lat, t.lon, 'secret', null, null, null, false, t.note
    from private.secret_spots t
    where t.approved and (select count(*) from private.spot_reports r where r.spot = t.id) < 2
      and t.lat between spots_near.lat - degrees and spots_near.lat + degrees
      and t.lon between spots_near.lon - degrees * 1.5 and spots_near.lon + degrees * 1.5
  ) s
  order by (s.lat - spots_near.lat) ^ 2 + ((s.lon - spots_near.lon) * cos(radians(spots_near.lat))) ^ 2
  limit most;
$$;

create function public.plus_check(code text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('member', private.is_member(private.pass_of(code)),
    'status', (select m.status from private.members m where m.pass = private.pass_of(code)),
    'until', (select m.paid_until from private.members m where m.pass = private.pass_of(code)));
$$;
create function public.plus_places(code text, lat double precision, lon double precision) returns setof private.spot
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.member_pass(code);
  return query select * from private.spots_near(lat, lon, 0.35, 300);
end;
$$;
-- Everyone gets the closest few in an emergency, member or not.
create function public.emergency_places(lat double precision, lon double precision) returns setof private.spot
language sql stable security definer set search_path = '' as $$
  select * from private.spots_near(lat, lon, 0.05, 3);
$$;
-- Ranked so that one perfect score doesn't beat many very good ones.
create function public.plus_best(code text, places text[]) returns table (place text, average numeric, count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.member_pass(code);
  return query select r.place, round(avg(r.stars), 2), count(*) from private.ratings r
    where r.place = any (places[1:1500]) group by r.place having avg(r.stars) >= 3.5
    order by (sum(r.stars) + 3 * 3.0) / (count(*) + 3) desc, count(*) desc limit 50;
end;
$$;
create function public.plus_share(code text, name text, note text, lat double precision, lon double precision) returns void
language plpgsql security definer set search_path = '' as $$
declare p text := private.member_pass(code);
begin
  if (select count(*) from private.secret_spots s where s.shared_by = p and s.shared_at > now() - interval '1 day') >= 10 then
    raise exception 'That is enough for today' using errcode = '54000';
  end if;
  insert into private.secret_spots (name, note, lat, lon, shared_by) values (trim(name), trim(coalesce(note, '')), lat, lon, p);
end;
$$;
create function public.plus_report(code text, id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p text := private.member_pass(code);
begin
  insert into private.spot_reports (spot, reporter) values (plus_report.id, p) on conflict do nothing;
end;
$$;

-- For the payment functions only.
create function public.plus_set_member(pass text, status text, customer text, subscription text, paid_until timestamptz) returns void
language sql security definer set search_path = '' as $$
  insert into private.members as m (pass, status, stripe_customer, stripe_subscription, paid_until)
  values (plus_set_member.pass, plus_set_member.status, customer, subscription, plus_set_member.paid_until)
  on conflict on constraint members_pkey do update
  set status = excluded.status, stripe_customer = excluded.stripe_customer, stripe_subscription = excluded.stripe_subscription, paid_until = excluded.paid_until
  -- An old subscription ending must not cancel a newer one.
  where m.stripe_subscription is not distinct from excluded.stripe_subscription or excluded.status in ('active', 'past_due');
$$;
create function public.plus_customer(code text) returns text
language sql stable security definer set search_path = '' as $$
  select m.stripe_customer from private.members m where m.pass = private.pass_of(code);
$$;

revoke all on all functions in schema private from public, anon, authenticated;
revoke all on function public.plus_check(text), public.plus_places(text, double precision, double precision), public.emergency_places(double precision, double precision),
  public.plus_best(text, text[]), public.plus_share(text, text, text, double precision, double precision), public.plus_report(text, bigint),
  public.plus_set_member(text, text, text, text, timestamptz), public.plus_customer(text) from public, anon, authenticated;
grant execute on function public.plus_check(text), public.plus_places(text, double precision, double precision), public.emergency_places(double precision, double precision),
  public.plus_best(text, text[]), public.plus_share(text, text, text, double precision, double precision), public.plus_report(text, bigint) to anon;
grant execute on function public.plus_set_member(text, text, text, text, timestamptz), public.plus_customer(text) to service_role;
