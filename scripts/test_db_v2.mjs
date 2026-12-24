// 신버전 스키마(supabase/v2/schema.sql) 권한 시험 — FRD 부록 7 「권한 시험(RLS SQL)」
//   PGlite(진짜 Postgres 를 WASM 으로)에 Supabase 의 역할·auth.uid() 만 흉내 내고 스키마를 올린 뒤,
//   두 기관을 만들어 서로의 행을 읽고 쓸 수 없는지 본다. 실행: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const schema = readFileSync(new URL("../supabase/v2/schema.sql", import.meta.url), "utf8");

// Supabase 가 미리 만들어 두는 것들(역할, auth.users, auth.uid())
const SUPABASE = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
`;
await db.exec(SUPABASE);
await db.exec(schema);

const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b";
const UA = "10000000-0000-0000-0000-00000000000a", UB = "10000000-0000-0000-0000-00000000000b";
const UO = "10000000-0000-0000-0000-0000000000ff";
await db.exec(`
  insert into auth.users values ('${UA}','a@x.kr'),('${UB}','b@x.kr'),('${UO}','o@x.kr');
  insert into public.institutions (id, code, name, room_count) values ('${A}','hana','하나중',25),('${B}','dule','두리초',3);
  insert into public.memberships values ('${UA}','${A}','teacher',now()),('${UB}','${B}','admin',now());
  insert into public.operators values ('${UO}');
  insert into public.devices (id, institution_id, room) values ('hana-00','${A}',0),('hana-01','${A}',1),('hana-26','${A}',null),('dule-01','${B}',1);
