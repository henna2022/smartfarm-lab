/* eslint-disable @typescript-eslint/no-require-imports -- node --require 로 싣는 파일이라 CommonJS 다 */
// 모의 운영 때 Next 서버에 먼저 싣는 차단기(NODE_OPTIONS=--require). 이 PC 밖으로 나가는 연결을 모두 막고 파일에 적는다.
//   기상청과 주소 찾기는 로컬 DB 서버의 가짜 응답으로 돌린다.
const net = require("node:net");
const { appendFileSync } = require("node:fs");
const LOG = process.env.GUARD_LOG;
const DB = process.env.SFL_SUPABASE_URL;
const local = (h) => !h || h === "localhost" || h === "::1" || /^127(\.\d+){3}$/.test(h) || h === "::";
const note = (kind, target) => LOG && appendFileSync(LOG, `${new Date().toISOString()}\t${kind}\t${target}\n`);

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof o === "object" && o ? (o.path ? "" : o.host) : typeof args[1] === "string" ? args[1] : "";
  if (!local(host)) {
    note("BLOCKED", `${host}:${o.port ?? o}`);
    process.nextTick(() => this.destroy(new Error(`rehearsal guard: ${host}`)));
    return this;
  }
  return connect.apply(this, args);
};

const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.hostname === "apis.data.go.kr") { note("FAKED", "kma"); return real(`${DB}/kma/${url.pathname.split("/").pop()}${url.search}`, init); }
  if (url.hostname === "nominatim.openstreetmap.org") { note("FAKED", "geocode"); return real(`${DB}/geocode`, init); }
  return real(input, init);
};
