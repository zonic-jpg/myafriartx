-- Applied to the live database on 22 December 2026. Kept here so a rebuild from code carries the same rules.
-- Artist loading tool: invitation link, consent first, human approval, then publish.
-- The same rules as the MyYanga brand loading tool, enforced here and not only on screens:
--   * nothing is drafted without a claim link; nothing is published without consent on record
--   * only a signed-in admin can review or publish; a daily limit and a stop switch
--   * test artists are never published; one action takes an artist's loaded works off the site

create table if not exists public.artist_loader_settings (
  id int primary key default 1 check (id = 1),
  paused boolean not null default false,
  daily_publish_cap int not null default 300 check (daily_publish_cap between 0 and 5000),
  daily_invite_cap int not null default 200 check (daily_invite_cap between 0 and 5000),
  updated_at timestamptz not null default now(), updated_by uuid);
insert into public.artist_loader_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.artist_claims (
  id bigserial primary key,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  artist_name text not null check (length(btrim(artist_name)) between 2 and 120),
  represented_by text, country text, city text, contact text, contact_key text, source text,
  status text not null default 'invited' check (status in ('invited','claimed','live','opted_out','removed')),
  consent_method text check (consent_method in ('tap','reply','verbal')),
  consent_at timestamptz, consent_name text, consent_detail text,
  recorded_by uuid,
  artist_id uuid,
  artist_made boolean not null default false,
  is_demo boolean not null default false,
  created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists artist_claims_contact_idx on public.artist_claims (contact_key);
create index if not exists artist_claims_artist_idx on public.artist_claims (artist_id);

create table if not exists public.artist_load_drafts (
  id bigserial primary key,
  claim_id bigint not null references public.artist_claims(id),
  title text, medium text, year text,
  width_cm numeric check (width_cm is null or width_cm between 0 and 100000),
  height_cm numeric check (height_cm is null or height_cm between 0 and 100000),
  price numeric check (price is null or price between 0 and 100000000000),
  currency text not null default 'NGN',
  description text, image_url text not null, width int, height int, sharpness numeric,
  flags text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','approved','rejected','published','removed')),
  drafted_by text not null default 'loader',
  reviewed_by uuid, reviewed_at timestamptz, reject_reason text, published_at timestamptz,
  artwork_id uuid,
  created_at timestamptz not null default now());
create index if not exists artist_load_drafts_claim_idx on public.artist_load_drafts (claim_id, status);

create table if not exists public.artist_do_not_contact (contact_key text primary key, artist_name text, reason text, created_at timestamptz not null default now());
create table if not exists public.artist_loader_log (id bigserial primary key, at timestamptz not null default now(), actor text not null, action text not null, claim_id bigint, draft_id bigint, detail text);

-- No table rules are granted: the tables are reached only through the functions below.
alter table public.artist_loader_settings enable row level security;
alter table public.artist_claims enable row level security;
alter table public.artist_load_drafts enable row level security;
alter table public.artist_do_not_contact enable row level security;
alter table public.artist_loader_log enable row level security;

create or replace function public.aloader_key(p text) returns text language sql immutable as $f$
  select nullif(case when p ~ '@' then lower(btrim(p)) else regexp_replace(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '^234', '0') end, '') $f$;

create or replace function public.aloader_admin() returns boolean language sql stable security definer set search_path to 'public' as $f$
  select auth.uid() is not null and (public.has_role(auth.uid(), 'admin'::public.app_role) or public.is_owner_or_super()) $f$;

create or replace function public.aloader_medium_ok(p text) returns boolean language sql stable set search_path to 'public' as $f$
  select p is not null and exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'art_medium' and e.enumlabel = p) $f$;

create or replace function public.aloader_num(p text, p_max numeric) returns numeric language plpgsql immutable as $f$
declare s text := replace(coalesce(p, ''), ',', ''); v numeric;
begin
  if s !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then return null; end if;
  v := s::numeric;
  if v < 0 or v > p_max then return null; end if;
  return v;
end $f$;

create or replace function public.aloader_log_add(p_actor text, p_action text, p_claim bigint, p_draft bigint, p_detail text)
returns void language sql set search_path to 'public' as $f$
  insert into artist_loader_log (actor, action, claim_id, draft_id, detail) values (p_actor, p_action, p_claim, p_draft, left(p_detail, 500)) $f$;

