"use client";

// ━━━ STEP 3 — IoT 센서 연결 ━━━
//   ▸ 실물 모드: 교육용 Supabase 환경변수가 있고, 내 방 보드(esp32-NN)가
//     최근 60초 안에 데이터를 보냈으면 → 진짜 간이 스마트팜 보드 값을 2초 폴링으로 표시.
//   ▸ 가상 모드: 그 외에는 기존 "완전 가상 ESP32" 시뮬레이션으로 자동 폴백.
//     (보드가 안 켜져도 수업이 멈추지 않는 안전망)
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
  eduConfigured,
  fetchRecentReadings,
  fetchDevice,
  setDeviceLed,
  setDeviceFan,
  startDevicePump,
  pumpColumnAvailable,
  secondsSince,
  serverNow,
  hasFreshReading,
  EduReading,
  EduDevice,
} from "@/lib/eduSupabase";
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
  Lightbulb,
  LightbulbOff,
  Fan,
  Wifi,
  WifiOff,
  Database,
  FlaskConical,
  Cpu,
} from "lucide-react";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 공통 상수
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const POLL_MS = 2000; // 보드 전송 주기와 같은 2초 폴링
const STALE_SEC = 15; // 이 시간 넘게 새 값이 없으면 "오프라인 의심" 경고

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 진입점 — 실물/가상 모드 판정 후 해당 실습 화면을 렌더
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
export default function SensorStationPage() {
  const [room] = useRoom();
  const deviceId = `esp32-${room.padStart(2, "0")}`;
  const configured = eduConfigured();

  // checking: 실물 보드가 살아있는지 확인 중 / real: 실물 / virtual: 시뮬레이션
  const [mode, setMode] = useState<"checking" | "real" | "virtual">(
    configured ? "checking" : "virtual"
  );

  // 프로브: 내 보드의 최근 60초 데이터가 있으면 실물 모드로
  const runProbe = useCallback(async () => {
    try {
      const rows = await fetchRecentReadings(deviceId, 5);
      setMode(hasFreshReading(rows) ? "real" : "virtual");
    } catch {
      setMode("virtual"); // 네트워크·설정 문제 → 수업은 가상 모드로 계속
    }
  }, [deviceId]);

  // "다시 찾기" 버튼용 — 확인 중 화면을 먼저 보여주고 프로브
  const probe = useCallback(() => {
    setMode("checking");
    void runProbe();
  }, [runProbe]);

  useEffect(() => {
    // 첫 진입은 이미 "checking" 상태로 시작하므로 프로브만 돌린다
    // (setTimeout 0 — effect 본문에서 직접 setState 하지 않기 위한 킥오프)
    if (!configured) return;
    const t = setTimeout(runProbe, 0);
    return () => clearTimeout(t);
  }, [configured, runProbe]);

  if (mode === "checking") {
    return (
      <LabShell backHref="/control" right={<RoomBadge room={room} />}>
        <div
          className="max-w-md mx-auto mt-16 bg-bg-card border border-brd rounded-2xl p-8 text-center"
          style={{ animation: "simPulse 2s ease-in-out infinite" }}
        >
          <RadioTower className="w-10 h-10 text-g1 mx-auto mb-3" />
          <p className="text-base font-extrabold">실물 보드를 찾는 중…</p>
          <p className="text-sm text-txt3 mt-1 font-mono">{deviceId}</p>
          <p className="text-xs text-txt3 mt-2">
            보드가 응답하지 않으면 가상 모드로 자동 전환돼요.
          </p>
        </div>
      </LabShell>
    );
  }

  if (mode === "real") {
    return (
      <RealSensorLab
        room={room}
        deviceId={deviceId}
        onSwitchVirtual={() => setMode("virtual")}
      />
    );
  }

  return (
    <VirtualSensorLab
      room={room}
      deviceId={deviceId}
      // 환경변수는 있는데 보드가 조용할 때만 "가상 모드" 배너 + 다시 찾기 버튼
      banner={
        configured ? (
          <div className="rounded-2xl border-2 border-[#F0C36D] bg-[#FFF8E7] p-4 flex flex-wrap items-center gap-3">
            <FlaskConical className="w-5 h-5 text-[#B45309] shrink-0" />
            <p className="text-sm text-txt2 leading-relaxed flex-1 min-w-[220px]">
              <b className="text-[#B45309]">가상 모드로 진행 중</b> — 내 보드(
              <span className="font-mono">{deviceId}</span>)의 최근 데이터가 없어요. 보드
              전원과 WiFi를 확인하고 다시 찾아보세요. 그동안 실습은 시뮬레이션으로 계속돼요.
            </p>
            <button
              onClick={probe}
              className="shrink-0 bg-[#B45309] text-white font-extrabold text-xs px-4 py-2 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              실물 보드 다시 찾기
            </button>
          </div>
        ) : null
      }
    />
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 실물 모드 — 진짜 간이 스마트팜(ESP32) 보드 값을 2초 폴링으로 보여주고 LED를 제어
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function RealSensorLab({
  room,
  deviceId,
  onSwitchVirtual,
}: {
  room: string;
  deviceId: string;
  onSwitchVirtual: () => void;
}) {
  const state = useRoomState(room);
  const active = state.stations.sensor.active;

  const [readings, setReadings] = useState<EduReading[]>([]);
  const [device, setDevice] = useState<EduDevice | null>(null);
  const [ping, setPing] = useState(0); // 새 측정값이 "실제로 도착한" 순간마다 +1 → 흐름도 재생
  const [now, setNow] = useState(() => Date.now());
  const [failCount, setFailCount] = useState(0);
  const [ledPending, setLedPending] = useState(false);
  const [ledMsg, setLedMsg] = useState<string | null>(null);
  const [fanPending, setFanPending] = useState(false);
  const [fanMsg, setFanMsg] = useState<string | null>(null);
  const [pumpPending, setPumpPending] = useState(false); // PATCH 전송 중 (연타 방지 1차)
  const [pumpMsg, setPumpMsg] = useState<string | null>(null);

  const lastIdRef = useRef<number>(0);
  // 신선도 판정용 — "newest id가 마지막으로 바뀐" 로컬 시각. PC 시계가 서버와 어긋나도
  // (시계 스큐) created_at 비교와 달리 로컬 경과 시간만 쓰므로 판정이 틀어지지 않는다.
  const [lastArrivalAt, setLastArrivalAt] = useState<number | null>(null);
  const pollSeqRef = useRef(0); // 폴링 응답 순서 역전 가드 (늦게 도착한 옛 응답 무시)
  const activatedRef = useRef(active);
  const pumpRunningRef = useRef(false); // pump_on=true를 한 번이라도 봤는가 (완료 감지용)

  // 신선도 배지용 1초 시계
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // 2초 폴링 — 측정값 최근 60개 + 보드 제어 상태
  useEffect(() => {
    let stopped = false;
    const poll = async () => {
      const seq = ++pollSeqRef.current;
      try {
        const [rows, dev] = await Promise.all([
          fetchRecentReadings(deviceId, 60),
          fetchDevice(deviceId),
        ]);
        // 순서 역전 가드 — 더 새 요청이 이미 나갔으면 이 (옛) 응답은 버린다
        if (stopped || seq !== pollSeqRef.current) return;
        setReadings(rows);
        if (dev) setDevice(dev);
        setFailCount(0);
        const newest = rows[rows.length - 1];
        if (newest && newest.id !== lastIdRef.current) {
          const isFirst = lastIdRef.current === 0;
          lastIdRef.current = newest.id;
          // 신선도 기준 시각 갱신 — 첫 관측은 실제 도착 시점을 모르므로 서버 시계
          // (Date 헤더 보정) 기준 나이만큼 과거로 되돌려 "오래된 값이 새로 온 척"을 막는다
          setLastArrivalAt(
            isFirst
              ? Date.now() - secondsSince(newest.created_at, serverNow()) * 1000
              : Date.now()
          );
          setPing((p) => p + 1); // 실제 수신에 맞춰 애니메이션 재생
          // 첫 실물 측정값이 도착한 순간 스테이션 연결(완료) 처리 — 가상 모드와 같은 규칙
          if (!activatedRef.current) {
            activatedRef.current = true;
            activateStation(room, "sensor", { device_id: deviceId, mode: "real" });
          }
          // 최신 실물 값을 가상 스토어에도 한 줄 미러링 — 캡스톤 '내 앱' 미리보기와
          // 규칙 시뮬레이터 초기값이 실제 값으로 자연스럽게 채워진다
          if (newest.temp != null && newest.hum != null) {
            insertSensor(room, {
              device_id: newest.device_id,
              temp: newest.temp,
              hum: newest.hum,
              soil: newest.soil ?? undefined,
            });
          }
        }
      } catch {
        if (!stopped && seq === pollSeqRef.current) setFailCount((c) => c + 1);
      }
    };
    poll();
    const t = setInterval(poll, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [room, deviceId]);

  // LED 토글 → devices.led_on PATCH → 보드가 폴링으로 읽어 실제 LED 반영
  const toggleLed = async () => {
    if (ledPending) return;
    const want = !(device?.led_on ?? false);
    setLedPending(true);
    setLedMsg(null);
    try {
      const updated = await setDeviceLed(deviceId, want);
      if (updated) {
        setDevice(updated);
        setLedMsg(
          want
            ? "명령 전송 완료! 실제 보드의 LED가 켜집니다 (보드가 2초마다 확인해요)"
            : "명령 전송 완료! 실제 보드의 LED가 꺼집니다"
        );
      } else {
        setLedMsg("보드 정보를 찾지 못했어요. 선생님께 알려주세요.");
      }
    } catch {
      setLedMsg("명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.");
    } finally {
      setLedPending(false);
    }
  };

  // 환기팬 토글 → devices.fan_on PATCH → 보드가 폴링으로 읽어 실제 팬 반영
  const toggleFan = async () => {
    if (fanPending) return;
    const want = !(device?.fan_on ?? false);
    setFanPending(true);
    setFanMsg(null);
    try {
      const updated = await setDeviceFan(deviceId, want);
      if (updated) {
        setDevice(updated);
        setFanMsg(
          want
            ? "명령 전송 완료! 실제 보드의 환기팬이 돌아가요 (보드가 2초마다 확인해요)"
            : "명령 전송 완료! 실제 보드의 환기팬이 멈춰요"
        );
      } else {
        setFanMsg("보드 정보를 찾지 못했어요. 선생님께 알려주세요.");
      }
    } catch {
      setFanMsg("명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.");
    } finally {
      setFanPending(false);
    }
  };

  // 워터펌프 1회 급수 — pump_on=true PATCH → 보드가 4초 급수 후 스스로 false로 되돌림.
  // 폴링으로 false 복귀를 감지해 "급수 완료"를 표시한다.
  const pumpOn = device?.pump_on ?? false;
  const pumpSupported = pumpColumnAvailable(); // false면 DB에 migration-002 미적용
  const runPump = async () => {
    if (pumpPending || pumpOn) return; // 연타·급수 중 재전송 방지
    setPumpPending(true);
    setPumpMsg(null);
    try {
      const updated = await startDevicePump(deviceId);
      if (updated) {
        setDevice(updated); // pump_on=true 반영 → 버튼이 즉시 "급수 중"으로 잠긴다
        setPumpMsg("급수 명령 전송! 보드가 4초 동안 물을 주고 스스로 멈춰요…");
      } else {
        setPumpMsg("보드 정보를 찾지 못했어요. 선생님께 알려주세요.");
      }
    } catch {
      setPumpMsg(
        pumpColumnAvailable()
          ? "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요."
          : "데이터베이스에 아직 펌프 준비가 안 됐어요. 선생님께 알려주세요. (migration-002 실행 필요)"
      );
    } finally {
      setPumpPending(false);
    }
  };

  // 급수 완료 감지: pump_on true → (보드가 4초 뒤 스스로 끔) → 폴링에서 false로 복귀
  useEffect(() => {
    if (pumpOn) {
      pumpRunningRef.current = true;
    } else if (pumpRunningRef.current) {
      pumpRunningRef.current = false;
      setPumpMsg("급수 완료! 보드가 4초 급수를 마치고 스스로 펌프를 껐어요.");
    }
  }, [pumpOn]);

  const last = readings[readings.length - 1];
  // 신선도 = "마지막으로 새 측정값이 도착한 로컬 시각"으로부터의 경과 (시계 스큐 무관)
  const ageSec =
    last && lastArrivalAt != null
      ? Math.max(0, Math.round((now - lastArrivalAt) / 1000))
      : null;
  const stale = ageSec == null || ageSec > STALE_SEC;
  const troubled = failCount >= 5; // 연속 실패 → 네트워크 문제 안내

  const chart = readings.slice(-60).map((r) => ({
    time: fmtTime(r.created_at),
    온도: r.temp ?? undefined,
    습도: r.hum ?? undefined,
    토양수분: r.soil ?? undefined,
  }));

  return (
    <LabShell
      backHref="/control"
      right={<RoomBadge room={room} />}
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      <StationTitle
        step={3}
        emoji={<Thermometer className="w-8 h-8 text-g1" />}
        title="IoT 센서 연결 — 실물 보드"
        sub="내 자리의 진짜 스마트팜 보드가 보내는 값이에요"
        active={active}
      />

      <LabColumns
        left={
          <>
            <ConceptCard emoji={<RadioTower className="w-5 h-5 text-g1" />} title="지금 보는 값은 진짜예요!">
              내 자리의{" "}
              <b>
                <Term
                  word="ESP32"
                  desc="센서 값을 인터넷으로 보내는 역할을 하는 이 실습의 작은 컴퓨터예요."
                />
              </b>{" "}
              보드가 온도·습도·토양수분을 재서 <b>2초마다</b> 인터넷으로{" "}
              <b>
                <Term
                  word="Supabase"
                  desc="센서 값이나 진단 결과 같은 정보를 차곡차곡 저장해두는 큰 표(창고)예요."
                />
                (데이터베이스)
              </b>
              에 보내고 있어요. 이 화면은 그 데이터를 2초마다 물어봐서(폴링) 그래프로 그려요.
              센서에 <b>입김을 불거나 흙에 물을 조금 주면</b> 값이 정말로 변해요!
            </ConceptCard>

            {/* ① 내 보드 상태 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={1}>내 보드 확인하기</StepTitle>
              <div
                className={`rounded-xl p-4 border-2 transition ${
                  stale ? "border-[#F0C36D] bg-[#FFF8E7]" : "border-g3 bg-g5"
                }`}
                style={!stale ? { animation: "simPulse 2s ease-in-out infinite" } : undefined}
              >
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3">
                    <Cpu className={`w-6 h-6 shrink-0 ${stale ? "text-[#B45309]" : "text-g1"}`} />
                    <div>
                      <p className="text-sm font-extrabold">
                        간이 스마트팜 보드 (실물){" "}
                        <span className="text-[10px] font-extrabold text-white bg-g1 rounded-full px-2 py-0.5 align-middle">
                          실물 모드
                        </span>
                      </p>
                      <p className="text-xs font-mono text-txt3">device_id: {deviceId}</p>
                    </div>
                  </div>
                  {/* 신선도 배지 */}
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-extrabold px-3 py-1.5 rounded-full ${
                      stale ? "bg-[#B45309] text-white" : "bg-g3 text-g1"
                    }`}
                  >
                    {stale ? (
                      <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Wifi className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {ageSec == null || ageSec === Infinity
                      ? "수신 기록 없음"
                      : `마지막 수신 ${ageSec}초 전`}
                  </span>
                </div>
                {stale && (
                  <p className="mt-2 text-[11px] text-[#B45309] font-bold leading-relaxed">
                    {STALE_SEC}초 넘게 새 값이 없어요 — 보드가 꺼졌거나 WiFi가 끊겼을 수
                    있어요. 보드의 전원과 화면(LCD)을 확인해 보세요.
                  </p>
                )}
                {troubled && (
                  <p className="mt-2 text-[11px] text-red font-bold leading-relaxed">
                    데이터베이스 연결이 계속 실패하고 있어요. 인터넷 상태를 확인하거나, 아래의
                    &lsquo;가상 모드로 전환&rsquo;으로 실습을 이어가세요.
                  </p>
                )}
              </div>
              <div className="mt-3">
                <FlowDiagram
                  from={
                    <span className="inline-flex items-center gap-1">
                      <Thermometer className="w-3.5 h-3.5 shrink-0" />
                      실물 센서 → ESP32
                    </span>
                  }
                  pingKey={ping}
                />
              </div>
              <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
                초록 점이 지나갈 때마다 <b>진짜 측정값 하나가 방금 도착</b>한 거예요. 첫 값이
                도착하는 순간 스테이션이 연결돼요.
              </p>
            </div>

            {/* ② 실물 액추에이터 제어 — LED·환기팬·워터펌프 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={2}>실물 기계 움직여보기 (원격 제어)</StepTitle>
              <p className="text-sm text-txt2 leading-relaxed mb-3">
                버튼을 누르면 데이터베이스의{" "}
                <span className="font-mono text-xs">led_on·fan_on·pump_on</span> 값이 바뀌고,
                보드가 그 값을 읽어 <b className="text-g1">실제 LED·환기팬·워터펌프가 움직여요</b>.
                내가 만든 앱이 진짜 기계를 움직이는 순간!
              </p>

              {/* LED 토글 */}
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  onClick={toggleLed}
                  disabled={ledPending}
                  className={`font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 ${
                    device?.led_on ? "bg-bg-main border-2 border-brd text-txt2" : "bg-g1 text-white"
                  }`}
                >
                  {device?.led_on ? (
                    <>
                      <LightbulbOff className="w-4 h-4 shrink-0" />
                      LED 끄기
                    </>
                  ) : (
                    <>
                      <Lightbulb className="w-4 h-4 shrink-0" />
                      LED 켜기
                    </>
                  )}
                </button>
                <span
                  className={`text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    device?.led_on ? "bg-[#FFF3C4] text-[#B45309]" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  {ledPending ? "전송 중…" : device?.led_on ? "● LED 켜짐" : "○ LED 꺼짐"}
                </span>
              </div>
              {ledMsg && (
                <p
                  className="mt-2 text-[11px] font-bold text-txt2 leading-relaxed"
                  style={{ animation: "fadeIn 0.3s ease-out" }}
                >
                  {ledMsg}
                </p>
              )}

              {/* 환기팬 토글 */}
              <div className="mt-4 pt-4 border-t border-brd flex items-center gap-3 flex-wrap">
                <button
                  onClick={toggleFan}
                  disabled={fanPending}
                  className={`font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 ${
                    device?.fan_on ? "bg-bg-main border-2 border-brd text-txt2" : "bg-g1 text-white"
                  }`}
                >
                  <Fan
                    className="w-4 h-4 shrink-0"
                    style={device?.fan_on ? { animation: "spin 1.2s linear infinite" } : undefined}
                  />
                  {device?.fan_on ? "환기팬 끄기" : "환기팬 켜기"}
                </button>
                <span
                  className={`text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    device?.fan_on ? "bg-[#E9F2FC] text-[#2B6CB0]" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  {fanPending ? "전송 중…" : device?.fan_on ? "● 환기팬 켜짐" : "○ 환기팬 꺼짐"}
                </span>
              </div>
              {fanMsg && (
                <p
                  className="mt-2 text-[11px] font-bold text-txt2 leading-relaxed"
                  style={{ animation: "fadeIn 0.3s ease-out" }}
                >
                  {fanMsg}
                </p>
              )}

              {/* 워터펌프 — 1회 급수 (4초 후 보드가 스스로 멈춤) */}
              <div className="mt-4 pt-4 border-t border-brd flex items-center gap-3 flex-wrap">
                <button
                  onClick={runPump}
                  disabled={pumpPending || pumpOn || !pumpSupported}
                  className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  <Droplets className="w-4 h-4 shrink-0" />
                  {pumpOn ? "급수 중… (4초)" : "물 주기 (펌프 4초)"}
                </button>
                <span
                  className={`text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    pumpOn ? "bg-[#E9F2FC] text-[#2B6CB0]" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  {pumpPending
                    ? "전송 중…"
                    : pumpOn
                      ? "● 급수 중 — 곧 스스로 멈춰요"
                      : "○ 펌프 대기"}
                </span>
              </div>
              {pumpMsg && (
                <p
                  className="mt-2 text-[11px] font-bold text-txt2 leading-relaxed"
                  style={{ animation: "fadeIn 0.3s ease-out" }}
                >
                  {pumpMsg}
                </p>
              )}
              {!pumpSupported && (
                <p className="mt-2 text-[11px] font-bold text-[#B45309] leading-relaxed">
                  펌프는 데이터베이스 준비(migration-002) 후에 쓸 수 있어요 — 선생님께 알려주세요.
                </p>
              )}

              <p className="mt-3 text-[11px] text-txt3 leading-relaxed">
                보드는 약 2초마다 값을 확인해요 — 누르고 잠깐(2~3초) 기다리면 실물이 반응해요.
                펌프는 <b>한 번에 4초만</b> 물을 주고 스스로 멈추는 안전 방식이라, 급수 중에는
                버튼이 잠겨요.
              </p>
            </div>

            {/* ③ 생각 정리(성찰) — 가상 모드와 같은 키를 사용 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <div className="flex items-center gap-2 mb-2">
                <MessageSquareText className="w-5 h-5 shrink-0" />
                <h2 className="text-base font-extrabold">
                  생각 정리 — 화면의 값이 진짜 센서에서 온다는 걸 어떻게 확인할 수 있을까요?
                </h2>
              </div>
              <textarea
                value={state.reflections["sensor"] ?? ""}
                onChange={(e) => setReflection(room, "sensor", e.target.value)}
                rows={3}
                placeholder="예: 센서에 입김을 불었더니 그래프의 습도가 바로 올라갔어요."
                className="w-full rounded-xl border border-brd bg-bg-main p-3 text-sm text-txt2 leading-relaxed resize-none focus:outline-none focus:border-g3"
              />
            </div>

            {/* 안전망: 언제든 가상 모드로 */}
            <button
              onClick={onSwitchVirtual}
              className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2 inline-flex items-center gap-1.5 hover:border-g3"
            >
              <FlaskConical className="w-3.5 h-3.5 shrink-0" />
              가상 모드로 전환 (시뮬레이션 실습)
            </button>
          </>
        }
        right={
          <>
            {last && (
              <div className="flex gap-3">
                <div className="flex-1 bg-[#FFF3E6] rounded-2xl p-4 text-center">
                  <p className="text-xs text-txt3">실시간 온도</p>
                  <p className="text-3xl font-extrabold text-orange">
                    {last.temp != null ? `${last.temp}°C` : "—"}
                  </p>
                </div>
                <div className="flex-1 bg-[#E9F2FC] rounded-2xl p-4 text-center">
                  <p className="text-xs text-txt3">실시간 습도</p>
                  <p className="text-3xl font-extrabold text-blue">
                    {last.hum != null ? `${last.hum}%` : "—"}
                  </p>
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
                <p className="text-xs font-bold text-txt2 mb-1">실시간 측정 추이 (실물)</p>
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
            <RealTablePanel deviceId={deviceId} rows={readings} />
            {active && (
              <>
                <DoneBanner href="/control/app" cta={<span className="inline-flex items-center gap-1.5"><Smartphone className="w-4 h-4" />내 앱에서 확인</span>}>
                  실물 보드가 연결됐어요! 실시간 분석 기능이 켜졌어요.
                </DoneBanner>
                {/* 실물 모드에는 "연결 해제" 버튼이 없다 — 폴링이 곧바로 다시 연결해
                    버튼이 무의미하고 학생을 혼란스럽게 하기 때문 (가상 모드는 그대로) */}
                <p className="text-xs text-txt3 leading-relaxed">
                  실물 모드에서는 연결을 끊을 필요가 없어요 — 보드가 살아있는 동안
                  자동으로 연결돼요.
                </p>
              </>
            )}
          </>
        }
      />
    </LabShell>
  );
}

// ━━━ 실물 모드용 테이블 패널 — 진짜 Supabase의 최근 행을 그대로 보여준다 ━━━
//   (shared.tsx의 SupabasePanel은 "가상 Supabase" 라벨이라 실물용을 따로 둔다)
function RealTablePanel({ deviceId, rows }: { deviceId: string; rows: EduReading[] }) {
  const view = [...rows].reverse().slice(0, 8);
  return (
    <div className="rounded-2xl border border-brd overflow-hidden bg-bg-card shadow-sm">
      <div className="flex items-center gap-2 px-4 py-3 bg-[#1f2933]">
        <Database className="w-4 h-4 text-white shrink-0" />
        <span className="text-[13px] font-bold text-white">교육용 Supabase (실제)</span>
        <span className="text-xs font-mono text-[#9aa5b1] truncate">public.sensor_readings</span>
        <span className="ml-auto flex items-center gap-1 text-[11px] font-bold text-g3">
          <span className="w-1.5 h-1.5 rounded-full bg-g3 inline-block" /> live
        </span>
      </div>
      {view.length === 0 ? (
        <p className="px-4 py-10 text-sm text-txt3 text-center">
          아직 도착한 측정값이 없어요. 보드가 켜져 있는지 확인해 보세요.
        </p>
      ) : (
        <div className="overflow-x-auto thin-scroll">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-txt3 bg-[#F7F7F4]">
                {["id", "device_id", "temp", "hum", "soil", "created_at"].map((h) => (
                  <th key={h} className="text-left font-semibold px-3 py-2 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.map((r, idx) => (
                <tr
                  key={r.id}
                  className="border-t border-brd"
                  style={idx === 0 ? { animation: "simPop 0.5s ease-out" } : undefined}
                >
                  <td className="px-3 py-2 font-mono text-txt2 whitespace-nowrap">
                    {idx === 0 ? <span className="text-g1 font-bold">{r.id}</span> : r.id}
                  </td>
                  <td className="px-3 py-2 font-mono text-txt2 whitespace-nowrap">{r.device_id}</td>
                  <td className="px-3 py-2 font-mono text-txt2 whitespace-nowrap">{r.temp ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-txt2 whitespace-nowrap">{r.hum ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-txt2 whitespace-nowrap">{r.soil ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-txt2 whitespace-nowrap">
                    {fmtTime(r.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="px-4 py-2 text-[11px] text-txt3 border-t border-brd bg-[#FAFAF7]">
        {deviceId} · rows: {rows.length} · 2초마다 새로 가져옴
      </div>
    </div>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 가상 모드 — 기존 "완전 가상 ESP32" 시뮬레이션 (수업 안전망, 동작 동일)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function VirtualSensorLab({
  room,
  deviceId,
  banner,
}: {
  room: string;
  deviceId: string;
  banner?: React.ReactNode;
}) {
  const state = useRoomState(room);
  const active = state.stations.sensor.active;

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

      {banner && <div className="mb-5">{banner}</div>}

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
