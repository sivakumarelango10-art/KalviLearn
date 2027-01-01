-- ============================================================================
-- KalviLearn: limit campus managers to their own campus, and lock campus links
-- ============================================================================
-- WHY
--   app_is_staff() includes CAMPUS_MANAGER and the policies from 20261006 used it with no campus check, so any campus
--   manager could read and edit the users, students, mentors, submissions and progress of every campus. In addition,
--   nothing stopped a signed-in person from changing their own campus_id, students.status or mentor capacity directly.
--
-- WHAT CHANGES
--   * Campus managers read only people in their campus, and the submissions and progress of those people.
--   * Campus managers no longer write other people's rows from the browser. The app already does this through
--     /api/campus (service_role), which applies its own campus checks.
--   * Only admins and the server can change campus_id, status and the other administrative columns.
--   * ADMIN and SUPERADMIN access, and mentors' and students' normal use, stay as they were.
--
-- The scope rule matches resolveCampusScope() in src/server/campusHandler.ts: the campuses a person manages, or, when
-- they manage none, the campus on their own account.
--
-- Requires 20261006_security_hardening_rls and 20261029_super_admin_portal. Idempotent.
-- Apply with:  psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f migration.sql
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Campus scope helpers (SECURITY DEFINER so they can read the tables without RLS recursion)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_managed_campus_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH me AS (
    SELECT u.id, u.campus_id FROM public.users u
    WHERE u.id = public.app_current_user_id() AND upper(u.role) = 'CAMPUS_MANAGER'
  ), managed AS (
    SELECT c.id FROM public.campuses c JOIN me ON c.manager_id = me.id
  )
  SELECT id FROM managed
  UNION
  SELECT me.campus_id FROM me WHERE me.campus_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM managed)
$$;

-- users.id of every student and mentor in the caller's campus. The profile row's campus wins over the account's.
CREATE OR REPLACE FUNCTION public.app_managed_user_ids() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id::text
  FROM public.users u
  LEFT JOIN public.students s ON s.user_id = u.id AND upper(u.role) = 'STUDENT'
  LEFT JOIN public.mentors  m ON m.user_id = u.id AND upper(u.role) = 'MENTOR'
  WHERE upper(u.role) IN ('STUDENT', 'MENTOR')
    AND coalesce(s.campus_id, m.campus_id, u.campus_id) IN (SELECT public.app_managed_campus_ids())
$$;

CREATE OR REPLACE FUNCTION public.app_managed_student_ids() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.id::text FROM public.students s WHERE s.campus_id IN (SELECT public.app_managed_campus_ids())
$$;

CREATE OR REPLACE FUNCTION public.app_managed_mentor_ids() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT m.id::text FROM public.mentors m WHERE m.campus_id IN (SELECT public.app_managed_campus_ids())
$$;

REVOKE ALL ON FUNCTION
  public.app_managed_campus_ids(), public.app_managed_user_ids(),
  public.app_managed_student_ids(), public.app_managed_mentor_ids()
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.app_managed_campus_ids(), public.app_managed_user_ids(),
  public.app_managed_student_ids(), public.app_managed_mentor_ids()
TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Policies
-- ---------------------------------------------------------------------------
-- 2a. users
DROP POLICY IF EXISTS users_select ON public.users;
CREATE POLICY users_select ON public.users FOR SELECT TO authenticated USING (
  id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_admin())
  OR id IN (SELECT public.app_managed_user_ids())
  OR (upper(role) = 'STUDENT' AND (SELECT public.app_current_role()) = 'MENTOR')
  OR id = (SELECT public.app_my_mentor_user_id())
);
DROP POLICY IF EXISTS users_insert ON public.users;
CREATE POLICY users_insert ON public.users FOR INSERT TO authenticated WITH CHECK ((SELECT public.app_is_admin()));
DROP POLICY IF EXISTS users_update ON public.users;
CREATE POLICY users_update ON public.users FOR UPDATE TO authenticated
USING (
  id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_admin())
  OR (upper(role) = 'STUDENT' AND (SELECT public.app_current_role()) = 'MENTOR')
)
WITH CHECK (
  id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_admin())
  OR (upper(role) = 'STUDENT' AND (SELECT public.app_current_role()) = 'MENTOR')
);