-- Takes everything loaded for one artist off the site. A profile the loader made is hidden; a profile that existed before is left alone.
create or replace function public.aloader_take_down(p_claim bigint)
returns void language plpgsql set search_path to 'public' as $f$
begin
  update artworks set is_active = false where id in (select artwork_id from artist_load_drafts where claim_id = p_claim and artwork_id is not null);
  update artist_load_drafts set status = 'removed' where claim_id = p_claim and status <> 'removed';
  update artists set content_source = 'outreach' where id = (select artist_id from artist_claims where id = p_claim and artist_made);
end $f$;

-- Turns what was supplied into draft works and flags problems. It cannot publish.
create or replace function public.aloader_draft_items(p_claim bigint, p_items jsonb, p_actor text)
returns int language plpgsql set search_path to 'public' as $f$
declare c artist_claims; it jsonb; n int := 0; have int; t text; md text; pr numeric; f text[]; url text; w int; h int; sh numeric; cur text;
begin
  select * into c from artist_claims where id = p_claim;
  select count(*) into have from artist_load_drafts where claim_id = p_claim and status not in ('removed','rejected');
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    exit when have + n >= 15;
    url := it->>'image_url';
    if url is null or url !~ '^https://' or url !~* '\.(jpg|jpeg|png|webp)$'
       or position('/storage/v1/object/public/artist-intake/' || c.token || '/' in url) = 0 then continue; end if;
    if exists (select 1 from artist_load_drafts where claim_id = p_claim and image_url = url and status <> 'removed') then continue; end if;
    f := '{}';
    t := nullif(btrim(left(coalesce(it->>'title', ''), 160)), '');
    if t is null then t := 'Work ' || (have + n + 1) || ' by ' || c.artist_name; f := array_append(f, 'no_title'); end if;
    md := nullif(btrim(coalesce(it->>'medium', '')), '');
    if not aloader_medium_ok(md) then md := null; f := array_append(f, 'no_medium'); end if;
    pr := aloader_num(it->>'price', 100000000000);
    if pr is null or pr = 0 then pr := null; f := array_append(f, 'no_price'); end if;
    cur := upper(btrim(coalesce(it->>'currency', 'NGN')));
    if cur not in ('USD','NGN','GBP','EUR','ZAR','GHS','KES') then cur := 'NGN'; end if;
    w := case when (it->>'width') ~ '^[0-9]{1,5}$' then (it->>'width')::int end;
    h := case when (it->>'height') ~ '^[0-9]{1,5}$' then (it->>'height')::int end;
    sh := case when (it->>'sharpness') ~ '^[0-9]+(\.[0-9]+)?$' then (it->>'sharpness')::numeric end;
    if w is null or h is null then f := array_append(f, 'size_unknown');
    elsif least(w, h) < 700 then f := array_append(f, 'low_resolution'); end if;
    if sh is not null and sh < 12 then f := array_append(f, 'may_be_blurred'); end if;
    if exists (select 1 from artist_load_drafts where claim_id = p_claim and lower(title) = lower(t) and status <> 'removed') then f := array_append(f, 'duplicate_title'); end if;
    insert into artist_load_drafts (claim_id, title, medium, year, width_cm, height_cm, price, currency, description, image_url, width, height, sharpness, flags, drafted_by)
    values (p_claim, t, md, nullif(btrim(left(coalesce(it->>'year', ''), 20)), ''), aloader_num(it->>'width_cm', 100000), aloader_num(it->>'height_cm', 100000), pr, cur,
            nullif(btrim(left(coalesce(it->>'description', ''), 1200)), ''), url, w, h, sh, f, 'loader');
    n := n + 1;
  end loop;
  perform aloader_log_add('loader', 'drafted', p_claim, null, n || ' work(s), material from ' || p_actor);
  return n;
end $f$;

