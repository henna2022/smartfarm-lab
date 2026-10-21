"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  actuatorKind,
  ActuatorKind,
  ruleCondText,
  initSit,
  evalRule,
  actionLabel,
} from "./ruleDefs";
import {
  hasFreshReading,
  fetchRecentReadings,
  startDevicePump,
  setDeviceLed,
  setDeviceFan,
  DeviceApiError,
  teacherOnlyText,
  pumpRefusalText,
  EduReading,
} from "@/lib/eduSupabase";
import { markPumpSent, pumpWaitLeftMs } from "@/lib/pumpClock";
import { roomUsesRipeness } from "@/lib/leafModelConstants";
import { fmtTime, useLang } from "@/lib/lang";
import { RoomState } from "@/lib/sim";
import { AlertTriangle, Droplets, Fan, Lightbulb, RefreshCw } from "lucide-react";

// ━━━ 캡스톤 실물 연동: 규칙을 진짜 보드의 액추에이터에 적용하는 데모 ━━━
//   교육용 Supabase 환경변수가 있을 때(실물 모드)만 렌더된다.
//   행동이 조명(LED)·환기팬·물 주기 계열인 규칙을 골라, 조건을 "실제 최신 센서값"으로
//   평가하고 발동 여부에 따라 devices.led_on/fan_on/pump_on을 진짜로 바꾼다.
//   체험 모드(시뮬레이터) 동작은 그대로.
//
//   ⚠ 펌프 안전장치: 실물 급수는 보드당 최소 60초 간격(쿨다운)으로만 보낸다.
//     10초 주기 자동 평가에서 조건이 계속 참이어도 연속 급수로 물이 넘치지 않게 하기
//     위한 장치다. 보드 전체 쿨다운이므로 "같은 규칙 재급수 최소 60초"도 자연히 보장된다.
//     이 60초는 **앱이 명령을 보낸 순간**부터 세는 값이고, 그 시각은 화면 밖(lib/pumpClock,
//     `dg_pumpat:<방>`)에 둔다 — STEP 3 의 「물 주기」·23번 탐구와 같은 시계를 봐야
//     새로고침·화면 이동 뒤에도 보드 쿨다운(55초) 안에 헛명령을 보내지 않는다.
const PUMP_COOLDOWN_MS = 60_000;
//   ⚠ 쿨다운은 **속도**만 막고 **총량**은 안 막는다. 토양수분이 계속 40% 아래면(프로브가
//     흙에 덜 꽂힌 자리는 0% 로 들어온다) 연동을 켜 둔 채 두는 것만으로 60초마다 급수가
//     무기한 나간다 — 심화 20분이면 18회다. 화분이 작으면 '조금씩 계속'이 진짜 물넘침이다.
//     그래서 **연동 한 번당 급수 횟수**에도 상한을 둔다. 시연은 7분이라 5회면 넉넉하고,
//     연동을 껐다 켜면 다시 시작한다(교사가 의도적으로 더 보여 줄 길은 남긴다).
const PUMP_MAX_PER_LINK = 5;
//   ⚠ LED·환기팬 채터링 방지: evalRule은 이전 평가를 기억하지 않는 단일 경계 비교라,
//     센서값이 경계 근처(예: 토양수분 40%)에서 흔들리면 10초 평가마다 on/off가 뒤집힐 수
//     있다. 펌프처럼 1회성 물리 동작은 아니라도, 실물 LED·팬이 몇 초마다 계속 깜빡이는
//     것은 배선·릴레이 수명에도 나쁘고 학습 경험도 해친다. 값이 바뀐 뒤에도 이 시간 동안은
//     같은 방향으로 다시 뒤집지 않는다(시간축 완충 — "얼마나 자주"만 막고, 진짜 값 기반
//     히스테리시스(위 학습 위젯)는 여전히 학생이 직접 익힌다).
const ACT_MIN_TOGGLE_MS = 30_000;