-- 2b. students
DROP POLICY IF EXISTS students_select ON public.students;
CREATE POLICY students_select ON public.students FOR SELECT TO authenticated USING (
  user_id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_admin())
  OR campus_id IN (SELECT public.app_managed_campus_ids())
  OR (SELECT public.app_current_role()) = 'MENTOR'
);
DROP POLICY IF EXISTS students_insert ON public.students;
CREATE POLICY students_insert ON public.students FOR INSERT TO authenticated WITH CHECK (
  (SELECT public.app_is_admin()) OR (SELECT public.app_current_role()) = 'MENTOR'
);
DROP POLICY IF EXISTS students_update ON public.students;
CREATE POLICY students_update ON public.students FOR UPDATE TO authenticated
USING (
  user_id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_admin())
  OR (SELECT public.app_current_role()) = 'MENTOR'
)
WITH CHECK (
  user_id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_admin())
  OR (SELECT public.app_current_role()) = 'MENTOR'
);

-- 2c. mentors
DROP POLICY IF EXISTS mentors_select ON public.mentors;
CREATE POLICY mentors_select ON public.mentors FOR SELECT TO authenticated USING (
  user_id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_admin())
  OR campus_id IN (SELECT public.app_managed_campus_ids())
  OR user_id = (SELECT public.app_my_mentor_user_id())
);
DROP POLICY IF EXISTS mentors_insert ON public.mentors;
CREATE POLICY mentors_insert ON public.mentors FOR INSERT TO authenticated WITH CHECK ((SELECT public.app_is_admin()));
DROP POLICY IF EXISTS mentors_update ON public.mentors;
CREATE POLICY mentors_update ON public.mentors FOR UPDATE TO authenticated
USING (user_id = (SELECT public.app_current_user_id()) OR (SELECT public.app_is_admin()))
WITH CHECK (user_id = (SELECT public.app_current_user_id()) OR (SELECT public.app_is_admin()));

-- 2d. mentor_students
DROP POLICY IF EXISTS mentor_students_select ON public.mentor_students;
CREATE POLICY mentor_students_select ON public.mentor_students FOR SELECT TO authenticated USING (
  (SELECT public.app_is_admin())
  OR mentor_id = (SELECT public.app_current_mentor_id())
  OR student_id = (SELECT public.app_current_student_id())
  OR student_id IN (SELECT public.app_managed_student_ids())
  OR mentor_id IN (SELECT public.app_managed_mentor_ids())
);
DROP POLICY IF EXISTS mentor_students_insert ON public.mentor_students;
CREATE POLICY mentor_students_insert ON public.mentor_students FOR INSERT TO authenticated WITH CHECK (
  (SELECT public.app_is_admin())
  OR (mentor_id = (SELECT public.app_current_mentor_id()) AND status = 'ACTIVE')
);
DROP POLICY IF EXISTS mentor_students_update ON public.mentor_students;
CREATE POLICY mentor_students_update ON public.mentor_students FOR UPDATE TO authenticated
USING ((SELECT public.app_is_admin()) OR mentor_id = (SELECT public.app_current_mentor_id()))
WITH CHECK ((SELECT public.app_is_admin()) OR mentor_id = (SELECT public.app_current_mentor_id()));

-- 2e. Submission / UserProgress (still read-only from the browser)
DROP POLICY IF EXISTS submission_select ON public."Submission";
CREATE POLICY submission_select ON public."Submission" FOR SELECT TO authenticated USING (
  "userId" = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_admin())
  OR "userId" IN (SELECT public.app_managed_user_ids())
  OR public.app_is_mentor_of_user("userId")
);
DROP POLICY IF EXISTS userprogress_select ON public."UserProgress";
CREATE POLICY userprogress_select ON public."UserProgress" FOR SELECT TO authenticated USING (
  "userId" = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_admin())
  OR "userId" IN (SELECT public.app_managed_user_ids())
  OR public.app_is_mentor_of_user("userId")
);

