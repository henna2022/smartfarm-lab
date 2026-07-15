"use client";

// ━━━ STEP 3 — IoT 센서 연결 (PC 레이아웃, 완전 가상 ESP32) ━━━
import { useCallback, useEffect, useRef, useState } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import {
  useRoom,
  useRoomState,
  insertSensor,
  activateStation,
  deactivateStation,
} from "@/lib/sim";
import {
  LabShell,
  LabColumns,
  RoomBadge,
  ProgressBadge,
  StationTitle,
  ConceptCard,
  StepTitle,
  FlowDiagram,
  SupabasePanel,
  DoneBanner,
  fmtTime,
  Term,
} from "../shared";

export default function SensorStationPage() {
  const [room] = useRoom();
  const state = useRoomState(room);
  const active = state.stations.sensor.active;
  const deviceId = `esp32-${room.padStart(2, "0")}`;

  const [power, setPower] = useState(active);
  const [temp, setTemp] = useState(24);
  const [hum, setHum] = useState(60);
  const [auto, setAuto] = useState(false);
  const [ping, setPing] = useState(0);

  const send = useCallback(
    (breath = false) => {
      const t = +(temp + (Math.random() * 1.2 - 0.6)).toFixed(1);
      let h = hum + (Math.random() * 3 - 1.5) + (breath ? 22 : 0);
      h = +Math.max(0, Math.min(100, h)).toFixed(1);
      insertSensor(room, { device_id: deviceId, temp: t, hum: h });
      setPing((p) => p + 1);
    },
    [temp, hum, room, deviceId]
  );

  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  const powerOn = (on: boolean) => {
    setPower(on);
    if (on) activateStation(room, "sensor", { device_id: deviceId });
    else setAuto(false);
  };

  useEffect(() => {
    if (!auto || !power) return;
    const id = setInterval(() => sendRef.current(false), 1500);
    return () => clearInterval(id);
  }, [auto, power]);

  const rows = state.sensor_readings;
  const chart = rows.slice(-30).map((r) => ({
    time: fmtTime(r.created_at),
    온도: r.temp,
    습도: r.hum,
  }));
  const last = rows[rows.length - 1];

  return (
    <LabShell
      backHref="/control"
      right={<RoomBadge room={room} />}
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      <StationTitle
        step={3}
        emoji="🌡"
        title="IoT 센서 연결"
        sub="온습도 센서 값을 실시간으로 전송해요"
        active={active}
      />

      <LabColumns
        left={
          <>
            <ConceptCard emoji="📡" title="센서 값은 어떻게 앱까지 올까요?">
              온습도를 재서 인터넷으로 알려주는{" "}
              <Term
                word="IoT"
                desc="사물인터넷이라는 뜻으로, 주변 환경 값을 재서 인터넷으로 알려주는 작은 장치예요."
              />{" "}
              센서 값을 작은 컴퓨터{" "}
              <b>
                <Term
                  word="ESP32"
                  desc="센서 값을 인터넷으로 보내는 역할을 하는 이 실습의 작은 컴퓨터예요."
                />
              </b>
              가 인터넷으로{" "}
              <b>
                <Term
                  word="Supabase"
                  desc="센서 값이나 진단 결과 같은 정보를 차곡차곡 저장해두는 큰 표(창고)예요."
                />
                (데이터베이스)
              </b>
              에 보내고, 앱은 그 데이터를 <b>실시간</b>으로 받아 그래프로 그려요.
            </ConceptCard>

            {/* ① 전원 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={1}>센서 보드 전원 켜기</StepTitle>
              <div
                className={`rounded-xl p-4 border-2 transition ${
                  power ? "border-g3 bg-g5" : "border-brd bg-bg-main"
                }`}
                style={power ? { animation: "simPulse 2s ease-in-out infinite" } : undefined}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">{power ? "🟢" : "⚫"}</span>
                    <div>
                      <p className="text-sm font-extrabold">ESP32 보드</p>
                      <p className="text-xs font-mono text-txt3">device_id: {deviceId}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => powerOn(!power)}
                    className={`px-4 py-2 rounded-xl text-sm font-extrabold transition ${
                      power ? "bg-bg-card border border-brd text-txt2" : "bg-g1 text-white"
                    }`}
                  >
                    {power ? "전원 끄기" : "전원 켜기"}
                  </button>
                </div>
              </div>
            </div>

            {power && (
              <>
                {/* ② 슬라이더 */}
                <div className="bg-bg-card border border-brd rounded-2xl p-5">
                  <StepTitle n={2}>센서가 재는 값 (직접 조절)</StepTitle>
                  <div className="space-y-4">
                    <div>
                      <div className="flex justify-between text-sm font-bold mb-1">
                        <span>🌡 온도</span>
                        <span className="text-orange">{temp}°C</span>
                      </div>
                      <input
                        type="range" min={0} max={40} step={0.5} value={temp}
                        onChange={(e) => setTemp(+e.target.value)}
                        className="w-full accent-orange"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-sm font-bold mb-1">
                        <span>💧 습도</span>
                        <span className="text-blue">{hum}%</span>
                      </div>
                      <input
                        type="range" min={0} max={100} step={1} value={hum}
                        onChange={(e) => setHum(+e.target.value)}
                        className="w-full accent-blue"
                      />
                    </div>
                  </div>
                </div>

                {/* ③ 전송 */}
                <div className="bg-bg-card border border-brd rounded-2xl p-5">
                  <StepTitle n={3}>측정값 전송하기</StepTitle>
                  <div className="mb-3">
                    <FlowDiagram from="🌡 센서 → ESP32" pingKey={ping} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => send(false)}
                      className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition"
                    >
                      📤 측정값 1회 전송
                    </button>
                    <button
                      onClick={() => setAuto((a) => !a)}
                      className={`font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition ${
                        auto ? "bg-red text-white" : "bg-g3 text-g1"
                      }`}
                    >
                      {auto ? "⏸ 자동측정 정지" : "▶ 자동측정 시작"}
                    </button>
                    <button
                      onClick={() => send(true)}
                      className="bg-bg-main border-2 border-brd text-txt2 font-bold text-sm px-5 py-2.5 rounded-xl hover:border-g3"
                    >
                      🫧 입김 불기 (습도 ↑)
                    </button>
                  </div>
                </div>
              </>
            )}
          </>
        }
        right={
          <>
            {last && (
              <div className="flex gap-3">
                <div className="flex-1 bg-[#FFF3E6] rounded-2xl p-4 text-center">
                  <p className="text-xs text-txt3">실시간 온도</p>
                  <p className="text-3xl font-extrabold text-orange">{last.temp}°C</p>
                </div>
                <div className="flex-1 bg-[#E9F2FC] rounded-2xl p-4 text-center">
                  <p className="text-xs text-txt3">실시간 습도</p>
                  <p className="text-3xl font-extrabold text-blue">{last.hum}%</p>
                </div>
              </div>
            )}
            {chart.length > 0 && (
              <div className="bg-bg-card border border-brd rounded-2xl p-4">
                <p className="text-xs font-bold text-txt2 mb-1">실시간 측정 추이</p>
                <ResponsiveContainer width="100%" height={180}>
                  <LineChart data={chart}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="time" tick={{ fontSize: 10 }} interval="preserveEnd" />
                    <YAxis tick={{ fontSize: 10 }} domain={[0, 100]} />
                    <Tooltip />
                    <Line type="monotone" dataKey="온도" stroke="#FFA500" strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="습도" stroke="#4A90E2" strokeWidth={2} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
            <SupabasePanel
              table="sensor_readings"
              columns={[
                { key: "id", label: "id" },
                { key: "device_id", label: "device_id" },
                { key: "temp", label: "temp" },
                { key: "hum", label: "hum" },
                { key: "created_at", label: "created_at" },
              ]}
              rows={rows}
              emptyHint="전원을 켜고 '측정값 전송'을 누르면 행이 쌓여요."
              format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
            />
            {active && (
              <>
                <DoneBanner href="/control/app" cta="📱 내 앱에서 확인">
                  실시간 분석 기능이 켜졌어요! ({rows.length}개 측정값 전송됨)
                </DoneBanner>
                <button
                  onClick={() => {
                    deactivateStation(room, "sensor");
                    setPower(false);
                    setAuto(false);
                  }}
                  className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2"
                >
                  연결 해제
                </button>
              </>
            )}
          </>
        }
      />
    </LabShell>
  );
}