const REAL_BRIDGE_COPY = {
  ko: {
    title: "실물 연동: 내 규칙이 진짜 기계를 움직여요",
    intro: (deviceId: string) => (
      <>
        행동이 <b className="text-g1">‘조명(LED)을 켠다’·‘환기팬을 켠다’·‘물을 준다’</b>인
        규칙을 <b>내 보드의 실제 최신 센서값</b>으로 평가해서, 발동하면 내 자리 보드(
        <span className="font-mono text-xs">{deviceId}</span>)의{" "}
        <b>실물 LED·환기팬·워터펌프가 진짜로 움직여요</b>. 연동을 켜면 10초마다 다시
        평가해요.{" "}
        <b className="text-txt2">‘해충 흔적이 보이면’·‘열매가 감지되면’·‘잎이 시들어 보이면’</b>은
        내 모델에 해충 칸이 없고 실물로 재는 장치도 없어 여기서는 늘 거짓이에요.
      </>
    ),
    noActRules: "실물로 움직일 규칙이 아직 없어요. 위 세 가지 행동 중 하나로 규칙을 만들어요.",
    linkOff: "실물 연동 끄기",
    linkOn: "실물 연동 켜기 (10초마다 자동)",
    linkStopped: "규칙이 바뀌어 실물 연동을 멈췄어요. 다시 켜면 지금 규칙으로 움직여요.",
    evaluating: "평가 중…",
    evaluateNow: "지금 바로 평가하기",
    ledOn: "실물 LED 켜짐",
    ledOff: "실물 LED 꺼짐",
    fanOn: "환기팬 켜짐",
    fanOff: "환기팬 꺼짐",
    pumpSent: "급수 1회 (4초) 보냄",
    pumpCooldown: (n: number) => `급수 대기 · 물넘침 방지 ${n}초 남음`,
    pumpIdle: "펌프 대기 (조건 미충족)",
    pumpRefused: "물 주기 명령을 보내지 않았어요",
    pumpCapped: (n: number) => `급수 ${n}회를 다 썼어요. 연동을 껐다 켜면 다시 시작해요`,
    evaluatedAt: (t: string) => `${t} 평가`,
    liveReading: (r: { temp: number | null; hum: number | null; soil: number | null; at: string }) => (
      <>
        실제 최신 센서값:{" "}
        <span className="text-orange">온도 {r.temp ?? "-"}°C</span> ·{" "}
        <span className="text-blue">습도 {r.hum ?? "-"}%</span> ·{" "}
        <span className="text-g1">토양수분 {r.soil ?? "-"}%</span>{" "}
        <span className="text-txt3">({r.at} 수신)</span>
      </>
    ),
    noReading:
      "내 보드의 측정값이 아직 없어요. 보드 전원과 WiFi를 확인해 보세요. (센서 조건은 시뮬레이터 값으로 평가했어요)",
    idle: "대기",
    then: "만약",
    firedLed: "발동 → LED ON",
    firedFan: "발동 → 팬 ON",
    firedPump: "발동 → 급수 1회",
    firedPumpHeld: "발동 · 급수는 대기 중",
    firedPumpRefused: "발동 · 물 주기 못 보냄",
    fetchError: "보드·데이터베이스와 통신하지 못했어요. 인터넷 확인 후 다시 시도해 보세요.",
    // 보드가 응답하지 않는 방 — STEP 3 과 같은 신선도 판정(hasFreshReading)을 쓴다
    introNoBoard: (deviceId: string) => (
      <>
        내 자리 보드(<span className="font-mono text-xs">{deviceId}</span>)가 지금{" "}
        <b>응답하지 않아요</b>. 보드 전원과 WiFi를 확인한 뒤 아래 <b>보드 다시 찾기</b>를
        눌러요.
      </>
    ),
    checkingBoard: "내 보드를 찾는 중…",
    retryBoard: "보드 다시 찾기",
    noBoardBadge: "보드 응답 없음",
    footer: (
      <>
        연동 중에는 STEP 3 수동 스위치보다 <b>규칙이 우선</b>해요. 보드가 명령을 받기까지
        10초쯤 걸려요. <b>물 주기</b>는 물넘침 방지를 위해{" "}
        <b>한 번에 4초씩, 최소 60초 간격</b>으로, <b>연동 한 번에 {PUMP_MAX_PER_LINK}회까지</b>만
        보내요.
      </>
    ),
  },
  en: {
    title: "Real hardware link: your rules move real machines",
    intro: (deviceId: string) => (
      <>
        Rules whose action is{" "}
        <b className="text-g1">
          &lsquo;Turn on the LED light&rsquo;, &lsquo;Turn on the vent fan&rsquo;, or
          &lsquo;Water the plants&rsquo;
        </b>{" "}
        get evaluated against <b>your board&apos;s real, latest sensor values</b>. When they
        fire, your seat&apos;s board (<span className="font-mono text-xs">{deviceId}</span>)
        makes the <b>real LED, vent fan, and water pump actually move</b>. While linked, it
        re-evaluates every 10 seconds.{" "}
        <b className="text-txt2">
          &lsquo;pest signs appear&rsquo;, &lsquo;fruit is detected&rsquo; and &lsquo;leaves look wilted&rsquo;
        </b>{" "}
        are always false here: your model has no pest class, and no real sensor measures fruit or wilting.
      </>
    ),
    noActRules: "No rules for real hardware yet. Build a rule with one of the three actions above.",
    linkOff: "Turn off hardware link",
    linkOn: "Turn on hardware link (auto every 10s)",
    linkStopped: "Your rules changed, so the hardware link stopped. Turn it on again to use the current rules.",
    evaluating: "Evaluating…",
    evaluateNow: "Evaluate now",
    ledOn: "Real LED on",
    ledOff: "Real LED off",
    fanOn: "Vent fan on",
    fanOff: "Vent fan off",
    pumpSent: "Sent 1 watering (4s)",
    pumpCooldown: (n: number) => `Watering on hold · anti-overflow cooldown, ${n}s left`,
    pumpIdle: "Pump idle (condition not met)",
    pumpRefused: "Watering command not sent",
    pumpCapped: (n: number) =>
      `All ${n} waterings for this link are used. Turn the link off and on to start over`,
    evaluatedAt: (t: string) => `Evaluated ${t}`,
    liveReading: (r: { temp: number | null; hum: number | null; soil: number | null; at: string }) => (
      <>
        Latest real sensor values:{" "}
        <span className="text-orange">temp {r.temp ?? "-"}°C</span> ·{" "}
        <span className="text-blue">humidity {r.hum ?? "-"}%</span> ·{" "}
        <span className="text-g1">soil moisture {r.soil ?? "-"}%</span>{" "}
        <span className="text-txt3">(received {r.at})</span>
      </>
    ),
    noReading:
      "No reading from your board yet. Check its power and WiFi. (Sensor conditions were evaluated with the simulator values.)",
    idle: "Idle",
    then: "If",
    firedLed: "Fired → LED ON",
    firedFan: "Fired → Fan ON",
    firedPump: "Fired → 1 watering",
    firedPumpHeld: "Fired · watering on hold",
    firedPumpRefused: "Fired · watering not sent",
    fetchError: "Couldn't reach the board or database. Check your internet and try again.",
    introNoBoard: (deviceId: string) => (
      <>
        Your seat&apos;s board (<span className="font-mono text-xs">{deviceId}</span>) is{" "}
        <b>not responding</b>{" "}
        right now. Check its power and Wi-Fi, then press <b>Look for the board again</b> below.
      </>
    ),
    checkingBoard: "Looking for your board…",
    retryBoard: "Look for the board again",
    noBoardBadge: "Board not responding",
    footer: (
      <>
        While linked, <b>rules take priority</b>{" "}over the STEP 3 manual switches. The board
        takes about 10 seconds to pick up a command. <b>Watering</b> is limited to{" "}
        <b>4 seconds at a time, at least 60 seconds apart</b>{" "}to prevent overflow, and to{" "}
        <b>{PUMP_MAX_PER_LINK} waterings per link</b>.
      </>
    ),
  },
} as const;

