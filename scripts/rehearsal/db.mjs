// 수업 모의 운영용 로컬 DB 서버. 운영 Supabase 에 닿지 않고 같은 스키마(supabase/v2/schema.sql)로 v2 API 를 돌린다.
//   PGlite(WASM Postgres) + 이 앱이 쓰는 만큼의 PostgREST·Auth + 가짜 기상청·주소 응답.
//   ponytail: PostgREST 문법은 이 저장소가 부르는 모양만 안다. 모르는 연산자는 500 으로 크게 실패한다.
import { PGlite } from "@electric-sql/pglite";
import { createServer } from "node:http";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const PORT = Number(process.env.DB_PORT ?? 4311);
const SERVICE = process.env.SFL_SUPABASE_SERVICE_KEY;
const DELAY = Number(process.env.DB_DELAY_MS ?? 30); // 서버와 DB 사이 왕복 흉내
const KITS = Number(process.env.KITS ?? 19); // 살아 있는 키트가 놓인 방 1..KITS, 그다음 방 하나는 꺼진 키트, 나머지는 키트 없음
if (!SERVICE) throw new Error("SFL_SUPABASE_SERVICE_KEY 가 없다");

export const INST = "00000000-0000-4000-8000-00000000000a";
const USER = "10000000-0000-4000-8000-00000000000a";
const EMAIL = "teacher@rehearsal.test";
const PASSWORD = process.env.TEACHER_PASSWORD ?? "rehearsal";

const pg = new PGlite();
await pg.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to service_role;
  alter default privileges in schema public grant all on sequences to service_role;
  alter default privileges in schema public grant execute on functions to service_role;
`);
await pg.exec(readFileSync(new URL("../../supabase/v2/schema.sql", import.meta.url), "utf8"));

const pad = (n) => String(n).padStart(2, "0");
const kitKeys = {};
await pg.exec(`
  insert into auth.users values ('${USER}','${EMAIL}');
  insert into public.institutions (id, code, name, room_count) values ('${INST}','hana','모의중학교',25);
  insert into public.memberships values ('${USER}','${INST}','teacher',now());
