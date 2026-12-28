-- Singularity Arena — stage 9 v2: simple self-registration without a student directory.
-- Run after 001_init.sql through 005_activity.sql and before supabase/seed.sql.
--
-- The directory is intentionally removed. Accounts and all historical tournament,
-- application, team and bracket rows are retained. Pre-stage-9 fixed demo identities
-- are marked as retired before student_id is removed, so they cannot be used to
-- authenticate or be edited, while newly registered accounts remain independent.

-- Views and SQL/PLpgSQL bodies that mention student_id or students must be removed
-- before the corresponding columns/table are dropped. Other RPCs call these
-- helpers by name and are recreated below without changing their public contracts.
drop view if exists public.public_accounts;
drop function if exists public.sa_register(text, text, text);
drop function if exists public.sa_register(text, text, text, text, integer, text);
drop function if exists public.sa_available_students(integer);
drop function if exists public.sa_create_student(text, text, jsonb);
drop function if exists public.sa_update_student(text, text, text, jsonb);
drop function if exists public.sa_delete_student(text, text, text);
drop function if exists public.sa_student_json(text);
drop function if exists public.sa_verify_login(text, text);
drop function if exists public.sa_account_json(text);
drop function if exists public.sa_activity_rows();

alter table public.accounts
  add column if not exists admin_code_used boolean not null default false,
  -- Internal upgrade marker; it is deliberately not exposed in public account JSON.
  add column if not exists retired boolean not null default false,
  add column if not exists points integer not null default 0,
  add column if not exists tournaments_participated integer not null default 0;

-- Preserve the stage-9 upgrade behavior without keeping the students table.
-- This block runs only while student_id still exists, so a rerun cannot retire a
-- newly registered account that happens to use one of the old demo logins.
do $$
begin
  if exists (
    select 1 from pg_attribute
    where attrelid = 'public.accounts'::regclass
      and attname = 'student_id' and attnum > 0 and not attisdropped
  ) then
    execute $update$
      update public.accounts set retired = true
      where student_id is null and lower(login) in (
        'arsentyev.v', 'kudryashov.a', 'lvova.s', 'piterkin.i', 'terentev.l',
        'mikhaylova.a', 'pantilov.i', 'nikolaev.e', 'antonov.s', 'dolgova.v',
        'ilin.m', 'tikhonov.r', 'govorova.m'
      )
    $update$;
  end if;
end;
$$;

-- The old directory and its registration/CRUD API are no longer part of the schema.
drop table if exists public.students cascade;

-- Remove the directory link only after dependent views/functions have been dropped.
alter table public.accounts drop column if exists student_id;

-- Some installations may have an additional UNIQUE(first_name, last_name, grade)
-- constraint from an early experiment. Remove only that identity constraint;
-- accounts_pkey/UNIQUE(login) and all unrelated constraints remain untouched.
do $$
declare
  r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.accounts'::regclass
      and c.contype = 'u'
      and (
        select array_agg(a.attname::text order by k.ord)
        from unnest(c.conkey) with ordinality as k(attnum, ord)
        join pg_attribute a
          on a.attrelid = c.conrelid and a.attnum = k.attnum
      ) = array['first_name', 'last_name', 'grade']::text[]
  loop
    execute format('alter table public.accounts drop constraint %I', r.conname);
  end loop;
end;
$$;

-- Also handle a standalone unique index (rather than a named table constraint).
do $$
declare
  r record;
begin
  for r in
    select n.nspname as schema_name, ic.relname as index_name
    from pg_index i
    join pg_class ic on ic.oid = i.indexrelid
    join pg_namespace n on n.oid = ic.relnamespace
    where i.indrelid = 'public.accounts'::regclass
      and i.indisunique and not i.indisprimary
      and (
        select array_agg(a.attname::text order by k.ord)
        from unnest(i.indkey::int2[]) with ordinality as k(attnum, ord)
        join pg_attribute a
          on a.attrelid = i.indrelid and a.attnum = k.attnum
      ) = array['first_name', 'last_name', 'grade']::text[]
  loop
    execute format('drop index if exists %I.%I', r.schema_name, r.index_name);
  end loop;
end;
$$;

-- Public account projection: no password hash, no directory link and no internal
-- retirement/audit flags. Existing activity fields remain available to the UI.
create view public.public_accounts as
  select login, first_name, last_name, grade, role, created_at,
    points, tournaments_participated
  from public.accounts
  where not retired;
revoke all on table public.public_accounts from public, anon, authenticated;
grant select on table public.public_accounts to anon, authenticated;

create or replace function public.sa_account_json(p_login text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'login', login, 'firstName', first_name, 'lastName', last_name,
    'grade', grade, 'role', role, 'createdAt', created_at,
    'points', points, 'tournamentsParticipated', tournaments_participated
  ) from public.accounts where lower(login) = lower(trim(p_login));
$$;

