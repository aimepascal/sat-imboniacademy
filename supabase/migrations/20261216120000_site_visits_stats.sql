-- Imboni Academy: visit statistics for the website Admin > Statistics tab and the SAT Hub Control Center.

create table if not exists public.site_visits (
  id          uuid primary key,
  visitor_id  uuid not null,
  site        text not null default 'web' check (site in ('web', 'sat')),
  path        text not null check (char_length(path) <= 300),
  referrer    text check (char_length(referrer) <= 200),
  country     text check (char_length(country) <= 2),
  region      text check (char_length(region) <= 80),
  city        text check (char_length(city) <= 80),
  device      text check (device in ('mobile', 'tablet', 'desktop')),
  started_at  timestamptz not null default now(),
  seconds     integer not null default 0 check (seconds between 0 and 14400)
);

create index if not exists site_visits_started_idx on public.site_visits (started_at desc);

-- Nobody reads or writes the table directly; only the functions below touch it.
alter table public.site_visits enable row level security;
revoke all on public.site_visits from anon, authenticated;

-- Called by every page when it opens.
create or replace function public.track_visit(
  p_id uuid, p_visitor uuid, p_site text, p_path text, p_referrer text,
  p_country text, p_region text, p_city text, p_device text
) returns void
language sql security definer set search_path = public as $$
  insert into public.site_visits (id, visitor_id, site, path, referrer, country, region, city, device)
  values (
    p_id, p_visitor,
    case when p_site = 'sat' then 'sat' else 'web' end,
    left(coalesce(nullif(p_path, ''), '/'), 300),
    left(nullif(p_referrer, ''), 200),
    upper(left(nullif(p_country, ''), 2)),
    left(nullif(p_region, ''), 80),
    left(nullif(p_city, ''), 80),
    case when p_device in ('mobile', 'tablet', 'desktop') then p_device end
  )
  on conflict (id) do nothing;
$$;

-- Called while the page is open to record how long it was looked at.
create or replace function public.track_time(p_id uuid, p_seconds integer) returns void
language sql security definer set search_path = public as $$
  update public.site_visits
     set seconds = greatest(seconds, least(greatest(p_seconds, 0), 14400))
   where id = p_id and started_at > now() - interval '12 hours';
$$;

-- Read by the Admin page. Admins only.
create or replace function public.site_stats(p_days integer default 30, p_site text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 3650)));
  result jsonb;
begin
  if not (public.is_site_admin() or public.has_role(auth.uid(), 'admin')) then
    raise exception 'admins only' using errcode = '42501';
  end if;

  with v as (
    select * from public.site_visits
     where started_at >= since and (p_site is null or site = p_site)
  )
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
        'views', count(*),
        'visitors', count(distinct visitor_id),
        'countries', count(distinct country),
        'avg_seconds', coalesce(round(avg(seconds) filter (where seconds > 0)), 0),
        'total_seconds', coalesce(sum(seconds), 0)
      ) from v),
    'countries', coalesce((select jsonb_agg(x order by x.visitors desc, x.views desc) from (
        select coalesce(country, '??') as country, count(*) as views, count(distinct visitor_id) as visitors,
               coalesce(round(avg(seconds) filter (where seconds > 0)), 0) as avg_seconds
          from v group by 1 order by 3 desc, 2 desc limit 50) x), '[]'::jsonb),
    'cities', coalesce((select jsonb_agg(x order by x.visitors desc, x.views desc) from (
        select city, country, count(*) as views, count(distinct visitor_id) as visitors,
               coalesce(round(avg(seconds) filter (where seconds > 0)), 0) as avg_seconds
          from v where city is not null group by 1, 2 order by 4 desc, 3 desc limit 30) x), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(x order by x.views desc) from (
        select site, path, count(*) as views, count(distinct visitor_id) as visitors,
               coalesce(round(avg(seconds) filter (where seconds > 0)), 0) as avg_seconds
          from v group by 1, 2 order by 3 desc limit 30) x), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(x order by x.day) from (
        select (started_at at time zone 'Africa/Kigali')::date as day, count(*) as views,
               count(distinct visitor_id) as visitors
          from v group by 1) x), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(x order by x.views desc) from (
        select coalesce(device, 'unknown') as device, count(*) as views
          from v group by 1) x), '[]'::jsonb),
    'referrers', coalesce((select jsonb_agg(x order by x.views desc) from (
        select referrer, count(*) as views
          from v where referrer is not null group by 1 order by 2 desc limit 15) x), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke execute on function public.track_visit(uuid, uuid, text, text, text, text, text, text, text) from public;
revoke execute on function public.track_time(uuid, integer) from public;
revoke execute on function public.site_stats(integer, text) from public, anon;
grant execute on function public.track_visit(uuid, uuid, text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.track_time(uuid, integer) to anon, authenticated;
grant execute on function public.site_stats(integer, text) to authenticated;

-- Make the new functions visible to the website straight away.
notify pgrst, 'reload schema';

