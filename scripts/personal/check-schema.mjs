// Offline PostgreSQL verification. Pass an installed @electric-sql/pglite module path.
// Example: node scripts/personal/check-schema.mjs /tmp/pglite/node_modules/@electric-sql/pglite/dist/index.js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const { PGlite } = await import(process.argv[2] ? pathToFileURL(process.argv[2]).href : "@electric-sql/pglite");
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const scalar = async (sql, parameters = []) => Object.values((await db.query(sql, parameters)).rows[0])[0];
try {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to service_role;");
  await db.exec(await readFile(new URL("../../personal/migrations/001_personal_kits.sql", import.meta.url), "utf8"));
  check((await db.query("select relrowsecurity from pg_class where relname in ('personal_devices','personal_sessions','personal_rate_limits')")).rows.every(row => row.relrowsecurity), "RLS enabled on every table");
  const id = "10000000-0000-4000-8000-000000000001";
  const second = "10000000-0000-4000-8000-000000000002";
  const code = "a".repeat(64), deviceToken = "b".repeat(64), session = "c".repeat(64);
  await db.query("insert into public.personal_devices(id,code_hash,token_hash) values($1,$2,$3),($4,$5,$6)", [id, code, deviceToken, second, "d".repeat(64), "e".repeat(64)]);
  await db.exec("set role service_role");
  check((await scalar("select public.personal_open_session($1,$2,$3)", ["f".repeat(64), session, "test"])).error === "invalid_code", "unknown code denied");
  check((await scalar("select public.personal_open_session($1,$2,$3)", [code, session, "test"])).ok === true, "correct code accepted");
  const kit = await scalar("select public.personal_read_session($1)", [session]);
  check(kit.id === id && !kit.code_hash && !kit.token_hash, "session restricted to matching device without secrets");
  check(await scalar("select public.personal_read_session($1)", ["0".repeat(64)]) === null, "unknown session denied");
  const telemetry = { firmware: "personal-1", temperature: 24, humidity: 50, soil: 30, light: 80 };
  check(await scalar("select public.personal_heartbeat($1,$2,$3)", [second, deviceToken, telemetry]) === false, "device token cannot write another device");
  check(await scalar("select public.personal_heartbeat($1,$2,$3)", [id, deviceToken, telemetry]) === true, "authenticated heartbeat accepted");
  const live = await scalar("select public.personal_read_session($1)", [session]);
  check(live.lastSeen !== null && live.telemetry.temperature === 24, "actual telemetry returned through session");
  await db.query("update public.personal_sessions set expires_at = now() - interval '1 second' where token_hash=$1", [session]);
  check(await scalar("select public.personal_read_session($1)", [session]) === null, "expired session denied");
  await db.query("select public.personal_open_session($1,$2,$3)", [code, session, "test"]);
  await db.query("update public.personal_devices set revoked=true where id=$1", [id]);
  check(await scalar("select public.personal_read_session($1)", [session]) === null, "revocation invalidates sessions immediately");
  check(await scalar("select public.personal_heartbeat($1,$2,$3)", [id, deviceToken, telemetry]) === false, "revoked firmware token denied");
  check((await scalar("select public.personal_open_session($1,$2,$3)", [code, "1".repeat(64), "test"])).error === "invalid_code", "revoked code denied");
  let rate;
  for (let i = 0; i < 16; i++) rate = await scalar("select public.personal_open_session($1,$2,$3)", ["f".repeat(64), session, "rate"]);
  check(rate.error === "rate_limited", "shared database rate limiter enforced");
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`reset role; set role ${role}`);
    for (const sql of ["select * from public.personal_devices", "select * from public.personal_sessions", "select * from public.personal_rate_limits", "select public.personal_read_session('x')", "select public.personal_open_session('x','y','z')", `select public.personal_heartbeat('${id}','x','{}')`]) {
      let denied = false; try { await db.query(sql); } catch (error) { denied = error.code === "42501"; }
      check(denied, `${role} denied table/RPC access`);
    }
  }
  console.log(`${passed} personal PostgreSQL checks passed. In-memory only; no Supabase connection or school writes.`);
} finally { await db.close(); }
