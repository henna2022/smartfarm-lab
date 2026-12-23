// 가짜 키트. 실제 펌웨어처럼 3초마다 측정값을 올리고 명령을 읽고 수행 확인(ACK)을 보낸다. 방 1..KITS 만 켠다.
const APP = process.env.APP_URL ?? "http://127.0.0.1:4310";
const KITS = Number(process.env.KITS ?? 19);
for (const u of [APP, process.env.SFL_SUPABASE_URL]) if (!["localhost", "127.0.0.1"].includes(new URL(u).hostname)) throw new Error(`이 PC 밖 주소는 쓰지 않는다: ${u}`);
const keys = await (await fetch(`${process.env.SFL_SUPABASE_URL}/__kits`, { headers: { Authorization: `Bearer ${process.env.SFL_SUPABASE_SERVICE_KEY}` } })).json();
const stats = { posts: 0, acks: 0, errors: {} };
const err = (k) => (stats.errors[k] = (stats.errors[k] ?? 0) + 1);

async function kit(room) {
  const id = `hana-${String(room).padStart(2, "0")}`;
  const call = async (method, body) => {
    const r = await fetch(`${APP}/api/v2/kit`, { method, headers: { Authorization: `Kit ${id}.${keys[id]}`, "Content-Type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`${method} ${r.status}`);
    return r.json();
  };
  let soil = 38 + (room % 9), pumpRan = false;
  await new Promise((r) => setTimeout(r, (room * 157) % 3000)); // 전원이 켜진 때가 저마다 다르다
  for (;;) {
    const t0 = Date.now();
    try {
      const s = await call("GET");
      if (s.pump_on || s.probe_pin !== null) {
        if (s.pump_on || s.probe_pin === 23) { soil = Math.min(85, soil + 15); pumpRan = true; }
        if ((await call("PATCH", { cmd: s.cmd, ...(s.pump_on ? { pump_on: false } : {}), ...(s.probe_pin !== null ? { probe_pin: null } : {}) })).acked) stats.acks++;
      }
      soil = Math.max(20, soil - 0.05);
      await call("POST", { temp: 23 + Math.random(), hum: 45 + Math.round(Math.random() * 4), soil: Math.round(soil), light: 62, led_on: s.led_on, fan_on: s.fan_on, pump_ran: pumpRan });
      stats.posts++;
      pumpRan = false;
    } catch (e) { err(e.message); }
    await new Promise((r) => setTimeout(r, Math.max(0, 3000 - (Date.now() - t0))));
  }
}
for (let r = 1; r <= KITS; r++) void kit(r);
process.on("SIGTERM", () => { console.log(JSON.stringify(stats)); process.exit(0); });
