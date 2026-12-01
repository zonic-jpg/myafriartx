-- Applied to the live database on 30 Nov 2026.
-- Outreach works could be changed by any signed-in member. Admins only.
alter policy outreach_works_admin_write on public.outreach_works
  using (has_role(auth.uid(), 'admin'::app_role)) with check (has_role(auth.uid(), 'admin'::app_role));
