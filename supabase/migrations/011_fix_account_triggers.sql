-- Stage 9 v2: key every UPDATE in the accounts trigger call chain.
-- Run after 006_simple_registration.sql.
--
-- sa_activity_trigger delegates to sa_recalculate_activity. The recalculation
-- is rewritten as one keyed UPDATE instead of an unqualified reset followed by
-- a second UPDATE. The final values are the same: accounts without activity
-- rows receive zeroes, and accounts with activity rows receive their totals.

create or replace function public.sa_activity_trigger()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.sa_recalculate_activity();
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.sa_recalculate_activity()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  with totals as (
    select account_login,
      sum(case place when 1 then 3 when 2 then 2 when 3 then 1 else 0 end) as points,
      count(*)::integer as tournament_count
    from public.sa_activity_rows()
    group by account_login
  ),
  account_values as (
    select a.login,
      coalesce(t.points, 0)::integer as points,
      coalesce(t.tournament_count, 0)::integer as tournaments_participated
    from public.accounts a
    left join totals t on lower(a.login) = t.account_login
  )
  update public.accounts a
  set points = av.points,
      tournaments_participated = av.tournaments_participated
  from account_values av
  where a.login = av.login;
end;
$$;

-- The roster trigger already has a deliberate WHERE clause: only applications
-- whose roster contains the old login or old display name are updated. Keep
-- that row selection so other applications and historical rows are untouched.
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

-- This function contains guards only; it has no UPDATE or DELETE statement.
-- Keep the team/application protections intact while recreating it with the
-- same security definer and fixed search_path contract.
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

-- An account trigger does not have a tournament_id in NEW/OLD. Select the
-- affected brackets by their JSON account reference first, then update them by
-- their primary key. This avoids an unqualified UPDATE of every bracket while
-- retaining synchronization of winners, losers, grand final, rematch and places.
create or replace function public.sa_sync_double_account_identity()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_account jsonb;
begin
  if new.login is distinct from old.login
    or new.first_name is distinct from old.first_name
    or new.last_name is distinct from old.last_name
    or new.grade is distinct from old.grade then
    v_account := jsonb_build_object(
      'login', new.login, 'firstName', new.first_name,
      'lastName', new.last_name, 'grade', new.grade
    );
    with affected_brackets as (
      select b2.tournament_id
      from public.brackets b2
      where public.sa_json_references_login(to_jsonb(b2), old.login)
    )
    update public.brackets b
    set rounds = public.sa_sync_bracket_json(b.rounds, old.login, new.login, v_account),
      champion = public.sa_sync_bracket_json(b.champion, old.login, new.login, v_account),
      losers_rounds = public.sa_sync_bracket_json(b.losers_rounds, old.login, new.login, v_account),
      grand_final = public.sa_sync_bracket_json(b.grand_final, old.login, new.login, v_account),
      rematch = public.sa_sync_bracket_json(b.rematch, old.login, new.login, v_account),
      places = public.sa_sync_bracket_json(b.places, old.login, new.login, v_account)
    from affected_brackets ab
    where b.tournament_id = ab.tournament_id;
  end if;
  return new;
end;
$$;

-- Trigger helpers are internal implementation details, not browser RPCs.
revoke all on function public.sa_activity_trigger() from public, anon, authenticated;
revoke all on function public.sa_recalculate_activity() from public, anon, authenticated;
revoke all on function public.sa_sync_application_roster_login() from public, anon, authenticated;
revoke all on function public.sa_account_team_delete_guard() from public, anon, authenticated;
revoke all on function public.sa_sync_double_account_identity() from public, anon, authenticated;

-- Keep derived activity values aligned with the existing historical rows.
select public.sa_recalculate_activity();

notify pgrst, 'reload schema';
