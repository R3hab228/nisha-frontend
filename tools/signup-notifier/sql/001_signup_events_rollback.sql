begin;
drop trigger if exists trg_log_signup_event on public.profiles;
drop function if exists public.get_signup_events(text, bigint);
drop function if exists public.log_signup_event();
drop table if exists public.signup_notifier_config;
drop table if exists public.signup_events;
commit;
