-- Stage 9 v2: make self-registration safe when the optional admin code is NULL.
-- Run after 011_fix_account_triggers.sql.

create or replace function public.sa_register(
  p_login text,
  p_password_plain text,
  p_first_name text,
  p_last_name text,
  p_grade integer,
  p_admin_code text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_login text := lower(trim(coalesce(p_login, '')));
  v_first_name text := trim(coalesce(p_first_name, ''));
  v_last_name text := trim(coalesce(p_last_name, ''));
  v_hash text;
  v_role text;
  v_admin_code_used boolean;
begin
  if v_login !~ '^[a-z0-9][a-z0-9._-]{2,31}$' then
    perform public.sa_raise('INVALID_LOGIN', 'Неверный формат логина: 3–32 символа; латиница, цифры, точка, дефис или underscore');
  end if;
  if length(v_first_name) = 0 or length(v_last_name) = 0
    or length(v_first_name) > 60 or length(v_last_name) > 60 then
    perform public.sa_raise('INVALID_NAME', 'Имя и фамилия обязательны и не должны превышать 60 символов');
  end if;
  if p_grade is null or p_grade not between 1 and 11 then
    perform public.sa_raise('INVALID_GRADE', 'Класс должен быть целым числом от 1 до 11');
  end if;
  if p_password_plain is null or length(p_password_plain) < 6 then
    perform public.sa_raise('PASSWORD_TOO_SHORT', 'Пароль должен содержать не менее 6 символов');
  end if;

  -- Serialize only the login. Names and class are deliberately not unique.
  perform pg_advisory_xact_lock(hashtext('stage9v2-login:' || v_login)::bigint);
  if exists (select 1 from public.accounts a where lower(a.login) = v_login) then
    perform public.sa_raise('LOGIN_TAKEN', 'Логин занят');
  end if;

  v_admin_code_used := COALESCE(p_admin_code = 'SA-2026-ARENA-KEY', false);
  v_role := case when v_admin_code_used then 'admin' else 'player' end;
  v_hash := encode(sha256(convert_to(p_password_plain, 'UTF8')), 'hex');

  insert into public.accounts(
    login, password_hash, first_name, last_name, grade, role, admin_code_used,
    points, tournaments_participated, retired
  ) values (
    v_login, v_hash, v_first_name, v_last_name, p_grade, v_role,
    COALESCE(p_admin_code = 'SA-2026-ARENA-KEY', false), 0, 0, false
  );

  return jsonb_build_object(
    'login', v_login,
    'first_name', v_first_name,
    'last_name', v_last_name,
    'grade', p_grade,
    'role', v_role
  );
exception when unique_violation then
  perform public.sa_raise('LOGIN_TAKEN', 'Логин занят');
  return null;
end;
$$;

grant execute on function public.sa_register(text, text, text, text, integer, text) to anon, authenticated;

notify pgrst, 'reload schema';
