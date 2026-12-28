-- Singularity Arena — stage 9A: student directory and self-registration.
-- Run after 001_init.sql and 002_team_invitations.sql, before supabase/seed.sql.
-- Safe to run again: existing students and accounts are not overwritten.

create table if not exists public.students (
  id text primary key,
  first_name text not null,
  last_name text not null,
  grade int not null check (grade between 1 and 11),
  default_role text not null default 'player' check (default_role in ('player', 'admin')),
  unique(first_name, last_name, grade)
);

create unique index if not exists students_name_grade_unique
  on public.students (lower(first_name), lower(last_name), grade);
create index if not exists students_grade_idx on public.students(grade);

alter table public.students enable row level security;
revoke all on table public.students from public, anon, authenticated;
grant select on table public.students to anon, authenticated;

drop policy if exists students_public_select on public.students;
create policy students_public_select on public.students
  for select to anon, authenticated using (true);

-- The directory is seeded here so supabase/seed.sql contains games only.
insert into public.students (id, first_name, last_name, grade, default_role) values
  ('s-antonov', 'Святослав', 'Антонов', 9, 'player'),
  ('s-arsentyev', 'Влад', 'Арсентьев', 9, 'player'),
  ('s-dolgova', 'Варя', 'Долгова', 9, 'player'),
  ('s-govorova', 'Мария', 'Говорова', 9, 'player'),
  ('s-ilin', 'Максим', 'Ильин', 9, 'admin'),
  ('s-kudryashov', 'Антон', 'Кудряшов', 9, 'player'),
  ('s-lvova', 'София', 'Львова', 9, 'player'),
  ('s-mikhaylova', 'Арина', 'Михайлова', 9, 'player'),
  ('s-nikolaev', 'Егор', 'Николаев', 9, 'player'),
  ('s-pantilov', 'Иван', 'Пантилов', 9, 'player'),
  ('s-piterkin', 'Иван', 'Питеркин', 9, 'admin'),
  ('s-terentev', 'Лев', 'Терентьев', 9, 'player'),
  ('s-tikhonov', 'Роман', 'Тихонов', 9, 'admin')
on conflict do nothing;

-- A student can have at most one account. Multiple NULL values remain allowed
-- for legacy/admin-created accounts until they are linked to a student.
alter table public.accounts
  add column if not exists student_id text references public.students(id) on delete set null,
  add column if not exists points integer not null default 0,
  add column if not exists tournaments_participated integer not null default 0;
create index if not exists accounts_student_id_idx on public.accounts(student_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.accounts'::regclass
      and conname = 'accounts_student_id_key'
  ) then
    alter table public.accounts
      add constraint accounts_student_id_key unique(student_id);
  end if;
end;
$$;

-- Keep the hash-free public view, now including the public directory link.
drop view if exists public.public_accounts;
create view public.public_accounts as
  select login, first_name, last_name, grade, role, created_at, student_id,
    points, tournaments_participated
  from public.accounts
  where student_id is not null or lower(login) not in (
    'arsentyev.v', 'kudryashov.a', 'lvova.s', 'piterkin.i', 'terentev.l',
    'mikhaylova.a', 'pantilov.i', 'nikolaev.e', 'antonov.s', 'dolgova.v',
    'ilin.m', 'tikhonov.r', 'govorova.m'
  );
revoke all on table public.public_accounts from public, anon, authenticated;
grant select on table public.public_accounts to anon, authenticated;

create or replace function public.sa_account_json(p_login text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'login', login, 'firstName', first_name, 'lastName', last_name,
    'grade', grade, 'role', role, 'createdAt', created_at, 'studentId', student_id,
    'points', points, 'tournamentsParticipated', tournaments_participated
  ) from public.accounts where lower(login) = lower(trim(p_login));
$$;

