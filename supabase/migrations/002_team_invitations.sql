-- Singularity Arena — stage 8: teams, invitations and team applications.
-- Run after 001_init.sql and before supabase/seed.sql. Safe to run again.

alter table public.tournaments
  add column if not exists invitation_timeout_days integer not null default 7;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tournaments'::regclass
      and conname = 'tournaments_invitation_timeout_days_check'
  ) then
    alter table public.tournaments
      add constraint tournaments_invitation_timeout_days_check
      check (invitation_timeout_days in (1, 2, 3, 5, 7));
  end if;
end;
$$;

create table if not exists public.teams (
  id text primary key,
  tournament_id text not null references public.tournaments(id) on update cascade on delete cascade,
  captain_login text not null references public.accounts(login) on update cascade on delete restrict,
  name text not null check (length(trim(name)) between 2 and 60),
  status text not null default 'assembling'
    check (status in ('assembling', 'submitted', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.teams add column if not exists updated_at timestamptz not null default now();
-- Internal undo tombstone. It deliberately has no FK: the application row is
-- removed on withdrawal and must remain restorable by its original id.
alter table public.teams add column if not exists last_withdrawn_application_id text;

create table if not exists public.invitations (
  id text primary key,
  team_id text not null references public.teams(id) on update cascade on delete cascade,
  invited_login text not null references public.accounts(login) on update cascade on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  reason text,
  responded_at timestamptz
);

alter table public.invitations add column if not exists responded_at timestamptz;

-- The first migration draft used case-sensitive uniqueness and an all-status
-- application/team index. Remove only those draft indexes; no rows are removed.
drop index if exists public.invitations_team_player_idx;
drop index if exists public.applications_team_idx;

create unique index if not exists teams_captain_tournament_idx
  on public.teams(tournament_id, lower(captain_login));
create index if not exists teams_tournament_idx on public.teams(tournament_id);
create index if not exists invitations_team_idx on public.invitations(team_id);
create index if not exists invitations_player_idx on public.invitations(invited_login);
create unique index if not exists invitations_team_player_idx
  on public.invitations(team_id, lower(invited_login));

alter table public.applications
  add column if not exists team_id text references public.teams(id) on update cascade on delete cascade,
  add column if not exists captain_login text references public.accounts(login) on update cascade on delete restrict,
  add column if not exists roster_note text;

-- 001_init.sql stored roster as text. Preserve legacy comma-separated values
-- while exposing a real text[] to the new adapters and UI.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'applications'
      and column_name = 'roster' and data_type = 'text'
  ) then
    alter table public.applications
      alter column roster type text[]
      using case when roster is null then null else string_to_array(roster, ',') end;
  end if;
  end;
$$;

-- Trim legacy comma-separated values after the type conversion. A subquery is
-- not allowed in ALTER COLUMN ... USING on all supported PostgreSQL versions.
update public.applications a
set roster = (
  select array_agg(trim(x.value) order by x.ord)
  from unnest(a.roster) with ordinality as x(value, ord)
  where trim(x.value) <> ''
)
where a.roster is not null;

update public.applications
set captain_login = coalesce(captain_login, account_login),
    roster = case
      when roster is null or cardinality(roster) = 0 then array[account_login]
      else roster
    end;

create unique index if not exists applications_team_active_idx
  on public.applications(tournament_id, team_id)
  where team_id is not null and status in ('pending', 'approved');
create index if not exists applications_team_idx_lookup on public.applications(team_id);

alter table public.teams enable row level security;
alter table public.invitations enable row level security;
revoke all on table public.teams, public.invitations from public, anon, authenticated;
grant select on table public.teams to anon, authenticated;
grant select on table public.invitations to anon, authenticated;

drop policy if exists teams_public_select on public.teams;
create policy teams_public_select on public.teams for select to anon, authenticated using (true);

-- The application uses custom login/hash credentials rather than Supabase Auth
-- JWTs. Direct invitation reads are therefore restricted by the optional
-- sa.login/sa.role connection settings; the browser uses the checked RPC below.
drop policy if exists invitations_select_own on public.invitations;
create policy invitations_select_own on public.invitations for select to anon, authenticated using (
  lower(invited_login) = lower(coalesce(current_setting('sa.login', true), ''))
  or coalesce(current_setting('sa.role', true), '') = 'admin'
  or exists (
    select 1 from public.teams t
    where t.id = invitations.team_id
      and lower(t.captain_login) = lower(coalesce(current_setting('sa.login', true), ''))
  )
);

create or replace function public.sa_tournament_json(p_id text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', t.id, 'gameId', t.game_id, 'title', t.title, 'description', t.description,
    'format', t.format, 'maxSlots', t.max_slots, 'startDate', t.start_date,
    'status', t.status, 'prize', t.prize, 'createdBy', t.created_by,
    'createdAt', t.created_at, 'invitationTimeoutDays', t.invitation_timeout_days
  ) from public.tournaments t where t.id = p_id;
$$;

create or replace function public.sa_application_json(p_id text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', a.id, 'tournamentId', a.tournament_id, 'accountLogin', a.account_login,
    'teamId', a.team_id, 'teamName', a.team_name, 'captainLogin', a.captain_login,
    'roster', a.roster, 'rosterNote', a.roster_note, 'status', a.status,
    'createdAt', a.created_at,
    'teamStatus', (select t.status from public.teams t where t.id = a.team_id)
  ) from public.applications a where a.id = p_id;
$$;

create or replace function public.sa_team_json(p_id text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', t.id, 'tournamentId', t.tournament_id, 'captainLogin', t.captain_login,
    'name', t.name, 'createdAt', t.created_at, 'updatedAt', t.updated_at,
    'status', t.status, 'lastWithdrawnApplicationId', t.last_withdrawn_application_id,
    'roster', coalesce((
      select array_agg(s.login order by s.ord)
      from (
        select t2.captain_login as login, 0 as ord from public.teams t2 where t2.id = t.id
        union all
        select i.invited_login as login, 1 as ord from public.invitations i
        where i.team_id = t.id and i.status = 'accepted'
      ) s
    ), '{}'::text[])
  ) from public.teams t where t.id = p_id;
$$;

create or replace function public.sa_invitation_json(p_id text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', i.id, 'teamId', i.team_id, 'invitedLogin', i.invited_login,
    'status', i.status, 'createdAt', i.created_at, 'expiresAt', i.expires_at,
    'reason', i.reason, 'respondedAt', i.responded_at,
    'teamName', t.name, 'tournamentId', t.tournament_id, 'tournamentTitle', tn.title
  ) from public.invitations i
  join public.teams t on t.id = i.team_id
  join public.tournaments tn on tn.id = t.tournament_id
  where i.id = p_id;
$$;

create or replace function public.sa_is_team_format(p_format text)
returns boolean language sql immutable as $$
  select p_format in ('3v3', '5v5');
$$;

create or replace function public.sa_is_solo_format(p_format text)
returns boolean language sql immutable as $$
  select p_format in ('1v1', 'solo');
$$;

create or replace function public.sa_format_min(p_format text)
returns integer language sql immutable as $$
  select case p_format when '3v3' then 2 when '5v5' then 4 else 1 end;
$$;

create or replace function public.sa_format_max(p_format text)
returns integer language sql immutable as $$
  select case p_format when '3v3' then 3 when '5v5' then 5 else 1 end;
$$;

create or replace function public.sa_roster_from_json(p_value jsonb)
returns text[] language plpgsql immutable as $$
declare
  v_result text[] := '{}'::text[];
  v_item text;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then return null; end if;
  if jsonb_typeof(p_value) = 'array' then
    for v_item in
      select trim(x.value) from jsonb_array_elements_text(p_value) with ordinality as x(value, ord)
      order by x.ord
    loop
      if v_item <> '' and not exists (
        select 1 from unnest(v_result) as existing(value) where lower(existing.value) = lower(v_item)
      ) then
        v_result := array_append(v_result, v_item);
      end if;
    end loop;
    return v_result;
  end if;
  for v_item in
    select trim(x.value) from unnest(string_to_array(coalesce(p_value #>> '{}', ''), ',')) with ordinality as x(value, ord)
    order by x.ord
  loop
    if v_item <> '' and not exists (
      select 1 from unnest(v_result) as existing(value) where lower(existing.value) = lower(v_item)
    ) then
      v_result := array_append(v_result, v_item);
    end if;
  end loop;
  return v_result;
end;
$$;

create or replace function public.sa_invitation_timeout(p_value text)
returns integer language plpgsql as $$
declare v_value integer;
begin
  if p_value is null or trim(p_value) = '' then
    perform public.sa_raise('INVALID_INVITATION_TIMEOUT', 'Таймаут приглашений должен быть 1, 2, 3, 5 или 7 дней');
  end if;
  begin
    v_value := p_value::integer;
  exception when others then
    perform public.sa_raise('INVALID_INVITATION_TIMEOUT', 'Таймаут приглашений должен быть 1, 2, 3, 5 или 7 дней');
  end;
  if v_value not in (1, 2, 3, 5, 7) then
    perform public.sa_raise('INVALID_INVITATION_TIMEOUT', 'Таймаут приглашений должен быть 1, 2, 3, 5 или 7 дней');
  end if;
  return v_value;
end;
$$;

-- Lazy expiry is shared by all entry points. The no-argument helper is internal;
-- the two-argument public RPC requires a valid custom credential.
create or replace function public.sa_expire_invitations()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_count integer;
begin
  update public.invitations
  set status = 'expired', reason = 'Истёк', responded_at = now()
  where status = 'pending' and expires_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.sa_expire_invitations(p_actor_login text, p_actor_hash text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  return public.sa_expire_invitations();
end;
$$;

-- Reject direct SQL attempts to create a second accepted team for a player.
-- RPCs also perform friendly prechecks and return the affected invitations.
create or replace function public.sa_invitation_membership_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tournament_id text;
begin
  if new.status = 'accepted' and (
    tg_op = 'INSERT' or old.status is distinct from new.status
    or old.team_id is distinct from new.team_id or old.invited_login is distinct from new.invited_login
  ) then
    select t.tournament_id into v_tournament_id from public.teams t where t.id = new.team_id;
    if exists (
      select 1 from public.teams t
      where t.id = new.team_id and lower(t.captain_login) = lower(new.invited_login)
    ) then
      perform public.sa_raise('ALREADY_IN_TEAM', 'Капитан уже входит в команду');
    end if;
    if exists (
      select 1 from public.invitations i join public.teams t on t.id = i.team_id
      where t.tournament_id = v_tournament_id and i.id <> new.id
        and i.status = 'accepted' and lower(i.invited_login) = lower(new.invited_login)
    ) then
      perform public.sa_raise('ALREADY_IN_TEAM', 'Игрок уже принят в другую команду этого турнира');
    end if;
    if exists (
      select 1 from public.teams t
      where t.tournament_id = v_tournament_id and t.id <> new.team_id
        and lower(t.captain_login) = lower(new.invited_login)
    ) then
      perform public.sa_raise('ALREADY_IN_TEAM', 'Игрок уже капитан другой команды этого турнира');
    end if;
    if exists (
      select 1 from public.applications a
      where a.tournament_id = v_tournament_id and a.status = 'approved' and exists (
        select 1 from unnest(a.roster) as roster_player(value)
        where lower(roster_player.value) = lower(new.invited_login)
          or exists (
            select 1 from public.accounts account
            where lower(account.login) = lower(new.invited_login)
              and lower(trim(coalesce(account.first_name, '') || ' ' || coalesce(account.last_name, ''))) = lower(roster_player.value)
          )
      )
    ) then
      perform public.sa_raise('ALREADY_IN_TEAM', 'Игрок уже входит в одобренную заявку этого турнира');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists invitations_membership_guard on public.invitations;
create trigger invitations_membership_guard
before insert or update of status, team_id, invited_login on public.invitations
for each row execute function public.sa_invitation_membership_guard();

create or replace function public.sa_assert_no_membership(
  p_tournament_id text, p_player_login text, p_exclude_team_id text default null
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_player text := lower(trim(coalesce(p_player_login, '')));
begin
  if exists (
    select 1 from public.teams t
    where t.tournament_id = p_tournament_id and t.id <> coalesce(p_exclude_team_id, '')
      and lower(t.captain_login) = v_player
  ) then
    perform public.sa_raise('ALREADY_IN_TEAM', 'Игрок уже капитан команды этого турнира');
  end if;
  if exists (
    select 1 from public.invitations i join public.teams t on t.id = i.team_id
    where t.tournament_id = p_tournament_id and t.id <> coalesce(p_exclude_team_id, '')
      and i.status = 'accepted' and lower(i.invited_login) = v_player
  ) then
    perform public.sa_raise('ALREADY_IN_TEAM', 'Игрок уже принят в другую команду этого турнира');
  end if;
  if exists (
    select 1 from public.applications a join public.teams t on t.id = a.team_id
    where a.tournament_id = p_tournament_id and t.id <> coalesce(p_exclude_team_id, '')
      and a.status = 'approved' and exists (
        select 1 from unnest(a.roster) as roster_player(value)
        where lower(roster_player.value) = v_player
          or exists (
            select 1 from public.accounts account
            where lower(account.login) = v_player
              and lower(trim(coalesce(account.first_name, '') || ' ' || coalesce(account.last_name, ''))) = lower(roster_player.value)
          )
      )
  ) then
    perform public.sa_raise('ALREADY_IN_TEAM', 'Игрок уже входит в одобренную команду этого турнира');
  end if;
  if exists (
    select 1 from public.applications a
    where a.tournament_id = p_tournament_id and a.team_id is null
      and a.status = 'approved' and exists (
        select 1 from unnest(a.roster) as roster_player(value)
        where lower(roster_player.value) = v_player
          or exists (
            select 1 from public.accounts account
            where lower(account.login) = v_player
              and lower(trim(coalesce(account.first_name, '') || ' ' || coalesce(account.last_name, ''))) = lower(roster_player.value)
          )
      )
  ) then
    perform public.sa_raise('ALREADY_IN_TEAM', 'Игрок уже входит в заявку этого турнира');
  end if;
end;
$$;

create or replace function public.sa_list_invitations(
  p_actor_login text, p_actor_hash text, p_team_id text default null, p_player_login text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_team public.teams%rowtype;
  v_rows jsonb;
  v_is_admin boolean;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  perform public.sa_expire_invitations();
  select exists (
    select 1 from public.accounts where lower(login) = lower(trim(p_actor_login)) and role = 'admin'
  ) into v_is_admin;
  if p_team_id is not null and p_team_id <> '' then
    select * into v_team from public.teams where id = p_team_id;
    if not found then perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена'); end if;
    if not v_is_admin
      and lower(v_team.captain_login) <> lower(trim(coalesce(p_actor_login, '')))
      and not exists (
        select 1 from public.invitations i
        where i.team_id = v_team.id and lower(i.invited_login) = lower(trim(coalesce(p_actor_login, '')))
          and i.status = 'accepted'
      ) then
      perform public.sa_raise('TEAM_ACCESS_DENIED', 'Доступ к команде запрещён');
    end if;
    select coalesce(jsonb_agg(public.sa_invitation_json(i.id) order by i.created_at), '[]'::jsonb)
    into v_rows from public.invitations i where i.team_id = v_team.id;
  elsif p_player_login is not null and p_player_login <> '' then
    if not v_is_admin and lower(p_player_login) <> lower(trim(coalesce(p_actor_login, ''))) then
      perform public.sa_raise('INVITATION_ACCESS_DENIED', 'Можно читать только свои приглашения');
    end if;
    select coalesce(jsonb_agg(public.sa_invitation_json(i.id) order by i.created_at desc), '[]'::jsonb)
    into v_rows from public.invitations i
    where lower(i.invited_login) = lower(trim(p_player_login));
  else
    perform public.sa_raise('INVITATION_FILTER_REQUIRED', 'Укажите команду или игрока');
  end if;
  return coalesce(v_rows, '[]'::jsonb);
end;
$$;

create or replace function public.sa_create_team(
  p_actor_login text, p_actor_hash text, p_tournament_id text, p_team_name text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tournament public.tournaments%rowtype;
  v_team_id text;
  v_name text;
  v_captain text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  v_captain := lower(trim(coalesce(p_actor_login, '')));
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if not found then perform public.sa_raise('TOURNAMENT_NOT_FOUND', 'Турнир не найден'); end if;
  if not public.sa_is_team_format(v_tournament.format) then
    perform public.sa_raise('NOT_TEAM_TOURNAMENT', 'Для этого турнира команда не нужна');
  end if;
  if v_tournament.status <> 'registration' then
    perform public.sa_raise('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
  end if;
  v_name := trim(coalesce(p_team_name, ''));
  if length(v_name) < 2 or length(v_name) > 60 then
    perform public.sa_raise('INVALID_TEAM_NAME', 'Название команды должно быть от 2 до 60 символов');
  end if;
  if exists (select 1 from public.teams where tournament_id = v_tournament.id and lower(captain_login) = v_captain) then
    perform public.sa_raise('CAPTAIN_TEAM_EXISTS', 'Вы уже капитан команды этого турнира');
  end if;
  if exists (
    select 1 from public.applications
    where tournament_id = v_tournament.id and lower(account_login) = v_captain
      and status in ('pending', 'approved')
  ) then
    perform public.sa_raise('DUPLICATE_APPLICATION', 'У вас уже есть активная заявка на этот турнир');
  end if;
  perform public.sa_assert_no_membership(v_tournament.id, v_captain);
  perform pg_advisory_xact_lock(hashtext('stage8-team:' || v_tournament.id || ':' || v_captain)::bigint);
  v_team_id := md5(random()::text || clock_timestamp()::text);
  insert into public.teams(id, tournament_id, captain_login, name, status)
  values (v_team_id, v_tournament.id, v_captain, v_name, 'assembling');
  return public.sa_team_json(v_team_id);
exception when unique_violation then
  perform public.sa_raise('CAPTAIN_TEAM_EXISTS', 'Вы уже капитан команды этого турнира');
  return null;
end;
$$;

create or replace function public.sa_invite_to_team(
  p_actor_login text, p_actor_hash text, p_team_id text, p_invited_login text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_team public.teams%rowtype;
  v_tournament public.tournaments%rowtype;
  v_invited text;
  v_existing public.invitations%rowtype;
  v_expires timestamptz;
  v_id text;
  v_accepted integer;
  v_existing_found boolean;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  perform public.sa_expire_invitations();
  select * into v_team from public.teams where id = p_team_id;
  if not found then perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена'); end if;
  if lower(v_team.captain_login) <> lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('CAPTAIN_REQUIRED', 'Только капитан может приглашать игроков');
  end if;
  if v_team.status not in ('assembling', 'rejected') then
    perform public.sa_raise('TEAM_NOT_ASSEMBLING', 'Состав команды уже заблокирован');
  end if;
  select * into v_tournament from public.tournaments where id = v_team.tournament_id;
  if v_tournament.status <> 'registration' then
    perform public.sa_raise('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
  end if;
  v_invited := lower(trim(coalesce(p_invited_login, '')));
  if not exists (select 1 from public.accounts where lower(login) = v_invited) then
    perform public.sa_raise('ACCOUNT_NOT_FOUND', 'Игрок не найден');
  end if;
  if v_invited = lower(v_team.captain_login) then
    perform public.sa_raise('CANNOT_INVITE_CAPTAIN', 'Капитан уже входит в команду');
  end if;
  if exists (
    select 1 from public.teams
    where tournament_id = v_team.tournament_id and id <> v_team.id and lower(captain_login) = v_invited
  ) then
    perform public.sa_raise('ALREADY_IN_TEAM', 'Игрок уже является капитаном другой команды');
  end if;
  perform public.sa_assert_no_membership(v_team.tournament_id, v_invited, v_team.id);
  select * into v_existing from public.invitations
  where team_id = v_team.id and lower(invited_login) = v_invited;
  v_existing_found := found;
  if v_existing_found and v_existing.status = 'accepted' then
    return public.sa_invitation_json(v_existing.id);
  end if;
  if v_existing_found and v_existing.status = 'pending' and v_existing.expires_at > now() then
    perform public.sa_raise('INVITATION_EXISTS', 'Приглашение уже отправлено');
  end if;
  select count(*) into v_accepted from public.invitations
  where team_id = v_team.id and status = 'accepted';
  if v_accepted + 1 >= public.sa_format_max(v_tournament.format) then
    perform public.sa_raise('ROSTER_FULL', 'В команде уже максимальное количество игроков');
  end if;
  v_expires := now() + (coalesce(v_tournament.invitation_timeout_days, 7) * interval '1 day');
  perform pg_advisory_xact_lock(hashtext('stage8-invite:' || v_team.tournament_id || ':' || v_invited)::bigint);
  if v_existing_found then
    update public.invitations
    set status = 'pending', expires_at = v_expires, reason = null,
        created_at = now(), responded_at = null
    where id = v_existing.id;
    return public.sa_invitation_json(v_existing.id);
  end if;
  v_id := md5(random()::text || clock_timestamp()::text);
  insert into public.invitations(id, team_id, invited_login, status, expires_at)
  values (v_id, v_team.id, v_invited, 'pending', v_expires);
  return public.sa_invitation_json(v_id);
exception when unique_violation then
  perform public.sa_raise('INVITATION_EXISTS', 'Приглашение уже отправлено');
  return null;
end;
$$;

create or replace function public.sa_respond_to_invitation(
  p_actor_login text, p_actor_hash text, p_invitation_id text, p_accept boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_invitation public.invitations%rowtype;
  v_team public.teams%rowtype;
  v_tournament public.tournaments%rowtype;
  v_rejected jsonb;
  v_accepted integer;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  perform public.sa_expire_invitations();
  select * into v_invitation from public.invitations where id = p_invitation_id;
  if not found then perform public.sa_raise('INVITATION_NOT_FOUND', 'Приглашение не найдено'); end if;
  if lower(v_invitation.invited_login) <> lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('INVITATION_OWNER_REQUIRED', 'Приглашение адресовано другому игроку');
  end if;
  if v_invitation.status = 'expired' or v_invitation.expires_at <= now() then
    perform public.sa_raise('INVITATION_EXPIRED', 'Срок приглашения истёк');
  end if;
  if v_invitation.status <> 'pending' then
    if (coalesce(p_accept, false) and v_invitation.status = 'accepted')
      or (not coalesce(p_accept, false) and v_invitation.status = 'rejected') then
      return public.sa_invitation_json(v_invitation.id);
    end if;
    perform public.sa_raise('INVITATION_NOT_PENDING', 'Приглашение уже обработано');
  end if;
  select * into v_team from public.teams where id = v_invitation.team_id;
  if not found then perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена'); end if;
  select * into v_tournament from public.tournaments where id = v_team.tournament_id;
  if v_team.status not in ('assembling', 'rejected') then
    perform public.sa_raise('TEAM_NOT_ASSEMBLING', 'Состав команды уже заблокирован');
  end if;
  if v_tournament.status <> 'registration' then
    perform public.sa_raise('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
  end if;
  perform pg_advisory_xact_lock(hashtext('stage8-member:' || v_tournament.id || ':' || lower(v_invitation.invited_login))::bigint);
  if coalesce(p_accept, false) then
    perform public.sa_assert_no_membership(v_tournament.id, v_invitation.invited_login, v_team.id);
    select count(*) into v_accepted from public.invitations
    where team_id = v_team.id and status = 'accepted' and id <> v_invitation.id;
    if v_accepted + 2 > public.sa_format_max(v_tournament.format) then
      perform public.sa_raise('ROSTER_FULL', 'В команде уже максимальное количество игроков');
    end if;
    update public.invitations
    set status = 'accepted', reason = null, responded_at = now()
    where id = v_invitation.id;
    update public.invitations i
    set status = 'rejected', reason = 'Вы уже в команде', responded_at = now()
    from public.teams t
    where t.id = i.team_id and t.tournament_id = v_tournament.id
      and lower(i.invited_login) = lower(v_invitation.invited_login)
      and i.status = 'pending' and i.id <> v_invitation.id;
    select coalesce(jsonb_agg(public.sa_invitation_json(i.id)), '[]'::jsonb)
    into v_rejected
    from public.invitations i join public.teams t on t.id = i.team_id
    where t.tournament_id = v_tournament.id
      and lower(i.invited_login) = lower(v_invitation.invited_login)
      and i.status = 'rejected' and i.reason = 'Вы уже в команде';
    return public.sa_invitation_json(v_invitation.id)
      || jsonb_build_object('rejectedInvitations', v_rejected);
  end if;
  update public.invitations
  set status = 'rejected', reason = 'Отклонено игроком', responded_at = now()
  where id = v_invitation.id;
  return public.sa_invitation_json(v_invitation.id);
end;
$$;

create or replace function public.sa_cancel_invitation(
  p_actor_login text, p_actor_hash text, p_invitation_id text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_invitation public.invitations%rowtype;
  v_team public.teams%rowtype;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  perform public.sa_expire_invitations();
  select * into v_invitation from public.invitations where id = p_invitation_id;
  if not found then perform public.sa_raise('INVITATION_NOT_FOUND', 'Приглашение не найдено'); end if;
  select * into v_team from public.teams where id = v_invitation.team_id;
  if not found then perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена'); end if;
  if lower(v_team.captain_login) <> lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('CAPTAIN_REQUIRED', 'Только капитан может отменить приглашение');
  end if;
  if v_team.status not in ('assembling', 'rejected') or v_invitation.status <> 'pending' then
    perform public.sa_raise('INVITATION_NOT_PENDING', 'Можно отменить только pending-приглашение');
  end if;
  update public.invitations
  set status = 'rejected', reason = 'Отменено капитаном', responded_at = now()
  where id = v_invitation.id;
  return public.sa_invitation_json(v_invitation.id);
end;
$$;

create or replace function public.sa_submit_team_application(
  p_actor_login text, p_actor_hash text, p_team_id text, p_roster_note text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_team public.teams%rowtype;
  v_tournament public.tournaments%rowtype;
  v_existing public.applications%rowtype;
  v_account_existing public.applications%rowtype;
  v_accepted text[];
  v_roster text[];
  v_id text;
  v_min integer;
  v_max integer;
  v_size integer;
  v_player text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  perform public.sa_expire_invitations();
  select * into v_team from public.teams where id = p_team_id;
  if not found then perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена'); end if;
  if lower(v_team.captain_login) <> lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('CAPTAIN_REQUIRED', 'Только капитан может подать заявку команды');
  end if;
  if v_team.status not in ('assembling', 'rejected') then
    perform public.sa_raise('TEAM_NOT_ASSEMBLING', 'Команда уже отправила заявку');
  end if;
  select * into v_tournament from public.tournaments where id = v_team.tournament_id;
  if not public.sa_is_team_format(v_tournament.format) then
    perform public.sa_raise('NOT_TEAM_TOURNAMENT', 'Для этого турнира команда не нужна');
  end if;
  if v_tournament.status <> 'registration' then
    perform public.sa_raise('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
  end if;
  select * into v_existing from public.applications where team_id = v_team.id;
  if found and v_existing.status in ('pending', 'approved') then
    perform public.sa_raise('DUPLICATE_APPLICATION', 'Заявка этой команды уже активна');
  end if;
  select * into v_account_existing from public.applications
  where tournament_id = v_tournament.id and lower(account_login) = lower(v_team.captain_login);
  if found and v_account_existing.id <> coalesce(v_existing.id, '') and v_account_existing.status in ('pending', 'approved') then
    perform public.sa_raise('DUPLICATE_APPLICATION', 'У капитана уже есть активная заявка на этот турнир');
  end if;
  if not found then v_account_existing := null; end if;
  select coalesce(array_agg(i.invited_login order by i.created_at), '{}'::text[])
  into v_accepted from public.invitations i
  where i.team_id = v_team.id and i.status = 'accepted';
  v_roster := array[v_team.captain_login] || coalesce(v_accepted, '{}'::text[]);
  v_min := public.sa_format_min(v_tournament.format);
  v_max := public.sa_format_max(v_tournament.format);
  v_size := coalesce(array_length(v_roster, 1), 0);
  if v_size < v_min or v_size > v_max then
    perform public.sa_raise('INVALID_ROSTER_SIZE', 'Размер команды должен быть от ' || v_min || ' до ' || v_max || ' игроков');
  end if;
  foreach v_player in array v_roster loop
    perform public.sa_assert_no_membership(v_tournament.id, v_player, v_team.id);
  end loop;
  if (select count(*) from public.applications
      where tournament_id = v_tournament.id and status = 'approved'
        and id <> coalesce(v_existing.id, '')) >= v_tournament.max_slots then
    perform public.sa_raise('SLOT_LIMIT', 'Все слоты заняты');
  end if;
  v_id := coalesce(v_existing.id, v_account_existing.id, md5(random()::text || clock_timestamp()::text));
  if v_existing.id is not null or v_account_existing.id is not null then
    update public.applications set
      tournament_id = v_tournament.id, account_login = v_team.captain_login,
      team_id = v_team.id, team_name = v_team.name, captain_login = v_team.captain_login,
      roster = v_roster, roster_note = p_roster_note, status = 'pending', created_at = now()
    where id = v_id;
  else
    insert into public.applications(
      id, tournament_id, account_login, team_id, team_name, captain_login, roster, roster_note, status
    ) values (
      v_id, v_tournament.id, v_team.captain_login, v_team.id, v_team.name,
      v_team.captain_login, v_roster, p_roster_note, 'pending'
    );
  end if;
  update public.teams set status = 'submitted', last_withdrawn_application_id = null, updated_at = now() where id = v_team.id;
  return public.sa_application_json(v_id);
exception when unique_violation then
  perform public.sa_raise('DUPLICATE_APPLICATION', 'Заявка этой команды или капитана уже активна');
  return null;
end;
$$;

create or replace function public.sa_withdraw_team_application(
  p_actor_login text, p_actor_hash text, p_application_id text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_application public.applications%rowtype;
  v_team public.teams%rowtype;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  select * into v_application from public.applications where id = p_application_id;
  if not found then return jsonb_build_object('ok', false); end if;
  if v_application.team_id is null then
    perform public.sa_raise('NOT_TEAM_APPLICATION', 'Это не командная заявка');
  end if;
  select * into v_team from public.teams where id = v_application.team_id;
  if not found then perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена'); end if;
  if v_team.tournament_id <> v_application.tournament_id then
    perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена для этого турнира');
  end if;
  if lower(v_team.captain_login) <> lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('CAPTAIN_REQUIRED', 'Отозвать заявку может только капитан');
  end if;
  if v_application.status <> 'pending' then
    perform public.sa_raise('WITHDRAWAL_NOT_PENDING', 'Можно отозвать только заявку на рассмотрении');
  end if;
  delete from public.applications where id = v_application.id;
  update public.teams set status = 'assembling', last_withdrawn_application_id = v_application.id, updated_at = now() where id = v_team.id;
  return jsonb_build_object('ok', true, 'teamId', v_team.id);
end;
$$;

create or replace function public.sa_moderate_team_application(
  p_actor_login text, p_actor_hash text, p_application_id text, p_status text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_application public.applications%rowtype;
  v_team public.teams%rowtype;
  v_tournament public.tournaments%rowtype;
  v_size integer;
  v_min integer;
  v_max integer;
  v_player text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  if p_status is null or p_status not in ('pending', 'approved', 'rejected') then
    perform public.sa_raise('INVALID_APPLICATION_STATUS', 'Некорректный статус заявки');
  end if;
  select * into v_application from public.applications where id = p_application_id;
  if not found then perform public.sa_raise('APPLICATION_NOT_FOUND', 'Заявка не найдена'); end if;
  if v_application.team_id is null then
    perform public.sa_raise('NOT_TEAM_APPLICATION', 'Это не командная заявка');
  end if;
  select * into v_team from public.teams where id = v_application.team_id;
  if not found then perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена'); end if;
  select * into v_tournament from public.tournaments where id = v_application.tournament_id;
  if not found then perform public.sa_raise('TOURNAMENT_NOT_FOUND', 'Турнир не найден'); end if;
  if v_team.tournament_id <> v_application.tournament_id or not public.sa_is_team_format(v_tournament.format) then
    perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена для этого турнира');
  end if;
  v_size := coalesce(array_length(v_application.roster, 1), 0);
  v_min := public.sa_format_min(v_tournament.format);
  v_max := public.sa_format_max(v_tournament.format);
  if v_size < v_min or v_size > v_max then
    perform public.sa_raise('INVALID_ROSTER_SIZE', 'Размер команды должен быть от ' || v_min || ' до ' || v_max || ' игроков');
  end if;
  if p_status = 'approved' then
    foreach v_player in array coalesce(v_application.roster, '{}'::text[]) loop
      perform public.sa_assert_no_membership(v_tournament.id, v_player, v_team.id);
    end loop;
    if v_application.status <> 'approved' and (select count(*) from public.applications
         where tournament_id = v_application.tournament_id and status = 'approved'
           and id <> v_application.id) >= v_tournament.max_slots then
      perform public.sa_raise('SLOT_LIMIT', 'Все слоты заняты');
    end if;
  end if;
  update public.applications set status = p_status where id = v_application.id;
  update public.teams set status = case p_status
    when 'approved' then 'approved'
    when 'rejected' then 'rejected'
    else 'submitted'
  end, last_withdrawn_application_id = null, updated_at = now() where id = v_team.id;
  return public.sa_application_json(v_application.id);
end;
$$;

-- Internal solo writer. The JSON RPC below also accepts a client-supplied id for
-- compatibility with the stage-5 adapter.
create or replace function public.sa_submit_solo_application(
  p_actor_login text, p_actor_hash text, p_tournament_id text, p_roster_note text, p_application_id text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tournament public.tournaments%rowtype;
  v_account text;
  v_existing public.applications%rowtype;
  v_id text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  v_account := lower(trim(coalesce(p_actor_login, '')));
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if not found then perform public.sa_raise('TOURNAMENT_NOT_FOUND', 'Турнир не найден'); end if;
  if not public.sa_is_solo_format(v_tournament.format) then
    perform public.sa_raise('NOT_SOLO_TOURNAMENT', 'Для командного турнира нужна команда');
  end if;
  if v_tournament.status <> 'registration' then
    perform public.sa_raise('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
  end if;
  select * into v_existing from public.applications
  where tournament_id = v_tournament.id and lower(account_login) = v_account;
  if found and v_existing.status in ('pending', 'approved') then
    perform public.sa_raise('DUPLICATE_APPLICATION', 'У вас уже есть активная заявка на этот турнир');
  end if;
  if (select count(*) from public.applications
      where tournament_id = v_tournament.id and status = 'approved'
        and id <> coalesce(v_existing.id, '')) >= v_tournament.max_slots then
    perform public.sa_raise('SLOT_LIMIT', 'Все слоты заняты');
  end if;
  v_id := coalesce(v_existing.id, nullif(p_application_id, ''), md5(random()::text || clock_timestamp()::text));
  if found then
    update public.applications set
      team_id = null, team_name = null, captain_login = v_account,
      roster = array[v_account], roster_note = p_roster_note,
      status = 'pending', created_at = now()
    where id = v_existing.id;
  else
    insert into public.applications(
      id, tournament_id, account_login, team_id, team_name, captain_login, roster, roster_note, status
    ) values (
      v_id, v_tournament.id, v_account, null, null, v_account,
      array[v_account], p_roster_note, 'pending'
    );
  end if;
  return public.sa_application_json(v_id);
exception when unique_violation then
  perform public.sa_raise('DUPLICATE_APPLICATION', 'У вас уже есть активная заявка на этот турнир');
  return null;
end;
$$;

create or replace function public.sa_submit_application(
  p_actor_login text, p_actor_hash text, p_tournament_id text, p_team_name text, p_roster_note text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_format text;
begin
  select format into v_format from public.tournaments where id = p_tournament_id;
  if not public.sa_is_solo_format(v_format) then
    perform public.sa_raise('NOT_SOLO_TOURNAMENT', 'Для командного турнира нужна команда');
  end if;
  return public.sa_submit_solo_application(p_actor_login, p_actor_hash, p_tournament_id, p_roster_note);
end;
$$;

-- Backwards-compatible JSON entry point. New team callers provide teamId;
-- old stage-5 callers without it retain their original teamName/roster behavior.
create or replace function public.sa_submit_application(
  p_actor_login text, p_actor_hash text, p_application jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tournament public.tournaments%rowtype;
  v_account text;
  v_tournament_id text;
  v_existing public.applications%rowtype;
  v_id text;
  v_team text;
  v_roster text[];
  v_note text;
  v_team_id text;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  v_account := lower(trim(coalesce(p_application->>'accountLogin', p_application->>'account_login', p_actor_login, '')));
  v_tournament_id := coalesce(p_application->>'tournamentId', p_application->>'tournament_id', '');
  if v_account <> lower(trim(coalesce(p_actor_login, ''))) then
    perform public.sa_raise('OWN_APPLICATION_REQUIRED', 'Заявку можно подать только от своего аккаунта');
  end if;
  select * into v_tournament from public.tournaments where id = v_tournament_id;
  if not found then perform public.sa_raise('TOURNAMENT_NOT_FOUND', 'Турнир не найден'); end if;
  if v_tournament.status <> 'registration' then
    perform public.sa_raise('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
  end if;
  v_team_id := coalesce(nullif(p_application->>'teamId', ''), nullif(p_application->>'team_id', ''));
  if public.sa_is_team_format(v_tournament.format) and v_team_id is not null then
    if not exists (
      select 1 from public.teams where id = v_team_id and tournament_id = v_tournament.id
    ) then
      perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена для этого турнира');
    end if;
    return public.sa_submit_team_application(
      p_actor_login, p_actor_hash, v_team_id,
      coalesce(p_application->>'rosterNote', p_application->>'roster_note')
    );
  end if;
  if public.sa_is_solo_format(v_tournament.format) then
    return public.sa_submit_solo_application(
      p_actor_login, p_actor_hash, v_tournament_id,
      coalesce(p_application->>'rosterNote', p_application->>'roster_note'),
      nullif(p_application->>'id', '')
    );
  end if;
  if public.sa_is_team_format(v_tournament.format) then
    perform public.sa_raise('TEAM_REQUIRED', 'Для турнира 3v3/5v5 нужна команда и приглашения');
  end if;
  -- Legacy non-team records remain readable and editable. A stale or crafted
  -- team id must not turn such a submission into a team application.
  v_team_id := null;
  select * into v_existing from public.applications
  where tournament_id = v_tournament_id and lower(account_login) = v_account;
  if found and v_existing.status in ('pending', 'approved') then
    perform public.sa_raise('DUPLICATE_APPLICATION', 'У вас уже есть активная заявка на этот турнир');
  end if;
  if (select count(*) from public.applications
      where tournament_id = v_tournament_id and status = 'approved'
        and id <> coalesce(v_existing.id, '')) >= v_tournament.max_slots then
    perform public.sa_raise('SLOT_LIMIT', 'Все слоты заняты');
  end if;
  v_team := p_application->>'teamName';
  v_roster := public.sa_roster_from_json(p_application->'roster');
  v_note := coalesce(p_application->>'rosterNote', p_application->>'roster_note');
  if length(trim(coalesce(v_team, ''))) < 2 or length(trim(coalesce(v_team, ''))) > 24
    or v_roster is null or cardinality(v_roster) = 0 then
    perform public.sa_raise('INVALID_TEAM', 'Укажите название команды и состав');
  end if;
  v_id := coalesce(v_existing.id, nullif(p_application->>'id', ''), md5(random()::text || clock_timestamp()::text));
  if found then
    update public.applications set
      team_id = null, team_name = v_team, captain_login = v_account,
      roster = v_roster, roster_note = v_note, status = 'pending', created_at = now()
    where id = v_existing.id;
  else
    insert into public.applications(
      id, tournament_id, account_login, team_id, team_name, captain_login, roster, roster_note, status
    ) values (
      v_id, v_tournament_id, v_account, null, v_team, v_account, v_roster, v_note, 'pending'
    );
  end if;
  return public.sa_application_json(v_id);
exception when unique_violation then
  perform public.sa_raise('DUPLICATE_APPLICATION', 'У вас уже есть активная заявка на этот турнир');
  return null;
end;
$$;

create or replace function public.sa_withdraw_application(
  p_actor_login text, p_actor_hash text, p_application_id text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_application public.applications%rowtype;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  select * into v_application from public.applications where id = p_application_id;
  if not found then return jsonb_build_object('ok', false); end if;
  if v_application.team_id is not null then
    return public.sa_withdraw_team_application(p_actor_login, p_actor_hash, p_application_id);
  end if;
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

create or replace function public.sa_moderate_application(
  p_actor_login text, p_actor_hash text, p_application_id text, p_status text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_application public.applications%rowtype; v_tournament public.tournaments%rowtype;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, true);
  select * into v_application from public.applications where id = p_application_id;
  if not found then perform public.sa_raise('APPLICATION_NOT_FOUND', 'Заявка не найдена'); end if;
  if v_application.team_id is not null then
    return public.sa_moderate_team_application(p_actor_login, p_actor_hash, p_application_id, p_status);
  end if;
  if p_status is null or p_status not in ('pending', 'approved', 'rejected') then
    perform public.sa_raise('INVALID_APPLICATION_STATUS', 'Некорректный статус заявки');
  end if;
  select * into v_tournament from public.tournaments where id = v_application.tournament_id;
  if p_status = 'approved' and v_application.status <> 'approved'
    and (select count(*) from public.applications where tournament_id = v_application.tournament_id
         and status = 'approved' and id <> v_application.id) >= v_tournament.max_slots then
    perform public.sa_raise('SLOT_LIMIT', 'Все слоты заняты');
  end if;
  update public.applications set status = p_status where id = v_application.id;
  return public.sa_application_json(v_application.id);
end;
$$;

create or replace function public.sa_update_application(
  p_actor_login text, p_actor_hash text, p_application_id text, p_patch jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_application public.applications%rowtype;
  v_tournament public.tournaments%rowtype;
  v_is_admin boolean;
  v_team text;
  v_roster text[];
  v_note text;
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
  v_note := case when p_patch ? 'rosterNote' or p_patch ? 'roster_note'
    then coalesce(p_patch->>'rosterNote', p_patch->>'roster_note') else v_application.roster_note end;
  select * into v_tournament from public.tournaments where id = v_application.tournament_id;
  if v_application.team_id is not null then
    if p_patch ? 'teamName' or p_patch ? 'team_name' or p_patch ? 'roster'
      or p_patch ? 'accountLogin' or p_patch ? 'account_login' or p_patch ? 'tournamentId' or p_patch ? 'tournament_id' then
      perform public.sa_raise('TEAM_APPLICATION_IMMUTABLE', 'Состав командной заявки меняется через команду');
    end if;
    update public.applications set roster_note = v_note where id = v_application.id;
    return public.sa_application_json(v_application.id);
  end if;
  v_team := case when p_patch ? 'teamName' or p_patch ? 'team_name'
    then coalesce(p_patch->>'teamName', p_patch->>'team_name') else v_application.team_name end;
  v_roster := case when p_patch ? 'roster'
    then public.sa_roster_from_json(p_patch->'roster') else v_application.roster end;
  if public.sa_is_solo_format(v_tournament.format) then
    v_team := null;
    v_roster := array[v_application.account_login];
  elsif length(trim(coalesce(v_team, ''))) < 2 or length(trim(coalesce(v_team, ''))) > 24
    or v_roster is null or cardinality(v_roster) = 0 then
    perform public.sa_raise('INVALID_TEAM', 'Укажите название команды и состав');
  end if;
  update public.applications set
    team_id = null, team_name = v_team, captain_login = v_application.account_login,
    roster = v_roster, roster_note = v_note
  where id = v_application.id;
  return public.sa_application_json(v_application.id);
end;
$$;

create or replace function public.sa_restore_application(
  p_actor_login text, p_actor_hash text, p_record jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old public.applications%rowtype;
  v_id text;
  v_tournament_id text;
  v_account text;
  v_status text;
  v_team text;
  v_roster text[];
  v_created text;
  v_is_admin boolean;
  v_team_id text;
  v_captain text;
  v_note text;
  v_tournament public.tournaments%rowtype;
  v_team_row public.teams%rowtype;
  v_expected_roster text[];
  v_old_found boolean;
begin
  perform public.sa_assert_actor(p_actor_login, p_actor_hash, false);
  v_id := coalesce(p_record->>'id', '');
  v_tournament_id := coalesce(p_record->>'tournamentId', p_record->>'tournament_id', '');
  v_account := lower(trim(coalesce(p_record->>'accountLogin', p_record->>'account_login', '')));
  v_status := coalesce(p_record->>'status', 'pending');
  v_team := p_record->>'teamName';
  v_roster := public.sa_roster_from_json(p_record->'roster');
  v_created := coalesce(p_record->>'createdAt', p_record->>'created_at', now()::text);
  v_team_id := nullif(coalesce(p_record->>'teamId', p_record->>'team_id', ''), '');
  v_captain := lower(trim(coalesce(p_record->>'captainLogin', p_record->>'captain_login', v_account)));
  v_note := coalesce(p_record->>'rosterNote', p_record->>'roster_note');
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
  v_old_found := found;
  if v_old_found and not v_is_admin then
    if lower(v_old.account_login) <> lower(trim(coalesce(p_actor_login, ''))) then
      perform public.sa_raise('ADMIN_REQUIRED', 'Доступ только для администраторов');
    end if;
    perform public.sa_raise('APPLICATION_EXISTS', 'Заявка уже существует');
  end if;
  if v_old_found and v_team_id is null then
    v_team_id := v_old.team_id;
    v_team := coalesce(v_team, v_old.team_name);
    v_roster := coalesce(v_roster, v_old.roster);
    v_captain := coalesce(v_captain, v_old.captain_login);
  end if;
  select * into v_tournament from public.tournaments where id = v_tournament_id;
  if not found then perform public.sa_raise('TOURNAMENT_NOT_FOUND', 'Турнир не найден'); end if;
  if public.sa_is_solo_format(v_tournament.format) then
    v_team_id := null;
    v_team := null;
    v_captain := v_account;
    v_roster := array[v_account];
  end if;
  if v_team_id is not null then
    select * into v_team_row from public.teams where id = v_team_id and tournament_id = v_tournament_id;
    if not found then perform public.sa_raise('TEAM_NOT_FOUND', 'Команда не найдена'); end if;
    if not v_is_admin and not public.sa_is_team_format(v_tournament.format) then
      perform public.sa_raise('TEAM_REQUIRED', 'Для этого турнира командная заявка не нужна');
    end if;
  end if;
  -- A player may undo only their own withdrawn team application. In
  -- particular, a crafted p_record must not attach another team or a roster
  -- that was never accepted by its members.
  if not v_is_admin and not v_old_found and public.sa_is_team_format(v_tournament.format) then
    if v_team_id is null then
      perform public.sa_raise('TEAM_REQUIRED', 'Для турнира 3v3/5v5 нужна команда и приглашения');
    end if;
    if lower(v_team_row.captain_login) <> lower(trim(coalesce(p_actor_login, '')))
      or v_account <> lower(trim(coalesce(p_actor_login, '')))
      or lower(v_captain) <> lower(trim(coalesce(p_actor_login, ''))) then
      perform public.sa_raise('CAPTAIN_REQUIRED', 'Восстановить заявку может только капитан');
    end if;
    if v_team_row.status <> 'assembling' then
      perform public.sa_raise('RESTORE_NOT_ALLOWED', 'Команда уже изменила статус');
    end if;
    if v_team_row.last_withdrawn_application_id is distinct from v_id then
      perform public.sa_raise('RESTORE_NOT_ALLOWED', 'Нет отозванной заявки для восстановления');
    end if;
    select coalesce(array_agg(i.invited_login order by i.created_at), '{}'::text[])
    into v_expected_roster from public.invitations i
    where i.team_id = v_team_row.id and i.status = 'accepted';
    v_expected_roster := array[v_team_row.captain_login] || coalesce(v_expected_roster, '{}'::text[]);
    if v_roster is null or cardinality(v_roster) <> cardinality(v_expected_roster)
      or exists (select 1 from unnest(v_expected_roster) as expected(value)
        where not exists (select 1 from unnest(v_roster) as actual(value) where lower(actual.value) = lower(expected.value)))
      or exists (select 1 from unnest(v_roster) as actual(value)
        where not exists (select 1 from unnest(v_expected_roster) as expected(value) where lower(actual.value) = lower(expected.value))) then
      perform public.sa_raise('INVALID_ROSTER', 'Состав заявки не совпадает с актуальной командой');
    end if;
  end if;
  if v_status = 'approved' and (select count(*) from public.applications
      where tournament_id = v_tournament_id and status = 'approved' and id <> v_id)
    >= v_tournament.max_slots then
    perform public.sa_raise('SLOT_LIMIT', 'Все слоты заняты');
  end if;
  insert into public.applications(
    id, tournament_id, account_login, team_id, team_name, captain_login, roster, roster_note, status, created_at
  ) values (
    v_id, v_tournament_id, v_account, v_team_id, v_team, v_captain,
    coalesce(v_roster, array[v_account]), v_note, v_status, v_created::timestamptz
  )
  on conflict (id) do update set
    tournament_id = excluded.tournament_id, account_login = excluded.account_login,
    team_id = excluded.team_id, team_name = excluded.team_name,
    captain_login = excluded.captain_login, roster = excluded.roster,
    roster_note = excluded.roster_note, status = excluded.status, created_at = excluded.created_at;
  if v_team_id is not null then
    update public.teams set status = case v_status
      when 'approved' then 'approved' when 'rejected' then 'rejected' else 'submitted' end,
      last_withdrawn_application_id = null, updated_at = now() where id = v_team_id;
  end if;
  return public.sa_application_json(v_id);
exception when unique_violation then
  perform public.sa_raise('DUPLICATE_APPLICATION', 'У участника уже есть заявка на этот турнир');
  return null;
end;
$$;

-- Preserve the original tournament validation while adding timeout support.
do $$
begin
  if to_regprocedure('public.sa_create_tournament(text,text,jsonb)') is not null
    and to_regprocedure('public.sa_create_tournament_legacy(text,text,jsonb)') is null then
    alter function public.sa_create_tournament(text, text, jsonb) rename to sa_create_tournament_legacy;
  end if;
  if to_regprocedure('public.sa_update_tournament(text,text,text,jsonb)') is not null
    and to_regprocedure('public.sa_update_tournament_legacy(text,text,text,jsonb)') is null then
    alter function public.sa_update_tournament(text, text, text, jsonb) rename to sa_update_tournament_legacy;
  end if;
end;
$$;

create or replace function public.sa_create_tournament(
  p_actor_login text, p_actor_hash text, p_record jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_result jsonb;
  v_timeout integer;
begin
  v_timeout := public.sa_invitation_timeout(coalesce(
    p_record->>'invitationTimeoutDays', p_record->>'invitation_timeout_days', '7'
  ));
  v_result := public.sa_create_tournament_legacy(p_actor_login, p_actor_hash, p_record);
  update public.tournaments set invitation_timeout_days = v_timeout where id = v_result->>'id';
  return public.sa_tournament_json(v_result->>'id');
end;
$$;

create or replace function public.sa_update_tournament(
  p_actor_login text, p_actor_hash text, p_tournament_id text, p_patch jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_result jsonb;
  v_timeout integer;
  v_old_format text;
  v_new_format text;
begin
  if p_patch ? 'invitationTimeoutDays' or p_patch ? 'invitation_timeout_days' then
    v_timeout := public.sa_invitation_timeout(coalesce(
      p_patch->>'invitationTimeoutDays', p_patch->>'invitation_timeout_days'
    ));
  end if;
  select format into v_old_format from public.tournaments where id = p_tournament_id;
  v_new_format := coalesce(p_patch->>'format', v_old_format);
  if public.sa_is_team_format(v_old_format) and not public.sa_is_team_format(v_new_format)
    and exists (select 1 from public.teams where tournament_id = p_tournament_id) then
    perform public.sa_raise('TEAM_FORMAT_CHANGE', 'Нельзя изменить формат турнира с командами');
  end if;
  v_result := public.sa_update_tournament_legacy(p_actor_login, p_actor_hash, p_tournament_id, p_patch);
  if v_timeout is not null then
    update public.tournaments set invitation_timeout_days = v_timeout where id = p_tournament_id;
  end if;
  return public.sa_tournament_json(p_tournament_id);
end;
$$;

-- Restore teams and invitations before applications so Undo also works after a
-- tournament deletion. Legacy snapshots without these keys remain valid.
create or replace function public.sa_restore_tournament(
  p_actor_login text, p_actor_hash text, p_snapshot jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tournament jsonb;
  v_id text;
  v_application jsonb;
  v_team jsonb;
  v_invitation jsonb;
  v_bracket jsonb;
  v_team_id text;
  v_invitation_id text;
  v_team_tournament text;
  v_captain text;
  v_last_withdrawn text;
  v_invited text;
  v_status text;
  v_created text;
  v_expires text;
  v_reason text;
  v_responded text;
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
  for v_team in select value from jsonb_array_elements(coalesce(p_snapshot->'teams', '[]'::jsonb)) loop
    v_team_id := coalesce(v_team->>'id', '');
    v_team_tournament := coalesce(v_team->>'tournamentId', v_team->>'tournament_id', v_id);
    v_captain := lower(trim(coalesce(v_team->>'captainLogin', v_team->>'captain_login', '')));
    v_last_withdrawn := nullif(coalesce(v_team->>'lastWithdrawnApplicationId', v_team->>'last_withdrawn_application_id'), '');
    v_status := coalesce(v_team->>'status', 'assembling');
    v_created := coalesce(v_team->>'createdAt', v_team->>'created_at', now()::text);
    if v_team_id = '' or v_captain = '' or v_status not in ('assembling', 'submitted', 'approved', 'rejected') then
      perform public.sa_raise('INVALID_TEAM_SNAPSHOT', 'Некорректная команда для восстановления');
    end if;
    insert into public.teams(id, tournament_id, captain_login, name, status, created_at, updated_at, last_withdrawn_application_id)
    values (v_team_id, v_team_tournament, v_captain, coalesce(v_team->>'name', 'Команда'), v_status, v_created::timestamptz, now(), v_last_withdrawn)
    on conflict (id) do update set tournament_id = excluded.tournament_id,
      captain_login = excluded.captain_login, name = excluded.name, status = excluded.status,
      created_at = excluded.created_at, updated_at = now(),
      last_withdrawn_application_id = coalesce(excluded.last_withdrawn_application_id, public.teams.last_withdrawn_application_id);
  end loop;
  for v_invitation in select value from jsonb_array_elements(coalesce(p_snapshot->'invitations', '[]'::jsonb)) loop
    v_invitation_id := coalesce(v_invitation->>'id', '');
    v_team_id := coalesce(v_invitation->>'teamId', v_invitation->>'team_id', '');
    v_invited := lower(trim(coalesce(v_invitation->>'invitedLogin', v_invitation->>'invited_login', '')));
    v_status := coalesce(v_invitation->>'status', 'pending');
    v_created := coalesce(v_invitation->>'createdAt', v_invitation->>'created_at', now()::text);
    v_expires := coalesce(v_invitation->>'expiresAt', v_invitation->>'expires_at', (now() + interval '7 days')::text);
    v_reason := v_invitation->>'reason';
    v_responded := v_invitation->>'respondedAt';
    if v_invitation_id = '' or v_team_id = '' or v_invited = ''
      or v_status not in ('pending', 'accepted', 'rejected', 'expired') then
      perform public.sa_raise('INVALID_INVITATION_SNAPSHOT', 'Некорректное приглашение для восстановления');
    end if;
    insert into public.invitations(id, team_id, invited_login, status, created_at, expires_at, reason, responded_at)
    values (v_invitation_id, v_team_id, v_invited, v_status, v_created::timestamptz,
      v_expires::timestamptz, v_reason, v_responded::timestamptz)
    on conflict (id) do update set team_id = excluded.team_id, invited_login = excluded.invited_login,
      status = excluded.status, created_at = excluded.created_at, expires_at = excluded.expires_at,
      reason = excluded.reason, responded_at = excluded.responded_at;
  end loop;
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

-- Realtime publications are additive and safe on installations without the
-- Supabase publication (for example, local PGlite regression runs).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'teams') then
      alter publication supabase_realtime add table public.teams;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'invitations') then
      alter publication supabase_realtime add table public.invitations;
    end if;
  end if;
end;
$$;

alter table public.teams replica identity full;
alter table public.invitations replica identity full;

-- Account login changes cascade through the foreign keys, but text[] roster
-- values are not foreign keys. Keep those values in sync as well.
create or replace function public.sa_sync_application_roster_login()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old_name text;
  v_new_name text;
begin
  v_old_name := trim(coalesce(old.first_name, '') || ' ' || coalesce(old.last_name, ''));
  v_new_name := trim(coalesce(new.first_name, '') || ' ' || coalesce(new.last_name, ''));
  if new.login is distinct from old.login or v_old_name is distinct from v_new_name then
    update public.applications a
    set roster = (
      select array_agg(
        case
          when lower(x.value) = lower(old.login) then new.login
          when lower(x.value) = lower(v_old_name) then v_new_name
          else x.value
        end order by x.ord
      )
      from unnest(a.roster) with ordinality as x(value, ord)
    )
    where a.roster is not null and exists (
      select 1 from unnest(a.roster) as existing(value)
      where lower(existing.value) = lower(old.login) or lower(existing.value) = lower(v_old_name)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists accounts_sync_roster_login on public.accounts;
create trigger accounts_sync_roster_login
after update of login, first_name, last_name on public.accounts
for each row execute function public.sa_sync_application_roster_login();

-- Do not leave a captain, an accepted team member, or a roster reference
-- pointing at a deleted account. Pending/rejected invitations may still be
-- removed by the existing cascading account deletion behavior.
create or replace function public.sa_account_team_delete_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old_name text := trim(coalesce(old.first_name, '') || ' ' || coalesce(old.last_name, ''));
begin
  if exists (select 1 from public.teams where lower(captain_login) = lower(old.login)) then
    perform public.sa_raise('ACCOUNT_HAS_TEAM', 'Нельзя удалить аккаунт: он является капитаном команды');
  end if;
  if exists (
    select 1 from public.invitations
    where lower(invited_login) = lower(old.login) and status = 'accepted'
  ) then
    perform public.sa_raise('ACCOUNT_HAS_TEAM', 'Нельзя удалить аккаунт: он входит в состав команды');
  end if;
  if exists (
    select 1 from public.applications a
    where lower(a.account_login) <> lower(old.login) and exists (
      select 1 from unnest(a.roster) as existing(value)
      where lower(existing.value) = lower(old.login)
        or (v_old_name <> '' and lower(existing.value) = lower(v_old_name))
    )
  ) then
    perform public.sa_raise('ACCOUNT_HAS_APPLICATIONS', 'Нельзя удалить аккаунт: он указан в составе заявки');
  end if;
  return old;
end;
$$;

drop trigger if exists accounts_team_delete_guard on public.accounts;
create trigger accounts_team_delete_guard
before delete on public.accounts
for each row execute function public.sa_account_team_delete_guard();

-- Lock down helpers, then expose the established API and the new RPCs. Custom
-- hash authentication uses both PostgREST roles, so both receive execute.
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
grant execute on function public.sa_change_password(text, text, text) to anon, authenticated;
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
grant execute on function public.sa_submit_application(text, text, text, text, text) to anon, authenticated;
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

grant execute on function public.sa_create_team(text, text, text, text) to anon, authenticated;
grant execute on function public.sa_invite_to_team(text, text, text, text) to anon, authenticated;
grant execute on function public.sa_respond_to_invitation(text, text, text, boolean) to anon, authenticated;
grant execute on function public.sa_cancel_invitation(text, text, text) to anon, authenticated;
grant execute on function public.sa_submit_team_application(text, text, text, text) to anon, authenticated;
grant execute on function public.sa_withdraw_team_application(text, text, text) to anon, authenticated;
grant execute on function public.sa_moderate_team_application(text, text, text, text) to anon, authenticated;
grant execute on function public.sa_expire_invitations(text, text) to anon, authenticated;
grant execute on function public.sa_list_invitations(text, text, text, text) to anon, authenticated;
