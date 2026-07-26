"use client";

// ━━━ STEP 3 — IoT 센서 연결 ━━━
//   ▸ 실물 모드: 교육용 Supabase 환경변수가 있고, 내 방 보드(esp32-NN)가
//     최근 60초 안에 데이터를 보냈으면 → 진짜 간이 스마트팜 보드 값을 2초 폴링으로 표시.
//   ▸ 체험 모드: 그 외에는 기존 시뮬레이션(체험 모드)으로 자동 폴백.
//     (보드가 안 켜져도 수업이 멈추지 않는 안전망)
//   ▸ 화면 구성: StepWizard(공용) — 세부 단계를 한 화면에 하나씩 크게 보여준다.
//     실물: ① 내 보드 확인 → ② LCD에 내 이름 → ③ GPIO 탐구 → ④ 센서 실험 → ⑤ 원격 제어
//     체험: ① 전원 → ② 측정 실험 → ③ 이상치 탐정 (LCD·GPIO는 실물 보드 연결 시 안내)
//   ▸ 새 활동 2종(LCD·GPIO)은 SQL 편집기 연출 — 학생이 실제 UPDATE 문의 빈칸을
//     채워 실행한다. 실행 시 앱이 Supabase REST 로 같은 내용의 PATCH 를 보낸다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import {
  useRoom,
  useRoomState,
  insertSensor,
  activateStation,
  deactivateStation,
  setGpioGuess,
  clearGpioGuesses,
  recordSqlAttempt,
  wizardKey,
} from "@/lib/sim";
import {
  eduConfigured,
  fetchRecentReadings,
  fetchDevice,
  setDeviceLed,
  setDeviceFan,
  startDevicePump,
  setDeviceLcdName,
  sendProbePin,
  pumpColumnAvailable,
  exploreColumnsAvailable,
  secondsSince,
  serverNow,
  hasFreshReading,
  EduReading,
  EduDevice,
} from "@/lib/eduSupabase";
import {
  LabShell,
  RoomBadge,
  ProgressBadge,
  TeacherCheckButton,
  StationTitle,
  ConceptCard,
  StepTitle,
  StepWizard,
  FlowDiagram,
  SupabasePanel,
  DoneBanner,
  fmtTime,
  Term,
  useRequireRoom,
  type WizardSubStep,
} from "../shared";
import {
  Thermometer,
  Droplet,
  Droplets,
  Send,
  Wind,
  Search,
  RotateCcw,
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
  Play,
  Zap,
  Lock,
  Check,
  X,
} from "lucide-react";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 공통 상수
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const POLL_MS = 2000; // 앱의 조회 주기 (보드 전송 주기와는 별개)
// 이 시간 넘게 새 값이 없으면 "오프라인 의심" 경고.
//   ▸ 보드의 전송 주기 설정은 2초지만, 실측(2026-07-26 esp32-01, 39개 구간)은
//     중앙값 8.3초·평균 10.3초·최대 45.3초였다. TLS 핸드셰이크가 매 요청 새로
//     일어나 루프 한 바퀴가 그만큼 걸린다. 급수 직후가 특히 길다.
//   ▸ 15초로 두면 정상 보드에서 경고가 수시로 뜬다 — 그것도 학생이 가장 집중해서
//     보는 물 주기 직후에. 실측 최대의 조금 위로 올려 오경보를 없앤다.
const STALE_SEC = 50;
// GPIO 신호 후 재전송 잠금의 **최소** 시간. 실제 해제는 보드가 probe_pin 을
// 스스로 null 로 되돌렸을 때다 (아래 효과) — 실측 반응은 10~16초라 4초 고정이면
// 학생이 다음 핀을 덮어써서 앞 핀이 영영 펄스를 내지 않는다.
const PROBE_COOLDOWN_MS = 4000;
const PROBE_MAX_LOCK_MS = 30_000; // 보드가 끝내 응답하지 않아도 이만큼이면 푼다
// 펌프(23번)는 급수 쿨다운 55초를 급수와 공유한다. 쿨다운 중이면 보드가 펄스를
// 생략하고 플래그만 되돌리는데, 앱에서는 그것이 "정상 처리"와 똑같이 보인다 —
// 학생은 23번을 "아무 일 없음"으로 확신하고 채점에서 틀린다. 그래서 앱이 마지막
// 급수 시각을 기억해 두었다가, 쿨다운이 풀리기 전에는 아예 보내지 않고 남은 시간을
// 알려준다. 보드가 명령을 받아 가는 지연까지 감안해 55초보다 넉넉하게 잡는다.
const PUMP_COOLDOWN_GUARD_MS = 95_000;

// ━━━ GPIO 탐구 — 후보 핀과 정답 (firmware/src/main.cpp 화이트리스트와 동일) ━━━
const GPIO_PINS = [18, 19, 23, 26, 27] as const;
type GuessKey = "led" | "fan" | "pump" | "none";
const GPIO_ANSWERS: Record<number, GuessKey> = {
  18: "led",
  19: "fan",
  23: "pump",
  26: "none",
  27: "none",
};
const GUESS_LABELS: Record<GuessKey, string> = {
  led: "LED 조명",
  fan: "환기팬",
  pump: "물 펌프",
  none: "아무 일 없음",
};
const GUESS_OPTIONS: { value: "" | GuessKey; label: string }[] = [
  { value: "", label: "아직 모름" },
  { value: "led", label: "LED 조명" },
  { value: "fan", label: "환기팬" },
  { value: "pump", label: "물 펌프" },
  { value: "none", label: "아무 일 없음" },
];

