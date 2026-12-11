-- ============================================================================
-- PORMA: Admin-Provisioned 3rd-Year Bachelor Student Authentication Schema
-- Target: Supabase PostgreSQL
-- Run this script once in the Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- 1. Enable pgcrypto for bcrypt password hashing (crypt / gen_salt)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Create the students roster & credentials table
CREATE TABLE IF NOT EXISTS public.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  password_hash text NOT NULL,
  program_level text NOT NULL CHECK (program_level IN ('bachelor', 'master', 'doctorate')),
  academic_year smallint NOT NULL CHECK (academic_year BETWEEN 1 AND 5),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT students_email_normalized CHECK (email = lower(trim(email)))
);

-- Helpful lookup indexes
CREATE INDEX IF NOT EXISTS idx_students_email_lower
  ON public.students (lower(email));

CREATE INDEX IF NOT EXISTS idx_students_program_year
  ON public.students (program_level, academic_year);

-- Keep updated_at current automatically on administrator updates
CREATE OR REPLACE FUNCTION public.set_students_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_students_updated_at ON public.students;
CREATE TRIGGER trg_students_updated_at
  BEFORE UPDATE ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION public.set_students_updated_at();

-- 3. Enable Row-Level Security with NO public read/write policies.
--    Browser clients can never read student emails or password hashes directly.
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;

-- 4. Server-called SECURITY DEFINER RPC to verify:
--    a) student exists by email
--    b) password matches pgcrypto bcrypt hash
--    c) account is active
--    d) student is strictly 3rd-year Bachelor (not 1st year, 2nd year, or Master)
CREATE OR REPLACE FUNCTION public.verify_third_year_student_login(
  p_email text,
  p_password text
)
RETURNS TABLE (
  status text,
  student_id uuid,
  email text,
  full_name text,
  program_level text,
  academic_year smallint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_clean_email text;
BEGIN
  v_clean_email := lower(trim(COALESCE(p_email, '')));

  IF v_clean_email = '' OR COALESCE(p_password, '') = '' THEN
    RETURN QUERY SELECT 'invalid_credentials'::text, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::smallint;
    RETURN;
  END IF;

  SELECT *
    INTO v_student
    FROM public.students s
   WHERE lower(s.email) = v_clean_email
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'invalid_credentials'::text, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::smallint;
    RETURN;
  END IF;

  -- Verify password using pgcrypto bcrypt hash comparison
  IF v_student.password_hash <> crypt(p_password, v_student.password_hash) THEN
    RETURN QUERY SELECT 'invalid_credentials'::text, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::smallint;
    RETURN;
  END IF;

  IF NOT v_student.is_active THEN
    RETURN QUERY SELECT
      'inactive_account'::text,
      v_student.id,
      v_student.email,
      v_student.full_name,
      v_student.program_level,
      v_student.academic_year;
    RETURN;
  END IF;

  -- Enforce strict 3rd-year Bachelor eligibility (reject Master, 1st year, 2nd year, etc.)
  IF v_student.program_level <> 'bachelor' OR v_student.academic_year <> 3 THEN
    RETURN QUERY SELECT
      'ineligible_program_or_year'::text,
      v_student.id,
      v_student.email,
      v_student.full_name,
      v_student.program_level,
      v_student.academic_year;
    RETURN;
  END IF;

  RETURN QUERY SELECT
    'ok'::text,
    v_student.id,
    v_student.email,
    v_student.full_name,
    v_student.program_level,
    v_student.academic_year;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_third_year_student_login(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_third_year_student_login(text, text) TO anon, authenticated, service_role;


-- ============================================================================
-- 5. ADMINISTRATOR QUERIES: Provision Students & Passwords
-- ============================================================================

-- Single 3rd-year Bachelor student insert (password hashed on insert)
-- INSERT INTO public.students (email, full_name, password_hash, program_level, academic_year)
-- VALUES (
--   lower(trim('yassine.ayoubi@etu.univ.ac.ma')),
--   'Yassine Ayoubi',
--   crypt('UnivPass#2026!', gen_salt('bf', 10)),
--   'bachelor',
--   3
-- );

-- Example cohort inserts for testing (1 eligible 3rd-year Bachelor + 2 ineligible rows):
INSERT INTO public.students (email, full_name, password_hash, program_level, academic_year, is_active)
VALUES
  (
    'student.b3@etu.univ.ac.ma',
    'Salma Bennani',
    crypt('Bachelor3Pass!', gen_salt('bf', 10)),
    'bachelor',
    3,
    true
  ),
  (
    'student.b1@etu.univ.ac.ma',
    'Amine Tazi',
    crypt('Bachelor1Pass!', gen_salt('bf', 10)),
    'bachelor',
    1,
    true
  ),
  (
    'student.m1@etu.univ.ac.ma',
    'Nadia Idrissi',
    crypt('Master1Pass!', gen_salt('bf', 10)),
    'master',
    1,
    true
  )
ON CONFLICT (email) DO NOTHING;


-- ============================================================================
-- 6. DIRECT VERIFICATION & ADMIN MAINTENANCE QUERIES
-- ============================================================================

-- Direct SQL verification query (checks existence, password, 3rd year, Bachelor program, active flag):
-- SELECT id, email, full_name, program_level, academic_year
-- FROM public.students
-- WHERE lower(email) = lower(trim('student.b3@etu.univ.ac.ma'))
--   AND password_hash = crypt('Bachelor3Pass!', password_hash)
--   AND program_level = 'bachelor'
--   AND academic_year = 3
--   AND is_active = true;

-- Administrator password reset query:
-- UPDATE public.students
-- SET password_hash = crypt('NewAdminAssignedPass#2026', gen_salt('bf', 10))
-- WHERE lower(email) = lower(trim('student.b3@etu.univ.ac.ma'));

-- Administrator cohort update / deactivation query:
-- UPDATE public.students
-- SET is_active = false
-- WHERE lower(email) = lower(trim('student.b3@etu.univ.ac.ma'));
