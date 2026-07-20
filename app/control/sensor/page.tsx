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
  setReflection,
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
import {
  Thermometer,
  Droplet,
  Droplets,
  Send,
  Wind,
  Search,
  RotateCcw,
  MessageSquareText,
  PartyPopper,
  Eye,
  Power,
  PowerOff,
  RadioTower,
  Smartphone,
} from "lucide-react";

export default function SensorStationPage() {
  const [room] = useRoom();
  const state = useRoomState(room);
  const active = state.stations.sensor.active;
  const deviceId = `esp32-${room.padStart(2, "0")}`;

  const [power, setPower] = useState(active);
  const [temp, setTemp] = useState(24);
  const [hum, setHum] = useState(60);
  const [soil, setSoil] = useState(55); // 토양수분(%) — 물 주기(관수) 판단 기준
  const [auto, setAuto] = useState(false);
  const [ping, setPing] = useState(0);

  // ━━━ 🔎 이상치 탐정 게임 (로컬 상태, 영구저장 X) ━━━
  const DET_TOTAL = 16; // 이번 라운드에 보낼 측정 횟수
  type DetPhase = "idle" | "running" | "choosing";
  const [detPhase, setDetPhase] = useState<DetPhase>("idle");
  const [detSamples, setDetSamples] = useState<{ seq: number; time: string }[]>([]);
  const [spikeSeq, setSpikeSeq] = useState<number | null>(null); // 정답 순번(1-based)
  const [guess, setGuess] = useState<number | null>(null); // 학생이 고른 순번
  const detTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearDetTimers = () => {
    detTimers.current.forEach(clearTimeout);
    detTimers.current = [];
  };

  // 언마운트 시 타이머 정리(누수 방지)
  useEffect(() => () => clearDetTimers(), []);

  const send = useCallback(
    (breath = false, water = false) => {
      const t = +(temp + (Math.random() * 1.2 - 0.6)).toFixed(1);
      let h = hum + (Math.random() * 3 - 1.5) + (breath ? 22 : 0);
      h = +Math.max(0, Math.min(100, h)).toFixed(1);
      // 토양수분: ±1 노이즈, '물 주기'를 누르면 +25 튄다 (정수)
      const sm = Math.round(
        Math.max(0, Math.min(100, soil + (Math.random() * 2 - 1) + (water ? 25 : 0)))
      );
      insertSensor(room, { device_id: deviceId, temp: t, hum: h, soil: sm });
      // 첫 전송 성공 순간에 스테이션 연결(완료) 처리 — 전원만 켠 상태로는 미완료
      if (!active) activateStation(room, "sensor", { device_id: deviceId });
      setPing((p) => p + 1);
    },
    [temp, hum, soil, room, deviceId, active]
  );

  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  const powerOn = (on: boolean) => {
    setPower(on);
    if (!on) {
      setAuto(false);
      resetDetective();
    }
  };

  useEffect(() => {
    if (!auto || !power) return;
    const id = setInterval(() => sendRef.current(false), 1500);
    return () => clearInterval(id);
  }, [auto, power]);

  // 탐정 시작: 자동측정을 멈추고, DET_TOTAL회 측정값을 ~600ms 간격으로 순차 전송.
  // 처음/끝을 제외한 임의의 1회에서 습도에 +22~26을 더해 스파이크를 만든다.
  const startDetective = () => {
    clearDetTimers();
    setAuto(false); // 자동측정과 동시 진행 방지
    setGuess(null);
    setDetSamples([]);
    setDetPhase("running");
    // 스파이크 순번: 2 ~ DET_TOTAL-1 (처음/끝 제외)
    const spike = 2 + Math.floor(Math.random() * (DET_TOTAL - 2));
    setSpikeSeq(spike);
    for (let i = 1; i <= DET_TOTAL; i++) {
      const seq = i;
      const timer = setTimeout(() => {
        const t = +(temp + (Math.random() * 1.2 - 0.6)).toFixed(1);
        let h = hum + (Math.random() * 3 - 1.5);
        if (seq === spike) h += 22 + Math.random() * 4; // +22~26 스파이크
        h = +Math.max(0, Math.min(100, h)).toFixed(1);
        const sm = Math.round(Math.max(0, Math.min(100, soil + (Math.random() * 2 - 1))));
        const row = insertSensor(room, { device_id: deviceId, temp: t, hum: h, soil: sm });
        setPing((p) => p + 1);
        setDetSamples((prev) => [...prev, { seq, time: fmtTime(row.created_at) }]);
        if (seq === DET_TOTAL) setDetPhase("choosing");
      }, seq * 600);
      detTimers.current.push(timer);
    }
  };

  const pickGuess = (seq: number) => {
    if (detPhase !== "choosing" || guess !== null) return;
    setGuess(seq);
  };

  const resetDetective = () => {
    clearDetTimers();
    setDetPhase("idle");
    setDetSamples([]);
    setGuess(null);
    setSpikeSeq(null);
  };

  const detBusy = detPhase === "running";
  const detCorrect =
    guess !== null && spikeSeq !== null && Math.abs(guess - spikeSeq) <= 1;

  const rows = state.sensor_readings;
  const chart = rows.slice(-30).map((r) => ({
    time: fmtTime(r.created_at),
    온도: r.temp,
    습도: r.hum,
    토양수분: r.soil, // 예전 저장분(soil 없음)은 undefined → 그래프에서 자연히 빠짐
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
        emoji={<Thermometer className="w-8 h-8 text-g1" />}
        title="IoT 센서 연결"
        sub="온도·습도·토양수분 센서 값을 실시간으로 전송해요"
        active={active}
      />

      <LabColumns
        left={
          <>
            <ConceptCard emoji={<RadioTower className="w-5 h-5 text-g1" />} title="센서 값은 어떻게 앱까지 올까요?">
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
                    {power ? (
                      <Power className="w-6 h-6 text-g1 shrink-0" />
                    ) : (
                      <PowerOff className="w-6 h-6 text-txt3 shrink-0" />
                    )}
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
              <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
                전원은 준비 단계예요. 측정값이 처음 전송되는 순간 스테이션이 연결돼요.
              </p>
            </div>

            {power && (
              <>
                {/* ② 슬라이더 */}
                <div className="bg-bg-card border border-brd rounded-2xl p-5">
                  <StepTitle n={2}>센서가 재는 값 (직접 조절)</StepTitle>
                  <div className="space-y-4">
                    <div>
                      <div className="flex justify-between text-sm font-bold mb-1">
                        <span className="inline-flex items-center gap-1">
                          <Thermometer className="w-4 h-4 text-orange shrink-0" />
                          온도
                        </span>
                        <span className="text-orange">{temp}°C</span>
                      </div>
                      <input
                        type="range" min={0} max={40} step={0.5} value={temp}
                        aria-label="온도 (0~40도)"
                        onChange={(e) => setTemp(+e.target.value)}
                        className="w-full accent-orange"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-sm font-bold mb-1">
                        <span className="inline-flex items-center gap-1">
                          <Droplet className="w-4 h-4 text-blue shrink-0" />
                          습도
                        </span>
                        <span className="text-blue">{hum}%</span>
                      </div>
                      <input
                        type="range" min={0} max={100} step={1} value={hum}
                        aria-label="습도 (0~100퍼센트)"
                        onChange={(e) => setHum(+e.target.value)}
                        className="w-full accent-blue"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-sm font-bold mb-1">
                        <span className="inline-flex items-center gap-1">
                          <Droplets className="w-4 h-4 text-g1 shrink-0" />
                          토양수분
                        </span>
                        <span className="text-g1">{soil}%</span>
                      </div>
                      <input
                        type="range" min={0} max={100} step={1} value={soil}
                        aria-label="토양수분 (0~100퍼센트)"
                        onChange={(e) => setSoil(+e.target.value)}
                        className="w-full accent-g1"
                      />
                    </div>
                  </div>
                  <p className="mt-3 text-[11px] text-txt3 leading-relaxed">
                    토양수분은 실물 센서 보드에도 있는 항목이에요. 공기 습도가 아니라 흙이 얼마나
                    젖어 있는지를 재서, <b>물 주기(관수)를 판단하는 기준</b>이 돼요.
                  </p>
                </div>

                {/* ③ 전송 */}
                <div className="bg-bg-card border border-brd rounded-2xl p-5">
                  <StepTitle n={3}>측정값 전송하기</StepTitle>
                  <div className="mb-3">
                    <FlowDiagram from={<span className="inline-flex items-center gap-1"><Thermometer className="w-3.5 h-3.5 shrink-0" />센서 → ESP32</span>} pingKey={ping} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => send(false)}
                      disabled={detBusy}
                      className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                    >
                      <Send className="w-4 h-4 shrink-0" />
                      측정값 1회 전송
                    </button>
                    <button
                      onClick={() => setAuto((a) => !a)}
                      disabled={detBusy}
                      className={`font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed ${
                        auto ? "bg-red text-white" : "bg-g3 text-g1"
                      }`}
                    >
                      {auto ? "⏸ 자동측정 정지" : "▶ 자동측정 시작"}
                    </button>
                    <button
                      onClick={() => send(true)}
                      disabled={detBusy}
                      className="bg-bg-main border-2 border-brd text-txt2 font-bold text-sm px-5 py-2.5 rounded-xl hover:border-g3 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                    >
                      <Wind className="w-4 h-4 shrink-0" />
                      입김 불기 (습도 ↑)
                    </button>
                    <button
                      onClick={() => send(false, true)}
                      disabled={detBusy}
                      className="bg-bg-main border-2 border-brd text-txt2 font-bold text-sm px-5 py-2.5 rounded-xl hover:border-g3 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                    >
                      <Droplets className="w-4 h-4 shrink-0" />
                      물 주기 (토양수분 ↑)
                    </button>
                  </div>
                  {detBusy && (
                    <p className="mt-2 text-[11px] text-txt3">
                      탐정 게임이 진행 중이에요. 끝나면 다시 사용할 수 있어요.
                    </p>
                  )}
                </div>

                {/* ④ 🔎 이상치 탐정 게임 */}
                <div className="bg-bg-card border border-brd rounded-2xl p-5">
                  <div className="flex items-center gap-2 mb-2">
                    <Search className="w-5 h-5 shrink-0" />
                    <h2 className="text-base font-extrabold">이상치 탐정</h2>
                  </div>
                  <p className="text-sm text-txt2 leading-relaxed mb-3">
                    앱이 자동으로 측정값을 여러 번 보내는데,{" "}
                    <b>딱 한 번 습도가 갑자기 튀어요(이상치).</b> 오른쪽 그래프를 잘 보고,
                    몇 번째 측정에서 튀었는지 찾아보세요!
                  </p>

                  {detPhase === "idle" && (
                    <button
                      onClick={startDetective}
                      className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                    >
                      <Search className="w-4 h-4 shrink-0" />
                      탐정 시작
                    </button>
                  )}

                  {detPhase === "running" && (
                    <div className="rounded-xl border-2 border-g3 bg-g5 p-4">
                      <p className="text-sm font-bold text-g1">
                        측정값을 보내는 중… ({detSamples.length}/{DET_TOTAL})
                      </p>
                      <p className="text-xs text-txt2 mt-1">
                        오른쪽 &lsquo;실시간 측정 추이&rsquo; 그래프를 지켜보세요{" "}
                        <Eye className="w-4 h-4 inline-block align-text-bottom" />
                      </p>
                    </div>
                  )}

                  {detPhase === "choosing" && guess === null && (
                    <>
                      <p className="text-sm font-bold mb-2">
                        그래프에서 습도가 갑자기 튄 지점이 몇 번째였을까요? 아래에서 골라보세요.
                      </p>
                      <div className="grid grid-cols-8 gap-1.5">
                        {detSamples.map((s) => (
                          <button
                            key={s.seq}
                            onClick={() => pickGuess(s.seq)}
                            title={s.time}
                            className="py-2 rounded-lg text-sm font-extrabold bg-bg-main border-2 border-brd text-txt2 hover:border-g3 hover:text-g1 transition active:scale-[0.97]"
                          >
                            {s.seq}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {detPhase === "choosing" && guess !== null && (
                    <>
                      <div
                        className={`rounded-xl p-4 border-2 ${
                          detCorrect
                            ? "border-g3 bg-g5 text-g1"
                            : "border-red bg-[#FDECEC] text-red"
                        }`}
                        style={{ animation: "fadeIn 0.3s ease-out" }}
                      >
                        <p className="text-sm font-extrabold flex items-center gap-1.5">
                          {detCorrect ? (
                            <>
                              <PartyPopper className="w-4 h-4 shrink-0" />
                              {`정답! ${spikeSeq}번째에서 습도가 확 튀었어요`}
                            </>
                          ) : (
                            `아쉬워요. 실제로는 ${spikeSeq}번째였어요`
                          )}
                        </p>
                        <p className="text-xs mt-1 text-txt2">
                          내가 고른 순번: {guess}번째
                        </p>
                      </div>
                      <button
                        onClick={resetDetective}
                        className="mt-3 bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-4 h-4 shrink-0" />
                        다시 하기
                      </button>
                    </>
                  )}

                  <p className="mt-3 text-[11px] text-txt3 leading-relaxed">
                    실제 농장에서도 &lsquo;평소와 다른 값&rsquo;을 빨리 찾아내는 게 중요해요. 그게
                    고장·이상의 신호거든요.
                  </p>
                </div>

                {/* ⑤ 🤔 생각 정리(성찰) */}
                <div className="bg-bg-card border border-brd rounded-2xl p-5">
                  <div className="flex items-center gap-2 mb-2">
                    <MessageSquareText className="w-5 h-5 shrink-0" />
                    <h2 className="text-base font-extrabold">
                      생각 정리 — 데이터에서 이상한 값을 빨리 찾아내면 농장에 어떤 도움이 될까요?
                    </h2>
                  </div>
                  <textarea
                    value={state.reflections["sensor"] ?? ""}
                    onChange={(e) => setReflection(room, "sensor", e.target.value)}
                    rows={3}
                    placeholder="예: 물통이 새거나 센서가 고장 났을 때 빨리 알아채서 작물을 지킬 수 있어요."
                    className="w-full rounded-xl border border-brd bg-bg-main p-3 text-sm text-txt2 leading-relaxed resize-none focus:outline-none focus:border-g3"
                  />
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
                <div className="flex-1 bg-g5 rounded-2xl p-4 text-center">
                  <p className="text-xs text-txt3">실시간 토양수분</p>
                  <p className="text-3xl font-extrabold text-g1">
                    {last.soil != null ? `${last.soil}%` : "—"}
                  </p>
                </div>
              </div>
            )}
            {chart.length > 0 && (
              <div className="bg-bg-card border border-brd rounded-2xl p-4">
                <p className="text-xs font-bold text-txt2 mb-1">실시간 측정 추이</p>
                <p className="text-[11px] text-txt3 mb-1">
                  <span className="text-orange font-bold">온도(실선)</span> ·{" "}
                  <span className="text-blue font-bold">습도(실선)</span> ·{" "}
                  <span className="font-bold" style={{ color: "#8B5A2B" }}>토양수분(점선)</span>
                </p>
                <ResponsiveContainer width="100%" height={180}>
                  <LineChart data={chart}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="time" tick={{ fontSize: 10 }} interval="preserveEnd" />
                    <YAxis tick={{ fontSize: 10 }} domain={[0, 100]} />
                    <Tooltip />
                    <Line type="monotone" dataKey="온도" stroke="#FFA500" strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="습도" stroke="#4A90E2" strokeWidth={2} dot={false} isAnimationActive={false} />
                    {/* 색약 대응: 토양수분은 점선 — 색이 없어도 다른 두 실선과 구분된다 */}
                    <Line type="monotone" dataKey="토양수분" stroke="#8B5A2B" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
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
                { key: "soil", label: "soil" },
                { key: "created_at", label: "created_at" },
              ]}
              rows={rows}
              emptyHint="전원을 켜고 '측정값 전송'을 누르면 행이 쌓여요."
              format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
            />
            {active && (
              <>
                <DoneBanner href="/control/app" cta={<span className="inline-flex items-center gap-1.5"><Smartphone className="w-4 h-4" />내 앱에서 확인</span>}>
                  실시간 분석 기능이 켜졌어요! ({rows.length}개 측정값 전송됨)
                </DoneBanner>
                <button
                  onClick={() => {
                    deactivateStation(room, "sensor");
                    setPower(false);
                    setAuto(false);
                    resetDetective();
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