create or replace function public.aloader_invite(p_artist text, p_country text default null, p_city text default null, p_contact text default null,
  p_source text default null, p_represented_by text default null, p_artist_id uuid default null, p_demo boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare s artist_loader_settings; k text; c artist_claims; n int;
begin
  if not aloader_admin() then raise exception 'Admins only'; end if;
  select * into s from artist_loader_settings where id = 1;
  if s.paused then raise exception 'Loading is paused'; end if;
  if length(btrim(coalesce(p_artist, ''))) < 2 then raise exception 'Enter the artist''s name'; end if;
  k := aloader_key(p_contact);
  if k is not null and exists (select 1 from artist_do_not_contact where contact_key = k) then
    perform aloader_log_add('loader', 'invite_blocked', null, null, p_artist);
    return jsonb_build_object('blocked', true);
  end if;
  select * into c from artist_claims where status <> 'removed' and ((k is not null and contact_key = k) or (p_artist_id is not null and artist_id = p_artist_id)) order by id limit 1;
  if found then return jsonb_build_object('duplicate', true, 'id', c.id, 'token', c.token); end if;
  if p_artist_id is not null and not exists (select 1 from artists where id = p_artist_id) then raise exception 'That artist profile was not found'; end if;
  select count(*) into n from artist_claims where created_at >= date_trunc('day', now()) and not is_demo;
  if not coalesce(p_demo, false) and n >= s.daily_invite_cap then raise exception 'Daily invitation limit reached (%)', s.daily_invite_cap; end if;
  insert into artist_claims (artist_name, represented_by, country, city, contact, contact_key, source, artist_id, is_demo, created_by)
  values (btrim(left(p_artist, 120)), nullif(btrim(left(coalesce(p_represented_by, ''), 120)), ''), nullif(btrim(coalesce(p_country, '')), ''), nullif(btrim(coalesce(p_city, '')), ''),
          nullif(btrim(coalesce(p_contact, '')), ''), k, nullif(btrim(left(coalesce(p_source, ''), 300)), ''), p_artist_id, coalesce(p_demo, false), auth.uid())
  returning * into c;
  perform aloader_log_add('admin:' || auth.uid(), 'invited', c.id, null, c.artist_name);
  return jsonb_build_object('id', c.id, 'token', c.token);
end $f$;

create or replace function public.aloader_bulk_invite(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare r jsonb; res jsonb; a int := 0; d int := 0; b int := 0; e int := 0;
begin
  if not aloader_admin() then raise exception 'Admins only'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Nothing to import'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'Import at most 500 artists at a time'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      res := aloader_invite(r->>'artist', r->>'country', r->>'city', r->>'contact', r->>'source', r->>'represented_by', null, false);
      if res ? 'blocked' then b := b + 1; elsif res ? 'duplicate' then d := d + 1; else a := a + 1; end if;
    exception when others then
      if sqlerrm like 'Daily invitation limit%' or sqlerrm = 'Loading is paused' then raise; end if;
      e := e + 1;
    end;
  end loop;
  return jsonb_build_object('added', a, 'duplicates', d, 'blocked', b, 'skipped', e);
end $f$;

create or replace function public.aclaim_token_ok(p_token text) returns boolean language sql stable security definer set search_path to 'public' as $f$
  select exists (select 1 from artist_claims where token = p_token and status in ('invited','claimed','live')) $f$;

create or replace function public.aclaim_view(p_token text) returns jsonb language sql stable security definer set search_path to 'public' as $f$
  select jsonb_build_object('artist', c.artist_name, 'represented_by', c.represented_by, 'city', c.city, 'country', c.country, 'status', c.status, 'consented', c.consent_at is not null,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'medium', d.medium, 'year', d.year, 'price', d.price, 'currency', d.currency,
                         'image_url', d.image_url, 'status', d.status, 'reject_reason', d.reject_reason) order by d.id)
                       from artist_load_drafts d where d.claim_id = c.id and d.status <> 'removed'), '[]'::jsonb))
  from artist_claims c where c.token = p_token and c.status <> 'removed' $f$;

