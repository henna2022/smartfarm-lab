-- 개인 키트 연결: IP 제한을 전역 제한보다 먼저 본다 (4차 보안 점검, 2026-12-26)
--   전에는 IP 제한에 걸린 요청도 전역 칸(분당 120)을 먼저 올렸다. 한 사람이 형식만 맞는 코드를 분당 120번 넘게 보내면
--   모든 개인 키트 연결이 막혔다. 이제 IP 제한(분당 15)에 걸린 요청은 전역 칸에 세지 않는다.
--   ponytail: IP 를 8개 넘게 쓰면 여전히 전역 칸을 채울 수 있다. 그때는 전역 칸을 없애고 코드 길이(8자)에 맡긴다.
--   함수 이름과 인자는 그대로라 서버 코드는 바꾸지 않는다.
create or replace function public.personal_open_session(p_code_hash text, p_token_hash text, p_bucket text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare d public.personal_devices; n integer; global_n integer;
begin
  delete from public.personal_rate_limits where started_at < now() - interval '10 minutes';
  insert into public.personal_rate_limits values ('ip:' || p_bucket, now(), 1)
    on conflict (bucket) do update set
      attempts = case when personal_rate_limits.started_at < now() - interval '1 minute' then 1 else personal_rate_limits.attempts + 1 end,
      started_at = case when personal_rate_limits.started_at < now() - interval '1 minute' then now() else personal_rate_limits.started_at end
    returning attempts into n;
  if n > 15 then return jsonb_build_object('error', 'rate_limited'); end if;
  insert into public.personal_rate_limits values ('global', now(), 1)
    on conflict (bucket) do update set
      attempts = case when personal_rate_limits.started_at < now() - interval '1 minute' then 1 else personal_rate_limits.attempts + 1 end,
      started_at = case when personal_rate_limits.started_at < now() - interval '1 minute' then now() else personal_rate_limits.started_at end
    returning attempts into global_n;
  if global_n > 120 then return jsonb_build_object('error', 'rate_limited'); end if;
  select * into d from public.personal_devices where code_hash = p_code_hash and not revoked for update;
  if not found then return jsonb_build_object('error', 'invalid_code'); end if;
  delete from public.personal_sessions where expires_at < now();
  insert into public.personal_sessions values (p_token_hash, d.id, now() + interval '30 days');
  return jsonb_build_object('ok', true);
end $$;
