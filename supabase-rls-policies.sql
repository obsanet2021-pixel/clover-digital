-- ============================================================
-- CLOVER DIGITAL - Supabase RLS Policies for Storage & Tables
-- Run this in the Supabase Dashboard SQL Editor
--
-- HARDENED (security audit run-1, 2026-11-28):
--   * No write/delete policies for the anon role anywhere.
--   * All writes are gated to authenticated admins via is_admin().
--   * anon keeps read-only access: published projects + public
--     bucket reads (public bucket, no SELECT policy needed).
--   * The admin dashboard authenticates via signInWithPassword,
--     so its session carries the authenticated role — anon is no
--     longer used for writes. Re-run this file in the dashboard
--     SQL editor to apply the changes to the live database.
-- ============================================================

-- Shared guard: is the current user an admin? (security definer so
-- the check itself is not blocked by RLS on admin_users)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.admin_users au
        WHERE au.email = auth.email()
    );
$$;

-- ============================================================
-- PART 1: STORAGE BUCKET POLICIES
-- ============================================================

-- Keep the bucket public so images render without auth.
UPDATE storage.buckets
SET public = true
WHERE id = 'portfolio-images';

-- Drop ALL existing policies on storage.objects for this bucket
DROP POLICY IF EXISTS "Allow authenticated uploads to portfolio-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated selects on portfolio-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated updates on portfolio-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated deletes on portfolio-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow public read on portfolio-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow anon uploads to portfolio-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow anon selects on portfolio-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow anon updates on portfolio-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow anon deletes on portfolio-images" ON storage.objects;

-- Admins only may upload/replace/delete images. Reads come from the
-- public bucket setting, so no SELECT policy is needed.
CREATE POLICY "Allow admin uploads to portfolio-images"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'portfolio-images' AND public.is_admin()
);

CREATE POLICY "Allow admin updates on portfolio-images"
ON storage.objects
FOR UPDATE
TO authenticated
USING (bucket_id = 'portfolio-images' AND public.is_admin())
WITH CHECK (
    bucket_id = 'portfolio-images' AND public.is_admin()
);

CREATE POLICY "Allow admin deletes on portfolio-images"
ON storage.objects
FOR DELETE
TO authenticated
USING (
    bucket_id = 'portfolio-images' AND public.is_admin()
);

-- ============================================================
-- PART 2: PORTFOLIO_PROJECTS TABLE POLICIES
-- ============================================================

-- Drop existing portfolio_projects policies to make this re-runnable
DROP POLICY IF EXISTS "Allow authenticated read on portfolio_projects" ON public.portfolio_projects;
DROP POLICY IF EXISTS "Allow authenticated insert on portfolio_projects" ON public.portfolio_projects;
DROP POLICY IF EXISTS "Allow authenticated update on portfolio_projects" ON public.portfolio_projects;
DROP POLICY IF EXISTS "Allow authenticated delete on portfolio_projects" ON public.portfolio_projects;
DROP POLICY IF EXISTS "Allow public read published on portfolio_projects" ON public.portfolio_projects;
DROP POLICY IF EXISTS "Allow anon full access to portfolio_projects" ON public.portfolio_projects;
DROP POLICY IF EXISTS "Allow anon insert on portfolio_projects" ON public.portfolio_projects;
DROP POLICY IF EXISTS "Allow anon update on portfolio_projects" ON public.portfolio_projects;
DROP POLICY IF EXISTS "Allow anon delete on portfolio_projects" ON public.portfolio_projects;

-- Anon (any page visitor): read-only, published rows only
CREATE POLICY "Allow public read published on portfolio_projects"
ON public.portfolio_projects
FOR SELECT
TO anon
USING (status = 'published');

-- Admins: full CRUD
CREATE POLICY "Allow admin read on portfolio_projects"
ON public.portfolio_projects
FOR SELECT
TO authenticated
USING (public.is_admin());

CREATE POLICY "Allow admin insert on portfolio_projects"
ON public.portfolio_projects
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

CREATE POLICY "Allow admin update on portfolio_projects"
ON public.portfolio_projects
FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "Allow admin delete on portfolio_projects"
ON public.portfolio_projects
FOR DELETE
TO authenticated
USING (public.is_admin());

-- ============================================================
-- PART 3: ADMIN_USERS TABLE POLICIES
-- ============================================================

-- Drop existing admin_users policies to make this re-runnable
DROP POLICY IF EXISTS "Allow authenticated read on admin_users" ON public.admin_users;
DROP POLICY IF EXISTS "Allow anon to read admin_users" ON public.admin_users;

-- Admins only may read admin_users (email/name/role are PII and
-- a credential-enumeration surface). The auth flow in
-- assets/js/admin-auth.js queries this table after login, which
-- works because the session is authenticated + admin.
CREATE POLICY "Allow admin read on admin_users"
ON public.admin_users
FOR SELECT
TO authenticated
USING (public.is_admin());

-- ============================================================
-- VERIFICATION QUERIES (run these to confirm policies exist)
-- ============================================================

-- Check storage policies
SELECT * FROM pg_policies WHERE tablename = 'objects' AND schemaname = 'storage';

-- Check table policies
SELECT * FROM pg_policies WHERE tablename IN ('portfolio_projects', 'admin_users');
