-- Applied after 20261222090000_artist_loader.sql.
-- The claim link token was also the public photo folder. After publish, every
-- artwork image URL contained the secret, so anyone could open the claim page
-- and take the artist down. Photos now live under storage_key; token stays private.

alter table public.artist_claims add column if not exists storage_key text;
update public.artist_claims set storage_key = token where storage_key is null;
create unique index if not exists artist_claims_storage_key_uq on public.artist_claims (storage_key);
alter table public.artist_claims alter column storage_key set default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
alter table public.artist_claims alter column storage_key set not null;

-- Existing files stay where they are (folder = old token). The secret link token is new.
update public.artist_claims
  set token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
  where token = storage_key;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'artist_claims_folder_not_token'
  ) then
    alter table public.artist_claims
      add constraint artist_claims_folder_not_token check (storage_key <> token);
  end if;
end $$;

create or replace function public.aclaim_folder_ok(p_folder text)
returns boolean language sql stable security definer set search_path to 'public' as $f$
  select exists (
    select 1 from artist_claims
    where storage_key = p_folder and status in ('invited','claimed','live')
  )
$f$;
grant execute on function public.aclaim_folder_ok(text) to anon, authenticated;

drop policy if exists artist_intake_upload_with_claim_link on storage.objects;
create policy artist_intake_upload_with_claim_link on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'artist-intake'
    and (public.aclaim_folder_ok((storage.foldername(name))[1]) or public.aloader_admin())
  );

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
       or position('/storage/v1/object/public/artist-intake/' || c.storage_key || '/' in url) = 0 then continue; end if;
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

create or replace function public.aclaim_view(p_token text) returns jsonb language sql stable security definer set search_path to 'public' as $f$
  select jsonb_build_object('artist', c.artist_name, 'represented_by', c.represented_by, 'city', c.city, 'country', c.country, 'status', c.status, 'consented', c.consent_at is not null,
    'folder', c.storage_key,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'medium', d.medium, 'year', d.year, 'price', d.price, 'currency', d.currency,
                         'image_url', d.image_url, 'status', d.status, 'reject_reason', d.reject_reason) order by d.id)
                       from artist_load_drafts d where d.claim_id = c.id and d.status <> 'removed'), '[]'::jsonb))
  from artist_claims c where c.token = p_token and c.status <> 'removed'
$f$;

create or replace function public.aloader_overview()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not aloader_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'is_owner', public.is_owner_or_super(),
    'settings', (select to_jsonb(s) from artist_loader_settings s where id = 1),
    'published_today', (select count(*) from artist_load_drafts where status = 'published' and published_at >= date_trunc('day', now())),
    'invited_today', (select count(*) from artist_claims where created_at >= date_trunc('day', now()) and not is_demo),
    'claims', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'token', c.token, 'storage_key', c.storage_key, 'artist', c.artist_name, 'represented_by', c.represented_by, 'country', c.country, 'city', c.city,
        'contact', c.contact, 'source', c.source, 'status', c.status, 'consent_method', c.consent_method, 'consent_at', c.consent_at, 'consent_name', c.consent_name,
        'consent_detail', c.consent_detail, 'artist_id', c.artist_id, 'artist_code', (select short_code from artists a where a.id = c.artist_id), 'is_demo', c.is_demo, 'created_at', c.created_at) order by c.id desc)
      from (select * from artist_claims where status <> 'removed' order by id desc limit 500) c), '[]'::jsonb),
    'drafts', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'claim_id', d.claim_id, 'title', d.title, 'medium', d.medium, 'year', d.year, 'width_cm', d.width_cm, 'height_cm', d.height_cm,
        'price', d.price, 'currency', d.currency, 'description', d.description, 'image_url', d.image_url, 'width', d.width, 'height', d.height, 'flags', d.flags, 'status', d.status,
        'reject_reason', d.reject_reason) order by d.id)
      from artist_load_drafts d join artist_claims c on c.id = d.claim_id where c.status <> 'removed' and d.status <> 'removed'), '[]'::jsonb));
end $f$;