export function RealActuatorBridge({ room, state }: { room: string; state: RoomState }) {
  const lang = useLang();
  const c = REAL_BRIDGE_COPY[lang];
  const deviceId = `esp32-${room.padStart(2, "0")}`;
  const actRules = state.automation_rules.filter((r) => actuatorKind(r.action) !== null);

  const [linked, setLinked] = useState(false); // "실물 연동" 토글 (10초 주기 자동 평가)
  // 연동을 켤 때의 규칙 묶음. 연동 중에는 이 규칙만 평가하고, 규칙이 바뀌면 스스로 멈춘다 —
  //   캡스톤 대결용으로 규칙을 고치는 사이(예: 「열매가 보이면 물을 준다」) 실제 펌프가 따라 움직이면 안 된다.
  const rulesKey = JSON.stringify(state.automation_rules.map((r) => [r.id, r.condition, r.condition2 ?? "", r.action]));
  const [linkedKey, setLinkedKey] = useState<string | null>(null);
  const rulesChanged = linked && linkedKey !== rulesKey;
  const active = linked && !rulesChanged;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 내 보드가 살아 있는가 — STEP 3 과 **같은 판정**(hasFreshReading, 120초 창)을 쓴다.
  //   이 검사가 없던 동안, 보드가 없는 방(체험 모드로 STEP 3 을 한 자리)에서도 이 카드가
  //   "내 자리 보드의 실물 LED·환기팬·워터펌프가 진짜로 움직여요"라고 약속했다. 학생이
  //   시킨 대로 눌러도 아무 일이 없고, 화면은 그 이유를 말하지 않았다.
  const [board, setBoard] = useState<"checking" | "live" | "down">("checking");
  const [result, setResult] = useState<{
    at: string;
    reading: EduReading | null;
    firedIds: number[];
    ledOn: boolean | null; // null = LED 규칙이 없어서 건드리지 않음
    fanOn: boolean | null; // null = 환기팬 규칙이 없어서 건드리지 않음
    pump: "sent" | "cooldown" | "capped" | "refused" | "idle" | null; // null = 물 주기 규칙 없음 · refused = 서버 거절(이유는 error 줄)
    cooldownLeft: number; // pump가 "cooldown"일 때 남은 초
  } | null>(null);

  // state는 렌더마다 새 파생값(actRules 등)을 만들므로 ref로 최신값만 들고 간다
  // — evaluate의 함수 정체성을 고정해 10초 인터벌이 렌더마다 리셋(연쇄 호출)되는 것을 막는다
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  // 켤 때 찍어 둔 규칙 — 10초 평가는 최신 규칙이 아니라 이것만 본다
  const linkedRulesRef = useRef<RoomState["automation_rules"] | null>(null);
  const activeRef = useRef(false); // 「지금 바로 평가하기」는 연동 중이 아니면 최신 규칙으로 한 번만 본다
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  // 평가 세대 — 연동을 켜고 끄거나 규칙이 바뀌거나 화면을 떠나면 올라간다. 평가는 시작할 때의
  //   세대를 들고 센서 조회 등을 기다린 뒤 다시 본다: 그 사이 바뀌었으면 명령을 보내지 않는다.
  //   (인터벌을 정리해도 이미 진행 중인 평가는 취소되지 않아, 끈 뒤에 팬·펌프가 움직일 수 있었다)
  const genRef = useRef(0);
  useEffect(() => {
    genRef.current++;
  }, [active, rulesKey]);
  useEffect(
    () => () => {
      genRef.current++;
    },
    []
  );
  const busyRef = useRef(false); // 평가 중복 실행 방지
  const pumpCountRef = useRef(0); // 이번 연동에서 보낸 급수 횟수 (총량 상한)
  // 직전에 "전송 성공한" LED·팬 값 — 변화가 있을 때만 PATCH 한다.
  // (10초마다 무조건 전송하면, 발동 규칙이 없을 때 STEP 3에서 수동으로 켠 LED를
  //  강제로 꺼버리는 문제가 있었다. null = 아직 전송한 적 없음)
  const lastSentRef = useRef<{ led: boolean | null; fan: boolean | null }>({
    led: null,
    fan: null,
  });
  // 각 액추에이터를 마지막으로 "실제로 전송"한 시각 — ACT_MIN_TOGGLE_MS 안에는 값이
  // 바뀌어도 재전송하지 않는다(채터링 방지). 0 이면 아직 한 번도 안 보낸 것이라
  // 첫 발동은 지연 없이 바로 나간다.
  const lastToggleAtRef = useRef<{ led: number; fan: number }>({ led: 0, fan: 0 });

  // 규칙 조건을 실제 최신 센서값으로 평가 → 발동 여부를 실물 액추에이터에 반영
  const evaluate = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const gen = genRef.current;
    const stale = () => genRef.current !== gen;
    try {
      const s = stateRef.current;
      const rules = ((activeRef.current ? linkedRulesRef.current : null) ?? s.automation_rules).filter(
        (r) => actuatorKind(r.action) !== null
      );
      const rows = await fetchRecentReadings(deviceId, 1);
      if (stale()) return; // 조회를 기다리는 사이 연동을 끄거나 규칙을 바꿨다 — 명령을 보내지 않는다
      // 보드가 아직 살아 있는가 — 마운트 프로브(probeBoard)와 **같은 판정**을 매 평가마다 한다.
      //   이 검사가 없던 동안, 연동을 켠 뒤 보드가 죽으면(전원·WiFi) 10초마다 헛평가가 계속됐다.
      //   화면은 세 시간 전 값을 「실제 최신 센서값」으로 제시하고 「발동! → 급수 1회」를 단정하며
      //   실제로 pump_on 을 계속 내보냈다 — 그 명령을 가져갈 보드가 없는데도.
      //   여기서 board 를 내려 두면 아래 useEffect 의 board !== "live" 가드가 평가를 멈추고,
      //   기존 「보드 응답 없음」 카드와 「보드 다시 찾기」가 그대로 살아난다.
      if (!hasFreshReading(rows)) {
        setBoard("down");
        setResult(null);
        return;
      }
      const reading = rows[rows.length - 1] ?? null;
      // 시뮬레이터와 똑같은 판정 함수를 재사용하되, 센서 항목만 실제 값으로 덮어쓴다
      const sit = initSit(s, roomUsesRipeness(room));
      if (reading) {
        if (reading.temp != null) sit.temp = reading.temp;
        if (reading.hum != null) sit.hum = reading.hum;
        if (reading.soil != null) sit.soil = reading.soil;
      }
      const fired = rules.filter((r) => evalRule(r, sit));
      const firedOf = (kind: ActuatorKind) =>
        fired.filter((r) => actuatorKind(r.action) === kind);
      const hasKind = (kind: ActuatorKind) =>
        rules.some((r) => actuatorKind(r.action) === kind);

      // LED·팬: 해당 규칙이 있을 때만, 그리고 "직전 전송값에서 바뀌었을 때만" PATCH
      // (변화 없는데 매번 전송하면 STEP 3 수동 조작을 강제로 되돌려 버린다)
      const ops: Promise<unknown>[] = [];
      const now = Date.now();
      let ledOn: boolean | null = null;
      if (hasKind("led")) {
        const want = firedOf("led").length > 0;
        if (
          lastSentRef.current.led !== want &&
          now - lastToggleAtRef.current.led >= ACT_MIN_TOGGLE_MS
        ) {
          ops.push(
            setDeviceLed(deviceId, want).then(() => {
              lastSentRef.current.led = want; // 전송 성공 시에만 기억 (실패 시 다음 평가에서 재시도)
              lastToggleAtRef.current.led = now;
            })
          );
        }
        // 최소 간격 안이면 이번 사이클은 건너뛴다 — 화면엔 실제 장치 상태(마지막 전송값)를 보여준다
        ledOn = lastSentRef.current.led ?? want;
      }
      let fanOn: boolean | null = null;
      if (hasKind("fan")) {
        const want = firedOf("fan").length > 0;
        if (
          lastSentRef.current.fan !== want &&
          now - lastToggleAtRef.current.fan >= ACT_MIN_TOGGLE_MS
        ) {
          ops.push(
            setDeviceFan(deviceId, want).then(() => {
              lastSentRef.current.fan = want;
              lastToggleAtRef.current.fan = now;
            })
          );
        }
        fanOn = lastSentRef.current.fan ?? want;
      }
      await Promise.all(ops);
      if (stale()) return; // 펌프는 LED·팬 전송을 기다린 뒤에 다시 본다

      // 펌프: 발동 시 1회 급수(보드가 4초 후 스스로 끔) — 단, 60초 쿨다운(물넘침 방지)
      //   + 연동 한 번당 PUMP_MAX_PER_LINK 회까지만 (총량 상한 — 방치 급수 차단)
      let pump: "sent" | "cooldown" | "capped" | "refused" | "idle" | null = null;
      let cooldownLeft = 0;
      let refusedWhy: string | null = null;
      if (hasKind("pump")) {
        if (firedOf("pump").length > 0) {
          // 마지막 급수 시각은 화면 밖(방 스코프 저장소)에 둔다 — useRef 로 들고 있으면
          //   새로고침·화면 이동으로 0 이 되고, STEP 3 에서 방금 준 물도 모른다.
          //   그 상태로 보내면 보드는 쿨다운이라 조용히 건너뛰는데 화면은 「급수 1회 보냄」이다.
          const leftMs = pumpWaitLeftMs(room, PUMP_COOLDOWN_MS);
          if (pumpCountRef.current >= PUMP_MAX_PER_LINK) {
            pump = "capped";
          } else if (leftMs === 0) {
            try {
              await startDevicePump(deviceId);
              markPumpSent(room); // 전송 성공 시에만 쿨다운 시작 (STEP 3 가드도 이 값을 본다)
              pumpCountRef.current += 1;
              pump = "sent";
            } catch (e) {
              // 서버가 펌프 쿨다운으로 거절한 경우(PUMP_COOLDOWN) — 다른 PC·STEP 3 화면에서
              // 방금 눌러 이 화면의 로컬 쿨다운 기록(위 leftMs 가드)이 못 잡은 상황이다.
              // sensor/page.tsx의 같은 처리와 같은 결로, "인터넷 확인"이라는 무관한 오류로
              // 뭉개지 않고 서버가 알려준 남은 시간을 이번 사이클의 결과로 보여준다 — 그래야
              // 아래 setResult가 이번 사이클에 이미 성공한 LED·팬 결과까지 함께 남긴다
              // (여기서 바깥 catch로 던지면 그 결과까지 통째로 사라지고 setResult 자체가
              // 건너뛰어진다).
              // 측정값 끊김·측정값 확인 실패·잠금(BOARD_OFF·CHECK_FAILED·PUMP_LOCKED)도 같은 이유로 이번 사이클의 펌프 결과로 받는다.
              // 거절 이유는 아래 error 줄에 따로 남긴다.
              if (e instanceof DeviceApiError && e.code === "PUMP_COOLDOWN") {
                pump = "cooldown";
                cooldownLeft = Math.ceil((e.waitMs ?? PUMP_COOLDOWN_MS) / 1000);
              } else {
                refusedWhy = pumpRefusalText(e, lang);
                if (!refusedWhy) throw e;
                pump = "refused";
              }
            }
          } else {
            pump = "cooldown";
            cooldownLeft = Math.ceil(leftMs / 1000);
          }
        } else {
          pump = "idle";
        }
      }

      setResult({
        at: new Date().toISOString(),
        reading,
        firedIds: fired.map((r) => r.id),
        ledOn,
        fanOn,
        pump,
        cooldownLeft,
      });
      if (refusedWhy) setError(refusedWhy);
    } catch (e) {
      setError(teacherOnlyText(e, lang) ?? pumpRefusalText(e, lang) ?? c.fetchError);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [deviceId, room, lang, c.fetchError]);

  // 연동을 껐다 켜면(=linked 자체가 바뀌면) 규칙 상태를 재확립한다 — 급수 총량 상한도
  // 이때만 다시 센다. board 는 여기 의존성에 넣지 않는다: 넣으면 "연동은 계속 켠 채로
  // 와이파이 순단 등으로 board 가 잠깐 down 됐다가 다시 live 로 돌아오기만 해도" 이
  // effect 가 재실행돼 pumpCountRef 가 조용히 0으로 리셋된다 — 학생이 연동 토글을 한
  // 번도 안 건드렸는데(오히려 board!=="live" 인 동안은 토글 자체가 안 보인다) 급수
  // 총량 상한이 무력화되는 경로가 생긴다.
  useEffect(() => {
    if (!linked) return;
    lastSentRef.current = { led: null, fan: null };
    pumpCountRef.current = 0; // 급수 총량 상한도 연동 단위로 다시 센다
  }, [linked]);

  // 연동 ON이면 즉시 1회 + 10초마다 자동 평가.
  //   보드가 응답하지 않는 동안에는 돌리지 않는다 — 켜 둔 채 두면 10초마다 헛평가만 하고
  //   화면은 "발동! → LED ON"이라고 단정한다(아무도 그 명령을 가져가지 않는데도).
  useEffect(() => {
    if (!active || board !== "live") return;
    const first = setTimeout(evaluate, 0); // 즉시 1회 (effect 본문 밖에서 setState)
    const t = setInterval(evaluate, 10_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [active, board, evaluate]);

  const toggleLink = () => {
    if (active) {
      setLinked(false);
      setLinkedKey(null);
      linkedRulesRef.current = null;
    } else {
      linkedRulesRef.current = state.automation_rules;
      setLinkedKey(rulesKey);
      setLinked(true);
    }
  };

  // 보드 생존 프로브 — 진입 시 1회, 「보드 다시 찾기」로 재시도.
  //   연동이 켜져 있는 동안은 evaluate 가 매번 신선도를 다시 보므로 여기서 폴링하지 않는다.
  const probeBoard = useCallback(async () => {
    setBoard("checking");
    try {
      const rows = await fetchRecentReadings(deviceId, 5);
      setBoard(hasFreshReading(rows) ? "live" : "down");
    } catch {
      setBoard("down"); // 네트워크·설정 문제 — 실물을 약속하지 않는 쪽이 안전하다
    }
  }, [deviceId]);

  useEffect(() => {
    const t = setTimeout(probeBoard, 0); // effect 본문에서 직접 setState 하지 않기 위한 킥오프
    return () => clearTimeout(t);
  }, [probeBoard]);

  // 규칙별 발동 배지 문구 (액추에이터 종류별)
  //   펌프는 발동했다고 늘 물이 나가는 게 아니다 — 쿨다운(60초)이나 연동당 상한에 걸리면
  //   명령을 보내지 않는다. 그때도 「발동! → 급수 1회」라고 하면 같은 카드 안에서
  //   「급수 대기 — 58초 남음」과 정면으로 어긋나, 학생이 물이 나간 줄 안다.
  const firedLabel = (kind: ActuatorKind | null) =>
    kind === "led"
      ? c.firedLed
      : kind === "fan"
        ? c.firedFan
        : result?.pump === "cooldown"
          ? c.firedPumpHeld
          : result?.pump === "refused" || result?.pump === "capped" // 서버 거절·연동당 상한: 기다려도 나가지 않는다
            ? c.firedPumpRefused
            : c.firedPump;

  return (
    <section className="mt-8 rounded-3xl bg-bg-card p-6 sm:p-8 shadow-sm">
      <h2 className="text-xl font-extrabold mb-1.5 flex items-center gap-2">
        <Lightbulb className="w-5 h-5 text-g1" /> {c.title}
      </h2>
      <p className="text-sm text-txt2 leading-relaxed mb-5">
        {board === "down" ? c.introNoBoard(deviceId) : c.intro(deviceId)}
      </p>

      {/* 보드가 응답하지 않는 방 — 실물을 약속하지 않고, 다시 찾을 길만 준다 */}
      {board === "down" ? (
        <div
          role="alert"
          className="rounded-2xl bg-[#fffbeb] border border-[#fde68a] p-4 flex flex-wrap items-center gap-x-3 gap-y-2"
        >
          <p className="text-sm font-extrabold text-[#B45309] flex items-center gap-2 flex-1 min-w-[200px]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {c.noBoardBadge}
          </p>
          <button
            onClick={probeBoard}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-txt2 border border-brd bg-bg-card rounded-lg px-3 py-1.5 hover:border-g3"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" /> {c.retryBoard}
          </button>
        </div>
      ) : board === "checking" ? (
        <p className="text-sm text-txt3 text-center py-6 border border-dashed border-brd rounded-2xl">
          {c.checkingBoard}
        </p>
      ) : actRules.length === 0 ? (
        <p className="text-sm text-txt3 text-center py-6 border border-dashed border-brd rounded-2xl">
          {c.noActRules}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <button
              onClick={toggleLink}
              aria-pressed={active}
              className={`text-sm font-extrabold rounded-xl px-5 py-2.5 transition active:scale-[0.98] ${
                active ? "bg-red text-white" : "bg-g1 text-white"
              }`}
            >
              {active ? c.linkOff : c.linkOn}
            </button>
            <button
              onClick={evaluate}
              disabled={busy}
              className="text-sm font-extrabold rounded-xl px-5 py-2.5 bg-g3 text-g1 transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? c.evaluating : c.evaluateNow}
            </button>
          </div>

          {rulesChanged && (
            <p role="status" className="mb-4 rounded-xl bg-[#FFF8E7] px-4 py-3 text-sm font-bold text-orange">
              {c.linkStopped}
            </p>
          )}

          {result && (
            <div className="flex flex-wrap items-center gap-2 mb-4">
              {result.ledOn !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    result.ledOn ? "bg-[#FFF3C4] text-[#B45309]" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                  {result.ledOn ? c.ledOn : c.ledOff}
                </span>
              )}
              {result.fanOn !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    result.fanOn ? "bg-[#E9F2FC] text-[#2B6CB0]" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  <Fan className="w-3.5 h-3.5 shrink-0" />
                  {result.fanOn ? c.fanOn : c.fanOff}
                </span>
              )}
              {result.pump !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    result.pump === "sent"
                      ? "bg-[#E9F2FC] text-[#2B6CB0]"
                      : result.pump === "cooldown" || result.pump === "capped" || result.pump === "refused"
                        ? "bg-[#FFF8E7] text-[#B45309]"
                        : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  <Droplets className="w-3.5 h-3.5 shrink-0" />
                  {result.pump === "sent"
                    ? c.pumpSent
                    : result.pump === "cooldown"
                      ? c.pumpCooldown(result.cooldownLeft)
                      : result.pump === "capped"
                        ? c.pumpCapped(PUMP_MAX_PER_LINK)
                        : result.pump === "refused"
                          ? c.pumpRefused
                          : c.pumpIdle}
                </span>
              )}
              <span className="text-xs font-bold text-txt3">{c.evaluatedAt(fmtTime(result.at, lang))}</span>
            </div>
          )}

          {result?.reading ? (
            <p className="text-xs font-bold text-txt2 mb-3">
              {c.liveReading({
                temp: result.reading.temp,
                hum: result.reading.hum,
                soil: result.reading.soil,
                at: fmtTime(result.reading.created_at, lang),
              })}
            </p>
          ) : result ? (
            <p className="text-xs font-bold text-[#B45309] mb-3">{c.noReading}</p>
          ) : null}

          <div className="space-y-2.5">
            {actRules.map((r) => {
              const fired = result?.firedIds.includes(r.id) ?? false;
              return (
                <div
                  key={r.id}
                  className={`flex items-center gap-3 rounded-2xl px-4 py-3 border transition ${
                    fired ? "bg-g5 border-g3" : "bg-bg-card border-brd"
                  }`}
                >
                  <span
                    className={`text-xs font-extrabold px-2.5 py-1 rounded-full whitespace-nowrap ${
                      fired ? "bg-g1 text-white" : "bg-[#F2F2EE] text-txt3"
                    }`}
                  >
                    {fired ? firedLabel(actuatorKind(r.action)) : c.idle}
                  </span>
                  <p className="text-sm text-txt2 flex-1 min-w-0 leading-normal">
                    {c.then} <b className={fired ? "text-g1" : "text-txt"}>{ruleCondText(r, lang)}</b> →{" "}
                    <b className={fired ? "text-g1" : "text-txt2"}>{actionLabel(r.action, lang)}</b>
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}

      {error && <p className="text-xs font-bold text-red mt-3">{error}</p>}

      {/* 실물 동작 설명 — 보드가 응답하지 않는 방에서는 지킬 수 없는 약속이라 감춘다 */}
      {board === "live" && (
        <p className="text-xs text-txt3 leading-relaxed mt-4">{c.footer}</p>
      )}
    </section>
  );
}