`);

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log("  ok  ", name); }
  catch (e) { failed++; console.log("  FAIL", name, "\n       ", e.message); }
}
// 역할을 바꿔 한 묶음 실행(트랜잭션 안에서 set local)
async function as(role, sub, sql, params) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role, sub })]);
    return tx.query(sql, params);
  });
}
const rejects = async (p, re) => { await assert.rejects(p, re); };

console.log("DB 시험(supabase/v2/schema.sql)");

await check("새 키트는 잠긴 채로 생김: 공개 키로 안 보이고 측정값도 못 넣음, 잠금용 행을 지우면 열림", async () => {
  const { rows: locks } = await db.query(`select device_id from public.kit_keys where key_hash = repeat('0', 64) order by device_id`);
  assert.deepEqual(locks.map((r) => r.device_id), ["dule-01", "hana-00", "hana-01", "hana-26"]);
  assert.equal((await as("anon", null, `select id from public.devices`)).rows.length, 0);
  await rejects(as("anon", null, `insert into public.sensor_readings (device_id, soil) values ('hana-01', 50)`), /row-level security/);
  await db.exec(`delete from public.kit_keys where key_hash = repeat('0', 64)`); // 아래 시험은 공개 키 경로를 보려고 푼다
  assert.equal((await as("anon", null, `select id from public.devices`)).rows.length, 4);
});
await check("기관 코드와 다른 키트 이름은 막힘", () =>
  rejects(db.exec(`insert into public.devices (id, institution_id, room) values ('dule-02','${A}',2)`), /institution code/));
await check("방 수를 넘는 방 번호는 막힘(두리초 3방)", () =>
  rejects(db.exec(`insert into public.devices (id, institution_id, room) values ('dule-04','${B}',4)`), /room out of range/));
await check("같은 기관 같은 방에 키트 둘은 막힘", () =>
  rejects(db.exec(`insert into public.devices (id, institution_id, room) values ('hana-02','${A}',1)`), /duplicate|unique/));
await check("기관 코드는 바꿀 수 없음", () =>
  rejects(db.exec(`update public.institutions set code='hanb' where id='${A}'`), /immutable/));

await check("키트: 측정값 INSERT, 기관은 devices 에서 채움", async () => {
  await as("anon", null, `insert into public.sensor_readings (device_id, temp, hum, soil) values ('hana-01', 21.5, 40, 55)`);
  const { rows } = await db.query(`select institution_id from public.sensor_readings where device_id='hana-01'`);
  assert.equal(rows.length, 1); assert.equal(rows[0].institution_id, A);
});
await check("키트: 기관 칸을 직접 보낼 수 없음", () =>
  rejects(as("anon", null, `insert into public.sensor_readings (device_id, institution_id) values ('hana-01','${B}')`), /permission/));
await check("키트: 1초 안 두 번째 측정값은 버림", async () => {
  await as("anon", null, `insert into public.sensor_readings (device_id, soil) values ('hana-01', 60)`);
  const { rows } = await db.query(`select count(*)::int n from public.sensor_readings where device_id='hana-01'`);
  assert.equal(rows[0].n, 1);
});
await check("키트: 측정값을 읽을 수 없음", () =>
  rejects(as("anon", null, `select * from public.sensor_readings`), /permission/));
await check("키트: 펌프를 켤 수 없음(끄기만)", async () => {
  await as("anon", null, `update public.devices set pump_on = true where id='hana-01'`);
  const { rows } = await db.query(`select pump_on from public.devices where id='hana-01'`);
  assert.equal(rows[0].pump_on, false);
});
await check("서버가 켠 펌프에 명령 시각, 키트가 끄면 꺼짐", async () => {
  await db.exec(`update public.devices set pump_on = true where id='hana-01'`);
  let { rows } = await db.query(`select cmd_at from public.devices where id='hana-01'`);
  assert.ok(rows[0].cmd_at);
  await as("anon", null, `update public.devices set pump_on = false where id='hana-01'`);
  ({ rows } = await db.query(`select pump_on from public.devices where id='hana-01'`));
  assert.equal(rows[0].pump_on, false);
});
await check("키트: LED·자동화 칸은 못 씀", () =>
  rejects(as("anon", null, `update public.devices set led_on = true where id='hana-01'`), /permission/));
await check("키트: 창문 칸은 못 씀", () =>
  rejects(as("anon", null, `update public.devices set window_open = true where id='hana-01'`), /permission/));

await check("A 선생님은 A 키트만 봄", async () => {
  const { rows } = await as("authenticated", UA, `select id from public.devices order by id`);
  assert.deepEqual(rows.map((r) => r.id), ["hana-00", "hana-01", "hana-26"]);
});
await check("A 선생님은 B 측정값·기관을 못 봄", async () => {
  await db.exec(`insert into public.sensor_readings (device_id, soil) values ('dule-01', 30)`);
  const r1 = await as("authenticated", UA, `select device_id from public.sensor_readings`);
  assert.deepEqual(r1.rows.map((r) => r.device_id), ["hana-01"]);
  const r2 = await as("authenticated", UA, `select code from public.institutions`);
  assert.deepEqual(r2.rows.map((r) => r.code), ["hana"]);
});
await check("선생님은 키트 명령을 직접 못 씀(서버 API 만)", () =>
  rejects(as("authenticated", UA, `update public.devices set pump_on = true where id='hana-01'`), /permission/));
await check("운영자는 모든 기관을 봄", async () => {
  const { rows } = await as("authenticated", UO, `select code from public.institutions order by code`);
  assert.deepEqual(rows.map((r) => r.code), ["dule", "hana"]);
});
await check("로그인 안 한 사람은 기관 표를 못 봄", () =>
  rejects(as("anon", null, `select * from public.institutions`), /permission/));

await check("점수: 더 높을 때만 덮어씀", async () => {
  const up = (v) => db.exec(`insert into public.room_scores (institution_id, room, val_acc, samples) values ('${A}',1,${v},10)
                             on conflict (institution_id, room) do update set val_acc = excluded.val_acc, samples = excluded.samples`);
  await up(0.8); await up(0.7);
  let { rows } = await db.query(`select val_acc from public.room_scores where institution_id='${A}' and room=1`);
  assert.ok(Math.abs(rows[0].val_acc - 0.8) < 1e-6);
  await up(0.9);
  ({ rows } = await db.query(`select val_acc from public.room_scores where institution_id='${A}' and room=1`));
  assert.ok(Math.abs(rows[0].val_acc - 0.9) < 1e-6);
});
await check("점수: 방 수 밖 방은 막힘", () =>
  rejects(db.exec(`insert into public.battle_scores (institution_id, room, score) values ('${B}',4,10)`), /room out of range/));
await check("B 선생님은 A 점수를 못 봄", async () => {
  const { rows } = await as("authenticated", UB, `select * from public.room_scores`);
  assert.equal(rows.length, 0);
});

await check("준비시간·설문: 선생님 계정으로는 직접 못 씀(쓰기는 서버만)", async () => {
  await rejects(as("authenticated", UA, `insert into public.prep_logs (institution_id, user_id, minutes) values ('${A}','${UA}',30)`), /permission/);
  await rejects(as("authenticated", UA, `insert into public.renewal_surveys (institution_id, user_id, role, intent) values ('${A}','${UA}','teacher',3)`), /permission/);
  await db.exec(`insert into public.prep_logs (institution_id, user_id, minutes) values ('${A}','${UA}',30)`); // 서버가 쓴 행
});
await check("준비 메모·설문: 본인과 운영자만 읽음, 같은 기관 동료는 못 읽음(예전 DB 를 다시 Run 해도)", async () => {
  const UC = "10000000-0000-0000-0000-0000000000c1"; // A 기관의 다른 선생님
  await db.exec(`insert into auth.users values ('${UC}','c@x.kr');
                 insert into public.memberships (user_id, institution_id, role) values ('${UC}','${A}','teacher')`);
  await db.exec(`insert into public.renewal_surveys (institution_id, user_id, role, intent) values ('${A}','${UA}','teacher',3)`);
  // 2026-11-21 전에 만든 DB 에는 선생님 직접 쓰기·문항 응답 읽기 권한과 정책이 남아 있다. 스키마를 다시 Run 하면 닫혀야 한다
  await db.exec(`grant insert (institution_id, user_id, log_date, minutes, note, parts), update (minutes, note, parts) on public.prep_logs to authenticated;
                 grant insert (institution_id, user_id, role, intent, reason) on public.renewal_surveys to authenticated;
                 grant select on public.assessments to authenticated;
                 create policy self_insert on public.prep_logs for insert to authenticated with check (user_id = auth.uid());
                 create policy self_update on public.prep_logs for update to authenticated using (user_id = auth.uid());
                 create policy self_insert on public.renewal_surveys for insert to authenticated with check (user_id = auth.uid());
                 create policy member_select on public.assessments for select to authenticated using (public.is_member(institution_id))`);
  await as("authenticated", UA, `select * from public.assessments`); // 옛 DB 에서는 읽힌다
  // 2026-11-11 전에 만든 DB 에는 기관 전체 읽기 정책이 남아 있다. 스키마를 다시 Run 하면 지워져야 한다
  for (const t of ["prep_logs", "renewal_surveys"]) {
    await db.exec(`create policy member_select on public.${t} for select to authenticated using (public.is_member(institution_id) or public.is_operator())`);
  }
  await db.exec(schema);
  const seen = async (user, t) => (await as("authenticated", user, `select user_id from public.${t}`)).rows.length;
  for (const t of ["prep_logs", "renewal_surveys"]) {
    assert.deepEqual([await seen(UA, t), await seen(UC, t), await seen(UB, t), await seen(UO, t)], [1, 0, 0, 1], t);
  }
  // 다시 Run 한 뒤에는 옛 직접 권한이 모두 닫힌다
  await rejects(as("authenticated", UA, `update public.prep_logs set minutes = 45 where user_id = '${UA}'`), /permission/);
  await rejects(as("authenticated", UA, `insert into public.prep_logs (institution_id, user_id, log_date, minutes) values ('${A}','${UA}','2027-01-02',5)`), /permission/);
  await rejects(as("authenticated", UA, `insert into public.renewal_surveys (institution_id, user_id, role, intent) values ('${A}','${UA}','teacher',4)`), /permission/);
  await rejects(as("authenticated", UA, `select * from public.assessments`), /permission/);
  await db.exec(`delete from public.memberships where user_id='${UC}'; delete from auth.users where id='${UC}'`);
});

await check("요청 제한: 상한 2, 세 번째에 걸림, 다른 키는 따로", async () => {
  const hit = async (k) => (await db.query(`select public.rate_limit($1, 60, 2) v`, [k])).rows[0].v;
  assert.deepEqual([await hit("t:1"), await hit("t:1"), await hit("t:1")], [false, false, true]);
  assert.equal(await hit("t:2"), false);
});
await check("요청 제한 함수는 키트·선생님이 못 부름", async () => {
  await rejects(as("anon", null, `select public.rate_limit('x', 60, 1)`), /permission/);
  await rejects(as("authenticated", UA, `select public.rate_limit('x', 60, 1)`), /permission/);
});
await check("2분 지난 명령 정리", async () => {
  await db.exec(`update public.devices set probe_pin = 23 where id='dule-01'`);
  await db.exec(`alter table public.devices disable trigger devices_guard;
                 update public.devices set cmd_at = now() - interval '3 minutes' where id='dule-01';
                 alter table public.devices enable trigger devices_guard;`);
  const { rows } = await db.query(`select public.expire_device_commands() n`);
  assert.equal(rows[0].n, 1);
});
await check("남은 펌프 명령은 탐구 명령이 와도 2분 뒤 정리", async () => {
  await db.exec(`alter table public.devices disable trigger devices_guard;
                 update public.devices set pump_on = true, cmd_at = now() - interval '3 minutes' where id='hana-01';
                 alter table public.devices enable trigger devices_guard;
                 update public.devices set probe_pin = 18 where id='hana-01';`);
  const { rows } = await db.query(`select public.expire_device_commands() n`);
  assert.equal(rows[0].n, 1);
});
await check("키트 교체: 새 방 자리의 키트는 예비로, 둘 다 자동화·명령 꺼짐", async () => {
  await db.exec(`update public.devices set auto_on = true, led_on = true, window_open = true where id in ('hana-01','hana-26')`);
  await db.query(`select public.assign_kit('hana-26', 1)`);
  const { rows } = await db.query(`select id, room, auto_on, led_on, window_open from public.devices where id in ('hana-01','hana-26') order by id`);
  assert.deepEqual(rows, [
    { id: "hana-01", room: null, auto_on: false, led_on: false, window_open: false },
    { id: "hana-26", room: 1, auto_on: false, led_on: false, window_open: false },
  ]);
  await db.query(`select public.assign_kit('hana-01', 1)`); // 되돌려 두기
  await rejects(as("authenticated", UA, `select public.assign_kit('hana-01', 2)`), /permission/);
});
// ━━━ R3 나머지(feat/r3-rest) ━━━
const UN = "10000000-0000-0000-0000-0000000000c1", UA2 = "10000000-0000-0000-0000-0000000000a2";
await db.exec(`insert into auth.users values ('${UN}','new@x.kr'),('${UA2}','a2@x.kr')`);

await check("AD_01 마지막 담당자는 내보낼 수 없음(두리초 담당자 한 명)", () =>
  rejects(db.exec(`delete from public.memberships where user_id='${UB}' and institution_id='${B}'`), /last admin/));
await check("AD_01 마지막 담당자를 선생님으로 낮출 수 없음", () =>
  rejects(db.exec(`update public.memberships set role='teacher' where user_id='${UB}' and institution_id='${B}'`), /last admin/));
await check("AD_01 담당자가 둘이면 한 명은 내보낼 수 있고, 선생님은 언제든", async () => {
  await db.exec(`insert into public.memberships (user_id, institution_id, role) values ('${UA2}','${B}','admin'),('${UA}','${B}','teacher')`);
  await db.exec(`delete from public.memberships where user_id='${UA}' and institution_id='${B}'`);
  await db.exec(`delete from public.memberships where user_id='${UA2}' and institution_id='${B}'`);
  const { rows } = await db.query(`select user_id from public.memberships where institution_id='${B}'`);
  assert.deepEqual(rows.map((r) => r.user_id), [UB]);
});
await check("AD_01 기관을 지우면 마지막 담당자 소속도 함께 지워짐(cascade 는 막지 않음)", async () => {
  await db.exec(`insert into public.institutions (id, code, name) values ('00000000-0000-0000-0000-0000000000ee','temp','임시');
                 insert into public.memberships (user_id, institution_id, role) values ('${UA2}','00000000-0000-0000-0000-0000000000ee','admin');
                 delete from public.institutions where id='00000000-0000-0000-0000-0000000000ee';`);
  const { rows } = await db.query(`select count(*)::int n from public.memberships where user_id='${UA2}'`);
  assert.equal(rows[0].n, 0);
});
await check("FR-R3-04 같은 기관·이메일에 기다리는 초대는 하나", async () => {
  await db.exec(`insert into public.invitations (institution_id, email, role, token_hash) values ('${A}','new@x.kr','teacher','h1')`);
  await rejects(db.exec(`insert into public.invitations (institution_id, email, role, token_hash) values ('${A}','new@x.kr','admin','h2')`), /duplicate|unique/);
});
await check("FR-R3-04 초대 수락: 해시·이메일(대소문자 무시)이 맞으면 소속이 생기고 한 번만 쓰임", async () => {
  const acc = async (h, u, e) => (await db.query(`select public.accept_invitation($1, $2, $3) id`, [h, u, e])).rows[0].id;
  assert.equal(await acc("h1", UN, "other@x.kr"), null); // 다른 이메일
  assert.equal(await acc("h1", UN, "NEW@x.kr"), A);
  assert.equal(await acc("h1", UN, "new@x.kr"), null); // 두 번째
  const { rows } = await db.query(`select role from public.memberships where user_id='${UN}' and institution_id='${A}'`);
  assert.deepEqual(rows, [{ role: "teacher" }]);
});
await check("FR-R3-04 7일 지난 초대는 수락 안 됨", async () => {
  await db.exec(`insert into public.invitations (institution_id, email, role, token_hash, expires_at) values ('${B}','new@x.kr','teacher','h3', now() - interval '1 minute')`);
  const { rows } = await db.query(`select public.accept_invitation('h3', '${UN}', 'new@x.kr') id`);
  assert.equal(rows[0].id, null);
});
await check("A-01 초대·소속 목록 함수와 초대 표는 서버만(키트·선생님·담당자 ×)", async () => {
  const { rows } = await db.query(`select email, role from public.institution_members('${B}')`);
  assert.deepEqual(rows, [{ email: "b@x.kr", role: "admin" }]);
  await rejects(as("authenticated", UB, `select * from public.institution_members('${B}')`), /permission/);
  await rejects(as("authenticated", UB, `select * from public.invitations`), /permission/);
  await rejects(as("authenticated", UN, `select public.accept_invitation('h1', '${UN}', 'new@x.kr')`), /permission/);
  await rejects(as("anon", null, `select public.accept_invitation('h1', '${UN}', 'new@x.kr')`), /permission/);
});

await check("TC_07 물 주기: 서버가 켜면 pump_at, 55초 안 두 번째 조건부 PATCH 는 0행", async () => {
  await db.exec(`insert into public.devices (id, institution_id, room) values ('dule-02','${B}',2);
                 delete from public.kit_keys where device_id='dule-02'`); // 공개 키 경로 시험용으로 잠금을 푼다
  const water = () => db.query(`update public.devices set pump_on = true where id='dule-02'
                                and (pump_at is null or pump_at < now() - interval '55 seconds') returning pump_at`);
  const first = await water();
  assert.equal(first.rows.length, 1); assert.ok(first.rows[0].pump_at);
  await db.exec(`update public.devices set pump_on = false where id='dule-02'`); // 키트가 끔
  assert.equal((await water()).rows.length, 0);
});
await check("TC_07 23번 탐구 직후에도 물 주기는 쿨다운(키트가 탐구 펄스도 급수로 셈)", async () => {
  await db.exec(`insert into public.devices (id, institution_id, room) values ('dule-03','${B}',3);
                 delete from public.kit_keys where device_id='dule-03';
                 update public.devices set probe_pin = 23 where id='dule-03'`);
  const { rows } = await db.query(`update public.devices set pump_on = true where id='dule-03'
                                   and (pump_at is null or pump_at < now() - interval '55 seconds') returning id`);
  assert.equal(rows.length, 0);
});

await check("P1 키트 키 표는 키트·선생님이 못 읽음", async () => {
  await db.exec(`insert into public.kit_keys (device_id, key_hash) values ('dule-01', repeat('a', 64))`);
  await rejects(as("anon", null, `select * from public.kit_keys`), /permission/);
  await rejects(as("authenticated", UB, `select * from public.kit_keys`), /permission/);
});
await check("P1 키 해시는 SHA-256 16진 64자만", () =>
  rejects(db.exec(`insert into public.kit_keys (device_id, key_hash) values ('dule-02', 'plain-secret')`), /check/));
await check("P1 키가 있는 키트는 공개 키로 측정값을 못 넣음", async () => {
  // 1초 안 중복으로 조용히 버려지면 정책까지 가지 않으므로 앞 행을 1분 전으로 민다
  await db.exec(`update public.sensor_readings set created_at = now() - interval '1 minute' where device_id='dule-01'`);
  await rejects(as("anon", null, `insert into public.sensor_readings (device_id, soil) values ('dule-01', 30)`), /row-level security/);
});
await check("P1 키가 있는 키트는 공개 키 목록에서 빠지고 명령도 못 끔, 키 없는 키트는 그대로", async () => {
  await db.exec(`update public.devices set pump_on = true where id='dule-01'`);
  const { rows } = await as("anon", null, `select id from public.devices where institution_id='${B}' order by id`);
  assert.deepEqual(rows.map((r) => r.id), ["dule-02", "dule-03"]);
  await as("anon", null, `update public.devices set pump_on = false where id='dule-01'`);
  const after = await db.query(`select pump_on from public.devices where id='dule-01'`);
  assert.equal(after.rows[0].pump_on, true);
  await as("anon", null, `insert into public.sensor_readings (device_id, soil) values ('dule-02', 30)`);
});
await check("P1 선생님은 키가 있어도 자기 기관 키트를 그대로 봄", async () => {
  const { rows } = await as("authenticated", UB, `select id from public.devices order by id`);
  assert.deepEqual(rows.map((r) => r.id), ["dule-01", "dule-02", "dule-03"]);
});

// 새 화면 API: 진행·현황·흙 수분 흐름
await db.exec(`insert into public.room_progress (institution_id, room, session_date, at, at_since)
               values ('${A}',1,'2026-11-03','weather','2026-11-03T00:00:00Z')`);
await check("진행: 다른 기관 선생님에게는 0행, 같은 기관에는 보임", async () => {
  assert.equal((await as("authenticated", UB, `select * from public.room_progress`)).rows.length, 0);
  const { rows } = await as("authenticated", UA, `select room, at from public.room_progress`);
  assert.deepEqual(rows, [{ room: 1, at: "weather" }]);
});
await check("진행: anon 은 읽기·쓰기 불가, 선생님도 직접 쓰기 불가", async () => {
  await rejects(as("anon", null, `select * from public.room_progress`), /permission/);
  await rejects(as("anon", null, `insert into public.room_progress (institution_id, room, session_date, at) values ('${A}',2,current_date,'hub')`), /permission/);
  await rejects(as("authenticated", UA, `update public.room_progress set at='hub'`), /permission/);
});
await check("진행: 기관 방 수 밖과 시연 방은 저장 불가", async () => {
  for (const room of [0, 4]) {
    await rejects(db.exec(`insert into public.room_progress (institution_id, room, session_date, at) values ('${B}',${room},current_date,'hub')`), /room out of range/);
  }
});
await check("진행: 화면이 같으면 at_since 유지, 바뀌면 현재 시각, updated_at 은 매번 현재 시각", async () => {
  const same = await db.query(`update public.room_progress set weather=true, at_since=now(), updated_at='2000-01-01'
                               where institution_id='${A}' returning at_since, updated_at=now() as updated`);
  assert.equal(new Date(same.rows[0].at_since).toISOString(), "2026-11-03T00:00:00.000Z");
  assert.equal(same.rows[0].updated, true);
  const changed = await db.query(`update public.room_progress set at='ai', at_since='2000-01-01'
                                  where institution_id='${A}' returning at_since=now() as changed, updated_at=now() as updated`);
  assert.deepEqual(changed.rows, [{ changed: true, updated: true }]);
});

// 측정값은 실제 키트 쓰기 때 서버 시각으로 찍힌다. 집계 시험만 과거 값을 직접 넣는다
await db.exec(`
  alter table public.sensor_readings disable trigger sensor_readings_stamp;
  delete from public.sensor_readings;
  insert into public.sensor_readings (device_id, institution_id, created_at, soil, temp, hum, light, pump_ran) values
    ('hana-01','${A}','2026-11-02T23:59:00Z',90,90,90,90,true),
    ('hana-01','${A}','2026-11-03T00:01:00Z',20,20,40,10,false),
    ('hana-01','${A}','2026-11-03T00:15:00Z',40,24,60,30,true),
    ('hana-01','${A}','2026-11-03T00:31:00Z',null,26,null,50,false),
    ('hana-00','${A}','2026-11-03T00:05:00Z',10,10,20,40,false),
    ('dule-01','${B}','2026-11-03T00:10:00Z',100,100,100,100,true);
  alter table public.sensor_readings enable trigger sensor_readings_stamp;