-- Retire credentials from pre-stage-9 fixed seeds without deleting tournament
-- history. A linked account is a newly registered account and is not affected.
create or replace function public.sa_verify_login(p_login text, p_password_hash text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_login text;
  v_hash text;
  v_student_id text;
begin
  select login, password_hash, student_id into v_login, v_hash, v_student_id
  from public.accounts where lower(login) = lower(trim(coalesce(p_login, '')));
  if not found or v_hash is distinct from p_password_hash or
    (v_student_id is null and lower(v_login) in (
      'arsentyev.v', 'kudryashov.a', 'lvova.s', 'piterkin.i', 'terentev.l',
      'mikhaylova.a', 'pantilov.i', 'nikolaev.e', 'antonov.s', 'dolgova.v',
      'ilin.m', 'tikhonov.r', 'govorova.m'
    )) then
    perform public.sa_raise('INVALID_CREDENTIALS', 'Неверный логин или пароль');
  end if;
  return public.sa_account_json(v_login);
end;
$$;

create or replace function public.sa_student_json(p_id text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', id, 'firstName', first_name, 'lastName', last_name,
    'grade', grade, 'defaultRole', default_role
  ) from public.students where id = p_id;
$$;

-- Public, database-side filtering used by the registration form. Registered
-- students disappear from this list even if another browser has them open.
create or replace function public.sa_available_students(p_grade integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_rows jsonb;
begin
  if p_grade is null or p_grade not between 1 and 11 then
    perform public.sa_raise('INVALID_GRADE', 'Класс должен быть целым числом от 1 до 11');
  end if;
  select coalesce(jsonb_agg(public.sa_student_json(s.id) order by s.last_name, s.first_name, s.id), '[]'::jsonb)
  into v_rows
  from public.students s
  where s.grade = p_grade
    and not exists (
      select 1 from public.accounts a where a.student_id = s.id
    );
  return coalesce(v_rows, '[]'::jsonb);
end;
$$;

-- Public self-registration. Existing clients send a SHA-256 hex hash; a plain
-- password is also accepted for API compatibility and is hashed here. The
-- stored value is always a 64-character SHA-256 hex digest.
create or replace function public.sa_register(
  p_login text, p_password_hash text, p_student_id text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_login text := lower(trim(coalesce(p_login, '')));
  v_student_id text := trim(coalesce(p_student_id, ''));
  v_student public.students%rowtype;
  v_hash text;
begin
  if v_login !~ '^[a-z0-9][a-z0-9._-]{2,31}$' then
    perform public.sa_raise('INVALID_LOGIN', 'Логин: 3–32 символа; латиница, цифры, точка, дефис или underscore');
  end if;
  if p_password_hash is null then
    perform public.sa_raise('PASSWORD_TOO_SHORT', 'Пароль должен содержать не менее 6 символов');
  elsif p_password_hash ~ '^[0-9a-fA-F]{64}$' then
    v_hash := lower(p_password_hash);
  else
    if length(p_password_hash) < 6 then
      perform public.sa_raise('PASSWORD_TOO_SHORT', 'Пароль должен содержать не менее 6 символов');
    end if;
    v_hash := encode(sha256(convert_to(p_password_hash, 'UTF8')), 'hex');
  end if;
  select * into v_student from public.students where id = v_student_id;
  if not found then
    perform public.sa_raise('STUDENT_NOT_FOUND', 'Неверный ученик');
  end if;

  -- Serialize registration for both the student and the requested login.
  perform pg_advisory_xact_lock(hashtext('stage9-student:' || v_student.id)::bigint);
  perform pg_advisory_xact_lock(hashtext('stage9-login:' || v_login)::bigint);
  if exists (select 1 from public.accounts a where a.student_id = v_student.id) then
    perform public.sa_raise('STUDENT_ALREADY_REGISTERED', 'Ученик уже зарегистрирован');
  end if;
  if exists (select 1 from public.accounts a where lower(a.login) = v_login) then
    perform public.sa_raise('LOGIN_TAKEN', 'Логин занят');
  end if;

  insert into public.accounts(
    login, password_hash, first_name, last_name, grade, role, student_id
  ) values (
    v_login, v_hash, v_student.first_name, v_student.last_name, v_student.grade,
    v_student.default_role, v_student.id
  );
  return public.sa_account_json(v_login);
exception when unique_violation then
  if exists (select 1 from public.accounts a where a.student_id = v_student.id) then
    perform public.sa_raise('STUDENT_ALREADY_REGISTERED', 'Ученик уже зарегистрирован');
  else
    perform public.sa_raise('LOGIN_TAKEN', 'Логин занят');
  end if;
  return null;
end;
$$;

-- Administrative reset uses the same actor guard as the other admin RPCs.
-- p_new_password_hash may contain either a SHA-256 hash or a plain password;
-- plain input is hashed before it is stored.
create or replace function public.sa_reset_password_by_admin(
  p_actor_login text, p_actor_hash text, p_login text, p_new_password_hash text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_target text;
  v_hash text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  select login into v_target from public.accounts
  where lower(login) = lower(trim(coalesce(p_login, '')));
  if not found then perform public.sa_raise('ACCOUNT_NOT_FOUND', 'Аккаунт не найден'); end if;
  if public.sa_is_retired_account(v_target) then
    perform public.sa_raise('ACCOUNT_RETIRED', 'Отключённый legacy-аккаунт сохранён для истории и недоступен для изменения');
  end if;
  if p_new_password_hash is null then
    perform public.sa_raise('PASSWORD_TOO_SHORT', 'Пароль должен содержать не менее 6 символов');
  elsif p_new_password_hash ~ '^[0-9a-fA-F]{64}$' then
    v_hash := lower(p_new_password_hash);
  else
    if length(p_new_password_hash) < 6 then
      perform public.sa_raise('PASSWORD_TOO_SHORT', 'Пароль должен содержать не менее 6 символов');
    end if;
    v_hash := encode(sha256(convert_to(p_new_password_hash, 'UTF8')), 'hex');
  end if;
  update public.accounts set password_hash = v_hash where login = v_target;
  return jsonb_build_object('success', true);
end;
$$;

-- Admin-only directory management for future classes and JSON import.
create or replace function public.sa_create_student(
  p_actor_login text, p_actor_hash text, p_record jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id text := trim(coalesce(p_record->>'id', ''));
  v_first text := trim(coalesce(p_record->>'firstName', p_record->>'first_name', ''));
  v_last text := trim(coalesce(p_record->>'lastName', p_record->>'last_name', ''));
  v_grade text := coalesce(p_record->>'grade', '');
  v_role text := coalesce(p_record->>'defaultRole', p_record->>'default_role', 'player');
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  if length(v_first) = 0 or length(v_last) = 0 or length(v_first) > 60 or length(v_last) > 60 then
    perform public.sa_raise('INVALID_NAME', 'Имя и фамилия обязательны и не должны превышать 60 символов');
  end if;
  if v_grade !~ '^[0-9]+$' or length(v_grade) > 10 or v_grade::numeric not between 1 and 11 then
    perform public.sa_raise('INVALID_GRADE', 'Класс должен быть целым числом от 1 до 11');
  end if;
  if v_role not in ('player', 'admin') then
    perform public.sa_raise('INVALID_ROLE', 'Роль должна быть игрок или администратор');
  end if;
  if v_id = '' then v_id := 's-' || md5(random()::text || clock_timestamp()::text); end if;
  if exists (select 1 from public.students where id = v_id) then
    perform public.sa_raise('STUDENT_EXISTS', 'Ученик с таким ID уже существует');
  end if;
  if exists (
    select 1 from public.students
    where lower(first_name) = lower(v_first) and lower(last_name) = lower(v_last)
      and grade = v_grade::integer
  ) then
    perform public.sa_raise('STUDENT_EXISTS', 'Ученик с таким ФИО и классом уже существует');
  end if;
  insert into public.students(id, first_name, last_name, grade, default_role)
  values (v_id, v_first, v_last, v_grade::integer, v_role);
  return public.sa_student_json(v_id);
exception when unique_violation then
  perform public.sa_raise('STUDENT_EXISTS', 'Ученик с таким ФИО и классом уже существует');
  return null;
end;
$$;

-- Update a directory entry. For a registered student, names and grade are
-- propagated to the existing account so bracket/application identity remains
-- consistent. default_role is intentionally only a default for future accounts.
create or replace function public.sa_update_student(
  p_actor_login text, p_actor_hash text, p_student_id text, p_patch jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old public.students%rowtype;
  v_first text;
  v_last text;
  v_grade text;
  v_role text;
  v_account_login text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  select * into v_old from public.students where id = p_student_id;
  if not found then perform public.sa_raise('STUDENT_NOT_FOUND', 'Ученик не найден'); end if;
  if p_patch ? 'id' and trim(coalesce(p_patch->>'id', '')) <> v_old.id then
    perform public.sa_raise('INVALID_STUDENT_ID', 'ID ученика нельзя изменить');
  end if;
  v_first := trim(case when p_patch ? 'firstName' or p_patch ? 'first_name'
    then coalesce(p_patch->>'firstName', p_patch->>'first_name', '') else v_old.first_name end);
  v_last := trim(case when p_patch ? 'lastName' or p_patch ? 'last_name'
    then coalesce(p_patch->>'lastName', p_patch->>'last_name', '') else v_old.last_name end);
  v_grade := case when p_patch ? 'grade' then coalesce(p_patch->>'grade', '') else v_old.grade::text end;
  v_role := coalesce(p_patch->>'defaultRole', p_patch->>'default_role', v_old.default_role);
  if length(v_first) = 0 or length(v_last) = 0 or length(v_first) > 60 or length(v_last) > 60 then
    perform public.sa_raise('INVALID_NAME', 'Имя и фамилия обязательны и не должны превышать 60 символов');
  end if;
  if v_grade !~ '^[0-9]+$' or length(v_grade) > 10 or v_grade::numeric not between 1 and 11 then
    perform public.sa_raise('INVALID_GRADE', 'Класс должен быть целым числом от 1 до 11');
  end if;
  if v_role not in ('player', 'admin') then
    perform public.sa_raise('INVALID_ROLE', 'Роль должна быть игрок или администратор');
  end if;
  if exists (
    select 1 from public.students
    where id <> v_old.id and lower(first_name) = lower(v_first)
      and lower(last_name) = lower(v_last) and grade = v_grade::integer
  ) then
    perform public.sa_raise('STUDENT_EXISTS', 'Ученик с таким ФИО и классом уже существует');
  end if;
  update public.students set first_name = v_first, last_name = v_last,
    grade = v_grade::integer, default_role = v_role where id = v_old.id;
  select login into v_account_login from public.accounts where student_id = v_old.id;
  if v_account_login is not null and (
    v_old.first_name is distinct from v_first or v_old.last_name is distinct from v_last
    or v_old.grade is distinct from v_grade::integer
  ) then
    perform public.sa_update_account(p_actor_login, p_actor_hash, v_account_login,
      jsonb_build_object('firstName', v_first, 'lastName', v_last, 'grade', v_grade::integer));
  end if;
  return public.sa_student_json(v_old.id);
end;
$$;

-- Deleting a registered directory entry would silently unlink a real account.
-- Require account deletion first; unregistered entries can be removed normally.
create or replace function public.sa_delete_student(
  p_actor_login text, p_actor_hash text, p_student_id text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old public.students%rowtype;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  select * into v_old from public.students where id = p_student_id;
  if not found then perform public.sa_raise('STUDENT_NOT_FOUND', 'Ученик не найден'); end if;
  if exists (select 1 from public.accounts where student_id = v_old.id) then
    perform public.sa_raise('STUDENT_REGISTERED', 'Сначала удалите аккаунт зарегистрированного ученика');
  end if;
  delete from public.students where id = v_old.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- New helpers stay internal unless explicitly exposed below.
revoke all on function public.sa_student_json(text) from public, anon, authenticated;
revoke all on function public.sa_available_students(integer) from public, anon, authenticated;
revoke all on function public.sa_register(text, text, text) from public, anon, authenticated;
revoke all on function public.sa_reset_password_by_admin(text, text, text, text) from public, anon, authenticated;
revoke all on function public.sa_create_student(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.sa_update_student(text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.sa_delete_student(text, text, text) from public, anon, authenticated;

grant execute on function public.sa_available_students(integer) to anon, authenticated;
grant execute on function public.sa_register(text, text, text) to anon, authenticated;
grant execute on function public.sa_reset_password_by_admin(text, text, text, text) to anon, authenticated;
grant execute on function public.sa_create_student(text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_update_student(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_delete_student(text, text, text) to anon, authenticated;

-- The directory is public and realtime-safe; account rows remain unpublished.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'students'
    ) then
      alter publication supabase_realtime add table public.students;
    end if;
  end if;
end;
$$;

-- Self-service password changes are no longer part of the browser API.
drop function if exists public.sa_change_password(text, text, text);
