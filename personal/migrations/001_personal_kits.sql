-- Run ONLY in a new personal Supabase project. No school tables are referenced.
begin;
create table public.personal_devices (
  id uuid primary key,
  name text not null default '나의 스마트팜' check (char_length(name) between 1 and 40),
  code_hash text not null unique check (code_hash ~ '^[a-f0-9]{64}$'),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen timestamptz,
  telemetry jsonb
);
create table public.personal_sessions (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  device_id uuid not null references public.personal_devices(id) on delete cascade,
  expires_at timestamptz not null
);
create index personal_sessions_expiry on public.personal_sessions(expires_at);
create table public.personal_rate_limits (
  bucket text primary key,
  started_at timestamptz not null,
  attempts integer not null
);
alter table public.personal_devices enable row level security;
alter table public.personal_sessions enable row level security;
alter table public.personal_rate_limits enable row level security;
-- No anonymous/user policies. Only the server may access these tables.
revoke all on public.personal_devices, public.personal_sessions, public.personal_rate_limits from anon, authenticated;
grant all on public.personal_devices, public.personal_sessions, public.personal_rate_limits to service_role;

create function public.personal_open_session(p_code_hash text, p_token_hash text, p_bucket text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare d public.personal_devices; n integer; global_n integer;
begin
  delete from public.personal_rate_limits where started_at < now() - interval '10 minutes';
  insert into public.personal_rate_limits values ('global', now(), 1)
    on conflict (bucket) do update set
      attempts = case when personal_rate_limits.started_at < now() - interval '1 minute' then 1 else personal_rate_limits.attempts + 1 end,
      started_at = case when personal_rate_limits.started_at < now() - interval '1 minute' then now() else personal_rate_limits.started_at end
    returning attempts into global_n;
  insert into public.personal_rate_limits values ('ip:' || p_bucket, now(), 1)
    on conflict (bucket) do update set
      attempts = case when personal_rate_limits.started_at < now() - interval '1 minute' then 1 else personal_rate_limits.attempts + 1 end,
      started_at = case when personal_rate_limits.started_at < now() - interval '1 minute' then now() else personal_rate_limits.started_at end
    returning attempts into n;
  if n > 15 or global_n > 120 then return jsonb_build_object('error', 'rate_limited'); end if;
  select * into d from public.personal_devices where code_hash = p_code_hash and not revoked for update;
  if not found then return jsonb_build_object('error', 'invalid_code'); end if;
  delete from public.personal_sessions where expires_at < now();
  insert into public.personal_sessions values (p_token_hash, d.id, now() + interval '30 days');
  return jsonb_build_object('ok', true);
end $$;

create function public.personal_read_session(p_token_hash text)
returns jsonb language sql security invoker set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'name', d.name, 'lastSeen', d.last_seen, 'telemetry', d.telemetry)
  from public.personal_sessions s join public.personal_devices d on d.id = s.device_id
  where s.token_hash = p_token_hash and s.expires_at > now() and not d.revoked;
$$;

create function public.personal_heartbeat(p_device_id uuid, p_token_hash text, p_telemetry jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.personal_devices set last_seen = now(), telemetry = p_telemetry
  where id = p_device_id and token_hash = p_token_hash and not revoked;
  return found;
end $$;

revoke all on function public.personal_open_session(text,text,text) from public, anon, authenticated;
revoke all on function public.personal_read_session(text) from public, anon, authenticated;
revoke all on function public.personal_heartbeat(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.personal_open_session(text,text,text) to service_role;
grant execute on function public.personal_read_session(text) to service_role;
grant execute on function public.personal_heartbeat(uuid,text,jsonb) to service_role;
commit;
