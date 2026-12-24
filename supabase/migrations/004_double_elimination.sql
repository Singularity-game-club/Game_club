-- Singularity Arena — stage 9B: double-elimination bracket storage.
-- Run after 003_students.sql. Existing single-elimination rows keep their data.

alter table public.brackets
  add column if not exists losers_rounds jsonb not null default '[]'::jsonb,
  add column if not exists grand_final jsonb,
  add column if not exists rematch jsonb,
  add column if not exists places jsonb not null default '{}'::jsonb,
  add column if not exists double_elimination boolean not null default false;

create or replace function public.sa_bracket_json(p_tournament_id text)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'tournamentId', tournament_id, 'size', size, 'rounds', rounds,
    'champion', champion, 'generatedAt', generated_at,
    'losersRounds', coalesce(losers_rounds, '[]'::jsonb),
    'grandFinal', grand_final, 'rematch', rematch,
    'places', coalesce(places, '{}'::jsonb),
    'doubleElimination', coalesce(double_elimination, false)
  ) from public.brackets where tournament_id = p_tournament_id;
$$;

-- Keep the established validation and admin guard, but persist the complete
-- double-elimination document rather than only its winners rounds.
create or replace function public.sa_save_bracket(p_actor_login text, p_actor_hash text, p_tournament_id text, p_bracket jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_size integer;
  v_generated text;
  v_losers jsonb;
  v_grand jsonb;
  v_rematch jsonb;
  v_places jsonb;
  v_double boolean;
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
  v_losers := coalesce(p_bracket->'losersRounds', p_bracket->'losers_rounds', '[]'::jsonb);
  v_grand := coalesce(p_bracket->'grandFinal', p_bracket->'grand_final');
  v_rematch := coalesce(p_bracket->'rematch');
  v_places := coalesce(p_bracket->'places', '{}'::jsonb);
  v_double := coalesce(
    (p_bracket->>'doubleElimination')::boolean,
    (p_bracket->>'double_elimination')::boolean,
    false
  );
  insert into public.brackets(
    tournament_id, size, rounds, champion, generated_at,
    losers_rounds, grand_final, rematch, places, double_elimination
  ) values (
    p_tournament_id, v_size, p_bracket->'rounds', p_bracket->'champion', v_generated::timestamptz,
    v_losers, v_grand, v_rematch, v_places, v_double
  ) on conflict (tournament_id) do update set
    size = excluded.size, rounds = excluded.rounds, champion = excluded.champion,
    generated_at = excluded.generated_at, losers_rounds = excluded.losers_rounds,
    grand_final = excluded.grand_final, rematch = excluded.rematch,
    places = excluded.places, double_elimination = excluded.double_elimination;
  return public.sa_bracket_json(p_tournament_id);
end;
$$;

-- Account edits predate the double-bracket columns. Keep every JSON branch in
-- sync as well as the legacy rounds/champion updated by sa_update_account.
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
    update public.brackets set
      rounds = public.sa_sync_bracket_json(rounds, old.login, new.login, v_account),
      champion = public.sa_sync_bracket_json(champion, old.login, new.login, v_account),
      losers_rounds = public.sa_sync_bracket_json(losers_rounds, old.login, new.login, v_account),
      grand_final = public.sa_sync_bracket_json(grand_final, old.login, new.login, v_account),
      rematch = public.sa_sync_bracket_json(rematch, old.login, new.login, v_account),
      places = public.sa_sync_bracket_json(places, old.login, new.login, v_account);
  end if;
  return new;
end;
$$;

drop trigger if exists brackets_account_identity_sync on public.accounts;
create trigger brackets_account_identity_sync after update of login, first_name, last_name, grade on public.accounts
  for each row execute function public.sa_sync_double_account_identity();
revoke all on function public.sa_sync_double_account_identity() from public, anon, authenticated;
