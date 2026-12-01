-- Applied to the live database on 1 Dec 2026.
-- Access the code withdrew in September and October that was still open on the live database.
do $$
declare r record;
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'admin_access_requests' and policyname = 'admin_access_requests_self_request') then
    alter policy admin_access_requests_self_request on public.admin_access_requests with check (false);
  end if;
  revoke insert on public.admin_access_requests from anon, authenticated;
  for r in select oid::regprocedure as sig from pg_proc where proname in ('place_bid', 'claim_legacy_artist_by_email') and pronamespace = 'public'::regnamespace loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
