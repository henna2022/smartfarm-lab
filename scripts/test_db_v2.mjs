// 신버전 스키마(supabase/v2/schema.sql) 권한 시험 — FRD 부록 7 「권한 시험(RLS SQL)」
//   PGlite(진짜 Postgres 를 WASM 으로)에 Supabase 의 역할·auth.uid() 만 흉내 내고 스키마를 올린 뒤,
//   두 기관을 만들어 서로의 행을 읽고 쓸 수 없는지 본다. 실행: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const schema = readFileSync(new URL("../supabase/v2/schema.sql", import.meta.url), "utf8");

// Supabase 가 미리 만들어 두는 것들(역할, auth.users, auth.uid())
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
`);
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

await check("준비시간: 내 기관에만 기록", async () => {
  await as("authenticated", UA, `insert into public.prep_logs (institution_id, user_id, minutes) values ('${A}','${UA}',30)`);
  await rejects(as("authenticated", UA, `insert into public.prep_logs (institution_id, user_id, minutes) values ('${B}','${UA}',30)`), /row-level security/);
  await rejects(as("authenticated", UA, `insert into public.prep_logs (institution_id, user_id, minutes) values ('${A}','${UB}',30)`), /row-level security/);
});
await check("설문: 내 역할로만", () =>
  rejects(as("authenticated", UA, `insert into public.renewal_surveys (institution_id, user_id, role, intent) values ('${A}','${UA}','admin',4)`), /row-level security/));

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
  await db.exec(`update public.devices set auto_on = true, led_on = true where id in ('hana-01','hana-26')`);
  await db.query(`select public.assign_kit('hana-26', 1)`);
  const { rows } = await db.query(`select id, room, auto_on, led_on from public.devices where id in ('hana-01','hana-26') order by id`);
  assert.deepEqual(rows, [{ id: "hana-01", room: null, auto_on: false, led_on: false }, { id: "hana-26", room: 1, auto_on: false, led_on: false }]);
  await db.query(`select public.assign_kit('hana-01', 1)`); // 되돌려 두기
  await rejects(as("authenticated", UA, `select public.assign_kit('hana-01', 2)`), /permission/);
});
await check("스키마를 두 번 실행해도 됨", () => db.exec(schema));

console.log(failed ? `\n${failed}개 실패` : "\n모두 통과");
process.exit(failed ? 1 : 0);
