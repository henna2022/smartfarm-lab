// 25명이 정확히 같은 순간에 누를 때 서버 응답 시간과 실패 수. 브라우저 없이 요청만 보낸다. 빈 DB(up.sh 를 새로 올린 뒤)에서 돌린다.
//   node scripts/rehearsal/burst.mjs
const BASE = process.env.APP_URL ?? "http://localhost:4310", DB = process.env.SFL_SUPABASE_URL;
for (const u of [BASE, DB]) if (!["localhost", "127.0.0.1"].includes(new URL(u).hostname)) throw new Error(`이 PC 밖 주소는 쓰지 않는다: ${u}`);
const N = 25, rooms = Array.from({ length: N }, (_, i) => i + 1), tokens = {}, runs = {};
const call = async (path, { method = "GET", body, headers = {} } = {}) => {
  const t = Date.now();
  const r = await fetch(BASE + path, { method, headers: { origin: BASE, "content-type": "application/json", ...headers }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  return { status: r.status, body: await r.json().catch(() => null), ms: Date.now() - t };
};
const login = await (await fetch(`${DB}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json", apikey: process.env.NEXT_PUBLIC_SFL_SUPABASE_ANON_KEY }, body: JSON.stringify({ email: "teacher@rehearsal.test", password: process.env.TEACHER_PASSWORD ?? "rehearsal" }) })).json();
const auth = { headers: { Authorization: `Bearer ${login.access_token}` } };
const me = await call("/api/v2/me", auth);
const inst = (me.body.institutions ?? me.body.memberships)[0];
const { body: { codes } } = await call(`/api/v2/teacher/codes?institution=${inst.id ?? inst.institution_id}`, auth);
const seat = Object.fromEntries(codes.map((c) => [c.room, c.code]));
const student = (room) => ({ headers: { "x-room-token": tokens[room] } });
const answers = Array(8).fill(1);
const steps = { weather: true, ai: true, sensor: true, auto: true };
const acts = {
  "입장": (room) => call("/api/v2/enter", { method: "POST", body: { code: "hana", room, seat: seat[room] } }).then((r) => { tokens[room] = r.body?.token; return r; }),
  "사전 문항 제출": (room) => call("/api/v2/assessment", { ...student(room), method: "POST", body: { phase: "pre", set: "r4-v1", answers } }),
  "진행 보고": (room) => call("/api/v2/progress", { ...student(room), method: "POST", body: { at: "hub", trial: null, steps } }).then((r) => { runs[room] = r.body?.run; return r; }),
  "측정값 읽기": (room) => call("/api/v2/readings", student(room)),
  "자동화 저장": (room) => call("/api/v2/device", { ...student(room), method: "POST", body: { patch: { auto_on: true, soil_th: 52 } } }),
  "사후 문항 제출": (room) => call("/api/v2/assessment", { ...student(room), method: "POST", body: { phase: "post", set: "r4-v1", answers } }),
};
const KITS = Number(process.env.KITS ?? 19);
const out = [];
await new Promise((r) => setTimeout(r, 25_000)); // 막 켠 키트가 첫 측정값을 보낼 때까지. 그 전의 저장은 BOARD_OFF 로 거절되는 것이 맞다
for (const [name, act] of Object.entries(acts)) {
  const who = name === "자동화 저장" ? rooms.filter((r) => r <= KITS) : rooms; // 키트가 켜진 자리만
  const rs = await Promise.all(who.map((r) => act(r).catch((e) => ({ status: e.name, ms: 15_000 }))));
  const ms = rs.map((r) => r.ms).sort((a, b) => a - b), bad = rs.filter((r) => !(r.status >= 200 && r.status < 300));
  out.push({ name, 명: who.length, 실패: bad.length, 중앙ms: ms[ms.length >> 1], 최대ms: ms.at(-1) });
  if (bad.length) console.error(name, bad[0].status, JSON.stringify(bad[0].body));
}
console.log(JSON.stringify(out, null, 1));
