"use client";

// ━━━ 내 스마트팜 앱 미리보기 (PC 화면 + 폰 사이즈 결과물) ━━━
//   실습은 PC 와이드로 하지만, 결과물(완성 앱)은 실제 모바일 앱 크기로 보여준다.
import Link from "next/link";
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer } from "recharts";
import { useRoom, useRoomState, completedCount, Station } from "@/lib/sim";
import { LabShell, RoomBadge, fmtTime } from "../shared";

const SKY_EMOJI: Record<string, string> = { 맑음: "☀️", 구름: "⛅", 비: "🌧️", 눈: "❄️" };
const LABEL_COLOR: Record<string, string> = {
  "건강한 잎": "#4ECAA0",
  "병해 의심": "#F08080",
  "해충 흔적": "#FFA500",
};

const STEP_LINKS: { key: Station; href: string; label: string }[] = [
  { key: "weather", href: "/control/weather", label: "STEP 1 · 공공데이터 날씨" },
  { key: "yolo", href: "/control/yolo", label: "STEP 2 · AI 비전(YOLO)" },
  { key: "sensor", href: "/control/sensor", label: "STEP 3 · IoT 센서" },
  { key: "camera", href: "/control/camera", label: "STEP 4 · 카메라(영상)" },
];

function Locked({ step, href, label }: { step: string; href: string; label: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2 bg-[#F4F4F1] border border-dashed border-brd rounded-2xl p-4 text-txt3"
    >
      <span className="text-lg">🔒</span>
      <p className="text-[12px] leading-snug">
        <b className="text-txt2">{step}</b>을 먼저 연결하면 {label}이 켜져요 ›
      </p>
    </Link>
  );
}

export default function AppPreviewPage() {
  const [room] = useRoom();
  const state = useRoomState(room);
  const done = completedCount(state);

  const weather = state.weather_cache[state.weather_cache.length - 1];
  const diag = state.diagnoses[state.diagnoses.length - 1];
  const sensor = state.sensor_readings[state.sensor_readings.length - 1];
  const camOn = state.stations.camera.active;
  const chart = state.sensor_readings.slice(-30).map((r) => ({
    time: fmtTime(r.created_at),
    온도: r.temp,
    습도: r.hum,
  }));

  return (
    <LabShell backHref="/control" right={<RoomBadge room={room} />}>
      <div className="grid lg:grid-cols-[1fr_minmax(0,420px)] gap-10 items-start">
        {/* 왼쪽: 성취 + 안내 */}
        <div>
          {done === 4 ? (
            <div className="rounded-3xl bg-g1 text-white p-7 mb-6" style={{ animation: "fadeIn 0.4s" }}>
              <p className="text-4xl mb-2">🎉</p>
              <h1 className="text-2xl font-extrabold mb-1">내 스마트팜 앱 완성!</h1>
              <p className="text-sm text-g4">4개 기능을 모두 직접 연결했어요.</p>
            </div>
          ) : (
            <div className="rounded-3xl bg-bg-card border border-brd p-7 mb-6">
              <h1 className="text-2xl font-extrabold mb-1.5">내 스마트팜 앱</h1>
              <p className="text-sm text-txt2 leading-relaxed">
                연결한 기능만 살아나요. 지금 <b className="text-g1">{done}/4</b> 완성! 남은
                단계를 연결해 앱을 완성해 보세요.
              </p>
            </div>
          )}

          <div className="mb-6">
            <div className="flex items-center justify-between text-xs font-bold mb-1.5">
              <span className="text-g1">완성도</span>
              <span className="text-txt2">{done} / 4</span>
            </div>
            <div className="h-2.5 rounded-full bg-g5 overflow-hidden">
              <div
                className="h-full bg-g3 transition-all duration-500"
                style={{ width: `${(done / 4) * 100}%` }}
              />
            </div>
          </div>

          <div className="space-y-2.5">
            {STEP_LINKS.map((s) => {
              const on = state.stations[s.key].active;
              return (
                <Link
                  key={s.key}
                  href={s.href}
                  className="flex items-center justify-between bg-bg-card border border-brd rounded-2xl px-4 py-3 hover:border-g3 transition"
                >
                  <span className="text-sm font-bold">{s.label}</span>
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                      on ? "bg-g3 text-g1" : "bg-[#F2F2EE] text-txt3"
                    }`}
                  >
                    {on ? "연결됨" : "미연결"}
                  </span>
                </Link>
              );
            })}
          </div>

          <p className="text-xs text-txt3 mt-6 leading-relaxed">
            👉 오른쪽 화면이 실제 <b>모바일 앱</b>에서 보이는 모습이에요. 실습은 넓은 PC
            화면에서, 결과물은 앱 크기로 확인해요.
          </p>
        </div>

        {/* 오른쪽: 폰 사이즈 결과물 */}
        <div className="app-mock mx-auto lg:mx-0">
          <div className="bg-[#1f2933] text-white text-center text-[11px] py-1.5 font-bold">
            🌱 닥터 그린
          </div>
          <div className="p-3 space-y-3 max-h-[640px] overflow-y-auto thin-scroll">
            {/* 홈 · 날씨 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">홈 · 오늘 날씨</p>
              {weather ? (
                <div className="flex items-center gap-3 bg-bg-card border border-brd rounded-2xl p-4">
                  <span className="text-3xl">{SKY_EMOJI[weather.sky] ?? "🌡"}</span>
                  <div>
                    <p className="text-base font-extrabold">
                      {weather.region} {weather.temp}°C
                    </p>
                    <p className="text-[12px] text-txt3">{weather.sky}</p>
                  </div>
                </div>
              ) : (
                <Locked step="STEP 1" href="/control/weather" label="날씨" />
              )}
            </div>

            {/* AI 진단 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">AI 진단</p>
              {diag ? (
                <div className="bg-bg-card border border-brd rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className="text-[12px] font-extrabold px-2 py-0.5 rounded-full text-white"
                      style={{ background: LABEL_COLOR[diag.label] ?? "#999" }}
                    >
                      {diag.label}
                    </span>
                    <span className="text-sm font-extrabold text-g1">{diag.confidence}%</span>
                  </div>
                  <p className="text-[12px] text-txt2">
                    {diag.crop} · 최근 진단 {state.diagnoses.length}건
                  </p>
                </div>
              ) : (
                <Locked step="STEP 2" href="/control/yolo" label="AI 진단" />
              )}
            </div>

            {/* 실시간 분석 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">실시간 분석</p>
              {sensor && chart.length > 0 ? (
                <div className="bg-bg-card border border-brd rounded-2xl p-3">
                  <div className="flex gap-2 mb-2">
                    <span className="text-[12px] font-bold text-orange">🌡 {sensor.temp}°C</span>
                    <span className="text-[12px] font-bold text-blue">💧 {sensor.hum}%</span>
                  </div>
                  <ResponsiveContainer width="100%" height={90}>
                    <LineChart data={chart}>
                      <XAxis dataKey="time" hide />
                      <YAxis hide domain={[0, 100]} />
                      <Line type="monotone" dataKey="온도" stroke="#FFA500" strokeWidth={2} dot={false} isAnimationActive={false} />
                      <Line type="monotone" dataKey="습도" stroke="#4A90E2" strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <Locked step="STEP 3" href="/control/sensor" label="실시간 그래프" />
              )}
            </div>

            {/* 실시간 카메라 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">실시간 카메라</p>
              {camOn ? (
                <div className="rounded-2xl overflow-hidden border border-brd bg-[#10241c] aspect-video relative flex items-center justify-center">
                  <span className="text-4xl" style={{ animation: "simPulse 2s infinite" }}>🍓</span>
                  <div className="absolute top-2 left-2 flex items-center gap-1 bg-black/60 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" style={{ animation: "simPulse 1.2s infinite" }} />
                    LIVE
                  </div>
                </div>
              ) : (
                <Locked step="STEP 4" href="/control/camera" label="실시간 카메라" />
              )}
            </div>
          </div>
        </div>
      </div>
    </LabShell>
  );
}