-- ---------------------------------------------------------------------------
-- 3. Column guards: a policy cannot restrict WHICH columns change
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_users_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  actor_id   text;
  actor_role text;
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') OR coalesce(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'users.id is immutable' USING ERRCODE = '42501';
  END IF;

  actor_id   := public.app_current_user_id();
  actor_role := public.app_current_role();

  IF actor_role IN ('ADMIN', 'SUPERADMIN') THEN
    RETURN NEW;
  END IF;

  IF NEW.campus_id IS DISTINCT FROM OLD.campus_id THEN
    RAISE EXCEPTION 'Only an administrator can change a campus' USING ERRCODE = '42501';
  END IF;

  IF OLD.id = actor_id THEN
    -- Self-service profile edit: never role, status, email (identity key) or mentor link.
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW."mentorId" IS DISTINCT FROM OLD."mentorId" THEN
      RAISE EXCEPTION 'You may only edit your display name' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF actor_role = 'MENTOR' AND upper(OLD.role) = 'STUDENT' THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.name IS DISTINCT FROM OLD.name THEN
      RAISE EXCEPTION 'Mentors may only change a student''s mentor link' USING ERRCODE = '42501';
    END IF;
    IF NEW."mentorId" IS DISTINCT FROM OLD."mentorId"
       AND NOT ((NEW."mentorId" = actor_id AND OLD."mentorId" IS NULL)
             OR (NEW."mentorId" IS NULL AND OLD."mentorId" = actor_id)) THEN
      RAISE EXCEPTION 'Mentors may only assign or release students to/from themselves' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Not allowed to modify this user' USING ERRCODE = '42501';
END $$;

-- students and mentors: from the browser, only the name and email copies may be refreshed. The email must match the
-- account's own email. A profile created by a mentor takes its campus from the student's account.
CREATE OR REPLACE FUNCTION public.guard_profile_write() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  account_email  text;
  account_campus uuid;
  allowed        text[] := ARRAY['name', 'email', 'updated_at'];
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') OR coalesce(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.app_is_admin() THEN
    RETURN NEW;
  END IF;

  SELECT u.email, u.campus_id INTO account_email, account_campus FROM public.users u WHERE u.id = NEW.user_id;

  IF TG_OP = 'INSERT' THEN
    NEW.campus_id := account_campus;
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - allowed) IS DISTINCT FROM (to_jsonb(OLD) - allowed) THEN
    RAISE EXCEPTION 'Only an administrator can change these profile details' USING ERRCODE = '42501';
  END IF;
  IF NEW.email IS DISTINCT FROM OLD.email AND lower(NEW.email) IS DISTINCT FROM lower(account_email) THEN
    RAISE EXCEPTION 'The profile email must match the account email' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_students_write ON public.students;
CREATE TRIGGER trg_guard_students_write BEFORE INSERT OR UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_write();
DROP TRIGGER IF EXISTS trg_guard_mentors_write ON public.mentors;
CREATE TRIGGER trg_guard_mentors_write BEFORE INSERT OR UPDATE ON public.mentors
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_write();

-- ---------------------------------------------------------------------------
-- 4. Campus totals: admins see everything, campus managers see their campus
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.campus_overview_metrics() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  is_admin boolean := public.app_is_admin();
BEGIN
  IF NOT public.app_is_staff() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH scoped_users AS MATERIALIZED (
      SELECT public.app_managed_user_ids() AS id
    ), subs AS (
      SELECT * FROM public."Submission" WHERE is_admin OR "userId" IN (SELECT id FROM scoped_users)
    ), progress AS (
      SELECT * FROM public."UserProgress" WHERE is_admin OR "userId" IN (SELECT id FROM scoped_users)
    )
    SELECT jsonb_build_object(
      'totalStudents',     (SELECT count(*) FROM public.students WHERE is_admin OR campus_id IN (SELECT public.app_managed_campus_ids())),
      'totalMentors',      (SELECT count(*) FROM public.mentors  WHERE is_admin OR campus_id IN (SELECT public.app_managed_campus_ids())),
      'totalSubmissions',  (SELECT count(*) FROM subs),
      'passedSubmissions', (SELECT count(*) FROM subs WHERE status = 'PASSED'),
      'solvedCount',       (SELECT count(*) FROM progress WHERE status = 'SOLVED'),
      'totalXp',           (SELECT coalesce(sum(CASE WHEN status = 'SOLVED' THEN coalesce("xpEarned", 50) ELSE coalesce("xpEarned", 0) END), 0) FROM progress),
      'activeLearners',    (SELECT count(DISTINCT u) FROM (
                              SELECT "userId" AS u FROM subs     WHERE "createdAt" >= (now() - interval '14 days')
                              UNION
                              SELECT "userId"      FROM progress WHERE "solvedAt"  >= (now() - interval '14 days')
                            ) t)
    )
  );
END $$;
REVOKE ALL ON FUNCTION public.campus_overview_metrics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.campus_overview_metrics() TO authenticated, service_role;

COMMIT;