`);
await check("latest_readings: 기관 안 키트마다 최근 한 행, 시연 키트·null 값 유지", async () => {
  const { rows } = await as("service_role", null, `select * from public.latest_readings('${A}')`);
  assert.deepEqual(rows.map((r) => ({ ...r, temp: Number(r.temp), hum: r.hum === null ? null : Number(r.hum), created_at: new Date(r.created_at).toISOString() })), [
    { device_id: "hana-00", temp: 10, hum: 20, soil: 10, light: 40, created_at: "2026-11-03T00:05:00.000Z" },
    { device_id: "hana-01", temp: 26, hum: null, soil: null, light: 50, created_at: "2026-11-03T00:31:00.000Z" },
  ]);
});
await check("reading_series: 기관·since 필터, 30분 평균·급수 합집합·시각 순서", async () => {
  const { rows } = await as("service_role", null, `select * from public.reading_series('${A}', '2026-11-03T00:00:00Z', 1800)`);
  const n = (v) => v === null ? null : Number(v);
  assert.deepEqual(rows.map((r) => ({ ...r, bucket: new Date(r.bucket).toISOString(), soil: n(r.soil), temp: n(r.temp), hum: n(r.hum) })), [
    { device_id: "hana-00", bucket: "2026-11-03T00:00:00.000Z", soil: 10, temp: 10, hum: 20, pump_ran: false },
    { device_id: "hana-01", bucket: "2026-11-03T00:00:00.000Z", soil: 30, temp: 22, hum: 50, pump_ran: true },
    { device_id: "hana-01", bucket: "2026-11-03T00:30:00.000Z", soil: null, temp: 26, hum: null, pump_ran: false },
  ]);
});
await check("측정값 집계 RPC 는 anon·authenticated 가 실행 불가", async () => {
  for (const role of ["anon", "authenticated"]) {
    await rejects(as(role, UA, `select * from public.latest_readings('${A}')`), /permission/);
    await rejects(as(role, UA, `select * from public.reading_series('${A}', now(), 1800)`), /permission/);
  }
});

await check("측정값 솎기: 3시간 지난 값은 30분마다 하나만 남기되 물 준 기록은 남김", async () => {
  await db.exec(`
    alter table public.sensor_readings disable trigger sensor_readings_stamp;
    delete from public.sensor_readings where device_id = 'hana-01';
    insert into public.sensor_readings (device_id, institution_id, created_at, soil, pump_ran) values
      ('hana-01','${A}', to_timestamp(floor(extract(epoch from now() - interval '5 hours') / 1800) * 1800 + 600), 40, false),
      ('hana-01','${A}', to_timestamp(floor(extract(epoch from now() - interval '5 hours') / 1800) * 1800 + 700), 41, true),
      ('hana-01','${A}', now(), 42, false);
    alter table public.sensor_readings enable trigger sensor_readings_stamp;
  `);
  await db.query(`select public.prune_sensor_readings()`);
  const { rows } = await db.query(`select soil from public.sensor_readings where device_id = 'hana-01' order by created_at`);
  assert.deepEqual(rows.map((r) => r.soil), [41, 42]);
});
// ━━━ R4 사전·사후 문항 ━━━
const ans = (n) => JSON.stringify(Array.from({ length: n }, () => 0));
const addAssess = (inst, room, phase, run = 1, day = "2027-04-10") =>
  db.exec(`insert into public.assessments (institution_id, room, session_date, run, phase, answers, correct, total)
           values ('${inst}', ${room}, '${day}', ${run}, '${phase}', '${ans(8)}', 3, 8)`);
await check("문항: 같은 회차 같은 방·날짜·단계는 한 번만, 회차가 다르면 또 받음", async () => {
  await addAssess(A, 1, "pre");
  await rejects(addAssess(A, 1, "pre"), /duplicate|unique/);
  await addAssess(A, 1, "post");
  await addAssess(A, 1, "pre", 2);
});
await check("문항: 답 칸 수는 문항 수와 같아야 함", () =>
  rejects(db.exec(`insert into public.assessments (institution_id, room, session_date, phase, answers, correct, total)
                   values ('${A}', 2, '2027-04-10', 'pre', '${ans(7)}', 3, 8)`), /assessments_answers_len/));
await check("문항: 응답 원본은 서버만 읽음(선생님 계정·학생 키 모두 읽기·쓰기 막힘)", async () => {
  await rejects(as("authenticated", UB, `select * from public.assessments`), /permission/);
  await rejects(as("authenticated", UA, `select * from public.assessments`), /permission/); // 5쌍 미만 숨김을 건너뛰지 못하게
  assert.ok((await db.query(`select 1 from public.assessments where institution_id='${A}'`)).rows.length >= 3);
  await rejects(as("anon", null, `select * from public.assessments`), /permission/);
  await rejects(as("anon", null, `insert into public.assessments (institution_id, room, session_date, phase, answers, correct, total)
                                  values ('${A}', 3, '2027-04-10', 'pre', '${ans(8)}', 8, 8)`), /permission/);
  await rejects(as("authenticated", UA, `insert into public.assessments (institution_id, room, session_date, phase, answers, correct, total)
                                         values ('${A}', 3, '2027-04-10', 'pre', '${ans(8)}', 8, 8)`), /permission/);
});
await check("문항 회차: bump_assess_run 이 1 늘림, 서버 전용", async () => {
  const before = (await db.query(`select assess_run from public.institutions where id = '${A}'`)).rows[0].assess_run;
  const { rows } = await as("service_role", null, `select public.bump_assess_run('${A}') v`);
  assert.equal(rows[0].v, before + 1);
  assert.equal((await db.query(`select assess_run from public.institutions where id = '${B}'`)).rows[0].assess_run, 1);
  for (const role of ["anon", "authenticated"]) await rejects(as(role, UA, `select public.bump_assess_run('${A}')`), /permission/);
});
await check("문항 보관: 수집 학년도가 끝나고 1년 지난 응답만 지움(2027학년도 → 2029-03-01)", async () => {
  await db.exec(`delete from public.assessments`);
  await addAssess(A, 1, "pre", 1, "2027-03-02");   // 2027학년도 첫날 무렵
  await addAssess(A, 2, "pre", 1, "2028-02-28");   // 2027학년도 끝
  await addAssess(A, 3, "pre", 1, "2028-03-02");   // 2028학년도
  const left = async () => (await db.query(`select room from public.assessments order by room`)).rows.map((r) => r.room);
  assert.equal((await db.query(`select public.prune_assessments('2029-02-28') n`)).rows[0].n, 0);
  assert.deepEqual(await left(), [1, 2, 3]);
  assert.equal((await db.query(`select public.prune_assessments('2029-03-01') n`)).rows[0].n, 2);
  assert.deepEqual(await left(), [3]);
  await rejects(as("authenticated", UA, `select public.prune_assessments()`), /permission/);
});
await check("준비시간 항목: parts 는 객체만", async () => {
  await db.exec(`update public.prep_logs set parts = '{"read":20,"kit":10}' where user_id = '${UA}'`);
  await rejects(db.exec(`update public.prep_logs set parts = '[1,2]' where user_id = '${UA}'`), /check/);
});
await check("옛 DB(R4 칸 없는 assessments)에 다시 Run 하면 회차·문항 세트 칸과 새 고유 키가 생김", async () => {
  const old = new PGlite();
  await old.exec(SUPABASE);
  await old.exec(`
    create table public.institutions (id uuid primary key, code text not null unique, name text not null, crop_id text not null default 'strawberry',
      room_count int not null default 25, tune_minutes int not null default 5, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
    insert into public.institutions (id, code, name) values ('${A}', 'hana', '하나중');
    create table public.assessments (id bigint generated always as identity primary key, institution_id uuid not null references public.institutions (id) on delete cascade,
      room int not null check (room between 1 and 40), session_date date not null, phase text not null check (phase in ('pre', 'post')),
      answers jsonb not null, correct int not null check (correct >= 0), total int not null check (total > 0 and correct <= total),
      created_at timestamptz not null default now(), unique (institution_id, room, session_date, phase));
    insert into public.assessments (institution_id, room, session_date, phase, answers, correct, total) values ('${A}', 1, '2027-04-10', 'pre', '${ans(8)}', 2, 8);
    create table public.room_progress (institution_id uuid not null references public.institutions (id) on delete cascade, room int not null,
      session_date date not null, weather boolean not null default false, ai boolean not null default false, sensor boolean not null default false,
      auto boolean not null default false, at text not null, at_since timestamptz not null default now(), trial text,
      updated_at timestamptz not null default now(), primary key (institution_id, room, session_date));
    insert into public.room_progress (institution_id, room, session_date, at) values ('${A}', 1, '2027-04-10', 'hub');
  `);
  await old.exec(schema);
  const { rows } = await old.query(`select run, item_set from public.assessments`);
  assert.deepEqual(rows, [{ run: 1, item_set: "r4-v1" }]);
  assert.equal((await old.query(`select assess_run from public.institutions`)).rows[0].assess_run, 1);
  await old.exec(`insert into public.assessments (institution_id, room, session_date, run, phase, answers, correct, total) values ('${A}', 1, '2027-04-10', 2, 'pre', '${ans(8)}', 2, 8)`);
  await rejects(old.exec(`insert into public.assessments (institution_id, room, session_date, run, phase, answers, correct, total) values ('${A}', 1, '2027-04-10', 2, 'pre', '${ans(8)}', 2, 8)`), /duplicate|unique/);
  assert.deepEqual((await old.query(`select run from public.room_progress`)).rows, [{ run: 0 }], "옛 진행 줄은 회차 모름(0)");
  await old.exec(`insert into public.room_progress (institution_id, room, session_date, at) values ('${A}', 1, '2027-04-10', 'hub')`);
  assert.deepEqual((await old.query(`select run from public.room_progress order by run`)).rows, [{ run: 0 }, { run: 1 }]);
});


// ━━━ 학습 성장(2026-12): 회차·과정 기록 ━━━
const proc = (room, run = 1, day = "2027-04-10") =>
  db.query(`select step, tries, fails, hints, hint_ok, active_sec, kit_sent, kit_ok, done_at is not null done from public.room_process
             where institution_id = '${A}' and room = ${room} and run = ${run} and session_date = '${day}' order by step`).then((r) => r.rows);
const addProc = (room, batch, steps, done = null, run = 1) =>
  as("service_role", null, `select public.add_room_process($1, $2, '2027-04-10', $3, $4, $5::jsonb, $6::text[]) v`,
     [A, room, run, batch, JSON.stringify(steps), done]).then((r) => r.rows[0].v);
await check("과정: 같은 묶음 번호는 한 번만 더하고, 값은 0 이상·상한 안", async () => {
  assert.equal(await addProc(5, "batch-0001", { weather: { tries: 3, hints: 1, sec: 120, fails: { url_key: 2, "BAD KEY": 9, x: "1" } } }), true);
  assert.equal(await addProc(5, "batch-0001", { weather: { tries: 3 } }), false);
  await addProc(5, "batch-0002", { weather: { tries: -4, hints: 999, fails: { url_key: 1 } }, nope: { tries: 1 } });
  const [w] = await proc(5);
  assert.equal(w.step, "weather"); assert.equal(w.tries, 3); assert.equal(w.hints, 200);
  assert.deepEqual(w.fails, { url_key: 3 });
  assert.equal((await proc(5)).length, 1);
});
await check("과정: 도움 뒤 해결(hint_ok)도 더하고 상한 안, 선생님 부르기는 STEP 이 바뀔 때만 시각을 새로", async () => {
  await addProc(8, "batch-0301", { sensor: { hints: 3, hint_ok: 1 } });
  await addProc(8, "batch-0302", { sensor: { hint_ok: 999 } });
  const [x] = await proc(8);
  assert.equal(x.hints, 3); assert.equal(x.hint_ok, 200);
  const help = async () => (await db.query(`select help_step, help_at from public.room_progress where room = 8 and session_date = '2027-04-10'`)).rows[0];
  await db.exec(`insert into public.room_progress (institution_id, room, session_date, at, help_step) values ('${A}', 8, '2027-04-10', 'sensor', 'sensor')`);
  const t1 = (await help()).help_at;
  assert.ok(t1);
  await db.exec(`update public.room_progress set at = 'auto', help_step = 'sensor' where room = 8 and session_date = '2027-04-10'`);
  assert.equal(String((await help()).help_at), String(t1), "같은 STEP 이면 부른 시각 그대로");
  await rejects(db.exec(`update public.room_progress set help_step = 'quiz' where room = 8`), /check/);
  await db.exec(`update public.room_progress set help_step = null where room = 8 and session_date = '2027-04-10'`);
  assert.deepEqual(await help(), { help_step: null, help_at: null });
});
await check("복습: 자리·날짜·회차·STEP 첫 응답만, 학생 키·선생님은 못 읽고 못 씀, 보관 기한에 지움", async () => {
  const ins = (step, answers, correct) => db.exec(`insert into public.room_reviews (institution_id, room, session_date, run, step, item_set, answers, correct, total)
    values ('${A}', 9, '2026-02-10', 1, '${step}', 'rv-v1', '${JSON.stringify(answers)}', ${correct}, ${answers.length}) on conflict do nothing`);
  await ins("weather", [1, 2, 0], 3);
  await ins("weather", [0, 0, 0], 0);
  assert.equal((await db.query(`select correct from public.room_reviews where room = 9`)).rows[0].correct, 3);
  await rejects(ins("battle", [1], 1), /check/);
  await rejects(ins("ai", [1, 2, 0, 1, 2, 0], 1), /check/);
  for (const role of ["anon", "authenticated"]) await rejects(as(role, UA, `select * from public.room_reviews`), /permission/);
  await db.exec(`select public.prune_assessments('2027-04-10')`);
  assert.equal((await db.query(`select count(*)::int n from public.room_reviews where room = 9`)).rows[0].n, 0);
});
await check("과정: 머문 시간은 직전 묶음 뒤 지난 시간(처음 5분)을 넘지 못함", async () => {
  await addProc(6, "batch-0101", { sensor: { sec: 4000 }, auto: { sec: 4000 } });
  const rows = await proc(6);
  assert.equal(rows.reduce((a, r) => a + r.active_sec, 0), 300);
  for (let i = 0; i < 20; i++) await addProc(6, `batch-01${10 + i}`, { sensor: { sec: 600 } });
  assert.ok((await proc(6)).reduce((a, r) => a + r.active_sec, 0) <= 300 + 5, "쪼개 보내도 늘지 않음");
});
await check("과정: 완료 시각은 처음 한 번만, 학생 키·선생님은 함수 실행 불가", async () => {
  await addProc(7, "batch-0201", {}, ["weather", "zzz"]);
  const t1 = (await db.query(`select done_at from public.room_process where room = 7`)).rows[0].done_at;
  await addProc(7, "batch-0202", {}, ["weather"]);
  assert.equal(String((await db.query(`select done_at from public.room_process where room = 7`)).rows[0].done_at), String(t1));
  assert.equal((await proc(7)).length, 1);
  for (const role of ["anon", "authenticated"])
    await rejects(as(role, UA, `select public.add_room_process('${A}', 7, '2027-04-10', 1, 'batch-0203', '{}'::jsonb, null)`), /permission/);
});
await check("과정: 과정 기록·회차 표는 선생님·학생 키 모두 직접 못 읽음", async () => {
  for (const t of ["room_process", "class_runs", "process_batches"]) {
    await rejects(as("anon", null, `select * from public.${t}`), /permission/);
    await rejects(as("authenticated", UA, `select * from public.${t}`), /permission/);
  }
});
await check("과정: 키트 펌프 명령과 2분 안 끄기를 세고, 시한 정리는 응답으로 안 셈", async () => {
  const d = (await db.query(`select (now() at time zone 'Asia/Seoul')::date d`)).rows[0].d.toISOString().slice(0, 10);
  const run = (await db.query(`select assess_run r from public.institutions where id = '${A}'`)).rows[0].r;
  const kit = () => db.query(`select kit_sent, kit_ok from public.room_process where room = 1 and session_date = '${d}' and run = ${run} and step = 'sensor'`).then((r) => r.rows[0]);
  await db.exec(`update public.devices set pump_on = true, cmd_at = now() where id = 'hana-01'`);
  await db.exec(`update public.devices set pump_on = false where id = 'hana-01'`);
  assert.deepEqual(await kit(), { kit_sent: 1, kit_ok: 1 });
  await db.exec(`update public.devices set probe_pin = 23, cmd_at = now() + interval '1 second' where id = 'hana-01'`);
  await db.exec(`update public.devices set probe_pin = null, cmd_at = null where id = 'hana-01'`);
  assert.deepEqual(await kit(), { kit_sent: 2, kit_ok: 1 });
  await db.exec(`update public.devices set led_on = true where id = 'hana-01'`);
  assert.deepEqual(await kit(), { kit_sent: 2, kit_ok: 1 });
  // STEP 3 에서 명령을 보내고 STEP 4 로 넘어간 뒤 응답이 와도 STEP 3 명령의 응답으로 셈
  await db.exec(`insert into public.room_progress (institution_id, room, session_date, run, at) values ('${A}', 1, '${d}', ${run}, 'sensor')
                 on conflict (institution_id, room, session_date, run) do update set at = 'sensor'`);
  await db.exec(`update public.devices set pump_on = true, cmd_at = now() + interval '2 second' where id = 'hana-01'`);
  await db.exec(`update public.room_progress set at = 'auto' where room = 1 and session_date = '${d}' and run = ${run}`);
  await db.exec(`update public.devices set pump_on = false where id = 'hana-01'`);
  assert.deepEqual(await kit(), { kit_sent: 3, kit_ok: 2 });
});
await check("회차: 초기화(bump)가 다음 회차 줄을 그때의 수업 판으로 만듦", async () => {
  await db.exec(`update public.institutions set class_hours = 4 where id = '${B}'`);
  const { rows } = await as("service_role", null, `select public.bump_assess_run('${B}') v`);
  const c = (await db.query(`select run, class_hours from public.class_runs where institution_id = '${B}'`)).rows;
  assert.deepEqual(c, [{ run: rows[0].v, class_hours: 4 }]);
});
await check("진행: 같은 날 회차가 다르면 진행 줄도 따로", async () => {
  await db.exec(`insert into public.room_progress (institution_id, room, session_date, run, at) values ('${A}', 9, '2027-04-10', 1, 'hub'), ('${A}', 9, '2027-04-10', 2, 'hub')`);
  assert.equal((await db.query(`select count(*)::int n from public.room_progress where room = 9`)).rows[0].n, 2);
});
await check("보관: 과정 기록·회차도 응답과 같은 기한에 지움", async () => {
  await db.exec(`insert into public.class_runs (institution_id, run, session_date) values ('${A}', 90, '2026-04-10')`);
  await db.exec(`insert into public.room_process (institution_id, room, session_date, run, step) values ('${A}', 1, '2026-04-10', 90, 'ai')`);
  await db.exec(`insert into public.room_progress (institution_id, room, session_date, run, at) values ('${A}', 1, '2026-04-10', 90, 'hub')`);
  await db.query(`select public.prune_assessments('2028-03-01')`);
  assert.equal((await db.query(`select count(*)::int n from public.room_process where run = 90`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from public.class_runs where run = 90`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from public.room_progress where run = 90`)).rows[0].n, 0);
  assert.ok((await db.query(`select count(*)::int n from public.room_process where session_date = '2027-04-10'`)).rows[0].n > 0);
});

await check("스키마를 두 번 실행해도 됨", () => db.exec(schema));

console.log(failed ? `\n${failed}개 실패` : "\n모두 통과");
process.exit(failed ? 1 : 0);
