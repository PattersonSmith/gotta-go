-- Cleanliness ratings for Gotta Go. The table is private; the app can only call the two functions below.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.ratings (
  place text not null check (place ~ '^(node|way|relation)/[0-9]{1,20}$'),
  rater bytea not null, -- a hash of a random secret kept on the person's phone
  stars smallint not null check (stars between 1 and 5),
  rated_at timestamptz not null default now(),
  primary key (place, rater)
);
alter table private.ratings enable row level security;
revoke all on private.ratings from public, anon, authenticated;

create function public.place_ratings(places text[])
returns table (place text, average numeric, count bigint)
language sql stable security definer set search_path = ''
as $$
  select r.place, round(avg(r.stars), 2), count(*)
  from private.ratings r
  where r.place = any (places[1:50])
  group by r.place;
$$;

-- One rating per person per place. Rating again replaces the old one.
create function public.rate_place(place text, secret uuid, stars integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if place is null or secret is null or stars is null
     or stars not between 1 and 5 or place !~ '^(node|way|relation)/[0-9]{1,20}$' then
    raise exception 'Not a valid rating' using errcode = '22023';
  end if;
  insert into private.ratings as r (place, rater, stars)
  values (rate_place.place, sha256(convert_to(secret::text, 'UTF8')), rate_place.stars)
  on conflict on constraint ratings_pkey
  do update set stars = excluded.stars, rated_at = now();
end;
$$;

revoke all on function public.place_ratings(text[]), public.rate_place(text, uuid, integer) from public;
grant execute on function public.place_ratings(text[]), public.rate_place(text, uuid, integer) to anon;
