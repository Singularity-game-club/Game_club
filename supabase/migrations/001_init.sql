-- Singularity Arena — stage 5 initial shared schema.
-- Run this file in Supabase Studio SQL editor before supabase/seed.sql.
-- All browser mutations go through the sa_* functions below.

create table if not exists public.accounts (
  login text primary key,
  password_hash text not null,
  first_name text not null,
  last_name text not null,
  grade integer not null check (grade between 1 and 11),
  role text not null check (role in ('admin', 'player')),
  created_at timestamptz not null default now()
);

create table if not exists public.games (
  id text primary key,
  name text not null unique,
  emoji text not null,
  color text not null,
  formats text[] not null default '{}'
);

create table if not exists public.tournaments (
  id text primary key,
  game_id text not null references public.games(id) on update cascade on delete restrict,
  title text not null,
  description text,
  format text not null,
  max_slots integer not null check (max_slots > 0),
  start_date timestamptz not null,
  status text not null check (status in ('soon', 'registration', 'live', 'finished')),
  prize text,
  created_by text references public.accounts(login) on update cascade on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.applications (
  id text primary key,
  tournament_id text not null references public.tournaments(id) on update cascade on delete cascade,
  account_login text not null references public.accounts(login) on update cascade on delete cascade,
  team_name text,
  roster text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  unique (tournament_id, account_login)
);

create table if not exists public.brackets (
  tournament_id text primary key references public.tournaments(id) on update cascade on delete cascade,
  size integer not null check (size > 0),
  rounds jsonb not null default '[]'::jsonb,
  champion jsonb,
  generated_at timestamptz not null default now()
);

create index if not exists applications_tournament_idx on public.applications(tournament_id);
create index if not exists applications_account_idx on public.applications(account_login);
create index if not exists tournaments_game_idx on public.tournaments(game_id);

alter table public.accounts enable row level security;
alter table public.games enable row level security;
alter table public.tournaments enable row level security;
alter table public.applications enable row level security;
alter table public.brackets enable row level security;

-- No direct table privileges for browser roles. Reads are granted only on the
-- public catalog tables and on the explicit, hash-free account view.
revoke all on table public.accounts, public.games, public.tournaments, public.applications, public.brackets from public, anon, authenticated;
grant select on table public.games, public.tournaments, public.applications, public.brackets to anon, authenticated;

drop policy if exists games_public_select on public.games;
create policy games_public_select on public.games for select to anon, authenticated using (true);
drop policy if exists tournaments_public_select on public.tournaments;
create policy tournaments_public_select on public.tournaments for select to anon, authenticated using (true);
drop policy if exists applications_public_select on public.applications;
create policy applications_public_select on public.applications for select to anon, authenticated using (true);
drop policy if exists brackets_public_select on public.brackets;
create policy brackets_public_select on public.brackets for select to anon, authenticated using (true);
-- accounts intentionally has no SELECT policy.

-- Do not downgrade an already-extended view when an older migration is
-- re-run during an upgrade. Later stage migrations add their own columns.
do $migration$
begin
  if to_regclass('public.public_accounts') is null then
    execute $view$
      create view public.public_accounts as
      select login, first_name, last_name, grade, role, created_at
      from public.accounts
    $view$;
  end if;
end;
$migration$;
revoke all on table public.public_accounts from public, anon, authenticated;
grant select on table public.public_accounts to anon, authenticated;

-- A single error envelope lets the browser preserve machine-readable codes.
create or replace function public.sa_raise(p_code text, p_message text)
returns void language plpgsql as $$
begin
  raise exception 'SA:%:%', p_code, p_message;
end;
$$;

-- Returns only public account fields, never password_hash. These JSON helpers
-- are internal to RPCs and are not executable by browser roles.
do $migration$
begin
  if to_regprocedure('public.sa_account_json(text)') is null then
    execute $fn$
      create function public.sa_account_json(p_login text)
      returns jsonb language sql security definer set search_path = public, pg_temp as $body$
        select jsonb_build_object(
          'login', login, 'firstName', first_name, 'lastName', last_name,
          'grade', grade, 'role', role, 'createdAt', created_at
        ) from public.accounts where lower(login) = lower(trim(p_login));
      $body$;
    $fn$;
  end if;
end;
$migration$;

create or replace function public.sa_game_json(p_id text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', id, 'name', name, 'emoji', emoji, 'color', color, 'formats', formats)
  from public.games where id = p_id;
$$;

create or replace function public.sa_tournament_json(p_id text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', id, 'gameId', game_id, 'title', title, 'description', description,
    'format', format, 'maxSlots', max_slots, 'startDate', start_date,
    'status', status, 'prize', prize, 'createdBy', created_by, 'createdAt', created_at
  ) from public.tournaments where id = p_id;
$$;

create or replace function public.sa_application_json(p_id text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', id, 'tournamentId', tournament_id, 'accountLogin', account_login,
    'teamName', team_name, 'roster', roster, 'status', status, 'createdAt', created_at
  ) from public.applications where id = p_id;
$$;

create or replace function public.sa_bracket_json(p_tournament_id text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'tournamentId', tournament_id, 'size', size, 'rounds', rounds,
    'champion', champion, 'generatedAt', generated_at
  ) from public.brackets where tournament_id = p_tournament_id;
$$;

-- Every mutating RPC calls this guard. The password hash is a credential for
-- this educational custom-account system, not a Supabase Auth JWT.
create or replace function public.sa_assert_actor(p_login text, p_hash text, p_require_admin boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_login text;
  v_hash text;
  v_role text;
  v_student_id text;
  v_has_student_id boolean;
begin
  -- Before stage 9 there is no student_id column and the original demo
  -- credentials remain valid. Once the directory is installed, unlinked
  -- fixed-seed accounts are retired for every RPC, not only for login.
  select exists (
    select 1 from pg_attribute
    where attrelid = 'public.accounts'::regclass and attname = 'student_id'
      and attnum > 0 and not attisdropped
  ) into v_has_student_id;
  if v_has_student_id then
    execute format(
      'select login, password_hash, role, student_id from public.accounts where lower(login) = lower(trim(coalesce(%L, %L)))',
      p_login, ''
    ) into v_login, v_hash, v_role, v_student_id;
  else
    select login, password_hash, role into v_login, v_hash, v_role
    from public.accounts where lower(login) = lower(trim(coalesce(p_login, '')));
  end if;
  if not found then
    perform public.sa_raise('INVALID_CREDENTIALS', 'Неверный логин или пароль');
  end if;
  if v_hash is distinct from p_hash then
    perform public.sa_raise('INVALID_CREDENTIALS', 'Неверный логин или пароль');
  end if;
  if v_has_student_id and v_student_id is null and lower(v_login) in (
    'arsentyev.v', 'kudryashov.a', 'lvova.s', 'piterkin.i', 'terentev.l',
    'mikhaylova.a', 'pantilov.i', 'nikolaev.e', 'antonov.s', 'dolgova.v',
    'ilin.m', 'tikhonov.r', 'govorova.m'
  ) then
    perform public.sa_raise('INVALID_CREDENTIALS', 'Неверный логин или пароль');
  end if;
  if p_require_admin and v_role <> 'admin' then
    perform public.sa_raise('ADMIN_REQUIRED', 'Доступ только для администраторов');
  end if;
end;
$$;

-- Stage 9 retires unlinked fixed demo identities instead of deleting their
-- rows. to_jsonb keeps this helper usable both before and after student_id is
-- added by migration 003.
create or replace function public.sa_is_retired_account(p_login text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row jsonb;
begin
  select to_jsonb(a) into v_row from public.accounts a
  where lower(a.login) = lower(trim(coalesce(p_login, '')));
  if not found then return false; end if;
  return coalesce(v_row->>'student_id', '') = '' and lower(v_row->>'login') in (
    'arsentyev.v', 'kudryashov.a', 'lvova.s', 'piterkin.i', 'terentev.l',
    'mikhaylova.a', 'pantilov.i', 'nikolaev.e', 'antonov.s', 'dolgova.v',
    'ilin.m', 'tikhonov.r', 'govorova.m'
  );
end;
$$;

create or replace function public.sa_validate_account_values(
  p_login text, p_first_name text, p_last_name text, p_grade text, p_role text, p_password_hash text
) returns void language plpgsql as $$
begin
  if coalesce(p_login, '') !~ '^[a-z0-9][a-z0-9._-]{2,39}$' then
    perform public.sa_raise('INVALID_LOGIN', 'Логин: 3–40 символов; латинские буквы, цифры, точка, дефис или underscore');
  end if;
  if length(trim(coalesce(p_first_name, ''))) = 0 or length(trim(coalesce(p_last_name, ''))) = 0
    or length(trim(coalesce(p_first_name, ''))) > 60 or length(trim(coalesce(p_last_name, ''))) > 60 then
    perform public.sa_raise('INVALID_NAME', 'Имя и фамилия обязательны и не должны превышать 60 символов');
  end if;
  if coalesce(p_grade, '') !~ '^[0-9]+$' then
    perform public.sa_raise('INVALID_GRADE', 'Класс должен быть целым числом от 1 до 11');
  end if;
  if length(p_grade) > 10 then
    perform public.sa_raise('INVALID_GRADE', 'Класс должен быть целым числом от 1 до 11');
  end if;
  if p_grade::numeric not between 1 and 11 then
    perform public.sa_raise('INVALID_GRADE', 'Класс должен быть целым числом от 1 до 11');
  end if;
  if p_role is null or p_role not in ('admin', 'player') then
    perform public.sa_raise('INVALID_ROLE', 'Роль должна быть игрок или администратор');
  end if;
  if length(trim(coalesce(p_password_hash, ''))) = 0 then
    perform public.sa_raise('PASSWORD_REQUIRED', 'Пароль обязателен');
  end if;
end;
$$;

create or replace function public.sa_validate_game_values(p_name text, p_emoji text, p_color text, p_formats jsonb)
returns void language plpgsql as $$
begin
  if length(trim(coalesce(p_name, ''))) < 2 or length(trim(coalesce(p_name, ''))) > 40 then
    perform public.sa_raise('INVALID_GAME_NAME', 'Название игры должно содержать от 2 до 40 символов');
  end if;
  if length(trim(coalesce(p_emoji, ''))) = 0 then
    perform public.sa_raise('INVALID_GAME_EMOJI', 'Выберите эмодзи игры');
  end if;
  if coalesce(p_color, '') !~ '^#[0-9a-fA-F]{6}$' then
    perform public.sa_raise('INVALID_GAME_COLOR', 'Выберите корректный цвет игры');
  end if;
  if p_formats is null then
    perform public.sa_raise('INVALID_GAME_FORMATS', 'Выберите хотя бы один формат');
  end if;
  if jsonb_typeof(p_formats) <> 'array' then
    perform public.sa_raise('INVALID_GAME_FORMATS', 'Форматы должны быть массивом');
  end if;
  if jsonb_array_length(p_formats) = 0 then
    perform public.sa_raise('INVALID_GAME_FORMATS', 'Выберите хотя бы один формат');
  end if;
  if exists (
    select 1 from jsonb_array_elements_text(p_formats) as f(value)
    where value not in ('1v1', '3v3', '5v5', 'solo')
  ) then
    perform public.sa_raise('INVALID_GAME_FORMATS', 'Формат должен быть 1v1, 3v3, 5v5 или solo');
  end if;
end;
$$;

-- Recursive JSON helpers protect bracket participants and keep denormalized
-- names/logins synchronized when an account is edited.
create or replace function public.sa_json_references_login(p_value jsonb, p_login text)
returns boolean language plpgsql immutable as $$
declare
  v_key text;
  v_value jsonb;
  v_type text;
begin
  if p_value is null then return false; end if;
  v_type := jsonb_typeof(p_value);
  if v_type = 'string' then
    return lower(trim(p_value #>> '{}')) = lower(trim(coalesce(p_login, '')));
  end if;
  if v_type = 'object' then
    for v_key, v_value in select key, value from jsonb_each(p_value) loop
      if v_key in ('login', 'accountLogin', 'captainLogin', 'playerLogin', 'userLogin')
        and jsonb_typeof(v_value) = 'string'
        and lower(trim(v_value #>> '{}')) = lower(trim(coalesce(p_login, ''))) then
        return true;
      end if;
      if public.sa_json_references_login(v_value, p_login) then return true; end if;
    end loop;
  elsif v_type = 'array' then
    for v_value in select value from jsonb_array_elements(p_value) loop
      if public.sa_json_references_login(v_value, p_login) then return true; end if;
    end loop;
  end if;
  return false;
end;
$$;

create or replace function public.sa_sync_bracket_json(
  p_value jsonb, p_old_login text, p_new_login text, p_account jsonb
) returns jsonb language plpgsql immutable as $$
declare
  v_key text;
  v_value jsonb;
  v_result jsonb;
  v_is_slot boolean;
  v_full_name text;
begin
  if p_value is null then return null; end if;
  if jsonb_typeof(p_value) = 'array' then
    v_result := '[]'::jsonb;
    for v_value in select value from jsonb_array_elements(p_value) loop
      v_result := v_result || jsonb_build_array(public.sa_sync_bracket_json(v_value, p_old_login, p_new_login, p_account));
    end loop;
    return v_result;
  end if;
  if jsonb_typeof(p_value) <> 'object' then
    if jsonb_typeof(p_value) = 'string' and lower(trim(p_value #>> '{}')) = lower(trim(coalesce(p_old_login, ''))) then
      return to_jsonb(p_new_login);
    end if;
    return p_value;
  end if;

  v_is_slot := false;
  for v_key, v_value in select key, value from jsonb_each(p_value) loop
    if v_key in ('login', 'accountLogin', 'captainLogin', 'playerLogin', 'userLogin')
      and jsonb_typeof(v_value) = 'string'
      and lower(trim(v_value #>> '{}')) = lower(trim(coalesce(p_old_login, ''))) then
      v_is_slot := true;
    end if;
  end loop;

  v_result := p_value;
  v_full_name := trim(coalesce(p_account->>'firstName', '') || ' ' || coalesce(p_account->>'lastName', ''));
  for v_key, v_value in select key, value from jsonb_each(p_value) loop
    if v_key in ('login', 'accountLogin', 'captainLogin', 'playerLogin', 'userLogin')
      and jsonb_typeof(v_value) = 'string'
      and lower(trim(v_value #>> '{}')) = lower(trim(coalesce(p_old_login, ''))) then
      v_result := jsonb_set(v_result, array[v_key], to_jsonb(p_new_login), true);
    elsif v_is_slot and coalesce(p_value->>'teamName', '') = '' and v_key in ('name', 'FIO') then
      v_result := jsonb_set(v_result, array[v_key], to_jsonb(v_full_name), true);
    elsif v_is_slot and coalesce(p_value->>'teamName', '') = '' and v_key = 'firstName' then
      v_result := jsonb_set(v_result, array[v_key], to_jsonb(coalesce(p_account->>'firstName', '')), true);
    elsif v_is_slot and coalesce(p_value->>'teamName', '') = '' and v_key = 'lastName' then
      v_result := jsonb_set(v_result, array[v_key], to_jsonb(coalesce(p_account->>'lastName', '')), true);
    elsif v_is_slot and coalesce(p_value->>'teamName', '') = '' and v_key = 'grade' then
      v_result := jsonb_set(v_result, array[v_key], coalesce(p_account->'grade', v_value), true);
    else
      v_result := jsonb_set(v_result, array[v_key], public.sa_sync_bracket_json(v_value, p_old_login, p_new_login, p_account), true);
    end if;
  end loop;
  return v_result;
end;
$$;

create or replace function public.sa_verify_login(p_login text, p_password_hash text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_login text;
  v_hash text;
begin
  select login, password_hash into v_login, v_hash from public.accounts
  where lower(login) = lower(trim(coalesce(p_login, '')));
  if not found or v_hash is distinct from p_password_hash then
    perform public.sa_raise('INVALID_CREDENTIALS', 'Неверный логин или пароль');
  end if;
  return public.sa_account_json(v_login);
end;
$$;

create or replace function public.sa_create_account(p_actor_login text, p_actor_hash text, p_record jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_login text;
  v_first text;
  v_last text;
  v_grade text;
  v_role text;
  v_hash text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  v_login := lower(trim(coalesce(p_record->>'login', '')));
  v_first := trim(coalesce(p_record->>'firstName', p_record->>'first_name', ''));
  v_last := trim(coalesce(p_record->>'lastName', p_record->>'last_name', ''));
  v_grade := coalesce(p_record->>'grade', '');
  v_role := coalesce(p_record->>'role', '');
  v_hash := coalesce(p_record->>'password_hash', p_record->>'passwordHash', '');
  perform public.sa_validate_account_values(v_login, v_first, v_last, v_grade, v_role, v_hash);
  if exists (select 1 from public.accounts where lower(login) = v_login) then
    perform public.sa_raise('ACCOUNT_EXISTS', 'Аккаунт с таким логином уже существует');
  end if;
  insert into public.accounts(login, password_hash, first_name, last_name, grade, role)
  values (v_login, v_hash, v_first, v_last, v_grade::integer, v_role);
  return public.sa_account_json(v_login);
end;
$$;

create or replace function public.sa_update_account(p_actor_login text, p_actor_hash text, p_login text, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old public.accounts%rowtype;
  v_login text;
  v_first text;
  v_last text;
  v_grade text;
  v_role text;
  v_hash text;
  v_account_json jsonb;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  select * into v_old from public.accounts where lower(login) = lower(trim(coalesce(p_login, '')));
  if not found then perform public.sa_raise('ACCOUNT_NOT_FOUND', 'Аккаунт не найден'); end if;
  if public.sa_is_retired_account(v_old.login) then
    perform public.sa_raise('ACCOUNT_RETIRED', 'Отключённый legacy-аккаунт сохранён для истории и недоступен для изменения');
  end if;
  v_login := case when p_patch ? 'login' then lower(trim(coalesce(p_patch->>'login', ''))) else v_old.login end;
  v_first := trim(case when p_patch ? 'firstName' or p_patch ? 'first_name'
    then coalesce(p_patch->>'firstName', p_patch->>'first_name', '') else v_old.first_name end);
  v_last := trim(case when p_patch ? 'lastName' or p_patch ? 'last_name'
    then coalesce(p_patch->>'lastName', p_patch->>'last_name', '') else v_old.last_name end);
  v_grade := case when p_patch ? 'grade' then coalesce(p_patch->>'grade', '') else v_old.grade::text end;
  v_role := case when p_patch ? 'role' then coalesce(p_patch->>'role', '') else v_old.role end;
  if p_patch ? 'password' or p_patch ? 'password_hash' or p_patch ? 'passwordHash' then
    perform public.sa_raise('PASSWORD_CHANGE_DISABLED', 'Используйте административный сброс пароля');
  end if;
  v_hash := v_old.password_hash;
  perform public.sa_validate_account_values(v_login, v_first, v_last, v_grade, v_role, v_hash);
  if exists (select 1 from public.accounts where lower(login) = v_login and login <> v_old.login) then
    perform public.sa_raise('ACCOUNT_EXISTS', 'Аккаунт с таким логином уже существует');
  end if;
  if lower(v_old.login) = lower(trim(coalesce(p_actor_login, ''))) and v_old.role = 'admin' and v_role <> 'admin' then
    perform public.sa_raise('ACCOUNT_SELF_DEMOTION', 'Нельзя понизить самого себя');
  end if;
  if v_old.role = 'admin' and v_role <> 'admin'
    and (select count(*) from public.accounts where role = 'admin') <= 1 then
    perform public.sa_raise('LAST_ADMIN', 'Должен остаться хотя бы один админ');
  end if;
  update public.accounts set login = v_login, first_name = v_first, last_name = v_last,
    grade = v_grade::integer, role = v_role, password_hash = v_hash where login = v_old.login;
  v_account_json := jsonb_build_object('login', v_login, 'firstName', v_first, 'lastName', v_last, 'grade', v_grade::integer);
  update public.brackets set
    rounds = public.sa_sync_bracket_json(rounds, v_old.login, v_login, v_account_json),
    champion = public.sa_sync_bracket_json(champion, v_old.login, v_login, v_account_json);
  return public.sa_account_json(v_login);
end;
$$;

create or replace function public.sa_reset_account_password(p_actor_login text, p_actor_hash text, p_login text, p_password_hash text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_login text;
  v_hash text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  select login into v_login from public.accounts where lower(login) = lower(trim(coalesce(p_login, '')));
  if not found then perform public.sa_raise('ACCOUNT_NOT_FOUND', 'Аккаунт не найден'); end if;
  if public.sa_is_retired_account(v_login) then
    perform public.sa_raise('ACCOUNT_RETIRED', 'Отключённый legacy-аккаунт сохранён для истории и недоступен для изменения');
  end if;
  if p_password_hash is null or length(trim(p_password_hash)) = 0 then
    perform public.sa_raise('PASSWORD_TOO_SHORT', 'Пароль должен содержать не менее 6 символов');
  elsif p_password_hash ~ '^[0-9a-fA-F]{64}$' then
    v_hash := lower(p_password_hash);
  else
    if length(p_password_hash) < 6 then
      perform public.sa_raise('PASSWORD_TOO_SHORT', 'Пароль должен содержать не менее 6 символов');
    end if;
    v_hash := encode(sha256(convert_to(p_password_hash, 'UTF8')), 'hex');
  end if;
  update public.accounts set password_hash = v_hash where login = v_login;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sa_delete_account(p_actor_login text, p_actor_hash text, p_login text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old public.accounts%rowtype;
  v_title text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  select * into v_old from public.accounts where lower(login) = lower(trim(coalesce(p_login, '')));
  if not found then perform public.sa_raise('ACCOUNT_NOT_FOUND', 'Аккаунт не найден'); end if;
  if public.sa_is_retired_account(v_old.login) then
    perform public.sa_raise('ACCOUNT_RETIRED', 'Отключённый legacy-аккаунт сохранён для истории и недоступен для удаления');
  end if;
  if lower(v_old.login) = lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('ACCOUNT_SELF_DELETE', 'Нельзя удалить собственный аккаунт');
  end if;
  if v_old.role = 'admin' and (select count(*) from public.accounts where role = 'admin') <= 1 then
    perform public.sa_raise('LAST_ADMIN', 'Должен остаться хотя бы один админ');
  end if;
  if exists (select 1 from public.tournaments where lower(created_by) = lower(v_old.login)) then
    perform public.sa_raise('ACCOUNT_HAS_TOURNAMENTS', 'Нельзя удалить аккаунт: он указан автором турниров. Сначала измените авторство или удалите турниры');
  end if;
  select t.title into v_title from public.brackets b
  join public.tournaments t on t.id = b.tournament_id
  where public.sa_json_references_login(to_jsonb(b), v_old.login)
  limit 1;
  if found then
    perform public.sa_raise('BRACKET_REFERENCE', 'Участник в сетке турнира „' || v_title || '“. Сначала пересформируйте сетку');
  end if;
  delete from public.accounts where login = v_old.login;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sa_create_game(p_actor_login text, p_actor_hash text, p_record jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id text;
  v_name text;
  v_emoji text;
  v_color text;
  v_formats jsonb;
  v_format_array text[];
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  v_id := coalesce(nullif(p_record->>'id', ''), md5(random()::text || clock_timestamp()::text));
  v_name := trim(coalesce(p_record->>'name', ''));
  v_emoji := coalesce(p_record->>'emoji', '🌟');
  v_color := coalesce(p_record->>'color', '#7C3AED');
  v_formats := coalesce(p_record->'formats', '["1v1"]'::jsonb);
  perform public.sa_validate_game_values(v_name, v_emoji, v_color, v_formats);
  select array_agg(value) into v_format_array from jsonb_array_elements_text(v_formats);
  if exists (select 1 from public.games where id = v_id) then
    perform public.sa_raise('GAME_EXISTS', 'Игра с таким идентификатором уже существует');
  end if;
  if exists (select 1 from public.games where lower(name) = lower(v_name)) then
    perform public.sa_raise('GAME_EXISTS', 'Игра с таким названием уже существует');
  end if;
  insert into public.games(id, name, emoji, color, formats)
  values (v_id, v_name, v_emoji, upper(v_color), v_format_array);
  return public.sa_game_json(v_id);
end;
$$;

create or replace function public.sa_update_game(p_actor_login text, p_actor_hash text, p_game_id text, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old public.games%rowtype;
  v_name text;
  v_emoji text;
  v_color text;
  v_formats jsonb;
  v_format_array text[];
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  select * into v_old from public.games where id = p_game_id;
  if not found then perform public.sa_raise('GAME_NOT_FOUND', 'Игра не найдена'); end if;
  v_name := trim(case when p_patch ? 'name' then coalesce(p_patch->>'name', '') else v_old.name end);
  v_emoji := case when p_patch ? 'emoji' then coalesce(p_patch->>'emoji', '') else v_old.emoji end;
  v_color := case when p_patch ? 'color' then coalesce(p_patch->>'color', '') else v_old.color end;
  v_formats := case when p_patch ? 'formats' then p_patch->'formats' else to_jsonb(v_old.formats) end;
  perform public.sa_validate_game_values(v_name, v_emoji, v_color, v_formats);
  select array_agg(value) into v_format_array from jsonb_array_elements_text(v_formats);
  if exists (select 1 from public.games where lower(name) = lower(v_name) and id <> v_old.id) then
    perform public.sa_raise('GAME_EXISTS', 'Игра с таким названием уже существует');
  end if;
  update public.games set name = v_name, emoji = v_emoji, color = upper(v_color), formats = v_format_array where id = v_old.id;
  return public.sa_game_json(v_old.id);
end;
$$;

create or replace function public.sa_delete_game(p_actor_login text, p_actor_hash text, p_game_id text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_count integer;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  if not exists (select 1 from public.games where id = p_game_id) then
    perform public.sa_raise('GAME_NOT_FOUND', 'Игра не найдена');
  end if;
  select count(*) into v_count from public.tournaments where game_id = p_game_id;
  if v_count > 0 then
    perform public.sa_raise('GAME_HAS_TOURNAMENTS', 'Нельзя удалить игру: есть турниры (' || v_count || ')');
  end if;
  delete from public.games where id = p_game_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sa_create_tournament(p_actor_login text, p_actor_hash text, p_record jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id text;
  v_game_id text;
  v_title text;
  v_description text;
  v_format text;
  v_slots text;
  v_start text;
  v_status text;
  v_prize text;
  v_created_by text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  v_id := coalesce(nullif(p_record->>'id', ''), md5(random()::text || clock_timestamp()::text));
  v_game_id := coalesce(p_record->>'gameId', p_record->>'game_id', '');
  v_title := trim(coalesce(p_record->>'title', ''));
  v_description := p_record->>'description';
  v_format := coalesce(p_record->>'format', '');
  v_slots := coalesce(p_record->>'maxSlots', p_record->>'max_slots', '');
  v_start := coalesce(p_record->>'startDate', p_record->>'start_date', now()::text);
  v_status := coalesce(p_record->>'status', 'soon');
  v_prize := p_record->>'prize';
  v_created_by := coalesce(p_record->>'createdBy', p_record->>'created_by', lower(trim(p_actor_login)));
  if length(v_title) < 3 or length(v_title) > 60 then
    perform public.sa_raise('INVALID_TOURNAMENT_TITLE', 'Название должно содержать от 3 до 60 символов');
  end if;
  if v_slots !~ '^[0-9]+$' then
    perform public.sa_raise('INVALID_SLOTS', 'Количество мест должно быть положительным целым числом');
  end if;
  if length(v_slots) > 10 then
    perform public.sa_raise('INVALID_SLOTS', 'Количество мест должно быть положительным целым числом');
  end if;
  if v_slots::numeric < 1 or v_slots::numeric > 2147483647 then
    perform public.sa_raise('INVALID_SLOTS', 'Количество мест должно быть положительным целым числом');
  end if;
  if v_status is null or v_status not in ('soon', 'registration', 'live', 'finished') then
    perform public.sa_raise('INVALID_TOURNAMENT_STATUS', 'Некорректный статус турнира');
  end if;
  begin
    v_start := v_start::timestamptz::text;
  exception when others then
    perform public.sa_raise('INVALID_START_DATE', 'Некорректная дата начала турнира');
  end;
  if not exists (select 1 from public.games where id = v_game_id) then
    perform public.sa_raise('GAME_NOT_FOUND', 'Игра не найдена');
  end if;
  if not exists (select 1 from public.games where id = v_game_id and v_format = any(formats)) then
    perform public.sa_raise('INVALID_FORMAT', 'Формат не поддерживается этой игрой');
  end if;
  if not exists (select 1 from public.accounts where lower(login) = lower(v_created_by)) then
    perform public.sa_raise('ACCOUNT_NOT_FOUND', 'Автор турнира не найден');
  end if;
  if exists (select 1 from public.tournaments where id = v_id) then
    perform public.sa_raise('TOURNAMENT_EXISTS', 'Турнир с таким идентификатором уже существует');
  end if;
  insert into public.tournaments(id, game_id, title, description, format, max_slots, start_date, status, prize, created_by)
  values (v_id, v_game_id, v_title, v_description, v_format, v_slots::integer, v_start::timestamptz, v_status, v_prize, v_created_by);
  return public.sa_tournament_json(v_id);
end;
$$;

create or replace function public.sa_update_tournament(p_actor_login text, p_actor_hash text, p_tournament_id text, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old public.tournaments%rowtype;
  v_game_id text;
  v_title text;
  v_description text;
  v_format text;
  v_slots text;
  v_start text;
  v_status text;
  v_prize text;
  v_created_by text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  select * into v_old from public.tournaments where id = p_tournament_id;
  if not found then perform public.sa_raise('TOURNAMENT_NOT_FOUND', 'Турнир не найден'); end if;
  v_game_id := case when p_patch ? 'gameId' or p_patch ? 'game_id' then coalesce(p_patch->>'gameId', p_patch->>'game_id', '') else v_old.game_id end;
  v_title := trim(case when p_patch ? 'title' then coalesce(p_patch->>'title', '') else v_old.title end);
  v_description := case when p_patch ? 'description' then p_patch->>'description' else v_old.description end;
  v_format := case when p_patch ? 'format' then coalesce(p_patch->>'format', '') else v_old.format end;
  v_slots := case when p_patch ? 'maxSlots' or p_patch ? 'max_slots' then coalesce(p_patch->>'maxSlots', p_patch->>'max_slots', '') else v_old.max_slots::text end;
  v_start := case when p_patch ? 'startDate' or p_patch ? 'start_date' then coalesce(p_patch->>'startDate', p_patch->>'start_date', '') else v_old.start_date::text end;
  v_status := case when p_patch ? 'status' then coalesce(p_patch->>'status', '') else v_old.status end;
  v_prize := case when p_patch ? 'prize' then p_patch->>'prize' else v_old.prize end;
  v_created_by := case when p_patch ? 'createdBy' or p_patch ? 'created_by' then coalesce(p_patch->>'createdBy', p_patch->>'created_by', '') else v_old.created_by end;
  if length(v_title) < 3 or length(v_title) > 60 then
    perform public.sa_raise('INVALID_TOURNAMENT_TITLE', 'Название должно содержать от 3 до 60 символов');
  end if;
  if v_slots !~ '^[0-9]+$' then
    perform public.sa_raise('INVALID_SLOTS', 'Количество мест должно быть положительным целым числом');
  end if;
  if length(v_slots) > 10 then
    perform public.sa_raise('INVALID_SLOTS', 'Количество мест должно быть положительным целым числом');
  end if;
  if v_slots::numeric < 1 or v_slots::numeric > 2147483647 then
    perform public.sa_raise('INVALID_SLOTS', 'Количество мест должно быть положительным целым числом');
  end if;
  if v_status is null or v_status not in ('soon', 'registration', 'live', 'finished') then
    perform public.sa_raise('INVALID_TOURNAMENT_STATUS', 'Некорректный статус турнира');
  end if;
  begin
    v_start := v_start::timestamptz::text;
  exception when others then
    perform public.sa_raise('INVALID_START_DATE', 'Некорректная дата начала турнира');
  end;
  if not exists (select 1 from public.games where id = v_game_id and v_format = any(formats)) then
    perform public.sa_raise('INVALID_FORMAT', 'Формат не поддерживается этой игрой');
  end if;
  if not exists (select 1 from public.accounts where lower(login) = lower(v_created_by)) then
    perform public.sa_raise('ACCOUNT_NOT_FOUND', 'Автор турнира не найден');
  end if;
  if v_slots::integer < (select count(*) from public.applications where tournament_id = v_old.id and status = 'approved') then
    perform public.sa_raise('SLOT_LIMIT', 'Все слоты заняты');
  end if;
  update public.tournaments set game_id = v_game_id, title = v_title, description = v_description,
    format = v_format, max_slots = v_slots::integer, start_date = v_start::timestamptz,
    status = v_status, prize = v_prize, created_by = v_created_by where id = v_old.id;
  return public.sa_tournament_json(v_old.id);
end;
$$;

create or replace function public.sa_delete_tournament(p_actor_login text, p_actor_hash text, p_tournament_id text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  if not exists (select 1 from public.tournaments where id = p_tournament_id) then
    perform public.sa_raise('TOURNAMENT_NOT_FOUND', 'Турнир не найден');
  end if;
  -- Completed results are protected; registration/soon tournaments retain the
  -- stage-4 cascade behavior for applications and an unfinished bracket.
  if exists (
    select 1 from public.brackets
    where tournament_id = p_tournament_id and (
      (champion is not null and champion <> 'null'::jsonb)
      or rounds::text ~ '"status"[[:space:]]*:[[:space:]]*"done"'
    )
  ) then
    perform public.sa_raise('TOURNAMENT_HAS_RESULTS', 'Нельзя удалить турнир с результатами или чемпионом');
  end if;
  delete from public.tournaments where id = p_tournament_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sa_submit_application(p_actor_login text, p_actor_hash text, p_application jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tournament public.tournaments%rowtype;
  v_account_login text;
  v_tournament_id text;
  v_id text;
  v_team text;
  v_roster text;
  v_existing public.applications%rowtype;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  v_account_login := lower(trim(coalesce(p_application->>'accountLogin', p_application->>'account_login', '')));
  v_tournament_id := coalesce(p_application->>'tournamentId', p_application->>'tournament_id', '');
  if v_account_login <> lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('OWN_APPLICATION_REQUIRED', 'Заявку можно подать только от своего аккаунта');
  end if;
  select * into v_tournament from public.tournaments where id = v_tournament_id;
  if not found then perform public.sa_raise('TOURNAMENT_NOT_FOUND', 'Турнир не найден'); end if;
  if v_tournament.status <> 'registration' then
    perform public.sa_raise('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
  end if;
  if (select count(*) from public.applications where tournament_id = v_tournament_id and status = 'approved') >= v_tournament.max_slots then
    perform public.sa_raise('SLOT_LIMIT', 'Все слоты заняты');
  end if;
  select * into v_existing from public.applications where tournament_id = v_tournament_id and account_login = v_account_login;
  if found and v_existing.status in ('pending', 'approved') then
    perform public.sa_raise('DUPLICATE_APPLICATION', 'У вас уже есть активная заявка на этот турнир');
  end if;
  v_team := p_application->>'teamName';
  v_roster := p_application->>'roster';
  if v_tournament.format = '1v1' then
    v_team := null;
    v_roster := null;
  elsif length(trim(coalesce(v_team, ''))) < 2 or length(trim(coalesce(v_team, ''))) > 24 or length(trim(coalesce(v_roster, ''))) = 0 then
    perform public.sa_raise('INVALID_TEAM', 'Укажите название команды и состав');
  end if;
  if found then
    update public.applications set team_name = v_team, roster = v_roster, status = 'pending', created_at = now()
    where id = v_existing.id;
    return public.sa_application_json(v_existing.id);
  end if;
  v_id := coalesce(nullif(p_application->>'id', ''), md5(random()::text || clock_timestamp()::text));
  insert into public.applications(id, tournament_id, account_login, team_name, roster, status)
  values (v_id, v_tournament_id, v_account_login, v_team, v_roster, 'pending');
  return public.sa_application_json(v_id);
exception when unique_violation then
  perform public.sa_raise('DUPLICATE_APPLICATION', 'У вас уже есть активная заявка на этот турнир');
  return null;
end;
$$;

create or replace function public.sa_withdraw_application(p_actor_login text, p_actor_hash text, p_application_id text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_application public.applications%rowtype;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  select * into v_application from public.applications where id = p_application_id;
  if not found then return jsonb_build_object('ok', false); end if;
  if lower(v_application.account_login) <> lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('OWN_WITHDRAWAL_ONLY', 'Отозвать можно только собственную заявку');
  end if;
  if v_application.status <> 'pending' then
    perform public.sa_raise('WITHDRAWAL_NOT_PENDING', 'Можно отозвать только заявку на рассмотрении');
  end if;
  delete from public.applications where id = v_application.id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sa_moderate_application(p_actor_login text, p_actor_hash text, p_application_id text, p_status text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_application public.applications%rowtype; v_tournament public.tournaments%rowtype;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  if p_status is null or p_status not in ('pending', 'approved', 'rejected') then
    perform public.sa_raise('INVALID_APPLICATION_STATUS', 'Некорректный статус заявки');
  end if;
  select * into v_application from public.applications where id = p_application_id;
  if not found then perform public.sa_raise('APPLICATION_NOT_FOUND', 'Заявка не найдена'); end if;
  select * into v_tournament from public.tournaments where id = v_application.tournament_id;
  if p_status = 'approved' and v_application.status <> 'approved'
    and (select count(*) from public.applications where tournament_id = v_application.tournament_id and status = 'approved') >= v_tournament.max_slots then
    perform public.sa_raise('SLOT_LIMIT', 'Все слоты заняты');
  end if;
  update public.applications set status = p_status where id = v_application.id;
  return public.sa_application_json(v_application.id);
end;
$$;

create or replace function public.sa_update_application(p_actor_login text, p_actor_hash text, p_application_id text, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_application public.applications%rowtype;
  v_tournament public.tournaments%rowtype;
  v_is_admin boolean;
  v_team text;
  v_roster text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  select * into v_application from public.applications where id = p_application_id;
  if not found then perform public.sa_raise('APPLICATION_NOT_FOUND', 'Заявка не найдена'); end if;
  select exists(select 1 from public.accounts where lower(login) = lower(trim(p_actor_login)) and role = 'admin') into v_is_admin;
  if not v_is_admin and lower(v_application.account_login) <> lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('ADMIN_REQUIRED', 'Доступ только для администраторов');
  end if;
  if not v_is_admin and v_application.status <> 'pending' then
    perform public.sa_raise('WITHDRAWAL_NOT_PENDING', 'Редактировать можно только заявку на рассмотрении');
  end if;
  if p_patch ? 'status' then
    perform public.sa_raise('USE_MODERATION', 'Статус заявки изменяется через модерацию');
  end if;
  select * into v_tournament from public.tournaments where id = v_application.tournament_id;
  v_team := case when p_patch ? 'teamName' or p_patch ? 'team_name'
    then coalesce(p_patch->>'teamName', p_patch->>'team_name') else v_application.team_name end;
  v_roster := case when p_patch ? 'roster' then p_patch->>'roster' else v_application.roster end;
  if v_tournament.format = '1v1' then
    v_team := null;
    v_roster := null;
  elsif length(trim(coalesce(v_team, ''))) < 2 or length(trim(coalesce(v_team, ''))) > 24 or length(trim(coalesce(v_roster, ''))) = 0 then
    perform public.sa_raise('INVALID_TEAM', 'Укажите название команды и состав');
  end if;
  update public.applications set team_name = v_team, roster = v_roster where id = v_application.id;
  return public.sa_application_json(v_application.id);
end;
$$;

create or replace function public.sa_restore_application(p_actor_login text, p_actor_hash text, p_record jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old public.applications%rowtype;
  v_id text;
  v_tournament_id text;
  v_account text;
  v_status text;
  v_team text;
  v_roster text;
  v_created text;
  v_is_admin boolean;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  v_id := coalesce(p_record->>'id', '');
  v_tournament_id := coalesce(p_record->>'tournamentId', p_record->>'tournament_id', '');
  v_account := lower(trim(coalesce(p_record->>'accountLogin', p_record->>'account_login', '')));
  v_status := coalesce(p_record->>'status', 'pending');
  v_team := p_record->>'teamName';
  v_roster := p_record->>'roster';
  v_created := coalesce(p_record->>'createdAt', p_record->>'created_at', now()::text);
  if v_id = '' or v_tournament_id = '' or v_account = '' or v_status not in ('pending', 'approved', 'rejected') then
    perform public.sa_raise('INVALID_APPLICATION', 'Некорректная заявка для восстановления');
  end if;
  select exists(select 1 from public.accounts where lower(login) = lower(trim(p_actor_login)) and role = 'admin') into v_is_admin;
  if not v_is_admin and v_account <> lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('ADMIN_REQUIRED', 'Доступ только для администраторов');
  end if;
  if not v_is_admin and v_status <> 'pending' then
    perform public.sa_raise('USE_MODERATION', 'Статус заявки изменяется через модерацию');
  end if;
  select * into v_old from public.applications where id = v_id;
  if found and not v_is_admin then
    if lower(v_old.account_login) <> lower(trim(coalesce(p_actor_login, ''))) then
      perform public.sa_raise('ADMIN_REQUIRED', 'Доступ только для администраторов');
    end if;
    perform public.sa_raise('APPLICATION_EXISTS', 'Заявка уже существует');
  end if;
  if v_status = 'approved' and (select count(*) from public.applications where tournament_id = v_tournament_id and status = 'approved' and id <> v_id)
    >= (select max_slots from public.tournaments where id = v_tournament_id) then
    perform public.sa_raise('SLOT_LIMIT', 'Все слоты заняты');
  end if;
  insert into public.applications(id, tournament_id, account_login, team_name, roster, status, created_at)
  values (v_id, v_tournament_id, v_account, v_team, v_roster, v_status, v_created::timestamptz)
  on conflict (id) do update set tournament_id = excluded.tournament_id, account_login = excluded.account_login,
    team_name = excluded.team_name, roster = excluded.roster, status = excluded.status, created_at = excluded.created_at;
  return public.sa_application_json(v_id);
exception when unique_violation then
  perform public.sa_raise('DUPLICATE_APPLICATION', 'У участника уже есть заявка на этот турнир');
  return null;
end;
$$;

create or replace function public.sa_save_bracket(p_actor_login text, p_actor_hash text, p_tournament_id text, p_bracket jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_size integer;
  v_generated text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  if not exists (select 1 from public.tournaments where id = p_tournament_id) then
    perform public.sa_raise('TOURNAMENT_NOT_FOUND', 'Турнир не найден');
  end if;
  if p_bracket is null or jsonb_typeof(p_bracket->'rounds') <> 'array' then
    perform public.sa_raise('INVALID_BRACKET', 'Некорректная турнирная сетка');
  end if;
  begin
    v_size := coalesce((p_bracket->>'size')::integer, (select size from public.brackets where tournament_id = p_tournament_id), 0);
  exception when others then
    perform public.sa_raise('INVALID_BRACKET', 'Некорректный размер сетки');
  end;
  if v_size < 1 or (v_size & (v_size - 1)) <> 0 then
    perform public.sa_raise('INVALID_BRACKET', 'Размер сетки должен быть степенью двойки');
  end if;
  if coalesce(p_bracket->>'tournamentId', p_tournament_id) <> p_tournament_id then
    perform public.sa_raise('INVALID_BRACKET', 'Сетка относится к другому турниру');
  end if;
  v_generated := coalesce(p_bracket->>'generatedAt', now()::text);
  begin
    v_generated := v_generated::timestamptz::text;
  exception when others then
    perform public.sa_raise('INVALID_BRACKET', 'Некорректная дата формирования сетки');
  end;
  insert into public.brackets(tournament_id, size, rounds, champion, generated_at)
  values (p_tournament_id, v_size, p_bracket->'rounds', p_bracket->'champion', v_generated::timestamptz)
  on conflict (tournament_id) do update set size = excluded.size, rounds = excluded.rounds,
    champion = excluded.champion, generated_at = excluded.generated_at;
  return public.sa_bracket_json(p_tournament_id);
end;
$$;

create or replace function public.sa_generate_bracket(p_actor_login text, p_actor_hash text, p_tournament_id text, p_bracket jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  if (select count(*) from public.applications where tournament_id = p_tournament_id and status = 'approved') < 2 then
    perform public.sa_raise('NOT_ENOUGH_PARTICIPANTS', 'Нужно минимум 2 одобренных участника');
  end if;
  return public.sa_save_bracket(p_actor_login, p_actor_hash, p_tournament_id, p_bracket);
end;
$$;

-- Apply a result to the stored JSON bracket on the server. This keeps winner
-- propagation and downstream resets correct even for a hand-crafted RPC call.
create or replace function public.sa_bracket_with_result(
  p_bracket jsonb, p_round integer, p_index integer, p_score_a integer, p_score_b integer, p_reset boolean
) returns jsonb language plpgsql as $$
declare
  v_rounds jsonb;
  v_match jsonb;
  v_parent jsonb;
  v_slot jsonb;
  v_champion jsonb;
  v_round_count integer;
  v_next_round integer;
  v_next_index integer;
  v_side integer;
  v_winner text;
begin
  if p_bracket is null or jsonb_typeof(p_bracket->'rounds') <> 'array' then
    perform public.sa_raise('INVALID_BRACKET', 'Некорректная турнирная сетка');
  end if;
  v_rounds := p_bracket->'rounds';
  v_round_count := jsonb_array_length(v_rounds);
  if p_round is null or p_index is null or p_round < 1 or p_index < 0 or p_round > v_round_count then
    perform public.sa_raise('INVALID_MATCH', 'Некорректный матч');
  end if;
  if p_index >= jsonb_array_length(v_rounds->(p_round - 1)) then
    perform public.sa_raise('MATCH_NOT_FOUND', 'Матч не найден');
  end if;
  v_match := v_rounds->(p_round - 1)->p_index;
  if jsonb_typeof(v_match) <> 'object'
    or coalesce(jsonb_typeof(v_match->'a'), 'missing') in ('null', 'missing')
    or coalesce(jsonb_typeof(v_match->'b'), 'missing') in ('null', 'missing')
    or v_match->>'status' = 'bye' then
    perform public.sa_raise('MATCH_NOT_READY', 'Для этого матча нужны два участника');
  end if;
  if not coalesce(p_reset, false) and (p_score_a is null or p_score_b is null or p_score_a < 0 or p_score_b < 0 or p_score_a > 99 or p_score_b > 99 or p_score_a = p_score_b) then
    perform public.sa_raise('INVALID_SCORE', 'Счёт должен быть целым числом от 0 до 99; ничья невозможна');
  end if;

  v_winner := case when p_score_a > p_score_b then 'a' else 'b' end;
  if coalesce(p_reset, false) then
    v_match := jsonb_set(v_match, '{scoreA}', 'null'::jsonb, true);
    v_match := jsonb_set(v_match, '{scoreB}', 'null'::jsonb, true);
    v_match := jsonb_set(v_match, '{winner}', 'null'::jsonb, true);
    v_match := jsonb_set(v_match, '{status}', to_jsonb('pending'::text), true);
  else
    v_match := jsonb_set(v_match, '{scoreA}', to_jsonb(p_score_a), true);
    v_match := jsonb_set(v_match, '{scoreB}', to_jsonb(p_score_b), true);
    v_match := jsonb_set(v_match, '{winner}', to_jsonb(v_winner), true);
    v_match := jsonb_set(v_match, '{status}', to_jsonb('done'::text), true);
  end if;
  v_rounds := jsonb_set(v_rounds, array[(p_round - 1)::text, p_index::text], v_match, true);

  -- Match the established UI semantics: clear the changed branch downstream,
  -- preserve the sibling slot in the immediate parent, then place the new
  -- winner into that parent's changed slot. Deeper descendants stay cleared.
  v_next_round := p_round + 1;
  v_next_index := p_index / 2;
  v_side := p_index % 2;
  while v_next_round <= v_round_count loop
    v_parent := v_rounds->(v_next_round - 1)->v_next_index;
    if jsonb_typeof(v_parent) = 'object' then
      if v_side = 0 then
        v_parent := jsonb_set(v_parent, '{a}', 'null'::jsonb, true);
      else
        v_parent := jsonb_set(v_parent, '{b}', 'null'::jsonb, true);
      end if;
      v_parent := jsonb_set(v_parent, '{scoreA}', 'null'::jsonb, true);
      v_parent := jsonb_set(v_parent, '{scoreB}', 'null'::jsonb, true);
      v_parent := jsonb_set(v_parent, '{winner}', 'null'::jsonb, true);
      v_parent := jsonb_set(v_parent, '{status}', to_jsonb('pending'::text), true);
      if not coalesce(p_reset, false) and p_round < v_round_count and v_next_round = p_round + 1 then
        v_slot := case when v_winner = 'a' then v_match->'a' else v_match->'b' end;
        if v_side = 0 then
          v_parent := jsonb_set(v_parent, '{a}', v_slot, true);
        else
          v_parent := jsonb_set(v_parent, '{b}', v_slot, true);
        end if;
      end if;
      v_rounds := jsonb_set(v_rounds, array[(v_next_round - 1)::text, v_next_index::text], v_parent, true);
    end if;
    v_side := v_next_index % 2;
    v_next_index := v_next_index / 2;
    v_next_round := v_next_round + 1;
  end loop;

  if coalesce(p_reset, false) or p_round < v_round_count then
    v_champion := 'null'::jsonb;
  else
    v_champion := to_jsonb(v_winner);
  end if;
  return jsonb_set(jsonb_set(p_bracket, '{rounds}', v_rounds, true), '{champion}', v_champion, true);
end;
$$;

create or replace function public.sa_set_match_result(
  p_actor_login text, p_actor_hash text, p_tournament_id text, p_round integer, p_index integer,
  p_score_a integer, p_score_b integer, p_reset boolean, p_bracket jsonb default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_current jsonb;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  if not coalesce(p_reset, false) and (p_score_a is null or p_score_b is null or p_score_a < 0 or p_score_b < 0 or p_score_a > 99 or p_score_b > 99 or p_score_a = p_score_b) then
    perform public.sa_raise('INVALID_SCORE', 'Счёт должен быть целым числом от 0 до 99; ничья невозможна');
  end if;
  select to_jsonb(b) into v_current from public.brackets b where b.tournament_id = p_tournament_id;
  if not found then perform public.sa_raise('BRACKET_NOT_FOUND', 'Турнирная сетка не найдена'); end if;
  if coalesce(v_current->>'double_elimination', v_current->>'doubleElimination', 'false')::boolean then
    perform public.sa_raise('DOUBLE_BRACKET_USE_SAVE', 'Для double-elimination используйте sa_save_bracket с полной сеткой');
  end if;
  -- The optional p_bracket argument is accepted for backwards compatibility,
  -- but the stored bracket is authoritative and cannot be forged by a client.
  v_current := public.sa_bracket_with_result(v_current, p_round, p_index, p_score_a, p_score_b, p_reset);
  return public.sa_save_bracket(p_actor_login, p_actor_hash, p_tournament_id, v_current);
end;
$$;

create or replace function public.sa_reset_bracket(p_actor_login text, p_actor_hash text, p_tournament_id text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  delete from public.brackets where tournament_id = p_tournament_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sa_restore_tournament(p_actor_login text, p_actor_hash text, p_snapshot jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tournament jsonb;
  v_id text;
  v_application jsonb;
  v_bracket jsonb;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  v_tournament := p_snapshot->'tournament';
  v_id := coalesce(v_tournament->>'id', '');
  if v_id = '' then perform public.sa_raise('INVALID_TOURNAMENT_SNAPSHOT', 'Снимок турнира обязателен'); end if;
  if exists (select 1 from public.tournaments where id = v_id) then
    perform public.sa_update_tournament(p_actor_login, p_actor_hash, v_id, v_tournament);
  else
    perform public.sa_create_tournament(p_actor_login, p_actor_hash, v_tournament);
  end if;
  for v_application in select value from jsonb_array_elements(coalesce(p_snapshot->'applications', '[]'::jsonb)) loop
    perform public.sa_restore_application(p_actor_login, p_actor_hash, v_application);
  end loop;
  v_bracket := p_snapshot->'bracket';
  if v_bracket is not null and jsonb_typeof(v_bracket) <> 'null' then
    perform public.sa_save_bracket(p_actor_login, p_actor_hash, v_id, v_bracket);
  end if;
  return public.sa_tournament_json(v_id);
end;
$$;

create or replace function public.sa_restore_account(p_actor_login text, p_actor_hash text, p_record jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  if coalesce(p_record->>'password_hash', p_record->>'passwordHash', '') = '' then
    perform public.sa_raise('PASSWORD_REQUIRED', 'Для восстановления аккаунта задайте пароль заново');
  end if;
  return public.sa_create_account(p_actor_login, p_actor_hash, p_record);
end;
$$;

-- Short alias kept for integrations that use the administrative action name.
create or replace function public.sa_reset_password(p_actor_login text, p_actor_hash text, p_login text, p_password_hash text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return public.sa_reset_account_password(p_actor_login, p_actor_hash, p_login, p_password_hash);
end;
$$;

-- Enable realtime only for tables with public SELECT policies. In particular,
-- accounts is never published because direct account reads are forbidden.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'games') then
      alter publication supabase_realtime add table public.games;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tournaments') then
      alter publication supabase_realtime add table public.tournaments;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'applications') then
      alter publication supabase_realtime add table public.applications;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'brackets') then
      alter publication supabase_realtime add table public.brackets;
    end if;
  end if;
end;
$$;

-- Lock down every sa_* helper by default, then expose only the intended RPCs.
do $$
declare r record;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'sa\_%' escape '\'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.oid::regprocedure);
  end loop;
end;
$$;

grant execute on function public.sa_verify_login(text, text) to anon, authenticated;
grant execute on function public.sa_create_account(text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_update_account(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_reset_account_password(text, text, text, text) to anon, authenticated;
grant execute on function public.sa_reset_password(text, text, text, text) to anon, authenticated;
grant execute on function public.sa_delete_account(text, text, text) to anon, authenticated;
grant execute on function public.sa_create_game(text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_update_game(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_delete_game(text, text, text) to anon, authenticated;
grant execute on function public.sa_create_tournament(text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_update_tournament(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_delete_tournament(text, text, text) to anon, authenticated;
grant execute on function public.sa_submit_application(text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_withdraw_application(text, text, text) to anon, authenticated;
grant execute on function public.sa_moderate_application(text, text, text, text) to anon, authenticated;
grant execute on function public.sa_update_application(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_restore_application(text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_save_bracket(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_generate_bracket(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_set_match_result(text, text, text, integer, integer, integer, integer, boolean, jsonb) to anon, authenticated;
grant execute on function public.sa_reset_bracket(text, text, text) to anon, authenticated;
grant execute on function public.sa_restore_tournament(text, text, jsonb) to anon, authenticated;
grant execute on function public.sa_restore_account(text, text, jsonb) to anon, authenticated;
