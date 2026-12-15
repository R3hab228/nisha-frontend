-- Уведомление о новых регистрациях: ТОЛЬКО новые объекты, существующие таблицы/триггеры/RLS не меняются.
-- Применять вручную (Supabase SQL Editor) после подтверждения владельца.
-- Откат: sql/001_signup_events_rollback.sql

begin;

-- 1. Журнал регистраций: только безопасные поля, email маскирован.
create table if not exists public.signup_events (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id    uuid,
  username   text,
  email_mask text,
  provider   text
);
create index if not exists signup_events_created_at_idx on public.signup_events (created_at);

alter table public.signup_events enable row level security;
-- Политик нет намеренно: напрямую таблицу не читает никто, кроме владельца БД и функции ниже.
revoke all on table public.signup_events from anon, authenticated;

-- 2. Хэш токена ноутбука (сам токен в БД не хранится).
create table if not exists public.signup_notifier_config (
  singleton  boolean primary key default true check (singleton),
  token_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.signup_notifier_config enable row level security;
revoke all on table public.signup_notifier_config from anon, authenticated;

-- 3. Триггер на public.profiles (строка создаётся при каждой регистрации через handle_new_user).
--    Любая ошибка внутри только пишет WARNING и НЕ ломает регистрацию.
create or replace function public.log_signup_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_provider text;
  v_mask text;
begin
  begin
    select u.email, coalesce(u.raw_app_meta_data->>'provider', 'email')
      into v_email, v_provider
      from auth.users u where u.id = new.id;

    if v_email is not null and position('@' in v_email) > 1 then
      v_mask := left(v_email, 1) || '***' || substring(v_email from position('@' in v_email));
    end if;

    insert into public.signup_events (user_id, username, email_mask, provider)
    values (new.id, left(new.username, 60), v_mask, v_provider);

    delete from public.signup_events where created_at < now() - interval '30 days';
  exception when others then
    raise warning 'log_signup_event failed: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.log_signup_event() from public, anon, authenticated;

drop trigger if exists trg_log_signup_event on public.profiles;
create trigger trg_log_signup_event
  after insert on public.profiles
  for each row execute function public.log_signup_event();

-- 4. RPC для скрипта: проверяет токен, отдаёт новые события.
--    p_after = null -> только "точка отсчёта" (latest_id), события не возвращаются.
create or replace function public.get_signup_events(p_token text, p_after bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $$
declare
  v_hash text;
  v_latest bigint;
  v_events jsonb;
begin
  select token_hash into v_hash from public.signup_notifier_config where singleton;
  if v_hash is null or p_token is null or length(p_token) < 32
     or encode(sha256(convert_to(p_token, 'UTF8')), 'hex') <> v_hash then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select coalesce(max(id), 0) into v_latest from public.signup_events;

  if p_after is null then
    return jsonb_build_object('latest_id', v_latest, 'events', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(e order by e.id), '[]'::jsonb) into v_events
  from (
    select id, created_at, username, email_mask, provider
    from public.signup_events
    where id > p_after
    order by id
    limit 20
  ) e;

  return jsonb_build_object('latest_id', v_latest, 'events', v_events);
end;
$$;
revoke all on function public.get_signup_events(text, bigint) from public;
grant execute on function public.get_signup_events(text, bigint) to anon, authenticated;

commit;

-- ШАГ 2 (отдельно, после миграции): записать хэш токена, который покажет
--   python notifier.py --make-token
-- insert into public.signup_notifier_config (token_hash) values ('<ХЭШ>')
--   on conflict (singleton) do update set token_hash = excluded.token_hash, updated_at = now();