`);
for (let r = 0; r <= KITS + 1; r++) {
  const id = `hana-${pad(r)}`;
  kitKeys[id] = randomBytes(32).toString("base64url");
  await pg.query(`insert into public.devices (id, institution_id, room) values ($1,$2,$3)`, [id, INST, r]);
  await pg.query(`insert into public.kit_keys (device_id, key_hash) values ($1,$2)
                  on conflict (device_id) do update set key_hash = excluded.key_hash`, // 새 키트는 잠금용 행을 달고 생긴다
    [id, createHash("sha256").update(kitKeys[id]).digest("hex")]);
}

const { rows: cols } = await pg.query(`
  select c.relname t, a.attname c, format_type(a.atttypid, a.atttypmod) ty
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and a.attnum > 0 and not a.attisdropped and c.relkind in ('r','v')`);
const types = {};
for (const { t, c, ty } of cols) (types[t] ??= {})[c] = ty;
const { rows: keys } = await pg.query(`
  select c.relname t, a.attname c from pg_index i join pg_class c on c.oid = i.indrelid
    join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey) where i.indisprimary`);
const pks = {};
for (const { t, c } of keys) (pks[t] ??= []).push(c);

const OPS = { eq: "=", neq: "<>", lt: "<", lte: "<=", gt: ">", gte: ">=" };
class Unsupported extends Error {}

function cond(table, col, expr, args) {
  const ty = types[table]?.[col];
  if (!ty) throw new Unsupported(`칸 ${table}.${col}`);
  let not = "";
  if (expr.startsWith("not.")) { not = "not "; expr = expr.slice(4); }
  const op = expr.slice(0, expr.indexOf("."));
  let v = expr.slice(op.length + 1);
  if (op === "is" && /^(null|true|false)$/.test(v)) return `${not}(${col} is ${v})`;
  if (op === "in") {
    const list = v.slice(1, -1).split(",").filter(Boolean);
    return `${not}(${col} in (${list.map((x) => `$${args.push(x)}::text::${ty}`).join(",") || "null"}))`;
  }
  if (!OPS[op]) throw new Unsupported(`연산자 ${op}`);
  if (/^".*"$/.test(v)) v = v.slice(1, -1);
  return `${not}(${col} ${OPS[op]} $${args.push(v)}::text::${ty})`;
}

function build(table, method, q, prefer, body) {
  if (!types[table]) throw new Unsupported(`표 ${table}`);
  const args = [];
  const where = [];
  let select = "*", order = "", limit = "", offset = "", conflict = null;
  for (const [k, v] of q) {
    if (k === "select") {
      select = v.split(",").map((c) => { if (!types[table][c]) throw new Unsupported(`칸 ${table}.${c}`); return c; }).join(",");
    } else if (k === "order") {
      order = " order by " + v.split(",").map((o) => { const [c, d] = o.split("."); if (!types[table][c]) throw new Unsupported(`정렬 ${c}`); return `${c} ${d === "desc" ? "desc" : "asc"}`; }).join(",");
    } else if (k === "limit") limit = ` limit ${Number(v)}`;
    else if (k === "offset") offset = ` offset ${Number(v)}`;
    else if (k === "on_conflict") conflict = v.split(",");
    else if (k === "or") {
      const parts = v.slice(1, -1).match(/(?:[^,"]|"[^"]*")+/g);
      where.push(`(${parts.map((p) => cond(table, p.slice(0, p.indexOf(".")), p.slice(p.indexOf(".") + 1), args)).join(" or ")})`);
    } else where.push(cond(table, k, v, args));
  }
  const w = where.length ? ` where ${where.join(" and ")}` : "";
  const wrap = (inner) => `with r as (${inner} returning *) select coalesce(json_agg(x), '[]')::text j from (select ${select} from r) x`;
  if (method === "GET") return { sql: `select coalesce(json_agg(x), '[]')::text j from (select ${select} from public.${table}${w}${order}${limit}${offset}) x`, args };
  if (method === "DELETE") return { sql: wrap(`delete from public.${table}${w}`), args };
  const data = Array.isArray(body) ? body : [body];
  const names = Object.keys(data[0]);
  for (const n of names) if (!types[table][n]) throw new Unsupported(`칸 ${table}.${n}`);
  if (method === "PATCH") {
    const p = `$${args.push(JSON.stringify(data[0]))}`;
    return { sql: wrap(`update public.${table} set ${names.map((n) => `${n} = (select ${n} from json_populate_record(null::public.${table}, ${p}::text::json))`).join(", ")}${w}`), args };
  }
  if (method === "POST") {
    const p = `$${args.push(JSON.stringify(data))}`;
    const target = (conflict ?? pks[table]).join(",");
    const rest = names.filter((n) => !(conflict ?? pks[table]).includes(n));
    const on = prefer.includes("resolution=merge-duplicates")
      ? ` on conflict (${target}) do ${rest.length ? `update set ${rest.map((n) => `${n} = excluded.${n}`).join(", ")}` : "nothing"}`
      : prefer.includes("resolution=ignore-duplicates") ? ` on conflict (${target}) do nothing` : "";
    return { sql: wrap(`insert into public.${table} (${names.join(",")}) select ${names.join(",")} from json_populate_recordset(null::public.${table}, ${p}::text::json)${on}`), args };
  }
  throw new Unsupported(method);
}

const stats = { rest: {}, slow: 0, maxMs: 0, errors: [], kma: 0, geocode: 0 };
// 거의 모든 요청이 service_role 이라 역할은 바뀔 때만 바꾼다(요청마다 트랜잭션을 열면 25명에서 이 서버가 먼저 막힌다)
let role = "postgres", chain = Promise.resolve();
const run = (want, fn) => {
  const job = chain.then(async () => {
    if (role !== want) { await pg.exec(want === "postgres" ? "reset role" : `set role ${want}`); role = want; }
    return fn(pg);
  });
  chain = job.catch(() => {});
  return job;
};
const sigs = {};

async function rest(who, method, path, q, prefer, body) {
  if (path.startsWith("rpc/")) {
    const fn = path.slice(4);
    if (!/^[a-z_]+$/.test(fn)) throw new Unsupported(fn);
    const names = Object.keys(body ?? {});
    const sig = (sigs[fn] ??= (await run("postgres", (tx) => tx.query(
      `select p.proretset s, t.typname r, p.proargnames n, array(select format_type(x, null) from unnest(p.proargtypes) x) a
         from pg_proc p join pg_type t on t.oid = p.prorettype join pg_namespace ns on ns.oid = p.pronamespace
        where ns.nspname = 'public' and p.proname = $1`, [fn]))).rows[0]);
    if (!sig) throw new Unsupported(`함수 ${fn}`);
    const args = names.map((n) => (body[n] !== null && typeof body[n] === "object" && !sig.a[sig.n.indexOf(n)].endsWith("[]") ? JSON.stringify(body[n]) : body[n]));
    const call = `public.${fn}(${names.map((n, i) => `${n} => $${i + 1}::${sig.a[sig.n.indexOf(n)]}`).join(", ")})`;
    const { rows: [r] } = await run(who, (tx) => tx.query(
      sig.s ? `select coalesce(json_agg(x), '[]')::text j from ${call} x` : `select to_json(${call})::text j`, args));
    return sig.r === "void" ? [204, ""] : [200, r.j ?? "null"];
  }
  const { sql, args } = build(path, method, q, prefer, body);
  const { rows: [r] } = await run(who, (tx) => tx.query(sql, args));
  if (method === "GET" || prefer.includes("return=representation")) return [method === "POST" ? 201 : 200, r.j];
  return [method === "POST" ? 201 : 204, ""];
}

const sessions = new Set();
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };

function kma(url) {
  stats.kma++;
  const p = url.searchParams;
  const base = { baseDate: p.get("base_date"), baseTime: p.get("base_time"), nx: Number(p.get("nx")), ny: Number(p.get("ny")) };
  const item = url.pathname.endsWith("getUltraSrtNcst")
    ? Object.entries({ T1H: "3.4", RN1: "0", REH: "48", PTY: "0", WSD: "1.8" }).map(([category, obsrValue]) => ({ ...base, category, obsrValue }))
    : Array.from({ length: 6 }, (_, i) => ({ ...base, category: "SKY", fcstDate: base.baseDate, fcstTime: `${pad((Number(base.baseTime.slice(0, 2)) + 1 + i) % 24)}00`, fcstValue: "1" }));
  return { response: { header: { resultCode: "00", resultMsg: "NORMAL_SERVICE" }, body: { dataType: "JSON", items: { item }, pageNo: 1, numOfRows: item.length, totalCount: item.length } } };
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const send = (status, body, type = "application/json") => {
    res.writeHead(status, { ...cors, "Content-Type": type });
    res.end(status === 204 ? undefined : typeof body === "string" ? body : JSON.stringify(body));
  };
  if (req.method === "OPTIONS") return send(204, "");
  let raw = "";
  for await (const c of req) raw += c;
  const t0 = performance.now();
  try {
    if (url.pathname === "/__stats") return send(200, stats);
    if (url.pathname === "/__kits") return req.headers.authorization === `Bearer ${SERVICE}` ? send(200, kitKeys) : send(401, {});
    if (url.pathname === "/__sql") { // 결과 집계용 읽기
      if (req.headers.authorization !== `Bearer ${SERVICE}` || !/^\s*select\s/i.test(raw)) return send(401, {});
      return send(200, (await run("postgres", (tx) => tx.query(raw))).rows);
    }
    if (url.pathname.startsWith("/kma/")) return send(200, kma(url));
    if (url.pathname === "/geocode") { stats.geocode++; return send(200, { address: { city: "서울특별시", borough: "도봉구" } }); }
    await new Promise((r) => setTimeout(r, DELAY));
    if (url.pathname === "/auth/v1/token") {
      const b = JSON.parse(raw || "{}");
      const ok = url.searchParams.get("grant_type") === "password" ? b.email === EMAIL && b.password === PASSWORD : sessions.has(b.refresh_token);
      if (!ok) return send(400, { error: "invalid_grant" });
      const token = randomUUID();
      sessions.add(token);
      return send(200, { access_token: token, refresh_token: token, expires_in: 3600 });
    }
    const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (url.pathname === "/auth/v1/user") return sessions.has(bearer) ? send(200, { id: USER, email: EMAIL }) : send(401, {});
    if (url.pathname.startsWith("/rest/v1/")) {
      const path = url.pathname.slice(9);
      const key = `${req.method} ${path}`;
      stats.rest[key] = (stats.rest[key] ?? 0) + 1;
      const [status, body] = await rest(bearer === SERVICE ? "service_role" : "anon", req.method, path, url.searchParams, req.headers.prefer ?? "", raw ? JSON.parse(raw) : null);
      const ms = performance.now() - t0;
      stats.maxMs = Math.max(stats.maxMs, ms);
      if (ms > 1000) stats.slow++;
      return send(status, body);
    }
    send(404, {});
  } catch (e) {
    const status = e.code === "23505" ? 409 : e.code ? 400 : 500;
    stats.errors.push({ at: new Date().toISOString(), req: `${req.method} ${url.pathname}`, status, message: e.message });
    console.error(status, req.method, req.url, e.message);
    send(status, { code: e.code, message: e.message });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`rehearsal db on ${PORT}, kits 1-${KITS}`));
