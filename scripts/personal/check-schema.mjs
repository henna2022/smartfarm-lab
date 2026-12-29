// Offline PostgreSQL verification: npm run test:db:personal
// Optionally pass the path to a separate @electric-sql/pglite installation.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

async function applyMigrations(db) {
  const dir = fileURLToPath(new URL("../../personal/migrations/", import.meta.url));
  const migrations = new Map();
  for (const file of await readdir(dir, { withFileTypes: true })) {
    if (!file.isFile() || !/\.sql$/i.test(file.name)) continue;
    const version = Number(/^\d+/.exec(file.name)?.[0]);
    assert.ok(Number.isSafeInteger(version), `Missing or invalid migration number: ${file.name}`);
    assert.ok(!migrations.has(version), `Duplicate migration number: ${migrations.get(version)} and ${file.name}`);
    migrations.set(version, file.name);
  }
  assert.ok(migrations.size, "No SQL migrations found in personal/migrations");
  for (const [, name] of [...migrations].sort(([a], [b]) => a - b)) {
    console.log(`Applying ${name}`);
    try {
      await db.exec(await readFile(join(dir, name), "utf8"));
    } catch (cause) {
      throw new Error(`Failed to apply ${name}`, { cause });
    }
  }
}

const { PGlite } = await import(process.argv[2] ? pathToFileURL(process.argv[2]).href : "@electric-sql/pglite");
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const scalar = async (sql, parameters = []) => Object.values((await db.query(sql, parameters)).rows[0])[0];
try {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to service_role;");
  await applyMigrations(db);
  const { rows: tables } = await db.query("select tablename, rowsecurity from pg_tables where schemaname = 'public'");
  const unprotected = tables.filter(table => !table.rowsecurity).map(table => table.tablename);
  check(tables.length > 0 && unprotected.length === 0, `Expected RLS on all personal tables. Missing: ${unprotected.join(", ")}`);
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

  // 002: requests rejected by the per-IP limit must not consume the shared budget.
  const attempt = () => scalar("select public.personal_open_session($1,$2,$3)", ["f".repeat(64), session, "rate"]);
  const globalAttempts = async () => {
    const { rows } = await db.query("select attempts from public.personal_rate_limits where bucket = 'global'");
    return rows[0]?.attempts ?? 0;
  };
  const before = await globalAttempts();
  for (let i = 0; i < 15; i++) await attempt();
  const atLimit = await globalAttempts();
  check(atLimit === before + 15, "requests within the IP limit count toward the global limit");
  check((await attempt()).error === "rate_limited", "shared database rate limiter enforced");
  check(await globalAttempts() === atLimit, "IP-limited request must not increase global attempts");

  for (const role of ["anon", "authenticated"]) {
    await db.exec(`reset role; set role ${role}`);
    for (const sql of ["select * from public.personal_devices", "select * from public.personal_sessions", "select * from public.personal_rate_limits", "select public.personal_read_session('x')", "select public.personal_open_session('x','y','z')", `select public.personal_heartbeat('${id}','x','{}')`]) {
      let denied = false; try { await db.query(sql); } catch (error) { denied = error.code === "42501"; }
      check(denied, `${role} denied table/RPC access`);
    }
  }
  console.log(`${passed} personal PostgreSQL checks passed. In-memory only; no Supabase connection or school writes.`);
} finally { await db.close(); }
