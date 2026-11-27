-- =====================================================
-- Users — chantier affectation (worksite assignment)
-- =====================================================
-- Adds an optional `chantier` column on `public.users` so administrators can
-- assign a user to a worksite/depot. When that user opens a new tachograph
-- demand, their name and assigned chantier are pre-filled automatically.
--
-- Idempotent: safe to re-run in the Supabase SQL editor.
-- =====================================================

BEGIN;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS chantier VARCHAR(255);

-- Update create_app_user to accept and return p_chantier / chantier.
DROP FUNCTION IF EXISTS public.create_app_user(text, text, text, text, text[], text, text);
DROP FUNCTION IF EXISTS public.create_app_user(text, text, text, text, text[], text);
DROP FUNCTION IF EXISTS public.create_app_user(text, text, text, text, text[]);

CREATE OR REPLACE FUNCTION public.create_app_user(
  p_email text,
  p_password text,
  p_display_name text DEFAULT NULL,
  p_role text DEFAULT 'user',
  p_permissions text[] DEFAULT '{}'::text[],
  p_username text DEFAULT NULL,
  p_chantier text DEFAULT NULL
)
RETURNS TABLE(
  id integer,
  auth_id uuid,
  username varchar,
  email varchar,
  display_name varchar,
  chantier varchar,
  role varchar,
  permissions text[],
  created_at timestamp
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_auth_id uuid := gen_random_uuid();
  v_id integer;
  v_email text := lower(trim(p_email));
  v_username text := COALESCE(NULLIF(p_username, ''), split_part(v_email, '@', 1));
  v_wanted text[] := ARRAY[
    'instance_id','id','aud','role','email','encrypted_password',
    'email_confirmed_at','confirmation_token','recovery_token',
    'email_change_token_current','email_change_token_new',
    'email_change','phone_change',
    'phone_change_token','phone_change_token_new','reauthentication_token',
    'raw_app_meta_data','raw_user_meta_data','created_at','updated_at',
    'is_sso_user','is_anonymous'
  ];
  v_used text[];
  v_values text[];
  v_identity text;
  v_ident_wanted text[] := ARRAY[
    'id','user_id','identity_data','provider','provider_id',
    'last_sign_in_at','created_at','updated_at'
  ];
  v_ident_used text[];
  v_ident_values text[];
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT array_agg(column_name::text) INTO v_used
  FROM information_schema.columns
  WHERE table_schema = 'auth' AND table_name = 'users'
    AND column_name = ANY(v_wanted);

  SELECT array_agg(
    CASE c
      WHEN 'instance_id' THEN '''00000000-0000-0000-0000-000000000000''::uuid'
      WHEN 'id' THEN '''' || v_auth_id::text || '''::uuid'
      WHEN 'aud' THEN '''authenticated'''
      WHEN 'role' THEN '''authenticated'''
      WHEN 'email' THEN quote_literal(v_email)
      WHEN 'encrypted_password' THEN quote_literal(crypt(p_password, gen_salt('bf')))
      WHEN 'email_confirmed_at' THEN 'now()'
      WHEN 'confirmation_token' THEN ''''''
      WHEN 'recovery_token' THEN ''''''
      WHEN 'email_change_token_current' THEN ''''''
      WHEN 'email_change_token_new' THEN ''''''
      WHEN 'email_change' THEN ''''''
      WHEN 'phone_change' THEN ''''''
      WHEN 'phone_change_token' THEN ''''''
      WHEN 'phone_change_token_new' THEN ''''''
      WHEN 'reauthentication_token' THEN ''''''
      WHEN 'raw_app_meta_data' THEN '''{"provider":"email","providers":["email"]}''::jsonb'
      WHEN 'raw_user_meta_data' THEN '''{}''::jsonb'
      WHEN 'created_at' THEN 'now()'
      WHEN 'updated_at' THEN 'now()'
      WHEN 'is_sso_user' THEN 'false'
      WHEN 'is_anonymous' THEN 'false'
    END
  ) INTO v_values
  FROM unnest(v_used) c;

  EXECUTE format(
    'INSERT INTO auth.users (%s) VALUES (%s)',
    array_to_string(v_used, ', '),
    array_to_string(v_values, ', ')
  );

  v_identity := jsonb_build_object('sub', v_auth_id::text, 'user_id', v_auth_id::text, 'email', v_email)::text;

  SELECT array_agg(column_name::text) INTO v_ident_used
  FROM information_schema.columns
  WHERE table_schema = 'auth' AND table_name = 'identities'
    AND column_name = ANY(v_ident_wanted);

  SELECT array_agg(
    CASE c
      WHEN 'id' THEN '''' || gen_random_uuid()::text || '''::uuid'
      WHEN 'user_id' THEN '''' || v_auth_id::text || '''::uuid'
      WHEN 'identity_data' THEN quote_literal(v_identity) || '::jsonb'
      WHEN 'provider' THEN '''email'''
      WHEN 'provider_id' THEN quote_literal(v_email)
      WHEN 'last_sign_in_at' THEN 'now()'
      WHEN 'created_at' THEN 'now()'
      WHEN 'updated_at' THEN 'now()'
    END
  ) INTO v_ident_values
  FROM unnest(v_ident_used) c;

  EXECUTE format(
    'INSERT INTO auth.identities (%s) VALUES (%s)',
    array_to_string(v_ident_used, ', '),
    array_to_string(v_ident_values, ', ')
  );

  INSERT INTO public.users (username, email, auth_id, display_name, chantier, role, permissions)
  VALUES (
    v_username,
    v_email,
    v_auth_id,
    COALESCE(NULLIF(p_display_name, ''), v_username),
    NULLIF(trim(p_chantier), ''),
    COALESCE(NULLIF(p_role, ''), 'user'),
    COALESCE(p_permissions, '{}'::text[])
  )
  RETURNING users.id INTO v_id;

  RETURN QUERY
  SELECT u.id, u.auth_id, u.username, u.email, u.display_name, u.chantier, u.role, u.permissions, u.created_at
  FROM public.users u
  WHERE u.id = v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_app_user(text, text, text, text, text[], text, text) TO anon, authenticated;

-- Update update_own_profile so returned row includes chantier (without letting
-- the owner modify chantier themselves — only admins assign chantier).
DROP FUNCTION IF EXISTS public.update_own_profile(text);

CREATE OR REPLACE FUNCTION public.update_own_profile(
  p_display_name text
)
RETURNS TABLE(
  id integer,
  username varchar,
  email varchar,
  auth_id uuid,
  display_name varchar,
  chantier varchar,
  role varchar,
  permissions text[],
  created_at timestamp
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id integer;
BEGIN
  UPDATE public.users
  SET display_name = NULLIF(trim(p_display_name), '')
  WHERE auth_id = auth.uid()
  RETURNING users.id INTO v_id;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  RETURN QUERY
  SELECT u.id, u.username, u.email, u.auth_id, u.display_name, u.chantier, u.role, u.permissions, u.created_at
  FROM public.users u
  WHERE u.id = v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_own_profile(text) TO authenticated;

COMMIT;
