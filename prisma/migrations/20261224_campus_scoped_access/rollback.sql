-- Rollback for 20261224_campus_scoped_access.
-- WARNING: this restores the 20261006 rules, under which every campus manager can read and edit every campus and people
-- can change their own campus. Section text below is copied unchanged from 20261006_security_hardening_rls.

BEGIN;

DROP TRIGGER IF EXISTS trg_guard_students_write ON public.students;
DROP TRIGGER IF EXISTS trg_guard_mentors_write ON public.mentors;
DROP FUNCTION IF EXISTS public.guard_profile_write();

DROP POLICY IF EXISTS users_select ON public.users;
CREATE POLICY users_select ON public.users FOR SELECT TO authenticated USING (
  id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_staff())
  OR (upper(role) = 'STUDENT' AND (SELECT public.app_current_role()) = 'MENTOR')
  OR id = (SELECT public.app_my_mentor_user_id())
);

DROP POLICY IF EXISTS users_insert ON public.users;
CREATE POLICY users_insert ON public.users FOR INSERT TO authenticated WITH CHECK (
  (SELECT public.app_is_admin())
  OR ((SELECT public.app_current_role()) = 'CAMPUS_MANAGER' AND upper(role) IN ('STUDENT', 'MENTOR'))
);

DROP POLICY IF EXISTS users_update ON public.users;
CREATE POLICY users_update ON public.users FOR UPDATE TO authenticated
USING (
  id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_staff())
  OR (upper(role) = 'STUDENT' AND (SELECT public.app_current_role()) = 'MENTOR')
)
WITH CHECK (
  id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_staff())
  OR (upper(role) = 'STUDENT' AND (SELECT public.app_current_role()) = 'MENTOR')
);

DROP POLICY IF EXISTS students_select ON public.students;
CREATE POLICY students_select ON public.students FOR SELECT TO authenticated USING (
  user_id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_staff())
  OR (SELECT public.app_current_role()) = 'MENTOR'
);

DROP POLICY IF EXISTS students_insert ON public.students;
CREATE POLICY students_insert ON public.students FOR INSERT TO authenticated WITH CHECK (
  (SELECT public.app_is_staff()) OR (SELECT public.app_current_role()) = 'MENTOR'
);

DROP POLICY IF EXISTS students_update ON public.students;
CREATE POLICY students_update ON public.students FOR UPDATE TO authenticated
USING (
  user_id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_staff())
  OR (SELECT public.app_current_role()) = 'MENTOR'
)
WITH CHECK (
  user_id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_staff())
  OR (SELECT public.app_current_role()) = 'MENTOR'
);

DROP POLICY IF EXISTS mentors_select ON public.mentors;
CREATE POLICY mentors_select ON public.mentors FOR SELECT TO authenticated USING (
  user_id = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_staff())
  OR user_id = (SELECT public.app_my_mentor_user_id())
);

DROP POLICY IF EXISTS mentors_insert ON public.mentors;
CREATE POLICY mentors_insert ON public.mentors FOR INSERT TO authenticated WITH CHECK ((SELECT public.app_is_staff()));

DROP POLICY IF EXISTS mentors_update ON public.mentors;
CREATE POLICY mentors_update ON public.mentors FOR UPDATE TO authenticated
USING (user_id = (SELECT public.app_current_user_id()) OR (SELECT public.app_is_staff()))
WITH CHECK (user_id = (SELECT public.app_current_user_id()) OR (SELECT public.app_is_staff()));

DROP POLICY IF EXISTS mentor_students_select ON public.mentor_students;
CREATE POLICY mentor_students_select ON public.mentor_students FOR SELECT TO authenticated USING (
  (SELECT public.app_is_staff())
  OR mentor_id = (SELECT public.app_current_mentor_id())
  OR student_id = (SELECT public.app_current_student_id())
);

DROP POLICY IF EXISTS mentor_students_insert ON public.mentor_students;
CREATE POLICY mentor_students_insert ON public.mentor_students FOR INSERT TO authenticated WITH CHECK (
  (SELECT public.app_is_staff())
  OR (mentor_id = (SELECT public.app_current_mentor_id()) AND status = 'ACTIVE')
);

DROP POLICY IF EXISTS mentor_students_update ON public.mentor_students;
CREATE POLICY mentor_students_update ON public.mentor_students FOR UPDATE TO authenticated
USING ((SELECT public.app_is_staff()) OR mentor_id = (SELECT public.app_current_mentor_id()))
WITH CHECK ((SELECT public.app_is_staff()) OR mentor_id = (SELECT public.app_current_mentor_id()));

DROP POLICY IF EXISTS submission_select ON public."Submission";
CREATE POLICY submission_select ON public."Submission" FOR SELECT TO authenticated USING (
  "userId" = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_staff())
  OR public.app_is_mentor_of_user("userId")
);

DROP POLICY IF EXISTS userprogress_select ON public."UserProgress";
CREATE POLICY userprogress_select ON public."UserProgress" FOR SELECT TO authenticated USING (
  "userId" = (SELECT public.app_current_user_id())
  OR (SELECT public.app_is_staff())
  OR public.app_is_mentor_of_user("userId")
);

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

  IF actor_role = 'CAMPUS_MANAGER' THEN
    IF NEW.role IS DISTINCT FROM OLD.role AND upper(NEW.role) NOT IN ('STUDENT', 'MENTOR') THEN
      RAISE EXCEPTION 'Campus managers may only assign STUDENT or MENTOR roles' USING ERRCODE = '42501';
    END IF;
    IF upper(OLD.role) IN ('ADMIN', 'SUPERADMIN', 'CAMPUS_MANAGER') AND OLD.id <> actor_id THEN
      RAISE EXCEPTION 'Cannot modify another privileged account' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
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

CREATE OR REPLACE FUNCTION public.campus_overview_metrics() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.app_is_staff() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'totalStudents',       (SELECT count(*) FROM public.students),
    'totalMentors',        (SELECT count(*) FROM public.mentors),
    'totalSubmissions',    (SELECT count(*) FROM public."Submission"),
    'passedSubmissions',   (SELECT count(*) FROM public."Submission" WHERE status = 'PASSED'),
    'solvedCount',         (SELECT count(*) FROM public."UserProgress" WHERE status = 'SOLVED'),
    'totalXp',             (SELECT coalesce(sum(CASE WHEN status = 'SOLVED' THEN coalesce("xpEarned", 50) ELSE coalesce("xpEarned", 0) END), 0) FROM public."UserProgress"),
    'activeLearners',      (SELECT count(DISTINCT u) FROM (
                              SELECT "userId" AS u FROM public."Submission"   WHERE "createdAt" >= (now() - interval '14 days')
                              UNION
                              SELECT "userId"      FROM public."UserProgress" WHERE "solvedAt"  >= (now() - interval '14 days')
                            ) t)
  );
END $$;

DROP FUNCTION IF EXISTS public.app_managed_user_ids();
DROP FUNCTION IF EXISTS public.app_managed_student_ids();
DROP FUNCTION IF EXISTS public.app_managed_mentor_ids();
DROP FUNCTION IF EXISTS public.app_managed_campus_ids();

COMMIT;