create or replace function public.sa_is_retired_account(p_login text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_retired boolean;
begin
  select retired into v_retired from public.accounts
  where lower(login) = lower(trim(coalesce(p_login, '')));
  if not found then return false; end if;
  return coalesce(v_retired, false);
end;
$$;

create or replace function public.sa_assert_actor(p_login text, p_hash text, p_require_admin boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_login text;
  v_hash text;
  v_role text;
  v_retired boolean;
begin
  select login, password_hash, role, retired into v_login, v_hash, v_role, v_retired
  from public.accounts where lower(login) = lower(trim(coalesce(p_login, '')));
  if not found or v_hash is distinct from p_hash or coalesce(v_retired, false) then
    perform public.sa_raise('INVALID_CREDENTIALS', 'Неверный логин или пароль');
  end if;
  if p_require_admin and v_role <> 'admin' then
    perform public.sa_raise('ADMIN_REQUIRED', 'Доступ только для администраторов');
  end if;
end;
$$;

create or replace function public.sa_verify_login(p_login text, p_password_hash text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_login text;
  v_hash text;
  v_retired boolean;
begin
  select login, password_hash, retired into v_login, v_hash, v_retired
  from public.accounts where lower(login) = lower(trim(coalesce(p_login, '')));
  if not found or v_hash is distinct from p_password_hash or coalesce(v_retired, false) then
    perform public.sa_raise('INVALID_CREDENTIALS', 'Неверный логин или пароль');
  end if;
  return public.sa_account_json(v_login);
end;
$$;

-- Administrative password reset remains an authenticated admin RPC. The browser
-- sends a SHA-256 hash; plain input is also accepted for API compatibility and is
-- hashed here. Retired historical identities cannot be changed.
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
  if p_new_password_hash is null or length(p_new_password_hash) < 6 then
    perform public.sa_raise('PASSWORD_TOO_SHORT', 'Пароль должен содержать не менее 6 символов');
  elsif p_new_password_hash ~ '^[0-9a-fA-F]{64}$' then
    v_hash := lower(p_new_password_hash);
  else
    v_hash := encode(sha256(convert_to(p_new_password_hash, 'UTF8')), 'hex');
  end if;
  update public.accounts set password_hash = v_hash where login = v_target;
  return jsonb_build_object('success', true);
end;
$$;

-- Activity projection is kept intact, but its active-account CTE now uses the
-- internal retired marker instead of the removed students/student_id relationship.
create or replace function public.sa_activity_rows()
returns table(account_login text, tournament_id text, place integer)
language sql security definer set search_path = public, pg_temp as $$
  with finished as (
    select id from public.tournaments where status = 'finished'
  ),
  podium as (
    select f.id as tournament_id, p.place, slot.value as slot
    from finished f
    join public.brackets b on b.tournament_id = f.id
    cross join lateral generate_series(1, 3) as p(place)
    cross join lateral jsonb_array_elements(public.sa_place_slots(to_jsonb(b), p.place)) as slot(value)
  ),
  approved as (
    select a.* from public.applications a
    join finished f on f.id = a.tournament_id
    where a.status = 'approved'
  ),
  active_accounts as (
    select a.* from public.accounts a where not a.retired
  ),
  participants as (
    select distinct pa.tournament_id, pa.id as application_id,
      lower(player_account.login) as account_login
    from approved pa
    cross join lateral unnest(array[pa.account_login, coalesce(pa.captain_login, pa.account_login)] || coalesce(pa.roster, '{}'::text[])) as x(player)
    join active_accounts player_account
      on lower(player_account.login) = lower(trim(x.player))
      or (
        lower(player_account.first_name || ' ' || player_account.last_name) = lower(trim(x.player))
        and (
          select count(*) from active_accounts same_name
          where lower(same_name.first_name || ' ' || same_name.last_name) = lower(trim(x.player))
        ) = 1
      )
  ),
  places as (
    select distinct pa.tournament_id, pa.id as application_id, p.place
    from approved pa
    join podium p on p.tournament_id = pa.tournament_id
    where public.sa_application_matches_slot(p.slot, to_jsonb(pa))
  ),
  activity as (
    select participants.tournament_id, participants.account_login,
      coalesce(min(places.place) filter (where places.place > 0), 0)::integer as place
    from participants
    left join places on places.tournament_id = participants.tournament_id
      and places.application_id = participants.application_id
    group by participants.tournament_id, participants.account_login
  )
  select account_login, tournament_id, place from activity;
$$;

-- Public self-registration. Only the login is unique: names and class may be
-- identical for different people. The admin code is intentionally hard-coded in
-- this SQL function and is never stored or returned to the browser.
create function public.sa_register(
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

  -- Serialize only the login. There is deliberately no student/name lock or
  -- uniqueness check, so two students with the same ФИО and class can register.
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

-- Accounts are publicly readable only for the safe identity fields needed by
-- applications. Column privileges are intentional: a table-wide SELECT grant
-- would also expose password_hash. There is no INSERT policy or table INSERT
-- privilege; public creation goes exclusively through sa_register, while admin
-- RPCs retain their existing actor checks.
alter table public.accounts enable row level security;
do $$
declare
  r record;
begin
  for r in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'accounts'
  loop
    execute format('drop policy if exists %I on public.accounts', r.policyname);
  end loop;
end;
$$;
create policy accounts_public_select on public.accounts
  for select to anon, authenticated using (true);
revoke all on table public.accounts from public, anon, authenticated;
grant select (login, first_name, last_name, grade, role, created_at, points, tournaments_participated)
  on table public.accounts to anon, authenticated;

-- Lock down internal helpers after recreation, then expose only the intended RPCs.
revoke all on function public.sa_account_json(text) from public, anon, authenticated;
revoke all on function public.sa_assert_actor(text, text, boolean) from public, anon, authenticated;
revoke all on function public.sa_is_retired_account(text) from public, anon, authenticated;
revoke all on function public.sa_activity_rows() from public, anon, authenticated;
revoke all on function public.sa_verify_login(text, text) from public, anon, authenticated;
revoke all on function public.sa_reset_password_by_admin(text, text, text, text) from public, anon, authenticated;
revoke all on function public.sa_register(text, text, text, text, integer, text) from public, anon, authenticated;

grant execute on function public.sa_verify_login(text, text) to anon, authenticated;
grant execute on function public.sa_reset_password_by_admin(text, text, text, text) to anon, authenticated;
grant execute on function public.sa_register(text, text, text, text, integer, text) to anon, authenticated;

-- Keep activity counters synchronized with the new active/retired projection.
select public.sa_recalculate_activity();
