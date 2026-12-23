// 교실 인터넷 흉내: 모든 학생이 회선 하나를 나눠 쓴다. 4320 → 4310 으로 넘기며 내려받기 총량을 MBPS 로, 왕복을 RTT ms 로 묶는다.
//   MBPS=20 RTT=60 node scripts/rehearsal/line.mjs  →  class.mjs --via=4320
import { createServer, connect } from "node:net";
import { createServer as http } from "node:http";
const RATE = (Number(process.env.MBPS ?? 20) * 1e6) / 8, RTT = Number(process.env.RTT ?? 60);
const TICK = 20, queues = new Set();
let down = 0, up = 0;
let last = Date.now();
setInterval(() => { // 회선 몫을 대기 중인 연결끼리 고르게 나눈다. 타이머가 밀리면 지난 시간만큼 준다
  const now = Date.now(), ms = Math.min(now - last, 500);
  last = now;
  let budget = (RATE * ms) / 1000;
  for (let busy = [...queues].filter((q) => q.bytes); busy.length && budget >= 1; busy = busy.filter((q) => q.bytes)) {
    const share = Math.max(1, Math.floor(budget / busy.length));
    for (const q of busy) budget -= q.send(share);
  }
}, TICK);
createServer((client) => {
  const server = connect(4310, "127.0.0.1");
  const q = { bytes: 0, parts: [], ended: false,
    send(max) {
      let sent = 0;
      while (sent < max && q.parts.length) {
        const b = q.parts[0], n = Math.min(b.length, max - sent);
        client.write(b.subarray(0, n));
        if (n === b.length) q.parts.shift(); else q.parts[0] = b.subarray(n);
        sent += n;
      }
      q.bytes -= sent; down += sent;
      if (!q.bytes && q.ended) client.end();
      return sent;
    } };
  queues.add(q);
  let socks = 0; // 크롬은 SOCKS5 로 들어온다(class.mjs --via). 인사 두 번에 답한 뒤부터 그대로 잇는다. 어디로 가려 하든 4310 으로만 보낸다
  client.on("data", (b) => {
    if (!socks && b[0] === 5) { socks = 1; return client.write(Buffer.from([5, 0])); }
    if (socks === 1) { socks = 2; return client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0])); }
    up += b.length; setTimeout(() => server.write(b), RTT);
  });
  server.on("data", (b) => { q.parts.push(b); q.bytes += b.length; }); // 서버 쪽 읽기는 멈추지 않는다. 멈춰 두면 서버가 쉬는 연결을 닫을 때 남은 데이터가 버려진다
  server.on("end", () => { q.ended = true; if (!q.bytes) client.end(); });
  client.on("end", () => server.end());
  const drop = () => { queues.delete(q); client.destroy(); server.destroy(); };
  client.on("close", drop); client.on("error", drop); server.on("error", drop);
}).listen(4320, "127.0.0.1");
http((_, res) => res.end(JSON.stringify({ downMB: +(down / 1e6).toFixed(1), upMB: +(up / 1e6).toFixed(1) }))).listen(4321, "127.0.0.1");
