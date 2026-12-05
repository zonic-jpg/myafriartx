-- MyAfriArt, 5 Dec 2026: tester feedback.
-- 1. The submission form offers every medium the Discover filter shows.
-- 2. Artists can add a page about themselves (Wikipedia, website, portfolio) when they submit a work.
-- 3. Buyers can ask about works with no public price; the team replies.
-- 4. Approved submissions are no longer readable by the public (they carried the artist's email address).

-- 1. More mediums ------------------------------------------------------------------------------
alter type public.art_medium add value if not exists 'ink';
alter type public.art_medium add value if not exists 'painting';
alter type public.art_medium add value if not exists 'digital';
alter type public.art_medium add value if not exists 'ceramic';
alter type public.art_medium add value if not exists 'textile';
alter type public.art_medium add value if not exists 'mosaic';
alter type public.art_medium add value if not exists 'installation';
alter type public.art_medium add value if not exists 'performance';

-- 2. A page about the artist ---------------------------------------------------------------------
alter table public.artwork_submissions add column if not exists artist_link text;
comment on column public.artwork_submissions.artist_link is
  'Optional web page about the artist, typed by the artist. Copied to artists.website on approval. Never an email address.';

-- What is wrong with a new submission, in words the artist can act on. Null means nothing is wrong.
create or replace function public.artwork_submission_problem(p_link text, p_year text, p_country text)
returns text
language plpgsql
stable
set search_path = public
as $fn$
begin
  if p_link is not null and btrim(p_link) <> '' then
    if length(btrim(p_link)) > 300 or btrim(p_link) !~* '^https?://[^\s/@]+\.[^\s/@]+(/\S*)?$' then
      return 'The page about the artist must be a web address such as https://en.wikipedia.org/wiki/Your_Name, not an email address.';
    end if;
  end if;
  if p_year is not null and btrim(p_year) ~ '^\d{4}$' and btrim(p_year)::int > extract(year from now())::int then
    return 'The year made cannot be later than this year.';
  end if;
  if p_country is not null and p_country ~ '\d' then
    return 'Type the name of the country, for example Nigeria.';
  end if;
  return null;
end
$fn$;
grant execute on function public.artwork_submission_problem(text, text, text) to anon, authenticated;

-- Runs with the owner's rights so a guest's submission is checked the same way as a member's.
create or replace function public.artwork_submissions_check_new()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_problem text;
begin
  new.artist_link := nullif(btrim(coalesce(new.artist_link, '')), '');
  v_problem := public.artwork_submission_problem(new.artist_link, new.year_created, new.country_of_origin);
  if v_problem is not null then
    raise exception '%', v_problem using errcode = '22023';
  end if;
  return new;
end
$fn$;

create or replace trigger artwork_submissions_check_new
  before insert on public.artwork_submissions
  for each row execute function public.artwork_submissions_check_new();

-- 4. Approved submissions carried submitter_email and were readable by anyone. The public site never reads this
--    table (it reads artworks); the admin screens go through the admin service. Owners and admins keep their
--    access through artwork_submissions_own_read.
alter policy artwork_submissions_public_read on public.artwork_submissions using (false);

-- 3. Price enquiries -------------------------------------------------------------------------------
-- No foreign keys on purpose: an enquiry must never stop an admin taking a work or a member off the site.
create table if not exists public.price_enquiries (
  id uuid primary key default gen_random_uuid(),
  artwork_id uuid not null,
  user_id uuid not null,
  buyer_email text,
  message text not null check (length(btrim(message)) between 10 and 1000),
  status text not null default 'new' check (status in ('new', 'answered', 'closed')),
  reply text check (reply is null or length(reply) <= 2000),
  answered_at timestamptz,
  answered_by text,
  created_at timestamptz not null default now()
);
create index if not exists price_enquiries_status_idx on public.price_enquiries (status, created_at desc);
create index if not exists price_enquiries_user_idx on public.price_enquiries (user_id, artwork_id, created_at desc);
alter table public.price_enquiries enable row level security;

-- Only admins read the table directly. Buyers read their own questions through my_price_enquiries,
-- which leaves out who answered. Nobody writes directly: buyers use ask_about_price, admins the admin service.
create policy price_enquiries_admin_read on public.price_enquiries
  for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

create or replace function public.ask_about_price(p_artwork uuid, p_message text)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_uid uuid := auth.uid();
  v_msg text := btrim(coalesce(p_message, ''));
  v_work record;
  v_email text;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to ask about the price.' using errcode = '28000';
  end if;
  if length(v_msg) < 10 then
    raise exception 'Please write a little more, at least 10 characters.' using errcode = '22023';
  end if;
  if length(v_msg) > 1000 then
    raise exception 'Please keep your question under 1,000 characters.' using errcode = '22023';
  end if;
  select id, is_active, lifecycle_status, content_source into v_work from public.artworks where id = p_artwork;
  if v_work.id is null or v_work.is_active is not true or coalesce(v_work.content_source, '') = 'mock' then
    raise exception 'This work is not open to questions.' using errcode = '22023';
  end if;
  if coalesce(v_work.lifecycle_status, '') = 'sold' then
    raise exception 'This work has been sold.' using errcode = '22023';
  end if;
  if exists (select 1 from public.price_enquiries where user_id = v_uid and artwork_id = p_artwork and status = 'new') then
    raise exception 'You have already asked about this work. The reply will appear on its page.' using errcode = '22023';
  end if;
  if (select count(*) from public.price_enquiries where user_id = v_uid and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'You have asked about five works today. Please come back tomorrow.' using errcode = '22023';
  end if;
  select email into v_email from auth.users where id = v_uid;
  insert into public.price_enquiries (artwork_id, user_id, buyer_email, message)
  values (p_artwork, v_uid, v_email, v_msg)
  returning id into v_id;
  return v_id;
end
$fn$;
grant execute on function public.ask_about_price(uuid, text) to authenticated;

create or replace function public.my_price_enquiries(p_artwork uuid)
returns table (id uuid, message text, status text, reply text, created_at timestamptz, answered_at timestamptz)
language sql
stable
security definer
set search_path = public
as $fn$
  select e.id, e.message, e.status, e.reply, e.created_at, e.answered_at
  from public.price_enquiries e
  where e.user_id = auth.uid() and e.artwork_id = p_artwork
  order by e.created_at desc
  limit 10
$fn$;
grant execute on function public.my_price_enquiries(uuid) to authenticated;
