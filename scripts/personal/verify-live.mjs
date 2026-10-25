// Temporary diagnostics against the explicitly authorized PERSONAL project only.
// Never print fixture codes, tokens, cookie values, service keys, or response bodies.
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('@next/env').loadEnvConfig(process.cwd(), false, { info() {}, error() {} });

const PERSONAL_HOST = 'ycpwnzlezxogktyjuohk.supabase.co';
const APP = 'http://127.0.0.1:3002';
const COOKIE = 'personal_kit_session';
let checks = 0;
function check(condition, label) {
  if (!condition) throw new Error(`검증 실패: ${label}`);
  checks++;
}
const hash = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('hex');
const fixtures = Array.from({ length: 2 }, () => ({ id: randomUUID(), code: `SF${randomBytes(16).toString('hex').toUpperCase()}`, token: secret() }));
const url = new URL(process.env.PERSONAL_SUPABASE_URL || 'https://invalid.invalid');
check(url.protocol === 'https:' && url.hostname === PERSONAL_HOST && url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password && !url.port, '허용된 개인 프로젝트 주소');
const school = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
check(!school || new URL(school).hostname !== PERSONAL_HOST, '학교 프로젝트와 별도');
const serviceKey = process.env.PERSONAL_SUPABASE_SERVICE_KEY;
check(typeof serviceKey === 'string' && serviceKey.length > 20, '개인 서버 키 설정');
check(!process.env.PERSONAL_APP_ORIGIN || process.env.PERSONAL_APP_ORIGIN === APP, '실행 앱 Origin 설정');
const base = url.origin;
async function rest(path, method = 'GET', body, key = serviceKey) {
  // All callers use constants or the locally generated fixture UUIDs.
  const target = new URL(`/rest/v1/${path}`, base);
  check(target.hostname === PERSONAL_HOST, 'REST 대상 프로젝트');
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  return fetch(target, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000), redirect: 'error' });
}
async function app(path, method = 'GET', body, extra = {}) {
  return fetch(`${APP}/api/personal/${path}`, { method, headers: { Origin: APP, 'Content-Type': 'application/json', ...extra }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000), redirect: 'error' });
}
async function readSession(cookie) {
  const response = await app('session', 'GET', undefined, cookie ? { Cookie: cookie } : {});
  check(response.status === 200, '세션 조회 HTTP');
  check(response.headers.get('cache-control')?.includes('no-store'), '세션 캐시 방지');
  return response.json();
}
const telemetry = { firmware: 'personal-1', temperature: 23.4, humidity: 61, soil: 48, light: 72 };
const heartbeat = (device, token, body = telemetry) => app('device/heartbeat', 'POST', body, { Authorization: `Bearer ${token}`, 'x-device-id': device.id });
let failed = false;
let cleanupFailed = false;
let anonymousChecked = false;
try {
  const initial = await readSession();
  check(initial.configured === true && initial.device === null, '연결 서비스 설정 및 무세션');
  const insert = await rest('personal_devices', 'POST', fixtures.map(f => ({ id: f.id, name: '연결 검증용 (실물 아님)', code_hash: hash(f.code), token_hash: hash(f.token) })));
  check(insert.status === 201, '임시 진단 키트 생성');

  const login = await app('session', 'POST', { code: fixtures[0].code });
  check(login.status === 200, '실제 코드 로그인');
  const setCookie = login.headers.get('set-cookie') || '';
  check(new RegExp(`^${COOKIE}=[a-f0-9]{64};`, 'i').test(setCookie), '무작위 세션 쿠키');
  check(/;\s*HttpOnly(?:;|$)/i.test(setCookie), 'HttpOnly 쿠키');
  check(/;\s*SameSite=Strict(?:;|$)/i.test(setCookie), 'SameSite Strict 쿠키');
  check(/;\s*Path=\/api\/personal(?:;|$)/i.test(setCookie), '개인 API 전용 쿠키 경로');
  check(/;\s*Max-Age=2592000(?:;|$)/i.test(setCookie), '30일 쿠키 만료');
  check(!/;\s*Secure(?:;|$)/i.test(setCookie), '로컬 HTTP 쿠키 조건');
  const cookie = setCookie.split(';')[0];
  const sessionToken = cookie.slice(cookie.indexOf('=') + 1);
  let session = await readSession(cookie);
  check(session.device?.id === fixtures[0].id && session.device.name === '연결 검증용 (실물 아님)', '내 진단 키트만 조회');
  check(session.device.lastSeen === null && session.device.telemetry === null, '실물 신호 없는 초기 상태');
  check(!JSON.stringify(session).includes(fixtures[0].code) && !JSON.stringify(session).includes(fixtures[0].token), '기기 비밀 응답 제외');

  const invalid = await heartbeat(fixtures[0], secret());
  check(invalid.status === 401, '틀린 기기 토큰 차단');
  const cross = await heartbeat(fixtures[0], fixtures[1].token);
  check(cross.status === 401, '다른 키트 토큰 교차 접근 차단');
  const otherCross = await heartbeat(fixtures[1], fixtures[0].token);
  check(otherCross.status === 401, '반대 방향 교차 접근 차단');
  const before = Date.now();
  const update = await heartbeat(fixtures[0], fixtures[0].token);
  check(update.status === 200, '인증한 진단 심박 저장');
  session = await readSession(cookie);
  check(session.device?.id === fixtures[0].id, '심박 후 키트 식별 유지');
  check(JSON.stringify(session.device.telemetry) === JSON.stringify(telemetry) || Object.entries(telemetry).every(([k, v]) => session.device.telemetry?.[k] === v), '저장된 센서값 실제 왕복');
  const seen = Date.parse(session.device.lastSeen);
  check(Number.isFinite(seen) && seen >= before - 5000 && seen <= Date.now() + 5000, 'DB의 최신 심박 시각');

  const publishable = process.env.PERSONAL_SUPABASE_ANON_KEY || process.env.PERSONAL_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_PERSONAL_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_PERSONAL_SUPABASE_PUBLISHABLE_KEY;
  if (publishable) {
    for (const table of ['personal_devices', 'personal_sessions', 'personal_rate_limits']) {
      const response = await rest(`${table}?select=*&limit=1`, 'GET', undefined, publishable);
      const denied = await response.json();
      check([401, 403].includes(response.status) && denied.code === '42501', `익명 ${table} 권한 부족으로 접근 거절`);
    }
    for (const [rpc, args] of [
      ['personal_read_session', { p_token_hash: hash(sessionToken) }],
      ['personal_heartbeat', { p_device_id: fixtures[0].id, p_token_hash: hash(fixtures[0].token), p_telemetry: telemetry }],
      ['personal_open_session', { p_code_hash: hash(fixtures[0].code), p_token_hash: hash(secret()), p_bucket: hash(secret()) }],
    ]) {
      const response = await rest(`rpc/${rpc}`, 'POST', args, publishable);
      const denied = await response.json();
      check([401, 403].includes(response.status) && denied.code === '42501', `익명 ${rpc} 권한 부족으로 실행 거절`);
    }
    anonymousChecked = true;
  }

  const logout = await app('session', 'DELETE', undefined, { Cookie: cookie });
  check(logout.status === 200, '세션 로그아웃');
  const removed = logout.headers.get('set-cookie') || '';
  check(removed.startsWith(`${COOKIE}=`) && /;\s*Max-Age=0(?:;|$)/i.test(removed), '브라우저 쿠키 폐기');
  check((await readSession(cookie)).device === null, '폐기된 쿠키 서버 재사용 차단');
  check((await readSession()).device === null, '로그아웃 후 무세션');
} catch (error) {
  failed = true;
  console.error(error instanceof Error && error.message.startsWith('검증 실패:') ? error.message : '검증 실패: 연결 요청 또는 응답 처리 오류 (비밀값 출력 생략)');
} finally {
  // Delete only the two freshly generated UUIDs; FK cascade removes their sessions.
  const filter = `id=in.(${fixtures.map(f => f.id).join(',')})`;
  try {
    const removed = await rest(`personal_devices?${filter}`, 'DELETE');
    check([200, 204].includes(removed.status), '임시 진단 키트 삭제');
    const devices = await rest(`personal_devices?select=id&${filter}`);
    check(devices.status === 200 && (await devices.json()).length === 0, '임시 기기 잔여 없음');
    const sessions = await rest(`personal_sessions?select=device_id&device_id=in.(${fixtures.map(f => f.id).join(',')})`);
    check(sessions.status === 200 && (await sessions.json()).length === 0, '임시 세션 잔여 없음');
  } catch {
    cleanupFailed = true;
    console.error('정리 검증 실패: 생성한 진단 기기와 세션의 삭제 여부를 확인해야 합니다.');
    // UUIDs identify fixtures without exposing credentials, so an operator can clean up safely.
    console.error(`진단 기기 UUID: ${fixtures.map(f => f.id).join(', ')}`);
  }
}
if (failed || cleanupFailed) process.exitCode = 1;
else console.log(`개인 프로젝트 실제 REST·앱 왕복 ${checks}개 확인 완료. 임시 기기·세션 정리 완료. 익명 권한 검사: ${anonymousChecked ? '완료' : '별도 확인 필요 (개인 공개 키 미설정)'}.`);