create or replace function public.aclaim_submit(p_token text, p_name text, p_items jsonb, p_agree boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare c artist_claims; n int;
begin
  select * into c from artist_claims where token = p_token for update;
  if not found or c.status = 'removed' then raise exception 'This link is no longer active'; end if;
  if c.status = 'opted_out' then raise exception 'This page was removed at your request. Contact us to restore it.'; end if;
  if not coalesce(p_agree, false) then raise exception 'Please confirm the three statements to continue'; end if;
  if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Please enter your name'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one photo'; end if;
  n := aloader_draft_items(c.id, p_items, 'the artist');
  if n = 0 and not exists (select 1 from artist_load_drafts where claim_id = c.id and status <> 'removed') then
    raise exception 'Those photos could not be read. Please add them again.';
  end if;
  update artist_claims set status = case when status = 'live' then 'live' else 'claimed' end, consent_method = 'tap', consent_at = now(),
    consent_name = btrim(left(p_name, 120)), consent_detail = 'Approved on the claim page. ' || n || ' work(s) added.', updated_at = now() where id = c.id;
  perform aloader_log_add('artist', 'consent_tap', c.id, null, btrim(left(p_name, 120)));
  return jsonb_build_object('ok', true, 'drafts', n);
end $f$;

create or replace function public.aclaim_opt_out(p_token text)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare c artist_claims;
begin
  select * into c from artist_claims where token = p_token for update;
  if not found then raise exception 'This link is no longer active'; end if;
  perform aloader_take_down(c.id);
  update artist_claims set status = 'opted_out', updated_at = now() where id = c.id;
  if c.contact_key is not null then
    insert into artist_do_not_contact (contact_key, artist_name, reason) values (c.contact_key, c.artist_name, 'Asked to be removed') on conflict (contact_key) do nothing;
  end if;
  perform aloader_log_add('artist', 'opted_out', c.id, null, c.artist_name);
  return jsonb_build_object('ok', true);
end $f$;

-- The owner records a yes given outside the claim page (a written reply, a call, in person).
create or replace function public.aloader_record_consent(p_claim bigint, p_who text, p_how text, p_when timestamptz default now(), p_note text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare c artist_claims;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.is_owner_or_super() then raise exception 'Only the owner can record a yes for an artist'; end if;
  if length(btrim(coalesce(p_who, ''))) < 2 then raise exception 'Say who agreed'; end if;
  if p_how is null or p_how not in ('whatsapp_reply','email_reply','call','in_person') then raise exception 'Say how they agreed'; end if;
  if coalesce(p_when, now()) > now() + interval '1 hour' then raise exception 'The date cannot be in the future'; end if;
  select * into c from artist_claims where id = p_claim for update;
  if not found or c.status in ('opted_out','removed') then raise exception 'This artist cannot be loaded'; end if;
  update artist_claims set status = case when status = 'live' then 'live' else 'claimed' end,
    consent_method = case when p_how in ('whatsapp_reply','email_reply') then 'reply' else 'verbal' end,
    consent_at = coalesce(p_when, now()), consent_name = btrim(left(p_who, 120)),
    consent_detail = p_how || coalesce(': ' || left(p_note, 300), ''), recorded_by = auth.uid(), updated_at = now() where id = p_claim;
  perform aloader_log_add('admin:' || auth.uid(), 'consent_recorded', p_claim, null, p_how || ' / ' || left(p_who, 120));
  return jsonb_build_object('ok', true);
end $f$;

create or replace function public.aloader_add_items(p_claim bigint, p_items jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare c artist_claims;
begin
  if not aloader_admin() then raise exception 'Admins only'; end if;
  if (select paused from artist_loader_settings where id = 1) then raise exception 'Loading is paused'; end if;
  select * into c from artist_claims where id = p_claim;
  if not found or c.status in ('opted_out','removed') then raise exception 'This artist cannot be loaded'; end if;
  if c.consent_at is null then raise exception 'Record the artist''s consent first'; end if;
  return jsonb_build_object('drafts', aloader_draft_items(p_claim, p_items, 'admin:' || auth.uid()));
end $f$;

create or replace function public.aloader_review(p_draft bigint, p_action text, p_fields jsonb default '{}'::jsonb, p_reason text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare d artist_load_drafts;
begin
  if not aloader_admin() then raise exception 'Only a signed-in admin can review'; end if;
  select * into d from artist_load_drafts where id = p_draft for update;
  if not found or d.status in ('published','removed') then raise exception 'This work can no longer be changed here'; end if;
  p_fields := coalesce(p_fields, '{}'::jsonb);
  if p_fields ? 'title' then d.title := nullif(btrim(left(p_fields->>'title', 160)), ''); end if;
  if p_fields ? 'medium' then d.medium := case when aloader_medium_ok(p_fields->>'medium') then p_fields->>'medium' end; end if;
  if p_fields ? 'year' then d.year := nullif(btrim(left(p_fields->>'year', 20)), ''); end if;
  if p_fields ? 'width_cm' then d.width_cm := aloader_num(p_fields->>'width_cm', 100000); end if;
  if p_fields ? 'height_cm' then d.height_cm := aloader_num(p_fields->>'height_cm', 100000); end if;
  if p_fields ? 'price' then d.price := nullif(aloader_num(p_fields->>'price', 100000000000), 0); end if;
  if p_fields ? 'currency' and upper(p_fields->>'currency') in ('USD','NGN','GBP','EUR','ZAR','GHS','KES') then d.currency := upper(p_fields->>'currency'); end if;
  if p_fields ? 'description' then d.description := nullif(btrim(left(p_fields->>'description', 1200)), ''); end if;
  if p_action = 'approve' then
    if d.title is null then raise exception 'Give the work a title before approving'; end if;
    if d.medium is null then raise exception 'Choose the medium before approving'; end if;
    d.status := 'approved'; d.reject_reason := null;
  elsif p_action = 'reject' then
    d.status := 'rejected'; d.reject_reason := left(coalesce(nullif(btrim(p_reason), ''), 'Not suitable'), 200);
  elsif p_action = 'edit' then
    null;
  else
    raise exception 'Unknown action';
  end if;
  if d.price is not null then d.flags := array_remove(d.flags, 'no_price'); end if;
  if d.medium is not null then d.flags := array_remove(d.flags, 'no_medium'); end if;
  if p_fields ? 'title' and d.title is not null then d.flags := array_remove(d.flags, 'no_title'); end if;
  update artist_load_drafts set title = d.title, medium = d.medium, year = d.year, width_cm = d.width_cm, height_cm = d.height_cm, price = d.price, currency = d.currency,
    description = d.description, status = d.status, reject_reason = d.reject_reason, flags = d.flags, reviewed_by = auth.uid(), reviewed_at = now() where id = p_draft;
  perform aloader_log_add('admin:' || auth.uid(), p_action, d.claim_id, p_draft, d.title);
  return jsonb_build_object('ok', true, 'status', d.status);
end $f$;

create or replace function public.aloader_publish(p_claim bigint)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare s artist_loader_settings; c artist_claims; today int; todo int; aid uuid; d artist_load_drafts; n int := 0; wid uuid; a artists;
begin
  if not aloader_admin() then raise exception 'Only a signed-in admin can publish'; end if;
  select * into s from artist_loader_settings where id = 1;
  if s.paused then raise exception 'Loading is paused'; end if;
  select * into c from artist_claims where id = p_claim for update;
  if not found then raise exception 'Artist not found'; end if;
  if c.is_demo then raise exception 'Test artists are never published'; end if;
  if c.consent_at is null or c.status not in ('claimed','live') then raise exception 'No consent on record for this artist'; end if;
  select count(*) into todo from artist_load_drafts where claim_id = p_claim and status = 'approved';
  if todo = 0 then raise exception 'Approve at least one work first'; end if;
  select count(*) into today from artist_load_drafts where status = 'published' and published_at >= date_trunc('day', now());
  if today + todo > s.daily_publish_cap then raise exception 'Daily publishing limit reached (% of % used today)', today, s.daily_publish_cap; end if;
  aid := c.artist_id;
  if aid is not null then select * into a from artists where id = aid; if not found then aid := null; end if; end if;
  if aid is null then
    insert into artists (name, country, domicile_city, primary_medium, content_source, profile_status)
    values (c.artist_name, c.country, c.city, (select medium from artist_load_drafts where claim_id = p_claim and status = 'approved' group by medium order by count(*) desc, medium limit 1), 'live', 'active')
    returning id into aid;
    update artist_claims set artist_id = aid, artist_made = true where id = p_claim;
  elsif c.artist_made or a.profile_status = 'unclaimed_outreach' then
    -- consent is on record, so a waiting profile becomes a full one
    update artists set content_source = 'live', profile_status = 'active' where id = aid;
  end if;
  for d in select * from artist_load_drafts where claim_id = p_claim and status = 'approved' order by id loop
    insert into artworks (artist_id, title, medium, year, image_url, description, price, currency, width_cm, height_cm, size_text, content_source, is_active)
    values (aid, d.title, d.medium::public.art_medium, d.year, d.image_url, d.description, d.price, d.currency, d.width_cm, d.height_cm,
            case when d.width_cm is not null and d.height_cm is not null then regexp_replace(d.width_cm::numeric(12,2)::text, '\.?0+$', '') || ' × ' || regexp_replace(d.height_cm::numeric(12,2)::text, '\.?0+$', '') || ' cm' end,
            'live', true)
    returning id into wid;
    update artist_load_drafts set status = 'published', artwork_id = wid, published_at = now() where id = d.id;
    n := n + 1;
  end loop;
  update artist_claims set status = 'live', updated_at = now() where id = p_claim;
  perform aloader_log_add('admin:' || auth.uid(), 'published', p_claim, null, n || ' work(s)');
  return jsonb_build_object('published', n, 'artist_id', aid, 'artist_code', (select short_code from artists where id = aid));
end $f$;

create or replace function public.aloader_review_all(p_claim bigint)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare n int;
begin
  if not aloader_admin() then raise exception 'Only a signed-in admin can review'; end if;
  update artist_load_drafts set status = 'approved', reject_reason = null, reviewed_by = auth.uid(), reviewed_at = now()
   where claim_id = p_claim and status = 'draft' and title is not null and medium is not null and not ('no_title' = any (flags));
  get diagnostics n = row_count;
  perform aloader_log_add('admin:' || auth.uid(), 'approve_all', p_claim, null, n || ' work(s)');
  return jsonb_build_object('approved', n, 'left', (select count(*) from artist_load_drafts where claim_id = p_claim and status = 'draft'));
end $f$;

create or replace function public.aloader_remove(p_claim bigint, p_reason text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
begin
  if not aloader_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from artist_claims where id = p_claim) then raise exception 'Artist not found'; end if;
  perform aloader_take_down(p_claim);
  update artist_claims set status = 'removed', updated_at = now() where id = p_claim;
  perform aloader_log_add('admin:' || auth.uid(), 'removed', p_claim, null, left(coalesce(p_reason, ''), 300));
  return jsonb_build_object('ok', true);
end $f$;

create or replace function public.aloader_set(p_paused boolean default null, p_publish_cap int default null, p_invite_cap int default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
begin
  if not aloader_admin() then raise exception 'Admins only'; end if;
  update artist_loader_settings set paused = coalesce(p_paused, paused), daily_publish_cap = coalesce(p_publish_cap, daily_publish_cap),
    daily_invite_cap = coalesce(p_invite_cap, daily_invite_cap), updated_at = now(), updated_by = auth.uid() where id = 1;
  perform aloader_log_add('admin:' || auth.uid(), 'settings', null, null, 'paused=' || coalesce(p_paused::text, '-') || ' publish_cap=' || coalesce(p_publish_cap::text, '-') || ' invite_cap=' || coalesce(p_invite_cap::text, '-'));
  return (select to_jsonb(s) from artist_loader_settings s where id = 1);
end $f$;

-- Everything the admin screen shows, in one answer.
create or replace function public.aloader_overview()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not aloader_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'is_owner', public.is_owner_or_super(),
    'settings', (select to_jsonb(s) from artist_loader_settings s where id = 1),
    'published_today', (select count(*) from artist_load_drafts where status = 'published' and published_at >= date_trunc('day', now())),
    'invited_today', (select count(*) from artist_claims where created_at >= date_trunc('day', now()) and not is_demo),
    'claims', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'token', c.token, 'artist', c.artist_name, 'represented_by', c.represented_by, 'country', c.country, 'city', c.city,
        'contact', c.contact, 'source', c.source, 'status', c.status, 'consent_method', c.consent_method, 'consent_at', c.consent_at, 'consent_name', c.consent_name,
        'consent_detail', c.consent_detail, 'artist_id', c.artist_id, 'artist_code', (select short_code from artists a where a.id = c.artist_id), 'is_demo', c.is_demo, 'created_at', c.created_at) order by c.id desc)
      from (select * from artist_claims where status <> 'removed' order by id desc limit 500) c), '[]'::jsonb),
    'drafts', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'claim_id', d.claim_id, 'title', d.title, 'medium', d.medium, 'year', d.year, 'width_cm', d.width_cm, 'height_cm', d.height_cm,
        'price', d.price, 'currency', d.currency, 'description', d.description, 'image_url', d.image_url, 'width', d.width, 'height', d.height, 'flags', d.flags, 'status', d.status,
        'reject_reason', d.reject_reason) order by d.id)
      from artist_load_drafts d join artist_claims c on c.id = d.claim_id where c.status <> 'removed' and d.status <> 'removed'), '[]'::jsonb));
end $f$;

grant execute on function public.aclaim_token_ok(text) to anon, authenticated;
grant execute on function public.aclaim_view(text) to anon, authenticated;
grant execute on function public.aclaim_submit(text, text, jsonb, boolean) to anon, authenticated;
grant execute on function public.aclaim_opt_out(text) to anon, authenticated;

-- Photos supplied through a claim link land in their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('artist-intake', 'artist-intake', true, 8388608, array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
do $p$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'artist_intake_upload_with_claim_link') then
    create policy artist_intake_upload_with_claim_link on storage.objects for insert to anon, authenticated
      with check (bucket_id = 'artist-intake' and (public.aclaim_token_ok((storage.foldername(name))[1]) or public.aloader_admin()));
  end if;
end $p$;