// 방 번호별로 순서는 섞이지만 같은 방에서는 항상 같은 순서 (역할 유추 방지 + 결정적 UI)
function stablePinOrder(room: string): number[] {
  const hash = (s: string) => {
    let h = 0;
    for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
    return Math.abs(h);
  };
  return [...GPIO_PINS].sort(
    (a, b) => (hash(`${room}:${a}`) % 997) - (hash(`${room}:${b}`) % 997)
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SQL 검사기 — 학생이 처음부터 끝까지 직접 타이핑한 UPDATE 문을 엄격하게 검사한다
//   ▸ 정답 형태(값만 다름, 나머지는 글자 그대로):
//       update public.devices set lcd_name = 'NAME' where id = 'esp32-NN';
//       update public.devices set probe_pin = PIN where id = 'esp32-NN';
//   ▸ 코딩 수업이므로 관대하지 않다 — 소문자·띄어쓰기 한 칸·세미콜론까지 정확해야
//     통과하고, 처음 어긋난 지점을 짚어 주는 오류 메시지로 스스로 고치게 한다.
//   ▸ 보안: 임의 SQL은 절대 실행하지 않는다 — 검사에 통과한 두 형태만 값을 뽑아
//     같은 내용의 REST PATCH 로 바꿔 보낸다. 그 외에는 요청 자체가 나가지 않는다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
type SqlCheck = { ok: true; value: string } | { ok: false; error: string };

function checkEduSql(
  input: string,
  column: "lcd_name" | "probe_pin",
  deviceId: string
): SqlCheck {
  const err = (error: string): SqlCheck => ({ ok: false, error });
  // PPT에서 복사할 때 섞일 수 있는 줄바꿈 없는 공백(nbsp)만 일반 공백으로 (검사 완화 아님)
  const s = input.replace(/ /g, " ").trim();
  if (!s) return err("선생님 화면의 SQL을 그대로 입력한 뒤 실행을 눌러요.");
  if (s.includes("\n")) return err("문장은 줄바꿈 없이 한 줄로 이어 써요.");

  let i = 0;
  const word = () => (/^[^\s]+/.exec(s.slice(i)) ?? [""])[0];
  // 다음 글자가 "정확히 한 칸"인지 — 문장이 끊겼으면 마저 쓰라고 안내
  const spaceAfter = (label: string): string | null => {
    if (i >= s.length) return "문장이 아직 끝나지 않았어요 — 세미콜론(;)까지 마저 써요.";
    if (s[i] !== " ") return `「${label}」 뒤에 빈칸 한 칸이 필요해요.`;
    i += 1;
    if (s[i] === " ")
      return `띄어쓰기는 한 칸만 써요 — 「${label}」 뒤에 빈칸이 두 개 이상이에요.`;
    return null;
  };

  // 1) update
  {
    const w = word();
    if (w !== "update") {
      if (w.toLowerCase() === "update")
        return err(`SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`);
      return err(`「${w}」는 알 수 없는 명령이에요. update로 시작해야 해요.`);
    }
    i += w.length;
  }
  {
    const e = spaceAfter("update");
    if (e) return err(e);
  }

  // 2) public.devices
  {
    const w = word();
    if (w !== "public.devices") {
      if (w.toLowerCase() === "public.devices")
        return err(`테이블 이름은 소문자로 써요. 지금 입력: 「${w}」`);
      if (w.toLowerCase() === "devices")
        return err(`테이블은 public.devices라고 정확히 써요. 지금 입력: 「${w}」`);
      return err(`devices 테이블이 아니에요. 지금 입력: 「${w}」`);
    }
    i += w.length;
  }
  {
    const e = spaceAfter("public.devices");
    if (e) return err(e);
  }

  // 3) set
  {
    const w = word();
    if (w !== "set") {
      if (w.toLowerCase() === "set")
        return err(`SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`);
      return err(`public.devices 다음에는 set이 와야 해요. 지금 입력: 「${w}」`);
    }
    i += w.length;
  }
  {
    const e = spaceAfter("set");
    if (e) return err(e);
  }

  // 4) 바꿀 컬럼 — 이 실습에서 허용된 한 개만
  {
    const w = word();
    if (w !== column) {
      const bare = w.split("=")[0];
      if (bare === column && w.length > column.length)
        return err(`등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${w}」`);
      return err(
        `이 실습에서는 ${column}만 바꿀 수 있어요. 지금 입력: 「${bare || w}」`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter(column);
    if (e) return err(e);
  }

  // 5) =
  if (s[i] !== "=")
    return err(`${column} 다음에는 등호(=)가 와야 해요. 지금 입력: 「${word()}」`);
  i += 1;
  {
    const e = spaceAfter("=");
    if (e) return err(e);
  }

  // 6) 값
  let value = "";
  if (column === "lcd_name") {
    if (s[i] !== "'")
      return err(`이름은 작은따옴표로 감싸요: 'HANA'. 지금 입력: 「${word()}」`);
    i += 1;
    const close = s.indexOf("'", i);
    if (close < 0) return err("작은따옴표(')를 닫아야 해요.");
    value = s.slice(i, close);
    if (!value.trim()) return err("이름을 한 글자 이상 적어요.");
    const bad = /[^A-Za-z0-9 ]/.exec(value);
    if (bad)
      return err(
        `이름은 영문·숫자만 쓸 수 있어요 (LCD가 영어만 표시해요). 지금 입력: 「${bad[0]}」`
      );
    if (value.length > 16)
      return err(`이름은 16자까지만 쓸 수 있어요. 지금 ${value.length}자예요.`);
    i = close + 1;
  } else {
    if (s[i] === "'")
      return err("핀 번호는 숫자라서 따옴표 없이 써요. 예: probe_pin = 18");
    const w = word();
    if (!/^\d+$/.test(w)) return err(`핀 번호는 숫자로 써요. 지금 입력: 「${w}」`);
    if (!GPIO_PINS.includes(Number(w) as (typeof GPIO_PINS)[number]))
      return err(
        `이 실습에서는 ${[...GPIO_PINS].join("·")} 핀만 시험할 수 있어요. 지금 입력: 「${w}」`
      );
    value = w;
    i += w.length;
  }
  {
    const e = spaceAfter("값");
    if (e) return err(e);
  }

  // 7) where
  {
    const w = word();
    if (w !== "where") {
      if (w.toLowerCase() === "where")
        return err(`SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`);
      return err(`값 다음에는 where가 와야 해요. 지금 입력: 「${w}」`);
    }
    i += w.length;
  }
  {
    const e = spaceAfter("where");
    if (e) return err(e);
  }

  // 8) id
  {
    const w = word();
    if (w !== "id") {
      const bare = w.split("=")[0];
      if (bare === "id" && w.length > 2)
        return err(`등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${w}」`);
      return err(`where 다음에는 id가 와야 해요. 지금 입력: 「${bare || w}」`);
    }
    i += w.length;
  }
  {
    const e = spaceAfter("id");
    if (e) return err(e);
  }

  // 9) =
  if (s[i] !== "=")
    return err(`id 다음에는 등호(=)가 와야 해요. 지금 입력: 「${word()}」`);
  i += 1;
  {
    const e = spaceAfter("=");
    if (e) return err(e);
  }

  // 10) '내 보드 id'
  {
    if (s[i] !== "'")
      return err(`보드 이름은 작은따옴표로 감싸요: '${deviceId}'. 지금 입력: 「${word()}」`);
    i += 1;
    const close = s.indexOf("'", i);
    if (close < 0) return err("작은따옴표(')를 닫아야 해요.");
    const idv = s.slice(i, close);
    if (idv !== deviceId)
      return err(
        `내 보드(${deviceId})만 바꿀 수 있어요. 지금 입력: 「${idv}」 — 다른 방 보드를 건드리면 안 되니까요.`
      );
    i = close + 1;
  }

  // 11) 세미콜론으로 끝
  if (i >= s.length) return err("문장은 세미콜론(;)으로 끝나야 해요.");
  if (s[i] !== ";") {
    if (s[i] === " ") return err("세미콜론(;)은 띄지 않고 따옴표 바로 뒤에 붙여 써요.");
    return err(`마지막은 세미콜론(;)이어야 해요. 지금 입력: 「${s.slice(i, i + 8)}」`);
  }
  i += 1;
  if (i < s.length)
    return err(`세미콜론 뒤에는 아무것도 쓰지 않아요. 지금 입력: 「${s.slice(i).trim()}」`);

  return { ok: true, value };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SQL 콘솔 연출 (STEP 1 의 VSCode풍 편집기와 같은 시각 언어, SQL 자유 입력판)
//   ▸ 학생이 문장 전체를 직접 타이핑한다 — 빈칸 채우기 없음.
//   ▸ 오류는 DB 오류 콘솔 느낌의 빨간 패널로, 성공은 초록 결과 줄로 보여준다.
//   ▸ 다크 배경 위 텍스트 색은 전부 대비 4.5:1 이상 (STEP 1 편집기와 동일 팔레트).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function SqlConsole({
  inputId,
  label,
  value,
  onChange,
  onRun,
  disabled,
  error,
  success,
  statusText,
  extraButtons,
}: {
  inputId: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  disabled?: boolean;
  error: string | null;
  success: string | null;
  statusText: string;
  extraButtons?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl overflow-hidden border border-[#334155] bg-[#0f172a]">
      {/* 창 타이틀 바 */}
      <div className="flex items-center px-3.5 py-2 bg-[#1e293b] border-b border-[#334155]">
        <span aria-hidden="true" className="flex items-center gap-1.5 shrink-0">
          <span className="w-3 h-3 rounded-full bg-[#f87171]" />
          <span className="w-3 h-3 rounded-full bg-[#fbbf24]" />
          <span className="w-3 h-3 rounded-full bg-[#34d399]" />
        </span>
        <span className="ml-3 bg-[#0f172a] text-[#e2e8f0] text-[11px] font-mono font-bold px-3 py-1.5 rounded-md">
          farm.sql
        </span>
      </div>
      {/* 입력 영역 — 문장 전체를 직접 타이핑 (시각적으로만 줄바꿈, 문장은 한 줄) */}
      <div className="flex py-3">
        <span
          aria-hidden="true"
          className="w-10 max-sm:w-7 shrink-0 pr-3 max-sm:pr-2 text-right text-[#94a3b8] select-none font-mono text-[12.5px] max-sm:text-[11px] leading-relaxed"
        >
          1
        </span>
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <textarea
          id={inputId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          rows={3}
          placeholder="선생님 화면의 SQL을 그대로 입력해요"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="w-full resize-none bg-transparent font-mono text-[12.5px] max-sm:text-[11px] leading-relaxed text-[#fde68a] placeholder:text-[#94a3b8] focus:outline-none disabled:opacity-60 pr-4 thin-scroll"
        />
      </div>
      {/* 오류 콘솔 — 처음 어긋난 지점을 짚어 스스로 고치게 한다 */}
      {error && (
        <div
          role="alert"
          className="px-3.5 py-2.5 bg-[#2a1215] border-t border-[#7f1d1d] font-mono text-[11.5px] leading-relaxed text-[#fca5a5]"
          style={{ animation: "fadeIn 0.2s ease-out" }}
        >
          ERROR: {error}
        </div>
      )}
      {/* 실행 결과 줄 */}
      {success && !error && (
        <div
          role="status"
          className="px-3.5 py-2.5 bg-[#0c2818] border-t border-[#14532d] font-mono text-[11.5px] leading-relaxed text-[#7ee2b8]"
          style={{ animation: "fadeIn 0.2s ease-out" }}
        >
          {success}
        </div>
      )}
      {/* 실행 바 */}
      <div className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 bg-[#1e293b] border-t border-[#334155]">
        <button
          onClick={onRun}
          disabled={disabled}
          className="inline-flex items-center gap-1.5 bg-g1 text-white font-extrabold text-sm px-4 py-2 rounded-lg active:scale-[0.98] transition disabled:opacity-40 shrink-0"
        >
          <Play className="w-3.5 h-3.5 shrink-0" />
          실행
        </button>
        {extraButtons}
        <span className="text-[11px] font-mono text-[#94a3b8]" role="status">
          {statusText}
        </span>
      </div>
    </div>
  );
}

// ━━━ migration-003 미적용 DB 안내 — 새 활동 2종 공용 (조용한 폴백) ━━━
function ExploreLockedNotice() {
  return (
    <div className="rounded-2xl bg-[#FFF8E7] p-5 flex items-start gap-3">
      <Lock className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
      <div>
        <p className="text-sm font-extrabold text-[#B45309]">
          이 활동은 선생님 준비 후 열려요
        </p>
        <p className="text-xs text-txt2 leading-relaxed mt-1">
          데이터베이스에 아직 이 실습용 항목이 없어요. 준비가 끝나면 이 자리에서 바로
          할 수 있어요. (선생님용: migration-003 실행 필요)
        </p>
      </div>
    </div>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 진입점 — 실물/체험 모드 판정 후 해당 실습 화면을 렌더
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
export default function SensorStationPage() {
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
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
      setMode("virtual"); // 네트워크·설정 문제 → 수업은 체험 모드로 계속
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
            보드가 응답하지 않으면 체험 모드로 자동 전환돼요.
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
      // 환경변수는 있는데 보드가 조용할 때만 "체험 모드" 배너 + 다시 찾기 버튼
      banner={
        configured ? (
          <div className="rounded-2xl bg-[#FFF8E7] p-4 flex flex-wrap items-center gap-3">
            <FlaskConical className="w-5 h-5 text-[#B45309] shrink-0" />
            <p className="text-sm text-txt2 leading-relaxed flex-1 min-w-[220px]">
              <b className="text-[#B45309]">체험 모드로 진행 중</b> — 내 보드(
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
// 실물 모드 — 진짜 간이 스마트팜(ESP32) 보드 값을 2초 폴링으로 보여주고 제어·탐구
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

  // ── ② LCD에 내 이름 (NEW — SQL 콘솔) ──
  const [lcdSql, setLcdSql] = useState("");
  const [lcdErr, setLcdErr] = useState<string | null>(null);
  const [lcdOk, setLcdOk] = useState<string | null>(null); // 실행 결과 줄
  const [lcdDone, setLcdDone] = useState(false); // 한 번이라도 이름을 넣었는가 (다음 단계 조건)
  const [lcdPending, setLcdPending] = useState(false);
  const [lcdMsg, setLcdMsg] = useState<string | null>(null);

  // ── ③ GPIO 탐구 (NEW — SQL 콘솔) ──
  const [probeSql, setProbeSql] = useState("");
  const [probeErr, setProbeErr] = useState<string | null>(null);
  const [probeOk, setProbeOk] = useState<string | null>(null); // 실행 결과 줄
  const [probeMsg, setProbeMsg] = useState<string | null>(null);
  const [probeCooling, setProbeCooling] = useState(false); // 보드가 처리할 때까지 재전송 잠금
  const [triedPins, setTriedPins] = useState<ReadonlySet<number>>(new Set());
  const [graded, setGraded] = useState(false);
  const probeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const probeSentAt = useRef<number>(0);
  const lastPumpAt = useRef<number>(0); // 물 주기·23번 탐구로 펌프가 돈 마지막 시각
  const pinOrder = useMemo(() => stablePinOrder(room), [room]);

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

  // GPIO 재전송 잠금 타이머 정리 (언마운트 누수 방지)
  useEffect(
    () => () => {
      if (probeTimer.current) clearTimeout(probeTimer.current);
    },
    []
  );

  // 2초 폴링 — 측정값 최근 60개 + 보드 제어 상태
  //   위저드의 어느 세부 단계에 있든 페이지(컴포넌트) 레벨에서 계속 돈다.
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
          // 첫 실물 측정값이 도착한 순간 스테이션 연결(완료) 처리 — 체험 모드와 같은 규칙
          if (!activatedRef.current) {
            activatedRef.current = true;
            activateStation(room, "sensor", { device_id: deviceId, mode: "real" });
          }
          // 최신 실물 값을 실습용 스토어에도 한 줄 미러링 — 캡스톤 내 앱 미리보기와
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
            ? "명령 전송 완료! 실제 보드의 LED가 켜집니다 (보드가 명령을 받아 가는 데 보통 10초쯤 걸려요)"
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
            ? "명령 전송 완료! 실제 보드의 환기팬이 돌아가요 (보드가 명령을 받아 가는 데 보통 10초쯤 걸려요)"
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
        lastPumpAt.current = Date.now(); // 23번 탐구가 이 시각을 보고 쿨다운을 안내한다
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

  // ━━━ ② LCD에 내 이름 — SQL 직접 타이핑 → 검사 통과 시 devices.lcd_name PATCH ━━━
  const exploreSupported = exploreColumnsAvailable(); // false면 DB에 migration-003 미적용

  const runLcd = async () => {
    if (lcdPending) return;
    const res = checkEduSql(lcdSql, "lcd_name", deviceId);
    recordSqlAttempt(room, res.ok);
    if (!res.ok) {
      setLcdErr(res.error);
      setLcdOk(null);
      return;
    }
    setLcdErr(null);
    setLcdOk(null);
    setLcdMsg(null);
    setLcdPending(true);
    try {
      const updated = await setDeviceLcdName(deviceId, res.value);
      if (updated) {
        setDevice(updated);
        setLcdOk("UPDATE 1 — 1개 행이 바뀌었어요");
        setLcdDone(true);
        setLcdMsg("보드가 명령을 받아 갈 때까지 10초쯤 걸려요. 내 보드 화면을 지켜보세요.");
      } else {
        setLcdMsg("보드 정보를 찾지 못했어요. 선생님께 알려주세요.");
      }
    } catch {
      setLcdMsg(
        exploreColumnsAvailable()
          ? "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요."
          : "데이터베이스에 아직 이 실습 준비가 안 됐어요. 선생님께 알려주세요. (migration-003 실행 필요)"
      );
    } finally {
      setLcdPending(false);
    }
  };

  // 지우기 — SQL 없이 값을 null로 되돌린다 (기본 화면 복귀)
  const clearLcd = async () => {
    if (lcdPending) return;
    setLcdPending(true);
    setLcdErr(null);
    setLcdOk(null);
    setLcdMsg(null);
    try {
      const updated = await setDeviceLcdName(deviceId, null);
      if (updated) {
        setDevice(updated);
        setLcdMsg("값을 null로 되돌렸어요 — 보드가 10초쯤 뒤에 기본 화면으로 돌아가요.");
      } else {
        setLcdMsg("보드 정보를 찾지 못했어요. 선생님께 알려주세요.");
      }
    } catch {
      setLcdMsg("명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.");
    } finally {
      setLcdPending(false);
    }
  };

  // ━━━ ③ GPIO 탐구 — SQL 직접 타이핑 → 검사 통과 시 devices.probe_pin PATCH ━━━
  const runProbeSql = async () => {
    if (probeCooling) return;
    const res = checkEduSql(probeSql, "probe_pin", deviceId);
    recordSqlAttempt(room, res.ok);
    if (!res.ok) {
      setProbeErr(res.error);
      setProbeOk(null);
      return;
    }
    const n = Number(res.value);
    setProbeErr(null);
    setProbeOk(null);
    setProbeMsg(null);
    // 23번은 쿨다운 중이면 보드가 조용히 건너뛴다 → 보내기 전에 막고 이유를 말한다
    if (n === 23) {
      const left = PUMP_COOLDOWN_GUARD_MS - (Date.now() - lastPumpAt.current);
      if (lastPumpAt.current > 0 && left > 0) {
        setProbeMsg(
          `23번은 방금 물이 나온 뒤라 보드가 쉬는 중이에요 — 지금 보내면 아무 일도 일어나지 않아요. ${Math.ceil(
            left / 1000
          )}초 뒤에 다시 시험해 주세요.`
        );
        return;
      }
      lastPumpAt.current = Date.now();
    }
    // 보낸 시각은 잠그기 **전에** 찍는다 — 아래 해제 효과가 이 값으로 "아직 이른 해제"를
    // 걸러내는데, PATCH 응답을 기다린 뒤에 찍으면 그 사이에 효과가 먼저 돌아
    // (0 기준이라 경과가 무한대로 보여) 잠금이 그 자리에서 풀린다.
    probeSentAt.current = Date.now();
    setProbeCooling(true);
    try {
      const updated = await sendProbePin(deviceId, n);
      if (updated) {
        setDevice(updated);
        setTriedPins((s) => new Set(s).add(n));
        setProbeOk("UPDATE 1 — 1개 행이 바뀌었어요");
        setProbeMsg(
          `GPIO ${n}에 신호를 보냈어요 — 보드에서 무슨 일이 생기는지 잘 지켜보세요. 보드가 처리한 뒤 probe_pin 값은 스스로 null로 돌아가요.`
        );
        // 실패 안전장치 — 보드가 끝내 리셋하지 않아도 이만큼 지나면 잠금을 푼다.
        // 보통은 아래 효과가 probe_pin=null 을 보고 더 일찍 푼다.
        probeTimer.current = setTimeout(() => setProbeCooling(false), PROBE_MAX_LOCK_MS);
      } else {
        setProbeMsg("보드 정보를 찾지 못했어요. 선생님께 알려주세요.");
        setProbeCooling(false);
      }
    } catch {
      setProbeMsg(
        exploreColumnsAvailable()
          ? "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요."
          : "데이터베이스에 아직 이 실습 준비가 안 됐어요. 선생님께 알려주세요. (migration-003 실행 필요)"
      );
      setProbeCooling(false);
    }
  };

  // ━━━ GPIO 재전송 잠금 해제 — 보드가 probe_pin 을 스스로 null 로 되돌렸을 때 ━━━
  //   보드 반응은 실측 10~16초라 고정 4초로 풀면 학생이 다음 핀을 덮어써서 앞 핀이
  //   영영 펄스를 내지 않는다(그 핀을 "아무 일 없음"으로 오기록하게 된다).
  //   PATCH 직후 뒤늦게 도착하는 옛 폴링 응답을 null 로 오해하지 않도록 최소 대기를 둔다.
  useEffect(() => {
    if (!probeCooling) return;
    if (device?.probe_pin != null) return;
    if (Date.now() - probeSentAt.current < PROBE_COOLDOWN_MS) return;
    if (probeTimer.current) clearTimeout(probeTimer.current);
    setProbeCooling(false);
    // now(1초 틱)를 함께 본다 — probe_pin 이 계속 null 인 채로 최소 대기만 지나는
    // 경우에도(보드가 폴링 사이에 처리해 버린 때) 잠금이 제때 풀리게.
  }, [probeCooling, device?.probe_pin, now]);

  const guesses = state.gpio_guesses;
  const allGuessed = GPIO_PINS.every((p) => (guesses[String(p)] ?? "") !== "");
  const score = GPIO_PINS.filter((p) => guesses[String(p)] === GPIO_ANSWERS[p]).length;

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

  // ── 여러 단계에서 재사용하는 조각들 ──
  const statCards = last ? (
    /* < sm: 숫자(text-3xl)가 줄바꿈되지 않아 3칸 가로 배치가 넘친다 → 세로로 쌓기 */
    <div className="flex gap-3 max-sm:flex-col">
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
  ) : null;

  const chartCard =
    chart.length > 0 ? (
      <div className="bg-bg-card rounded-2xl p-4 shadow-sm">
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
    ) : null;

  // ━━━ 세부 단계 구성 — 한 화면에 하나씩 (StepWizard) ━━━
  const steps: WizardSubStep[] = [
    // ── ① 내 보드 확인 ──
    {
      key: "board",
      label: "내 보드",
      title: "내 보드 확인하기",
      sub: "내 자리의 진짜 보드가 살아서 값을 보내고 있는지 확인해요",
      ready: readings.length > 0,
      readyHint: "내 보드의 첫 측정값이 도착하면 다음으로 갈 수 있어요.",
      content: (
        <div className="space-y-5 max-w-3xl">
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
          </ConceptCard>

          <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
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
                  &lsquo;체험 모드로 전환&rsquo;으로 실습을 이어가세요.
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

          {statCards}
        </div>
      ),
    },

    // ── ② LCD에 내 이름 띄우기 (NEW — SQL 편집기) ──
    {
      key: "lcd",
      label: "LCD 이름",
      title: "LCD에 내 이름 띄우기",
      sub: "SQL 한 문장을 직접 타이핑해서 내 보드의 LCD 화면 글자를 바꿔요",
      // migration-003 미적용이면 활동 자체가 닫혀 있으므로 잠그지 않는다(수업이 멈춘다)
      ready: !exploreSupported || lcdDone || device?.lcd_name != null,
      readyHint: "SQL을 실행해 LCD에 이름을 한 번 띄우면 다음으로 갈 수 있어요.",
      content: (
        <div className="space-y-5 max-w-3xl">
          {!exploreSupported ? (
            <ExploreLockedNotice />
          ) : (
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>SQL 문장을 직접 타이핑하기</StepTitle>
              <p className="text-sm text-txt2 mb-3">
                데이터베이스의{" "}
                <span className="font-mono text-xs">devices.lcd_name</span> 값을 바꾸면, 내
                보드가 그 값을 읽어 <b>LCD 1행에 표시</b>해요. 선생님 화면의 SQL을 보고{" "}
                <b>처음부터 끝까지 직접</b> 입력해요 — 이름 자리에는 내 이름을{" "}
                <b>영문·숫자 16자</b> 안으로 적어요. 틀리면 오류 메시지가 어디가
                틀렸는지 알려줘요.
              </p>

              <SqlConsole
                inputId="lcd-sql-input"
                label="LCD 이름 변경 SQL 입력"
                value={lcdSql}
                onChange={(v) => {
                  setLcdSql(v);
                  setLcdErr(null);
                }}
                onRun={runLcd}
                disabled={lcdPending}
                error={lcdErr}
                success={lcdOk}
                statusText={lcdPending ? "실행 중…" : "문장을 다 쓰고 실행을 눌러요"}
                extraButtons={
                  <button
                    onClick={clearLcd}
                    disabled={lcdPending}
                    className="text-xs font-bold text-[#94a3b8] border border-[#334155] rounded-lg px-3 py-1.5 hover:text-[#e2e8f0] disabled:opacity-40 shrink-0"
                  >
                    지우기 (null)
                  </button>
                }
              />

              <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
                실행을 누르면 이 SQL이 데이터베이스에서 실제로 실행돼요. (앱이 Supabase
                REST로 요청을 보내면, 서버가 같은 내용의 UPDATE를 실행해요)
              </p>
              {lcdMsg && (
                <p
                  className="mt-2 text-[11px] font-bold text-txt2 leading-relaxed"
                  style={{ animation: "fadeIn 0.3s ease-out" }}
                >
                  {lcdMsg}
                </p>
              )}
              <p className="mt-3 text-xs text-txt2">
                지금 데이터베이스에 저장된 값:{" "}
                <span className="font-mono font-bold text-g1">
                  {device?.lcd_name ? `'${device.lcd_name}'` : "null (기본 화면)"}
                </span>
              </p>
              <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
                보드는 명령을 받아 가는 데 보통 10초쯤 걸려요 — 실행하고 기다리면 내 보드의 LCD가
                바뀌어요. &lsquo;지우기&rsquo;는 값을 null로 되돌려 기본 화면으로 돌아가요.
              </p>
            </div>
          )}
        </div>
      ),
    },

    // ── ③ GPIO 탐구 (NEW — SQL 편집기) ──
    {
      key: "gpio",
      label: "GPIO 탐구",
      title: "GPIO 탐구",
      sub: "핀에 신호를 보내 보드에서 무슨 일이 생기는지 직접 알아내요",
      ready: !exploreSupported || graded,
      readyHint: "다섯 핀을 기록하고 채점하면 다음으로 갈 수 있어요.",
      content: (
        <div className="space-y-5 max-w-3xl">
          {!exploreSupported ? (
            <ExploreLockedNotice />
          ) : (
            <>
              <ConceptCard emoji={<Zap className="w-5 h-5 text-g1" />} title="핀 번호의 비밀">
                ESP32에는{" "}
                <Term
                  word="GPIO"
                  desc="보드의 다리(핀)마다 붙은 번호예요. 전기 신호를 내보내거나 받아들일 수 있어요."
                />{" "}
                핀이 여러 개 있고, 각 핀에 무엇이 연결돼 있는지는 <b>배선한 사람만</b>{" "}
                알아요. 핀마다 신호를 보내 보드를 관찰하면서, 어떤 핀에 무엇이 연결돼
                있는지 직접 알아내 보세요.
              </ConceptCard>

              <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                <StepTitle n={1}>핀 번호를 넣은 SQL을 직접 타이핑하기</StepTitle>
                <p className="text-sm text-txt2 mb-2">
                  아래 다섯 핀을 하나씩 시험해요. 선생님 화면의 SQL을 보고 핀 번호만 바꿔
                  <b> 처음부터 끝까지 직접</b> 입력하고 실행하면, 보드가 그 핀에{" "}
                  <b>잠깐 신호를 줘요</b>. 핀에 따라 물이 살짝 나올 수 있어요 — 화분
                  쪽도 함께 지켜보세요.
                </p>
                {/* 후보 핀 목록 (방마다 순서만 다르게 섞임) — 역할은 비밀, 시험한 핀만 ✓ */}
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <span className="text-xs font-bold text-txt3">시험할 수 있는 핀:</span>
                  {pinOrder.map((p) => (
                    <span
                      key={p}
                      className={`px-3.5 py-1.5 rounded-full text-sm font-extrabold border-2 inline-flex items-center gap-1 ${
                        triedPins.has(p)
                          ? "bg-g5 border-g3 text-g1"
                          : "bg-bg-main border-brd text-txt2"
                      }`}
                    >
                      {triedPins.has(p) && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                      {p}
                    </span>
                  ))}
                </div>

                <SqlConsole
                  inputId="probe-sql-input"
                  label="GPIO 신호 보내기 SQL 입력"
                  value={probeSql}
                  onChange={(v) => {
                    setProbeSql(v);
                    setProbeErr(null);
                  }}
                  onRun={runProbeSql}
                  disabled={probeCooling}
                  error={probeErr}
                  success={probeOk}
                  statusText={
                    probeCooling
                      ? "보드가 신호를 처리하는 중… 보드를 지켜보세요 (다 되면 잠금이 풀려요)"
                      : "문장을 다 쓰고 실행을 눌러요"
                  }
                />

                <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
                  실행을 누르면 이 SQL이 데이터베이스에서 실제로 실행돼요. (앱이 Supabase
                  REST로 요청을 보내면, 서버가 같은 내용의 UPDATE를 실행해요) 보드가
                  처리하고 나면 <span className="font-mono">probe_pin</span> 값은 스스로
                  null로 돌아가요 — 그래서 같은 핀도 다시 시험할 수 있어요.
                </p>

                {/* 펌프 핀(23)은 보드측 급수 쿨다운(55초)을 공유한다 — 쿨다운 중에는
                    펄스가 생략되어 "무반응"으로 보이므로, 오답 기록을 막는 안내. */}
                <div className="mt-3 rounded-xl bg-[#FFF8E7] px-4 py-3 flex items-start gap-2.5">
                  <Droplets className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  <p className="text-[11px] text-txt2 leading-relaxed">
                    물 펌프가 연결된 핀은 물넘침을 막으려고 한 번 돌고 나면 1분 넘게 쉬어요.
                    방금 물을 줬거나 같은 핀을 막 시험했다면, 반응이 없어도 잠시 뒤 다시
                    시험해 보세요.
                  </p>
                </div>
                {probeMsg && (
                  <p
                    className="mt-2 text-[11px] font-bold text-txt2 leading-relaxed"
                    style={{ animation: "fadeIn 0.3s ease-out" }}
                  >
                    {probeMsg}
                  </p>
                )}
              </div>

              {/* 관찰 기록 — 핀마다 무슨 일이 있었는지 추측을 남긴다 */}
              <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                <StepTitle n={2}>관찰한 것 기록하기</StepTitle>
                <p className="text-sm text-txt2 mb-3">
                  핀마다 신호를 보내고 나서, 보드에서 무슨 일이 생겼는지 골라 두세요. 다섯
                  핀을 모두 기록하면 채점할 수 있어요.
                </p>
                <div className="space-y-2">
                  {pinOrder.map((p) => {
                    const g = (guesses[String(p)] ?? "") as "" | GuessKey;
                    const correct = graded && g === GPIO_ANSWERS[p];
                    return (
                      <div
                        key={p}
                        className={`flex items-center gap-3 flex-wrap rounded-xl border-2 px-4 py-2.5 ${
                          graded
                            ? correct
                              ? "border-g3 bg-g5"
                              : "border-[#F5C6C6] bg-[#FEF3F2]"
                            : "border-brd bg-bg-main"
                        }`}
                      >
                        <span className="font-mono text-sm font-extrabold text-txt2 w-[72px]">
                          GPIO {p}
                        </span>
                        <select
                          aria-label={`GPIO ${p} 관찰 결과`}
                          value={g}
                          disabled={graded}
                          onChange={(e) => setGpioGuess(room, p, e.target.value)}
                          className="rounded-lg border border-brd bg-bg-card px-3 py-1.5 text-sm font-bold text-txt2 focus:border-g1 focus:outline-none disabled:opacity-70"
                        >
                          {GUESS_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        {graded && (
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-extrabold ${
                              correct ? "text-g1" : "text-red"
                            }`}
                          >
                            {correct ? (
                              <Check className="w-4 h-4" strokeWidth={3} />
                            ) : (
                              <X className="w-4 h-4" strokeWidth={3} />
                            )}
                            {correct ? "정답" : `정답은 ${GUESS_LABELS[GPIO_ANSWERS[p]]}`}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {!graded ? (
                  <button
                    onClick={() => setGraded(true)}
                    disabled={!allGuessed}
                    className="mt-4 bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40"
                  >
                    채점하기
                  </button>
                ) : (
                  <div className="mt-4 space-y-3" style={{ animation: "fadeIn 0.3s ease-out" }}>
                    <p className="text-base font-extrabold text-g1">
                      {score} / {GPIO_PINS.length} 맞혔어요
                    </p>
                    <p className="text-sm text-txt2 leading-relaxed">
                      정답: <b>18번 LED 조명 · 19번 환기팬 · 23번 물 펌프</b>, 그리고{" "}
                      <b>26번과 27번에는 아무 것도 연결돼 있지 않아요</b>. 핀이 무슨 일을
                      하는지는 번호가 정하는 게 아니라, 보드를 <b>어떻게 배선했는지</b>가
                      정해요. 그래서 배선도 없이 핀만 보면 아무도 몰라요 — 방금 우리가 한
                      것처럼 신호를 보내 관찰하는 게 탐구예요.
                    </p>
                    <button
                      onClick={() => {
                        clearGpioGuesses(room);
                        setGraded(false);
                      }}
                      className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2 inline-flex items-center gap-1.5 hover:border-g3"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      기록 지우고 다시 하기
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      ),
    },

    // ── ④ 센서 실험 ──
    {
      key: "measure",
      label: "센서 실험",
      title: "센서 실험",
      sub: "입김과 물로 진짜 센서 값을 움직여 보고, 데이터베이스에 쌓이는 걸 봐요",
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>값을 직접 움직여 보기</StepTitle>
              <p className="text-sm text-txt2 leading-relaxed mb-3">
                센서에 <b>입김을 불면 습도</b>가, 흙에 <b>물을 조금 주면 토양수분</b>이
                정말로 변해요. 오른쪽 그래프와 테이블에서 값이 움직이는 걸 확인해 보세요.
              </p>
              <div className="mb-3">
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
              <ul className="text-sm text-txt2 space-y-1.5">
                <li className="flex items-start gap-1.5">
                  <Wind className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>온습도 센서에 입김을 2~3초 불어요 → 습도 곡선이 올라가요.</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <Droplets className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>토양수분 센서 쪽 흙에 물을 조금 줘요 → 토양수분 곡선이 올라가요.</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <Eye className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>2초마다 새 값이 오니까, 변화가 그래프에 잡히기까지 잠깐 걸려요.</span>
                </li>
              </ul>
            </div>
            {statCards}
          </div>
          <aside className="space-y-4 min-w-0">
            {chartCard}
            <RealTablePanel deviceId={deviceId} rows={readings} />
          </aside>
        </div>
      ),
    },

    // ── ⑤ 원격 제어 3종 ──
    {
      key: "control",
      label: "원격 제어",
      title: "실물 기계 움직여보기",
      sub: "데이터베이스 값을 바꾸면 실제 LED·환기팬·워터펌프가 움직여요",
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>원격 제어 3종</StepTitle>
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
                보드는 명령을 받아 가는 데 보통 10초쯤 걸려요 — 누르고 기다리면 실물이 반응해요.
                펌프는 <b>한 번에 4초만</b> 물을 주고 스스로 멈추는 안전 방식이라, 급수 중에는
                버튼이 잠겨요.
              </p>
            </div>
          </div>
          <aside className="space-y-4 min-w-0">
            <RealTablePanel deviceId={deviceId} rows={readings} />
            {active && (
              <>
                <DoneBanner href="/control/app" cta={<span className="inline-flex items-center gap-1.5"><Smartphone className="w-4 h-4" />내 앱에서 확인</span>}>
                  실물 보드가 연결됐어요! 실시간 분석 기능이 켜졌어요.
                </DoneBanner>
                {/* 실물 모드에는 "연결 해제" 버튼이 없다 — 폴링이 곧바로 다시 연결해
                    버튼이 무의미하고 학생을 혼란스럽게 하기 때문 (체험 모드는 그대로) */}
                <p className="text-xs text-txt3 leading-relaxed">
                  실물 모드에서는 연결을 끊을 필요가 없어요 — 보드가 살아있는 동안
                  자동으로 연결돼요.
                </p>
              </>
            )}
          </aside>
        </div>
      ),
    },
  ];

  return (
    <LabShell
      backHref="/control"
      right={
        <>
          <RoomBadge room={room} />
          <TeacherCheckButton room={room} state={state} />
        </>
      }
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      <StationTitle
        step={3}
        emoji={<Thermometer className="w-8 h-8 text-g1" />}
        title="IoT 센서 연결 — 실물 보드"
        sub="내 자리의 진짜 스마트팜 보드가 보내는 값이에요"
        active={active}
      />

      {/* 세부 단계 위저드 — 한 화면에 한 단계씩 (위치는 방별 저장, 폴링은 계속 돈다) */}
      <div className="mt-5">
        <StepWizard storageKey={wizardKey("sensor", room, "real")} steps={steps} />
      </div>

      {/* 안전망: 언제든 체험 모드로 (어느 세부 단계에서든 보이게 위저드 밖에 둔다) */}
      <div className="mt-8">
        <button
          onClick={onSwitchVirtual}
          className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2 inline-flex items-center gap-1.5 hover:border-g3"
        >
          <FlaskConical className="w-3.5 h-3.5 shrink-0" />
          체험 모드로 전환 (시뮬레이션 실습)
        </button>
      </div>
    </LabShell>
  );
}

// ━━━ 실물 모드용 테이블 패널 — 진짜 Supabase의 최근 행을 그대로 보여준다 ━━━
//   (shared.tsx의 SupabasePanel은 "실습용 Supabase" 라벨이라 실물용을 따로 둔다)
function RealTablePanel({ deviceId, rows }: { deviceId: string; rows: EduReading[] }) {
  const view = [...rows].reverse().slice(0, 8);
  return (
    <div className="rounded-2xl overflow-hidden bg-bg-card shadow-sm">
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
// 체험 모드 — 기존 ESP32 시뮬레이션 (수업 안전망, 동작 동일)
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
  // 그래프에서 한 칸 차이는 눈으로 가려내기 어려워 맞은 것으로 쳐준다.
  // 다만 "정답!"만 띄우면 학생이 자기가 고른 순번을 맞혔다고 잘못 기억하므로,
  // 딱 맞힌 경우와 한 칸 빗나간 경우를 문구로 구분한다.
  const detExact = guess !== null && guess === spikeSeq;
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

  // ── 여러 단계에서 재사용하는 조각들 ──
  const statCards = last ? (
    /* < sm: 숫자(text-3xl)가 줄바꿈되지 않아 3칸 가로 배치가 넘친다 → 세로로 쌓기 */
    <div className="flex gap-3 max-sm:flex-col">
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
  ) : null;

  const chartCard =
    chart.length > 0 ? (
      <div className="bg-bg-card rounded-2xl p-4 shadow-sm">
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
    ) : null;

  // 전원이 꺼진 채 뒤 단계에 오면(새로고침·연결 해제 뒤) 보여줄 빈 상태 안내
  const powerGuard = (
    <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
      <p className="text-sm sm:text-base text-txt3">
        먼저 이전 단계에서 센서 보드 전원을 켜야 해요.
      </p>
    </div>
  );

  // ━━━ 세부 단계 구성 — 한 화면에 하나씩 (StepWizard) ━━━
  const steps: WizardSubStep[] = [
    // ── ① 전원 ──
    {
      key: "power",
      label: "전원",
      title: "센서 보드 전원 켜기",
      sub: "시뮬레이션 보드의 전원을 켜서 실습을 준비해요",
      ready: power,
      readyHint: "전원을 켜면 다음으로 갈 수 있어요.",
      content: (
        <div className="space-y-5 max-w-3xl">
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

          <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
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

          {/* 실물 전용 활동 안내 — 체험 모드에서는 잠겨 있다 */}
          <div className="rounded-2xl bg-bg-main border border-dashed border-brd p-4 flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-txt3 shrink-0 mt-0.5" />
            <p className="text-xs text-txt2 leading-relaxed">
              <b>LCD에 내 이름 띄우기</b>와 <b>GPIO 탐구</b>는 실물 보드가 연결되면 할 수
              있어요. 지금은 시뮬레이션으로 센서 실습을 이어가요.
            </p>
          </div>

          {active && (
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
          )}
        </div>
      ),
    },

    // ── ② 측정 실험 ──
    {
      key: "measure",
      label: "측정 실험",
      title: "측정값 보내기",
      sub: "센서가 재는 값을 조절해서 전송하고, 데이터베이스에 쌓이는 걸 봐요",
      ready: rows.length > 0,
      readyHint: "측정값을 한 번 보내면 다음으로 갈 수 있어요.",
      content: !power ? (
        powerGuard
      ) : (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {/* 슬라이더 */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>센서가 재는 값 (직접 조절)</StepTitle>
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

            {/* 전송 */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={2}>측정값 전송하기</StepTitle>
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
          </div>
          <aside className="space-y-4 min-w-0">
            {statCards}
            {chartCard}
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
              emptyHint="'측정값 1회 전송'을 누르면 행이 쌓여요."
              format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
            />
            {active && (
              <DoneBanner href="/control/app" cta={<span className="inline-flex items-center gap-1.5"><Smartphone className="w-4 h-4" />내 앱에서 확인</span>}>
                실시간 분석 기능이 켜졌어요! ({rows.length}개 측정값 전송됨)
              </DoneBanner>
            )}
          </aside>
        </div>
      ),
    },

    // ── ③ 이상치 탐정 ──
    {
      key: "detective",
      label: "이상치 탐정",
      title: "이상치 탐정",
      sub: "여러 측정값 중 갑자기 튄 한 번(이상치)을 그래프에서 찾아내요",
      content: !power ? (
        powerGuard
      ) : (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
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
                      {detExact ? (
                        <>
                          <PartyPopper className="w-4 h-4 shrink-0" />
                          {`정답! ${spikeSeq}번째에서 습도가 확 튀었어요`}
                        </>
                      ) : detCorrect ? (
                        <>
                          <PartyPopper className="w-4 h-4 shrink-0" />
                          {`거의 정답! 실제로 튄 건 ${spikeSeq}번째예요 — 한 칸 차이는 맞은 것으로 봐요`}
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
          </div>
          <aside className="space-y-4 min-w-0">
            {chartCard}
            {statCards}
          </aside>
        </div>
      ),
    },
  ];

  return (
    <LabShell
      backHref="/control"
      right={
        <>
          <RoomBadge room={room} />
          <TeacherCheckButton room={room} state={state} />
        </>
      }
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      <StationTitle
        step={3}
        emoji={<Thermometer className="w-8 h-8 text-g1" />}
        title="IoT 센서 연결"
        sub="온도·습도·토양수분 센서 값을 실시간으로 전송해요"
        active={active}
      />

      {banner && <div className="mt-4 mb-1">{banner}</div>}

      {/* 세부 단계 위저드 — 한 화면에 한 단계씩, 이전/다음으로 이동 (위치는 방별 저장) */}
      <div className="mt-5">
        <StepWizard storageKey={wizardKey("sensor", room, "virtual")} steps={steps} />
      </div>
    </LabShell>
  );
}
