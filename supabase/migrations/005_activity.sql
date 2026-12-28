-- Singularity Arena — stage 9C: activity points and participation counters.
-- Run after 004_double_elimination.sql. Scores are derived from finished
-- tournaments, approved applications and bracket results, never incremented
-- blindly, so repeated saves cannot duplicate points.

alter table public.accounts
  add column if not exists points integer not null default 0,
  add column if not exists tournaments_participated integer not null default 0;

-- Keep the same public shape as 003 so re-running the migration chain is safe.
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

create or replace function public.sa_slot_login(p_slot jsonb)
returns text language sql immutable set search_path = public, pg_temp as $$
  select case
    when jsonb_typeof(p_slot) = 'string' then lower(trim(p_slot #>> '{}'))
    when jsonb_typeof(p_slot) = 'object' then lower(trim(coalesce(
      p_slot->>'captainLogin', p_slot->>'captain_login',
      p_slot->>'login', p_slot->>'accountLogin', p_slot->>'account_login',
      p_slot->>'playerLogin', p_slot->>'player_login',
      p_slot->>'userLogin', p_slot->>'user_login', ''
    )))
    else ''
  end;
$$;

-- A podium slot can identify a solo player, a captain, or a team roster. Match
-- all of those representations instead of assuming that only captains score.
create or replace function public.sa_application_matches_slot(
  p_slot jsonb, p_application jsonb
) returns boolean language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_account text;
  v_captain text;
  v_slot_login text;
  v_application_roster jsonb;
  v_slot_roster jsonb;
  v_player text;
  v_other text;
begin
  if p_slot is null or p_application is null then return false; end if;
  v_account := lower(trim(coalesce(p_application->>'accountLogin', p_application->>'account_login', '')));
  v_captain := lower(trim(coalesce(p_application->>'captainLogin', p_application->>'captain_login', '')));
  v_slot_login := public.sa_slot_login(p_slot);
  if v_slot_login <> '' and (v_slot_login = v_account or v_slot_login = v_captain) then
    return true;
  end if;

  v_application_roster := coalesce(p_application->'roster', 'null'::jsonb);
  if jsonb_typeof(v_application_roster) = 'string' then
    v_application_roster := to_jsonb(string_to_array(v_application_roster #>> '{}', ','));
  elsif jsonb_typeof(v_application_roster) <> 'array' then
    v_application_roster := '[]'::jsonb;
  end if;
  if jsonb_typeof(p_slot) = 'object' then
    v_slot_roster := coalesce(p_slot->'roster', 'null'::jsonb);
  else
    v_slot_roster := 'null'::jsonb;
  end if;
  if jsonb_typeof(v_slot_roster) = 'string' then
    v_slot_roster := to_jsonb(string_to_array(v_slot_roster #>> '{}', ','));
  elsif jsonb_typeof(v_slot_roster) <> 'array' then
    v_slot_roster := '[]'::jsonb;
  end if;

  -- A solo slot may contain a roster member rather than the application owner.
  for v_other in select value from jsonb_array_elements_text(v_application_roster) loop
    if v_slot_login <> '' and v_slot_login = lower(trim(v_other)) then return true; end if;
  end loop;
  for v_player in select value from jsonb_array_elements_text(v_slot_roster) loop
    if lower(trim(v_player)) in (v_account, v_captain) then return true; end if;
    for v_other in select value from jsonb_array_elements_text(v_application_roster) loop
      if lower(trim(v_player)) = lower(trim(v_other)) then return true; end if;
    end loop;
  end loop;
  if jsonb_typeof(p_slot) = 'string' then
    for v_other in select value from jsonb_array_elements_text(v_application_roster) loop
      if lower(trim(p_slot #>> '{}')) = lower(trim(v_other)) then return true; end if;
    end loop;
  elsif jsonb_typeof(p_slot) = 'object' then
    -- Legacy display-name slots are accepted only when the name occurs in the
    -- application's own roster; teamName alone is not a safe identifier.
    for v_other in select value from jsonb_array_elements_text(v_application_roster) loop
      if lower(trim(v_other)) in (
        lower(trim(coalesce(p_slot->>'name', ''))),
        lower(trim(coalesce(p_slot->>'FIO', '')))
      ) then return true; end if;
    end loop;
  end if;
  return false;
end;
$$;

-- Return an array of slot objects for a place. Double elimination derives the
-- podium from grand-final/rematch and the last losers match. Legacy single
-- elimination derives first/second from the final and both third places from
-- the semifinal losers. Explicit places are a fallback for old JSON documents.
create or replace function public.sa_place_slots(p_bracket jsonb, p_place integer)
returns jsonb language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_rounds jsonb;
  v_count integer;
  v_final jsonb;
  v_semis jsonb;
  v_match jsonb;
  v_slots jsonb := '[]'::jsonb;
  v_champion jsonb;
  v_double boolean;
  v_grand jsonb;
  v_rematch jsonb;
  v_losers jsonb;
  v_last_round jsonb;
  v_place jsonb;
  v_slot jsonb;
  v_key text;
begin
  if p_bracket is null or jsonb_typeof(p_bracket) <> 'object' or p_place not in (1, 2, 3) then
    return v_slots;
  end if;
  v_champion := coalesce(p_bracket->'champion', 'null'::jsonb);
  if jsonb_typeof(v_champion) = 'null' then return v_slots; end if;
  v_double := coalesce(
    p_bracket->>'doubleElimination', p_bracket->>'double_elimination', 'false'
  ) in ('true', '1', 't');

  if v_double then
    if p_place = 3 then
      v_losers := coalesce(p_bracket->'losersRounds', p_bracket->'losers_rounds', '[]'::jsonb);
      if jsonb_typeof(v_losers) = 'array' and jsonb_array_length(v_losers) > 0 then
        v_last_round := v_losers->(jsonb_array_length(v_losers) - 1);
        if jsonb_typeof(v_last_round) = 'array' then
          for v_match in select value from jsonb_array_elements(v_last_round) loop
            if jsonb_typeof(v_match) = 'object' and v_match->>'status' = 'done'
              and v_match->>'winner' in ('a', 'b')
              and jsonb_typeof(v_match->'a') <> 'null' and jsonb_typeof(v_match->'b') <> 'null' then
              v_slot := v_match->(case when v_match->>'winner' = 'a' then 'b' else 'a' end);
              if v_slot is not null and jsonb_typeof(v_slot) <> 'null' then
                return jsonb_build_array(v_slot);
              end if;
            end if;
          end loop;
        end if;
        -- An unfinished last losers match must not leave a stale third place.
        return v_slots;
      end if;
      v_place := coalesce(p_bracket->'places'->'third', p_bracket->'thirdPlace');
      if jsonb_typeof(v_place) = 'array' then return v_place; end if;
      if v_place is not null and jsonb_typeof(v_place) <> 'null' then return jsonb_build_array(v_place); end if;
      return v_slots;
    end if;

    v_grand := coalesce(p_bracket->'grandFinal', p_bracket->'grand_final');
    if jsonb_typeof(v_grand) = 'object'
      and v_grand->>'status' in ('done', 'bye')
      and v_grand->>'winner' in ('a', 'b') then
      if v_grand->>'winner' = 'a' then
        if p_place = 1 then v_slot := v_grand->'a'; else v_slot := v_grand->'b'; end if;
        if v_slot is not null and jsonb_typeof(v_slot) <> 'null' then return jsonb_build_array(v_slot); end if;
        return v_slots;
      end if;
      -- The losersBracket winner must win the rematch before places are final.
      v_rematch := p_bracket->'rematch';
      if jsonb_typeof(v_rematch) = 'object' and v_rematch->>'status' = 'done'
        and v_rematch->>'winner' in ('a', 'b') then
        if p_place = 1 then v_slot := v_rematch->(v_rematch->>'winner');
        else v_slot := v_rematch->(case when v_rematch->>'winner' = 'a' then 'b' else 'a' end);
        end if;
        if v_slot is not null and jsonb_typeof(v_slot) <> 'null' then return jsonb_build_array(v_slot); end if;
      end if;
      return v_slots;
    end if;

    -- Handcrafted/legacy double documents may contain only explicit places.
    v_key := case when p_place = 1 then 'first' else 'second' end;
    v_place := coalesce(p_bracket->'places'->v_key, p_bracket->(v_key || 'Place'));
    if jsonb_typeof(v_place) = 'array' then return v_place; end if;
    if v_place is not null and jsonb_typeof(v_place) <> 'null' then return jsonb_build_array(v_place); end if;
    return v_slots;
  end if;

  v_rounds := coalesce(p_bracket->'rounds', '[]'::jsonb);
  if jsonb_typeof(v_rounds) <> 'array' or jsonb_array_length(v_rounds) = 0 then
    if p_place = 1 and jsonb_typeof(v_champion) = 'object' then return jsonb_build_array(v_champion); end if;
    v_key := case when p_place = 1 then 'first' when p_place = 2 then 'second' else 'third' end;
    v_place := coalesce(p_bracket->'places'->v_key, p_bracket->(v_key || 'Place'));
    if jsonb_typeof(v_place) = 'array' then return v_place; end if;
    if v_place is not null and jsonb_typeof(v_place) <> 'null' then return jsonb_build_array(v_place); end if;
    return v_slots;
  end if;
  v_count := jsonb_array_length(v_rounds);
  v_final := v_rounds->(v_count - 1)->0;
  if p_place in (1, 2) then
    if jsonb_typeof(v_final) = 'object'
      and v_final->>'status' in ('done', 'bye')
      and v_final->>'winner' in ('a', 'b') then
      if p_place = 1 then v_slot := v_final->(v_final->>'winner');
      else v_slot := v_final->(case when v_final->>'winner' = 'a' then 'b' else 'a' end);
      end if;
      if v_slot is not null and jsonb_typeof(v_slot) <> 'null' then return jsonb_build_array(v_slot); end if;
      return v_slots;
    end if;
    if p_place = 1 and jsonb_typeof(v_champion) = 'object' then return jsonb_build_array(v_champion); end if;
    if p_place = 1 and jsonb_typeof(v_champion) = 'string'
      and v_champion #>> '{}' not in ('a', 'b') then return jsonb_build_array(v_champion); end if;
    return v_slots;
  end if;

  if v_count >= 2 then
    v_semis := v_rounds->(v_count - 2);
    if jsonb_typeof(v_semis) = 'array' then
      for v_match in select value from jsonb_array_elements(v_semis) loop
        if jsonb_typeof(v_match) = 'object' and v_match->>'status' = 'done'
          and v_match->>'winner' in ('a', 'b')
          and jsonb_typeof(v_match->'a') <> 'null' and jsonb_typeof(v_match->'b') <> 'null' then
          v_slot := v_match->(case when v_match->>'winner' = 'a' then 'b' else 'a' end);
          if v_slot is not null and jsonb_typeof(v_slot) <> 'null' then
            v_slots := v_slots || jsonb_build_array(v_slot);
          end if;
        end if;
      end loop;
    end if;
  end if;
  return v_slots;
end;
$$;

-- One row per account and finished tournament. place=0 means participation only;
-- the best place wins if legacy data contains duplicate approved applications.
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
    select a.* from public.accounts a
    where a.student_id is not null or lower(a.login) not in (
      'arsentyev.v', 'kudryashov.a', 'lvova.s', 'piterkin.i', 'terentev.l',
      'mikhaylova.a', 'pantilov.i', 'nikolaev.e', 'antonov.s', 'dolgova.v',
      'ilin.m', 'tikhonov.r', 'govorova.m'
    )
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

create or replace function public.sa_recalculate_activity()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.accounts set points = 0, tournaments_participated = 0;
  with totals as (
    select account_login,
      sum(case place when 1 then 3 when 2 then 2 when 3 then 1 else 0 end) as points,
      count(*)::integer as tournament_count
    from public.sa_activity_rows()
    group by account_login
  )
  update public.accounts a
  set points = coalesce(t.points, 0), tournaments_participated = coalesce(t.tournament_count, 0)
  from totals t where lower(a.login) = t.account_login;
end;
$$;

create or replace function public.sa_activity_trigger()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.sa_recalculate_activity();
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists tournaments_activity_recalc on public.tournaments;
create trigger tournaments_activity_recalc after insert or update or delete on public.tournaments
  for each row execute function public.sa_activity_trigger();
drop trigger if exists brackets_activity_recalc on public.brackets;
create trigger brackets_activity_recalc after insert or update or delete on public.brackets
  for each row execute function public.sa_activity_trigger();
drop trigger if exists applications_activity_recalc on public.applications;
create trigger applications_activity_recalc after insert or update or delete on public.applications
  for each row execute function public.sa_activity_trigger();
drop trigger if exists accounts_activity_insert_recalc on public.accounts;
create trigger accounts_activity_insert_recalc after insert on public.accounts
  for each row execute function public.sa_activity_trigger();
drop trigger if exists accounts_activity_login_recalc on public.accounts;
create trigger accounts_activity_login_recalc after update of login, first_name, last_name on public.accounts
  for each row execute function public.sa_activity_trigger();
drop trigger if exists accounts_activity_delete_recalc on public.accounts;
create trigger accounts_activity_delete_recalc after delete on public.accounts
  for each row execute function public.sa_activity_trigger();

revoke all on function public.sa_slot_login(jsonb) from public, anon, authenticated;
revoke all on function public.sa_application_matches_slot(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.sa_place_slots(jsonb, integer) from public, anon, authenticated;
revoke all on function public.sa_activity_rows() from public, anon, authenticated;
revoke all on function public.sa_recalculate_activity() from public, anon, authenticated;
revoke all on function public.sa_activity_trigger() from public, anon, authenticated;

select public.sa_recalculate_activity();
