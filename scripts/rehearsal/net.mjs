// 25명이 교실 회선 하나를 나눠 쓸 때 STEP 별 파일을 다 받기까지 걸리는 시간. 받는 목록은 class.mjs 가 남긴 실제 학생의 기록이다.
//   MBPS=50 node scripts/rehearsal/line.mjs &
//   node scripts/rehearsal/net.mjs --from=/tmp/rehearsal/2h/result.json --room=4 --students=25
// 모두가 쉬지 않고 이어 받는 가장 나쁜 경우다(실제 수업은 STEP 사이가 벌어진다). 압축 방식은 Next 서버 기준이라 배포판과 조금 다를 수 있다
import { readFileSync } from "node:fs";
import { Agent, get } from "node:http";
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const N = Number(arg("students", 25)), room = Number(arg("room", 4));
const net = JSON.parse(readFileSync(arg("from"), "utf8")).students.find((s) => s.room === room).net;
const seen = new Set(), stages = [];
for (const [at, list] of Object.entries(net)) { // 한 번 받은 파일은 브라우저가 다시 받지 않는다
  const key = /^(입장|준비|사전)/.test(at) ? "입장·사전" : at.split(" ").slice(0, 2).join(" ");
  if (!stages.some((s) => s.key === key)) stages.push({ key, list: [] });
  for (const f of list) if (!f[0].startsWith("/api/") && !seen.has(f[0])) { seen.add(f[0]); stages.find((s) => s.key === key).list.push(f); }
}
const MB = (n) => +(n / 1e6).toFixed(1), sec = (ms) => +(ms / 1000).toFixed(1);
const pull = (path, agent, rsc) => new Promise((ok, no) => get({ port: 4320, host: "127.0.0.1", path, agent, headers: { "accept-encoding": "gzip, br", ...(rsc ? { rsc: "1" } : {}) } }, (r) => { let n = 0; r.on("data", (d) => (n += d.length)); r.on("end", () => (r.statusCode === 200 ? ok(n) : no(new Error(`${r.statusCode} ${path}`)))); r.on("error", no); }).on("error", no));
const T0 = Date.now(), ping = [], failed = {}, why = new Set();
let live = true, bytes = 0;
const probe = (async () => { while (live) { const t = Date.now(); await pull("/api/v2/institution?code=hana", new Agent()).catch(() => { failed.가벼운요청 = (failed.가벼운요청 ?? 0) + 1; }); ping.push(Date.now() - t); await new Promise((r) => setTimeout(r, 700)); } })();
// 쉬던 연결이 끊겨 있으면(ECONNRESET) 브라우저처럼 한 번 다시 받는다
const done = await Promise.all(Array.from({ length: N }, async () => {
  const agent = new Agent({ keepAlive: true, maxSockets: 6 }); // 브라우저가 한 서버에 여는 연결 수
  const at = {};
  for (const { key, list } of stages) {
    await Promise.all(list.map(([path, , rsc]) => pull(path, agent, rsc).catch((e) => { if (e.code !== "ECONNRESET") throw e; return pull(path, agent, rsc); }).then((n) => (bytes += n), (e) => { failed[key] = (failed[key] ?? 0) + 1; why.add(e.message); })));
    at[key] = Date.now() - T0;
  }
  agent.destroy();
  return at;
}));
live = false; await probe;
const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
if (why.size) console.error([...why].slice(0, 5).join("\n"));
console.log(JSON.stringify({ students: N, room, 받은MB: MB(bytes), failed, 단계: stages.map(({ key, list }) => ({ key, 한명MB: MB(list.reduce((a, f) => a + f[1], 0)), 파일: list.length, 절반이_끝난_초: sec(q(done.map((d) => d[key]), 0.5)), 마지막_초: sec(Math.max(...done.map((d) => d[key]))) })), 가벼운요청_초: { 횟수: ping.length, 중앙: sec(q(ping, 0.5)), "95%": sec(q(ping, 0.95)), 최대: sec(Math.max(...ping)) } }, null, 1));
