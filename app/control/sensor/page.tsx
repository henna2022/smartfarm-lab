"use client";

// ━━━ STEP 3 — IoT 센서 연결 ━━━
//   ▸ 실물 모드: 교육용 Supabase 환경변수가 있고, 내 방 보드(esp32-NN)가
//     최근 60초 안에 데이터를 보냈으면 → 진짜 간이 스마트팜 보드 값을 2초 폴링으로 표시.
//   ▸ 체험 모드: 그 외에는 기존 시뮬레이션(체험 모드)으로 자동 폴백.
//     (보드가 안 켜져도 수업이 멈추지 않는 안전망)
//   ▸ 화면 구성: StepWizard(공용) — 세부 단계를 한 화면에 하나씩 크게 보여준다.
//     실물: ① 내 보드 확인 → ② LCD에 내 이름 → ③ GPIO 탐구 → ④ 센서 실험 → ⑤ 원격 제어
//           → ⑥ 내 데이터 SQL로 조회하기(마지막, 게이트 없음)
//     체험: ① 전원 → ② 측정 실험 → ③ 이상치 탐정 → ④ 내 데이터 SQL로 조회하기
//           (LCD·GPIO는 실물 보드 연결 시 안내)
//   ▸ LCD·GPIO 활동은 SQL 편집기 연출로 학생이 UPDATE 문 전체를 직접 타이핑해 실행한다
//     (실행 시 앱이 Supabase REST 로 같은 내용의 PATCH 를 보낸다). 마지막 SQL 조회
//     단계는 같은 연출의 SELECT 문 — 값을 바꾸지 않고 읽기만 하며, 실물은 anon 읽기로
//     실제 조회, 체험은 시뮬레이션 저장분(state.sensor_readings)을 같은 문법으로 조회한다.
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import { useTestAnswers, useTestFill } from "@/lib/testMode";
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
  safeGet,
  safeSet,
  safeRemove,
  type SensorRow,
} from "@/lib/sim";
import {
  eduConfigured,
  fetchRecentReadings,
  fetchDevice,
  fetchDeviceReadingCount,
  setDeviceLed,
  setDeviceFan,
  startDevicePump,
  setDeviceLcdName,
  sendProbePin,
  pumpColumnAvailable,
  exploreColumnsAvailable,
  secondsSince,
  serverNow,
  askBoard,
  hasFreshReading,
  DeviceApiError,
  teacherOnlyText,
  pumpRefusalText,
  refusedBeforeSend,
  EduReading,
  EduDevice,
} from "@/lib/eduSupabase";
import {
  LabShell,
  RoomBadge,
  StationTitle,
  ConceptCard,
  StepTitle,
  FlowDiagram,
  SupabasePanel,
  DoneNote,
  TroubleFold,
  Term,
  useRequireRoom,
  CodeCell,
  ghostRows,
  TipCard,
} from "../shared";
import { CircleInfoIcon } from "../icons";
import styles from "./sensor.module.css";
import { StepWizard, type WizardSubStep } from "../stepWizard";
import { StationShell } from "../stationShell";
import { useLang, pick, numJosa, fmtTime, type Lang } from "@/lib/lang";
import { pumpRunMs } from "@/lib/automation";
import { markPumpSent, undoPumpSent, pumpWaitLeftMs, BOARD_PUMP_COOLDOWN_MS } from "@/lib/pumpClock";
import { GPIO_PINS, stablePinOrder } from "./stablePinOrder";
import { checkEduSql, checkEduSelectSql, type SelectColumn } from "./checkEduSql";
import { helpCell, recordHint, recordTry, setHelp, sqlFailCode } from "@/lib/v2/process";
import { HINT_STEPS, SQL_HINTS } from "@/lib/v2/hints";
import {
  Thermometer,
  Droplet,
  Droplets,
  Send,
  Wind,
  Search,
  RotateCcw,
  Eye,
  Power,
  PowerOff,
  RadioTower,
  Lightbulb,
  LightbulbOff,
  Fan,
  Wifi,
  WifiOff,
  Database,
  FlaskConical,
  Cpu,
  Zap,
  Lock,
  Check,
  X,
  Pause,
  Play,
  Clock,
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
// pump_on 을 되돌리는 것은 보드의 자가 리셋과 migration-010 의 매분 정리(명령 시각부터 2분 넘게
// 그대로인 명령, pg_cron 이 켜져 있을 때)다. 이만큼 지나도 그대로면 버튼을 「보드 응답 기다리는 중」으로
// 바꾸고 사실만 알린다. 다시 보내지는 않는다: true→true 는 새 명령이 아니라(명령 시각이 그대로라 첫 누름
// 기준으로 지워진다) 물이 더 나가지도 않고, 급수 시각만 다시 찍혀 23번 탐구·캡스톤 연동이 괜히 더 막힌다.
const PUMP_MAX_LOCK_MS = 30_000;
// 응답 없음이 이만큼 이어지면 매분 정리가 돌지 않는 것으로 본다(정리는 명령 시각부터 늦어도 3분 안에 지운다).
// pg_cron 이 꺼졌거나 앱이 migration-010 보다 먼저 배포된 경우로, 그때는 선생님 초기화만 명령을 지운다.
const PUMP_STUCK_MS = 210_000;
// 응답 없음이던 명령이나 이 탭이 보내지 않은 명령(새로고침 등)이 풀리면, 보드가 급수했는지 이만큼 측정값을 기다려 본다.
// STALE_SEC 와 같은 근거다: 전송 간격 실측 최대 45.3초, 급수 직후가 특히 길다. 짧으면 물이 나왔는데 「취소됐어요」로 확정한다
const PUMP_CHECK_MS = 50_000;
const pumpDoneText = (lang: Lang) => pick(lang, "급수를 마쳤어요. 보드가 스스로 펌프를 껐어요.", "Watering done. The board turned the pump off by itself.");
const pumpCancelledText = (lang: Lang) =>
  pick(
    lang,
    "보드가 2분 안에 명령을 가져가지 않아 자동으로 취소됐어요. 전원과 WiFi를 확인하고 다시 눌러 주세요.",
    "The board didn't pick up the command within 2 minutes, so it was cancelled. Check its power and WiFi, then press again."
  );
// 명령 시각(cmd_at)이 비면 매분 정리 또는 선생님 초기화가 지운 것이다(보드는 pump_on 만 되돌린다). 둘 다에 맞는 문구
const pumpClearedText = (lang: Lang) =>
  pick(
    lang,
    "보드가 가져가기 전에 명령이 취소돼 물을 주지 않았어요. 전원과 WiFi를 확인하고 다시 눌러 주세요.",
    "The command was cancelled before the board picked it up, so no water was given. Check its power and WiFi, then press again."
  );
// 펌프(23번)는 급수 쿨다운 55초를 급수와 공유한다. 쿨다운 중이면 보드가 펄스를
// 생략하고 플래그만 되돌리는데, 앱에서는 그것이 "정상 처리"와 똑같이 보인다 —
// 학생은 23번을 "아무 일 없음"으로 확신하고 채점에서 틀린다. 그래서 앱이 마지막
// 급수 시각을 기억해 두었다가, 쿨다운이 풀리기 전에는 아예 보내지 않고 남은 시간을
// 알려준다. 보드가 명령을 받아 가는 지연까지 감안해 55초보다 넉넉하게 잡는다.
//   ▸ 같은 쿨다운을 ⑤ 「물 주기」도 공유한다 — 반대 방향(23번 탐구 → 물 주기, 물 주기 →
//     물 주기)에서도 보드는 조용히 건너뛰고 플래그만 되돌리므로, 앱만 보면 "급수 완료"와
//     구별되지 않는다. 그래서 runPump 도 이 가드를 읽는다.
const PUMP_COOLDOWN_GUARD_MS = 95_000;

// ━━━ GPIO 탐구 — 정답표 (후보 핀·방별 순서는 stablePinOrder.ts) ━━━
type GuessKey = "led" | "fan" | "pump" | "none";
const GPIO_ANSWERS: Record<number, GuessKey> = {
  18: "led",
  19: "fan",
  23: "pump",
  26: "none",
  27: "none",
};
const GUESS_LABELS: Record<Lang, Record<GuessKey, string>> = {
  ko: {
    led: "LED 조명",
    fan: "환기팬",
    pump: "물 펌프",
    none: "아무 일 없음",
  },
  en: {
    led: "LED light",
    fan: "vent fan",
    pump: "water pump",
    none: "nothing happened",
  },
};
const GUESS_OPTIONS: Record<Lang, { value: "" | GuessKey; label: string }[]> = {
  ko: [
    { value: "", label: "아직 모름" },
    { value: "led", label: "LED 조명" },
    { value: "fan", label: "환기팬" },
    { value: "pump", label: "물 펌프" },
    { value: "none", label: "아무 일 없음" },
  ],
  en: [
    { value: "", label: "not sure yet" },
    { value: "led", label: "LED light" },
    { value: "fan", label: "vent fan" },
    { value: "pump", label: "water pump" },
    { value: "none", label: "nothing happened" },
  ],
};


// ━━━ migration-003 미적용 DB 안내 — 새 활동 2종 공용 (조용한 폴백) ━━━
function ExploreLockedNotice() {
  const lang = useLang();
  return (
    <div className="rounded-xl bg-[#FFF8E7] p-5 flex items-start gap-3">
      <Lock className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
      <div>
        <p className="text-sm font-bold text-[#B45309]">
          {pick(lang, "이 활동은 선생님 준비 후 열려요", "This activity opens once the teacher sets it up")}
        </p>
        <p className="text-xs text-label-neutral leading-[1.4] mt-1">
          {pick(
            lang,
            "데이터베이스에 이 실습용 항목이 아직 없어요. 선생님용: migration-003 실행 필요",
            "The database doesn't have this activity's items yet. For teachers: run migration-003."
          )}
        </p>
      </div>
    </div>
  );
}

// ━━━ SQL 콘솔 (②·③·⑥ 공용) — 판서처럼 여러 줄로 쳐도 된다 ━━━
//   Enter 는 줄바꿈이고, 실행은 「실행」 버튼 또는 Ctrl/⌘+Enter. 줄바꿈은 검사기가 한 칸 공백으로
//   읽는다(checkEduSql.ts joinLines). 줄 번호는 실제 줄마다 하나(긴 줄은 칸 폭에서 접혀도 번호는 그대로).
//   ghost: 2026-12-16 본인 결정(설계안 14-2, E1)으로 답 문장을 깔지 않는다. 회색 판서를 그대로 따라 치다
//   세미콜론·콤마를 빠뜨리는 일이 많아서, 첫 문장(LCD)만 명령어 뼈대를 두고 칸·값은 학생이 채운다.
//   탐구 핀·SELECT 는 빈 칸에서 처음부터 쓴다. 문법은 위 SqlGrammarCard 가 먼저 설명한다.
const LCD_GHOST = "UPDATE ___ SET ___ = ___ WHERE ___ = ___;";

// 실습 직전 문법 카드. 답 문장이 아니라 문장의 뼈대와 기호 약속만 보여 준다
function SqlGrammarCard() {
  const lang = useLang();
  const rows: [string, string, string][] = [
    ["UPDATE 표 SET 칸 = 값 WHERE 칸 = 값;", "표에서 조건에 맞는 줄의 칸을 바꿔요", "Change a column in the rows that match"],
    ["SELECT 칸, 칸 FROM 표 WHERE 칸 = 값;", "표에서 조건에 맞는 줄의 칸을 읽어요", "Read columns from the rows that match"],
  ];
  return (
    <div className="rounded-lg border border-line bg-bg-alt p-4 mb-3 text-sm" data-testid="sql-grammar">
      <p className="font-bold mb-2">{pick(lang, "SQL 문장의 뼈대", "The shape of a SQL statement")}</p>
      <ul className="space-y-1.5 mb-3">
        {rows.map(([code, ko, en]) => (
          <li key={code}>
            <code className="font-mono text-xs">{code}</code>
            <span className="text-label-neutral"> · {pick(lang, ko, en)}</span>
          </li>
        ))}
      </ul>
      <ul className="list-disc pl-5 space-y-0.5 text-label-neutral">
        <li>{pick(lang, "글자 값은 작은따옴표로 감싸요: 'hana'. 숫자는 그대로: 25", "Wrap text in single quotes: 'hana'. Numbers stay bare: 25")}</li>
        <li>{pick(lang, "칸을 여럿 쓸 때는 콤마로 잇고 뒤에 한 칸 띄어요: hum, soil", "Join columns with a comma and one space: hum, soil")}</li>
        <li>{pick(lang, "표 이름 앞에는 public. 을 붙여요: public.devices", "Put public. before the table name: public.devices")}</li>
        <li>{pick(lang, "문장 끝에는 세미콜론(;)을 붙여요", "End the statement with a semicolon (;)")}</li>
        <li>{pick(lang, "내 보드의 id 는 esp32- 뒤에 자리 번호 두 자리예요: esp32-07", "Your board id is esp32- plus your two-digit seat: esp32-07")}</li>
      </ul>
    </div>
  );
}

// Presentation only: keep CodeCell's editor, ghost matching, messages and actions intact.
function SqlSyntax({ text }: { text: string }) {
  return text.split(/('(?:[^']|'')*'|--[^\n]*|\b(?:SELECT|FROM|WHERE|ORDER|BY|DESC|ASC|LIMIT|COUNT|UPDATE|SET|NULL)\b)/gi).map((part, i) => {
    const className = /^(SELECT|FROM|WHERE|ORDER|BY|DESC|ASC|LIMIT|COUNT|UPDATE|SET|NULL)$/i.test(part)
      ? styles.sqlKeyword
      : part.startsWith("--") ? styles.sqlComment : undefined;
    return <span key={i} className={className}>{part}</span>;
  });
}

// 「도움 받기」(설계안 14-2·E2): 틀렸을 때만 단추. 막힘 코드별 미리 쓴 힌트를 한 단계씩 열고(개념 → 틀린 곳 → 비슷한 예),
//   세 단계를 다 봐도 막히면 「선생님 부르기」. 정답 문장은 주지 않는다. 2단계에서 AI 튜터가 이 자리를 대신한다
function HelpBox({ error, cell }: { error: string | null | undefined; cell: string }) {
  const lang = useLang();
  const [shown, setShown] = useState(0);
  const [called, setCalled] = useState(false);
  useEffect(() => {
    // 부른 상태는 저장소가 기준(이 칸을 통과하거나 회차가 바뀌면 풀린다). 풀리면 다시 막혔을 때 또 부를 수 있다
    const sync = () => setCalled(helpCell() === cell);
    sync();
    window.addEventListener("sfl-help", sync);
    return () => window.removeEventListener("sfl-help", sync);
  }, [cell]);
  if (!error && shown === 0) return null;
  const hints = SQL_HINTS[error ? sqlFailCode(error) : "other"] ?? SQL_HINTS.other;
  return (
    <div className="mt-2 text-sm" data-testid="sql-help">
      {shown > 0 && (
        <ol className="list-decimal pl-5 space-y-1 mb-2 text-label-neutral">
          {hints.slice(0, shown).map(([ko, en], i) => (
            <li key={i}>{pick(lang, ko, en)}</li>
          ))}
        </ol>
      )}
      {error && shown < HINT_STEPS && (
        <button
          type="button"
          onClick={() => {
            recordHint("sensor", cell);
            setShown(shown + 1);
          }}
          className="font-semibold border border-line rounded-lg px-3 py-2 min-h-10 hover:bg-fill-normal"
        >
          {pick(lang, `도움 받기 (${shown + 1}/${HINT_STEPS})`, `Get a hint (${shown + 1}/${HINT_STEPS})`)}
        </button>
      )}
      {error && shown >= HINT_STEPS && (
        <button
          type="button"
          disabled={called}
          onClick={() => {
            setHelp("sensor", cell);
          }}
          className="font-semibold border border-line rounded-lg px-3 py-2 min-h-10 hover:bg-fill-normal disabled:opacity-60"
        >
          {called ? pick(lang, "선생님께 알렸어요", "Your teacher has been told") : pick(lang, "선생님 부르기", "Call the teacher")}
        </button>
      )}
    </div>
  );
}

function SqlCell(props: Omit<ComponentProps<typeof CodeCell>, "gutterRows" | "taRows" | "placeholder">) {
  const lang = useLang();
  return (
    <>
    <div
      className={`${styles.sqlCell} ${props.ghost != null ? styles.highlighted : ""}`}
      data-idle={!props.inputDisabled && props.statusText === sqlIdleText(lang) ? "true" : undefined}
      onKeyDown={(e) => {
        // 실행 버튼 위에서 누른 Ctrl+Enter 는 버튼 클릭과 겹쳐 두 번 실행되므로 입력 칸에서만 받는다
        if (
          e.key === "Enter" &&
          (e.ctrlKey || e.metaKey) &&
          !e.nativeEvent.isComposing &&
          e.target instanceof HTMLTextAreaElement
        ) {
          e.preventDefault();
          if (!props.runDisabled) props.onRun();
        }
      }}
    >
      <CodeCell
        {...props}
        gutterRows={props.value.split("\n").length}
        taRows={3}
        placeholder={pick(lang, "SQL 문장을 입력해요", "Type the SQL statement")}
      />
      {props.ghost != null && (
        <div aria-hidden="true" className={`${styles.sqlHighlight} ${props.inputDisabled ? "opacity-60" : ""}`}>
          {ghostRows(props.value, props.ghost).map((row, i) => (
            <div key={i} className={styles.sqlLine}>
              <span className={styles.sqlGutter}>{i + 1}</span>
              <span className={styles.sqlText}><SqlSyntax text={row.typed + row.rest || " "} /></span>
            </div>
          ))}
        </div>
      )}
    </div>
    <HelpBox error={props.error} cell={props.id} />
    </>
  );
}

// SQL 콘솔 실행 바의 대기 문구 — Ctrl/⌘+Enter 실행을 화면에도 적는다(2026-10-22 서연 L6)
function sqlIdleText(lang: Lang) {
  return pick(
    lang,
    "문장을 다 쓰고 실행을 눌러요 · Ctrl+Enter(맥은 ⌘+Enter)로도 실행해요",
    "Finish the statement, then press Run · Ctrl+Enter (⌘+Enter on Mac) also runs it"
  );
}

// ━━━ SELECT 결과 표 (U3-1) — 학생이 고른 컬럼만, 최대 20행 ━━━
function SelectResultTable({
  columns,
  rows,
}: {
  columns: SelectColumn[];
  rows: Record<string, string | number | null>[];
}) {
  const lang = useLang();
  return (
    <div className="rounded-xl overflow-hidden bg-surface shadow-none">
      <div className="flex items-center gap-2 px-4 py-3 bg-inverse-bg">
        <Database className="w-4 h-4 text-white shrink-0" />
        <span className="text-[13px] font-bold text-white">{pick(lang, "SELECT 결과", "SELECT result")}</span>
        <span className="ml-auto text-[11px] font-bold text-dark-accent-light">
          {rows.length} {pick(lang, "행", "row(s)")}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-10 text-sm text-label-alternative text-center">
          {pick(lang, "조건에 맞는 행이 아직 없어요.", "No rows match yet.")}
        </p>
      ) : (
        <div className="overflow-x-auto thin-scroll">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-label-alternative bg-fill-normal">
                {columns.map((c) => (
                  <th key={c} className="text-left font-semibold px-3 py-2 whitespace-nowrap">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={idx} className="border-t border-line">
                  {columns.map((c) => (
                    <td key={c} className="px-3 py-2 font-mono text-label-neutral whitespace-nowrap">
                      {c === "created_at" ? fmtTime(String(r[c]), lang) : String(r[c] ?? "-")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ━━━ ⑥ 내 데이터 SQL로 조회하기 (U3-1, 심화 U3-3) ━━━
//   실물·체험 공용 — rows는 이미 확보된 캐시(실물: 폴링 결과 / 체험: 시뮬레이션 저장분)에서
//   그대로 뽑는다(둘 다 이미 "내 보드"로 필터된 값이라 limit 1~20 범위는 항상 정확하다).
//   count(*)만 실물에서 별도로 진짜 총 개수를 다시 묻는다(위 주석 참고).
interface SelectableRow {
  device_id: string;
  temp: number | null | undefined;
  hum: number | null | undefined;
  soil?: number | null | undefined;
  created_at: string;
}

function SqlSelectStep({
  room,
  deviceId,
  sql,
  setSql,
  rows,
  getCount,
  onSuccess,
  real = true,
}: {
  room: string;
  deviceId: string;
  /** SQL 칸 글 — 부모(실습 화면)가 들고 있어 ② 등 다른 단계에 다녀와도 남는다(2026-10-22 서연 M3) */
  sql: string;
  setSql: (v: string) => void;
  rows: SelectableRow[];
  getCount: () => Promise<number>;
  /** 실물 모드인가 — 체험 모드에는 입김을 불 센서도, 앞서 실행한 UPDATE 도 없다 */
  real?: boolean;
  /** SELECT가 최소 1회 성공(select 결과 또는 count 결과를 실제로 받음)했을 때 호출 —
   *  ⑥ 단계 칩·헤더의 "완료" 표시에 쓰인다 (잠금은 아니다, 그냥 안내) */
  onSuccess?: () => void;
}) {
  const lang = useLang();
  const ta = useTestAnswers();
  useTestFill(sql, setSql, ta?.["sensor.selectSql"]?.replace("{device}", deviceId));
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<
    | { kind: "select"; columns: SelectColumn[]; rows: Record<string, string | number | null>[] }
    | { kind: "count"; value: number }
    | null
  >(null);

  const countExample = `SELECT COUNT(*) FROM public.sensor_readings WHERE device_id = '${deviceId}';`;

  const run = async () => {
    if (pending) return;
    const res = checkEduSelectSql(sql, deviceId, lang);
    recordSqlAttempt(room, res.ok);
    recordTry("sensor", res.ok ? null : `sql_${sqlFailCode(res.error)}`, "select-sql-input");
    if (!res.ok) {
      // 이전 결과(표·count 카드)를 남겨 두면 지금 친 문장의 결과로 읽힌다(2026-10-22 태윤 M5·서연 L7)
      setError(res.error);
      setOkMsg(null);
      setResult(null);
      setNote(null);
      return;
    }
    setError(null);
    setNote(null);
    if (res.kind === "select") {
      const sorted = [...rows].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      const limited = sorted.slice(0, res.limit);
      const outRows: Record<string, string | number | null>[] = limited.map((r) => {
        const rec: Record<string, string | number | null> = {};
        for (const c of res.columns) rec[c] = (r as unknown as Record<string, string | number | null>)[c] ?? null;
        return rec;
      });
      setResult({ kind: "select", columns: res.columns, rows: outRows });
      setOkMsg(
        pick(
          lang,
          `SELECT ${outRows.length}: ${outRows.length}개 행을 찾았어요`,
          `SELECT ${outRows.length}: found ${outRows.length} row(s)`
        )
      );
      onSuccess?.();
    } else {
      setPending(true);
      try {
        const total = await getCount();
        setResult({ kind: "count", value: total });
        setOkMsg(pick(lang, `SELECT 1: count는 ${numJosa(total, "이에요")}`, `SELECT 1: count is ${total}`));
        onSuccess?.();
      } catch (e) {
        // 수업 코드 모드는 최근 행만 불러와서 전체 개수를 셀 수 없다
        const v2 = e instanceof Error && e.message === "READING_COUNT_UNAVAILABLE";
        setNote(
          v2
            ? pick(
                lang,
                "이 수업에서는 최근 기록만 불러와서 전체 개수는 셀 수 없어요.",
                "This class loads only recent rows, so the total count isn't available."
              )
            : pick(
                lang,
                "개수를 세는 데 실패했어요. 인터넷을 확인하고 다시 눌러보세요.",
                "Failed to count the rows. Check your internet and try again."
              )
        );
      } finally {
        setPending(false);
      }
    }
  };

  return (
    <div className={styles.selectStep}>
      <div className={styles.sqlTask}>
        <div className="min-w-0">
          <h3 className={styles.taskTitle}>{pick(lang, "SQL 문장을 직접 타이핑하기", "Type the SQL statement yourself")}</h3>
          {/* 위 단계 소개(sub)가 이미 "입김 불고 10초 뒤"를 말한다 — 같은 문장을 두 번 두지 않고
              여기서는 이 칸에서 할 일만 짚는다 */}
          <p className={styles.taskDescription}>
            {pick(
              lang,
              "측정값 표(sensor_readings)에서 보드를 가리키는 칸은 device_id예요.",
              "In the readings table (sensor_readings) the board column is device_id."
            )}
          </p>

          <SqlCell
            id="select-sql-input"
            label={pick(lang, "SELECT 조회 SQL 입력", "SELECT query SQL input")}
            filename="farm.sql"
            value={sql}
            onChange={(v) => {
              setSql(v);
              setError(null);
            }}
            onRun={run}
            inputDisabled={pending}
            runDisabled={pending}
            error={error}
            success={okMsg}
            runLabel={pick(lang, "실행", "Run")}
            statusText={pending ? pick(lang, "실행 중…", "Running…") : sqlIdleText(lang)}
          />

          {note && (
            <p
              className="mt-2 text-sm font-bold text-label-neutral leading-[1.4]"
              style={{ animation: "fadeIn 0.3s ease-out" }}
            >
              {note}
            </p>
          )}
        </div>

        <div className={`lab-callout ${styles.selectCallout}`}>
          <CircleInfoIcon />
          <p>
            {pick(lang, "SELECT는 데이터베이스에 있는 값을 읽기만 해요.", "SELECT only reads values in the database.")}<br />
            {pick(lang, "컬럼은 temp · hum · soil · created_at 중에서 골라 콤마 뒤 한 칸으로 잇고, LIMIT은 1~20 사이 숫자로 써요.", "Choose columns from temp · hum · soil · created_at, join them with a comma and one space, and set LIMIT to a number from 1 to 20.")}
          </p>
        </div>
      </div>

      {result?.kind === "select" && <SelectResultTable columns={result.columns} rows={result.rows} />}
      {result?.kind === "count" && (
        <div className="bg-sub-normal rounded-xl p-5 text-center" style={{ animation: "fadeIn 0.3s ease-out" }}>
          <p className="text-xs text-label-alternative">COUNT(*)</p>
          <p className="text-3xl font-bold text-label-normal">{result.value}</p>
        </div>
      )}

      <TipCard>
        {/* 체험 모드에는 스스로 보내는 보드가 없다 — 30초를 기다려도 행이 늘지 않으므로
            「30초 뒤 다시 세어 보라」를 그대로 시키면 학생은 아무 변화도 못 보고 실패로 읽는다.
            같은 개념(쌓이는 표)을 학생이 직접 만들 수 있는 방식으로 바꿔 준다. */}
        <p>
          {lang === "en" ? (
            real ? (
              <>
                Type <span>{countExample}</span> in the SQL box above and
                run it: it counts rows instead of listing them. Run it again in 30 seconds and see how many were added. It is set to every 2
                seconds, but the board’s program{" "}
                <b className="text-label-neutral">waits for a reply after each send (blocking)</b> and opens a new
                connection to the server every time, so rows pile up more slowly.
              </>
            ) : (
              <>
                <span>{countExample}</span> counts rows instead of listing
                them.<br />Type it in the SQL box above and run it, send a few more readings in <b>step 2, Measurement</b>, and count again. A
                real board does this <b>by itself</b> every few seconds.
              </>
            )
          ) : real ? (
            <>
              위 SQL 칸에 <span>{countExample}</span> 를 쳐서 실행하면 행 대신
              개수를 세요. 30초 뒤
              다시 실행해 몇 개 늘었는지 확인해요. 설정은 2초마다지만, 보드 프로그램이{" "}
              <b className="text-label-neutral">데이터를 보낸 뒤 답이 올 때까지 기다리는 방식(블로킹)</b>이고
              보낼 때마다 서버와 새로 연결해서 실제로는 더 느리게 쌓여요.
            </>
          ) : (
            <>
              <span>{countExample}</span> 는 행 대신 개수를 세요.<br />위 SQL 칸에 쳐서 실행한 뒤{" "}
              <b>2단계 측정 실험</b>에서 몇 번 더 보내고 다시 세어 보세요. 실물 보드는 이걸{" "}
              몇 초마다 스스로 해요.
            </>
          )}
        </p>
      </TipCard>
    </div>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 진입점 — 실물/체험 모드 판정 후 해당 실습 화면을 렌더
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
export default function SensorStationPage() {
  const lang = useLang();
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const deviceId = room ? `esp32-${room.padStart(2, "0")}` : "…";
  const configured = eduConfigured();

  // checking: 실물 보드가 살아있는지 확인 중 / real: 실물 / virtual: 시뮬레이션
  const [mode, setMode] = useState<"checking" | "real" | "virtual">(
    configured ? "checking" : "virtual"
  );

  // 학생이 「체험 모드로 전환」을 직접 고른 사실을 방별로 남긴다.
  //   남기지 않으면 보드가 살아 있는 자리에서 새로고침·화면 이동 한 번에 실물로 되돌아가고,
  //   학생은 그 버튼을 매번 다시 찾아 눌러야 한다(체험으로 쌓은 진행은 화면에서 사라진다).
  //   「실물 보드 다시 찾기」가 이 표시를 지운다. dg_*:room 규약이라 초기화 스윕이 함께 지운다.
  const modeKey = `dg_sensormode:${room}`;
  // 프로브가 **보드가 조용해서** 실패했는가, **데이터베이스에 닿지 못해서** 실패했는가
  const [probeFailed, setProbeFailed] = useState(false);

  // 프로브: 내 보드의 최근 60초 데이터가 있으면 실물 모드로
  //   (학생이 체험을 직접 골랐으면 프로브 결과와 무관하게 그 선택을 지킨다)
  const runProbe = useCallback(async () => {
    if (safeGet(modeKey) === "virtual") {
      setMode("virtual");
      setProbeFailed(false);
      return;
    }
    try {
      const rows = await askBoard(() => fetchRecentReadings(deviceId, 5));
      setMode(hasFreshReading(rows) ? "real" : "virtual");
      setProbeFailed(false);
    } catch {
      setMode("virtual"); // 네트워크·설정 문제 → 수업은 체험 모드로 계속
      // 원인이 다르면 할 일도 다르다 — 보드 전원·WiFi 를 아무리 봐도 데이터베이스가
      //   안 읽히는 자리에서는 해결되지 않는다. 배너가 그 사실을 말하게 표시를 남긴다.
      setProbeFailed(true);
    }
  }, [deviceId, modeKey]);

  // "다시 찾기" 버튼용 — 확인 중 화면을 먼저 보여주고 프로브
  const probe = useCallback(() => {
    safeRemove(modeKey); // 다시 찾기 = 실물을 다시 시도하겠다는 뜻
    setMode("checking");
    void runProbe();
  }, [runProbe, modeKey]);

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
          className="max-w-md mx-auto mt-16 bg-surface border border-line rounded-xl p-8 text-center"
          style={{ animation: "simPulse 2s ease-in-out infinite" }}
        >
          <RadioTower className="w-10 h-10 text-label-normal mx-auto mb-3" />
          <p className="text-base font-bold">
            {pick(lang, "실물 보드를 찾는 중…", "Looking for your real board…")}
          </p>
          <p className="text-sm text-label-alternative mt-1 font-mono">{deviceId}</p>
          <p className="text-xs text-label-alternative mt-2">
            {pick(
              lang,
              "보드가 응답하지 않으면 체험 모드로 자동 전환돼요.",
              "If the board doesn't answer, we'll switch to practice mode automatically."
            )}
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
        onSwitchVirtual={() => {
          safeSet(modeKey, "virtual");
          setMode("virtual");
        }}
      />
    );
  }

  // 학생이 「체험 모드로 전환」을 직접 골랐으면 보드를 확인하지 않았다 — 배너가 「데이터가 없어요」라고 하지 않게
  const chosenVirtual = safeGet(modeKey) === "virtual";
  return (
    <VirtualSensorLab
      room={room}
      deviceId={deviceId}
      // 환경변수는 있는데 보드가 조용할 때만 "체험 모드" 배너 + 다시 찾기 버튼
      banner={
        configured ? (
          <div className="rounded-xl bg-[#FFF8E7] p-4 flex flex-wrap items-center gap-3">
            <FlaskConical className="w-5 h-5 text-[#B45309] shrink-0" />
            <p className="text-sm text-label-neutral leading-[1.4] flex-1 min-w-[220px]">
              {chosenVirtual ? (
                lang === "en" ? (
                  <>
                    <b className="text-[#B45309]">Running in practice mode</b>: you switched to
                    practice mode. To use your board (<span className="font-mono">{deviceId}</span>),
                    press &ldquo;Look for the real board again&rdquo;.
                  </>
                ) : (
                  <>
                    <b className="text-[#B45309]">체험 모드로 진행 중</b>: 체험 모드를 직접 골랐어요. 내
                    보드(<span className="font-mono">{deviceId}</span>)로 하려면 「실물 보드 다시 찾기」를
                    눌러요.
                  </>
                )
              ) : lang === "en" ? (
                probeFailed ? (
                  <>
                    <b className="text-[#B45309]">Running in practice mode</b>:{" "}
                    we couldn&apos;t reach the practice database, so we can&apos;t check your
                    board (
                    <span className="font-mono">{deviceId}</span>). Check the internet, then look
                    again.
                  </>
                ) : (
                  <>
                    <b className="text-[#B45309]">Running in practice mode</b>: your board (
                    <span className="font-mono">{deviceId}</span>) has no recent data. Check the
                    board’s power and WiFi, then look again.
                  </>
                )
              ) : probeFailed ? (
                <>
                  <b className="text-[#B45309]">체험 모드로 진행 중</b>: 교육용 데이터베이스에
                  닿지 못해 내 보드(<span className="font-mono">{deviceId}</span>)를 확인할 수
                  없어요. 인터넷을 확인하고 다시 찾아보세요.
                </>
              ) : (
                <>
                  <b className="text-[#B45309]">체험 모드로 진행 중</b>: 내 보드(
                  <span className="font-mono">{deviceId}</span>)의 최근 데이터가 없어요. 보드
                  전원과 WiFi를 확인하고 다시 찾아보세요.
                </>
              )}
            </p>
            <button
              onClick={probe}
              className="shrink-0 bg-[#B45309] text-white font-bold text-xs px-4 py-2 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {pick(lang, "실물 보드 다시 찾기", "Look for the real board again")}
            </button>
          </div>
        ) : null
      }
    />
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 실물(EduReading)·체험(SensorRow) 공용 — 통계 카드·추이 그래프
//   ▸ 두 모드의 측정값 타입은 구조가 같다(temp·hum은 늘 값이 있고, soil만 구
//     저장분에 없을 수 있어 optional) — 아래 최소 필드로도 구조적으로 그대로
//     들어맞아 호출부에서 캐스트가 필요 없다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
interface SensorSample {
  created_at: string;
  temp: number | null;
  hum: number | null;
  soil?: number | null;
}

/** 측정값 배열 → 최근 n개를 recharts 데이터 형태로 (시각은 fmtTime으로 표시용 문자열화) */
function toChartRows(rows: readonly SensorSample[], n: number, lang: Lang) {
  return rows.slice(-n).map((r) => ({
    time: fmtTime(r.created_at, lang),
    온도: r.temp ?? undefined,
    습도: r.hum ?? undefined,
    토양수분: r.soil ?? undefined,
  }));
}

/** 실시간 온도·습도·토양수분 통계 카드 3장 */
function SensorStatCards({ last, lang }: { last: SensorSample; lang: Lang }) {
  return (
    /* < sm: 숫자(text-3xl)가 줄바꿈되지 않아 3칸 가로 배치가 넘친다 → 세로로 쌓기 */
    <div className="flex gap-3 max-sm:flex-col">
      <div className="flex-1 bg-[#FFF3E6] rounded-xl p-4 text-center">
        <p className="text-xs text-label-alternative">{pick(lang, "실시간 온도", "Live temperature")}</p>
        <p className="text-3xl font-bold text-orange">
          {last.temp != null ? `${last.temp}°C` : "-"}
        </p>
      </div>
      <div className="flex-1 bg-sub-normal rounded-xl p-4 text-center">
        <p className="text-xs text-label-alternative">{pick(lang, "실시간 습도", "Live humidity")}</p>
        <p className="text-3xl font-bold text-primary-readable">
          {last.hum != null ? `${last.hum}%` : "-"}
        </p>
        <p className="mt-2 text-[11px] leading-[1.4] text-label-alternative">{pick(lang, "공기의 상대습도(%RH)", "Air relative humidity (%RH)")}</p>
      </div>
      <div className="flex-1 bg-sub-normal rounded-xl p-4 text-center">
        <p className="text-xs text-label-alternative">{pick(lang, "실시간 토양수분", "Live soil moisture")}</p>
        <p className="text-3xl font-bold text-label-normal">
          {last.soil != null ? `${last.soil}%` : "-"}
        </p>
        <p className="mt-2 text-[11px] leading-[1.4] text-label-alternative">{pick(lang, "키트 센서의 상대 지수예요. 토양의 부피 수분 함량(%)과는 달라요.", "A relative index for this kit sensor, not volumetric soil water content (%).")}</p>
      </div>
    </div>
  );
}

/** 온도·습도·토양수분 추이 그래프 (recharts) — 표시할 데이터가 없으면 그리지 않는다 */
function SensorTrendChart({
  chart,
  title,
  lang,
  everyTick = false,
}: {
  /** tip: 툴팁 제목(없으면 time) */
  chart: { time: string; tip?: string; 온도?: number; 습도?: number; 토양수분?: number }[];
  title: string;
  lang: Lang;
  /** x축 눈금을 거르지 않고 전부 — 이상치 탐정의 1~16 순번 */
  everyTick?: boolean;
}) {
  if (chart.length === 0) return null;
  return (
    <div className="bg-surface rounded-xl p-4 shadow-none">
      <p className="text-xs font-bold text-label-neutral mb-1">{title}</p>
      <p className="text-[11px] text-label-alternative mb-1">
        <span className="text-orange font-bold">{pick(lang, "온도(실선)", "Temp (solid)")}</span> ·{" "}
        <span className="text-primary-readable font-bold">{pick(lang, "습도(실선)", "Humidity (solid)")}</span> ·{" "}
        <span className="font-bold" style={{ color: "#8B5A2B" }}>
          {pick(lang, "토양수분(점선)", "Soil moisture (dashed)")}
        </span>
      </p>
      <ResponsiveContainer width="100%" height={180}>
        <LineChart data={chart} margin={everyTick ? { top: 5, right: 16, bottom: 5, left: 5 } : undefined}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="time" tick={{ fontSize: 10 }} interval={everyTick ? 0 : "preserveEnd"} />
          <YAxis tick={{ fontSize: 10 }} domain={[0, 100]} />
          <Tooltip labelFormatter={(label, payload) => payload?.[0]?.payload?.tip ?? label} />
          <Line type="monotone" dataKey="온도" name={pick(lang, "온도", "Temp")} stroke="#FFA500" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="습도" name={pick(lang, "습도", "Humidity")} stroke="var(--color-primary-strong)" strokeWidth={2} dot={false} isAnimationActive={false} />
          {/* 색약 대응: 토양수분은 점선 — 색이 없어도 다른 두 실선과 구분된다 */}
          <Line type="monotone" dataKey="토양수분" name={pick(lang, "토양수분", "Soil moisture")} stroke="#8B5A2B" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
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
  const lang = useLang();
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
  // pump_on 이 PUMP_MAX_LOCK_MS 를 넘도록 true 인 채(보드가 아직 명령을 가져가지 않았다) — 아래 pumpOn 감시 효과가 관리한다.
  const [pumpNoResponse, setPumpNoResponse] = useState(false);
  // pump_on 이 풀린 뒤 보드가 급수했는지(새 측정값이 오는지) 기다리는 중 — 아래 확인 효과가 관리한다.
  const [pumpChecking, setPumpChecking] = useState(false);

  const ta = useTestAnswers();

  // ── ② LCD에 내 이름 (NEW — SQL 콘솔) ──
  const [lcdSql, setLcdSql] = useState("");
  const [lcdErr, setLcdErr] = useState<string | null>(null);
  const [lcdOk, setLcdOk] = useState<string | null>(null); // 실행 결과 줄
  const [lcdDone, setLcdDone] = useState(false); // 한 번이라도 이름을 넣었는가 (다음 단계 조건)
  const [lcdPending, setLcdPending] = useState(false);
  const [lcdMsg, setLcdMsg] = useState<string | null>(null);
  useTestFill(lcdSql, setLcdSql, ta?.["sensor.lcdSql"]?.replace("{device}", deviceId));

  // ── ③ GPIO 탐구 (NEW — SQL 콘솔) ──
  const [probeSql, setProbeSql] = useState("");
  useTestFill(probeSql, setProbeSql, ta?.["sensor.gpioSql"]?.replace("{device}", deviceId));
  const [probeErr, setProbeErr] = useState<string | null>(null);
  const [probeOk, setProbeOk] = useState<string | null>(null); // 실행 결과 줄
  const [probeMsg, setProbeMsg] = useState<string | null>(null);
  const [probeCooling, setProbeCooling] = useState(false); // 보드가 처리할 때까지 재전송 잠금
  const [triedPins, setTriedPins] = useState<ReadonlySet<number>>(new Set());
  // 채점 결과·SQL 성공은 방별로 남긴다 — 컴포넌트 상태로만 두면 모드를 한 번 왕복하거나
  //   새로고침하는 순간 「5 / 5 맞혔어요」와 정답 공개가 사라지고 ③ 게이트가 다시 잠긴다
  //   (칩에는 ✓ 가 남아 있어 학생 눈에는 고장으로 보인다). dg_*:room 규약이라 초기화가 함께 지운다.
  const gradedKey = `dg_gpiograded:${room}`;
  const [graded, setGraded] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 그 방의 저장분을 다시 읽어 오는 의도된 1회 실행
    setGraded(safeGet(gradedKey) === "1");
  }, [gradedKey]);

  // ── ⑥ SQL 조회 — 성공 여부(잠금 아님, 칩·헤더의 부드러운 완료/미완 표시용) ──
  const [selectSql, setSelectSql] = useState(""); // 단계를 오가도 SQL 칸 글 유지
  const sqlDoneKey = `dg_sqldone:${room}:real`;
  const [sqlDone, setSqlDone] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 그 방의 저장분을 다시 읽어 오는 의도된 1회 실행
    setSqlDone(safeGet(sqlDoneKey) === "1");
  }, [sqlDoneKey]);
  const probeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const probeSentAt = useRef<number>(0);
  const pinOrder = useMemo(() => stablePinOrder(room), [room]);

  const lastIdRef = useRef<number>(0);
  // 신선도 판정용 — "newest id가 마지막으로 바뀐" 로컬 시각. PC 시계가 서버와 어긋나도
  // (시계 스큐) created_at 비교와 달리 로컬 경과 시간만 쓰므로 판정이 틀어지지 않는다.
  const [lastArrivalAt, setLastArrivalAt] = useState<number | null>(null);
  const pollSeqRef = useRef(0); // 폴링 번호. 아래 값과 함께 순서 역전 가드(늦게 도착한 옛 응답 무시)
  const pollDoneRef = useRef(0); // 이 번호까지의 응답은 버린다
  const activatedRef = useRef(active);
  const pumpRunningRef = useRef(false); // pump_on=true를 한 번이라도 봤는가 (완료 감지용)
  const pumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null); // PUMP_MAX_LOCK_MS 응답 없음 표시용
  const pumpMineRef = useRef(false); // 지금 켜진 pump_on 을 이 탭이 보냈는가(완료 판정용)
  const pumpCheckFromRef = useRef(0); // 이 로컬 시각 뒤에 도착한 측정값이면 보드가 급수를 마친 것
  const pumpCheckUntilRef = useRef(0); // 이때까지 측정값이 안 오면 자동 취소로 본다
  const pumpPrevAtRef = useRef<string | null>(null); // 확인 중에 앞당겨 찍기 전 급수 시각(취소로 끝나면 되돌린다)

  // 신선도 배지용 1초 시계
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // GPIO 재전송 잠금·펌프 응답 없음 타이머 정리 (언마운트 누수 방지)
  useEffect(
    () => () => {
      if (probeTimer.current) clearTimeout(probeTimer.current);
      if (pumpTimer.current) clearTimeout(pumpTimer.current);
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
        // 순서 역전 가드: 이미 반영한 응답보다 오래된 것만 버린다. 「더 새 요청이 나갔으면 버리기」로 두면
        //   응답이 폴링 주기(2초)보다 느린 교실에서는 모든 응답이 버려져 첫 측정값이 영영 안 뜬다
        if (stopped || seq <= pollDoneRef.current) return;
        pollDoneRef.current = seq;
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
          // 최신 실물 값을 실습용 스토어에도 한 줄 미러링 — 캡스톤 규칙 시뮬레이터
          // 초기값이 실제 값으로 자연스럽게 채워진다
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
        // 순서 역전 가드(seq)는 **성공** 응답에만 필요하다 — 늦게 온 옛 데이터가 새 데이터를
        //   덮어쓰는 것을 막는 장치다. 실패에 같은 가드를 걸면 카운터가 사실상 안 오른다:
        //   REST 타임아웃이 5초인데 폴링은 2초마다 돌아, 타임아웃 거절이 도착할 즈음엔
        //   이미 두세 번의 새 폴링이 seq 를 올려 둔 뒤라 전부 버려졌다. 그래서
        //   「데이터베이스 연결이 계속 실패하고 있어요 … 체험 모드로 전환」 안내가
        //   상류만 죽은 교실(AP 는 붙어 있는 흔한 경우)에서 한 번도 뜨지 않았다.
        if (!stopped) setFailCount((c) => c + 1);
      }
    };
    poll();
    const t = setInterval(poll, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [room, deviceId]);

  // PATCH 응답을 반영한다. 누르기 직전에 출발한 폴링이 이 응답보다 늦게 도착하면 옛 값(예: pump_on=false)으로 덮어
  // 「급수를 마쳤어요」가 뜨고 버튼이 풀린다. 진행 중인 폴링 응답은 위 순서 역전 가드로 버리고, 다음 폴링은 PATCH 반영 뒤에 출발한다
  const applyPatched = (d: EduDevice) => {
    pollDoneRef.current = pollSeqRef.current;
    setDevice(d);
  };

  // LED 토글 → devices.led_on PATCH → 보드가 폴링으로 읽어 실제 LED 반영
  const toggleLed = async () => {
    if (ledPending) return;
    const want = !(device?.led_on ?? false);
    setLedPending(true);
    setLedMsg(null);
    try {
      const updated = await setDeviceLed(deviceId, want);
      if (updated) {
        applyPatched(updated);
        setLedMsg(
          want
            ? withStaleNote(
                "명령을 보냈어요. 보통 10초쯤 뒤에 실제 보드의 LED가 켜져요",
                "Command sent. The real board's LED turns on in about 10 seconds"
              )
            : withStaleNote("명령을 보냈어요. 실제 보드의 LED가 꺼져요", "Command sent. The real board's LED turns off")
        );
      } else {
        setLedMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
      }
    } catch (e) {
      setLedMsg(
        teacherOnlyText(e, lang) ?? pumpRefusalText(e, lang) ?? pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
      );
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
        applyPatched(updated);
        setFanMsg(
          want
            ? withStaleNote(
                "명령을 보냈어요. 보통 10초쯤 뒤에 실제 보드의 환기팬이 돌아가요",
                "Command sent. The real board's vent fan starts in about 10 seconds"
              )
            : withStaleNote("명령을 보냈어요. 실제 보드의 환기팬이 멈춰요", "Command sent. The real board's vent fan stops")
        );
      } else {
        setFanMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
      }
    } catch (e) {
      setFanMsg(
        teacherOnlyText(e, lang) ?? pumpRefusalText(e, lang) ?? pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
      );
    } finally {
      setFanPending(false);
    }
  };

  // 워터펌프 1회 급수 — pump_on=true PATCH → 보드가 pumpSec 초(4초, 1·6·9·14번은 10초) 급수 후 스스로 false로 되돌림.
  // 폴링으로 false 복귀를 감지해 "급수 완료"를 표시한다.
  const pumpOn = device?.pump_on ?? false;
  const pumpSec = pumpRunMs(room) / 1000;
  const pumpSupported = pumpColumnAvailable(); // false면 DB에 migration-002 미적용
  // pump_on 을 false 로 되돌리는 것은 보드의 자가 리셋, migration-010 매분 정리, 선생님 초기화(/api/reset)뿐이다.
  // PUMP_MAX_LOCK_MS 뒤에는 「보드 응답 기다리는 중」, 그 뒤 PUMP_STUCK_MS 동안도 그대로면 정리가 안 도는 것이라 선생님을 부르게 한다.
  // ageMs: 이 탭이 보내지 않은 명령이 이미 기다린 시간(아래 pumpOn 효과). 두 타이머 모두 그만큼 당긴다
  const armPumpTimer = (ageMs = 0) => {
    const delayMs = Math.max(0, PUMP_MAX_LOCK_MS - ageMs);
    if (pumpTimer.current) clearTimeout(pumpTimer.current);
    pumpTimer.current = setTimeout(() => {
      setPumpNoResponse(true);
      setPumpMsg(
        pick(
          lang,
          "아직 보드가 명령을 가져가지 않았어요. 첫 누름부터 2분 안에 보드가 연결되면 그때 급수되고, 2분쯤 지나면 명령이 자동으로 취소돼요.",
          "The board hasn't picked up the command yet. If it connects within 2 minutes of the first press it waters then; after about 2 minutes the command is cancelled automatically."
        )
      );
      // 같은 ref 에 두 번째 타이머를 건다: pump_on 이 풀리면 아래 효과가, 화면을 떠나면 정리 효과가 함께 지운다
      pumpTimer.current = setTimeout(() => {
        pumpTimer.current = null;
        setPumpMsg(pick(lang, "자동 취소가 되지 않았어요. 선생님께 알려 주세요.", "It wasn't cancelled automatically. Please tell your teacher."));
      }, Math.max(0, PUMP_MAX_LOCK_MS + PUMP_STUCK_MS - ageMs - delayMs));
    }, delayMs);
  };
  const runPump = async () => {
    // pump_on 이 아직 true 면 보내지 않는다(응답 없음이어도 같다, 위 PUMP_MAX_LOCK_MS). 풀린 뒤 확인 중일 때도 기다린다
    if (pumpPending || pumpOn || pumpChecking) return; // 연타·급수 중 재전송 방지
    // 보드 쿨다운(55초, 명령 지연 포함) 안에서 다시 누르면 보드는 급수를 건너뛰고 플래그만
    // 되돌린다 — 그러면 아래 "급수 완료" 효과가 물 한 방울 없이 발화한다. 23번 탐구 직후도
    // 같다(펌웨어가 탐구 펄스를 급수 이력으로 계산한다). 보내기 전에 막고 남은 초를 알려준다.
    const leftMs = pumpWaitLeftMs(room, PUMP_COOLDOWN_GUARD_MS);
    if (leftMs > 0) {
      const leftSec = Math.ceil(leftMs / 1000);
      setPumpMsg(
        pick(
          lang,
          `보드가 물넘침을 막으려고 쉬는 중이에요. ${leftSec}초 뒤에 다시 눌러 주세요.`,
          `The board is resting to prevent overflow. Try again in ${leftSec} seconds.`
        )
      );
      return;
    }
    setPumpPending(true);
    setPumpMsg(null);
    try {
      const updated = await startDevicePump(deviceId);
      if (updated) {
        applyPatched(updated); // pump_on=true 반영 → 버튼이 즉시 "급수 중"으로 잠긴다
        markPumpSent(room); // 23번 탐구·캡스톤 연동이 같은 시각을 보고 쿨다운을 안내한다
        pumpMineRef.current = true;
        armPumpTimer(); // PUMP_MAX_LOCK_MS 안에 안 풀리면 「보드 응답 기다리는 중」으로 바꾼다
        setPumpMsg(pick(lang, `급수 명령을 보냈어요. 보드가 ${pumpSec}초 동안 물을 주고 스스로 멈춰요…`, `Watering command sent. The board waters for ${pumpSec} seconds, then stops on its own…`));
      } else {
        setPumpMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
      }
    } catch (e) {
      // 서버가 펌프 쿨다운으로 거절한 경우(PUMP_COOLDOWN) — 다른 PC·브라우저에서
      // 방금 눌러 이 화면의 localStorage 기록(위 leftMs 가드)이 못 잡은 상황이다.
      // "인터넷을 확인하라"는 안내는 원인과 다르므로, 서버가 알려준 남은 시간 그대로
      // 보여준다(급수가 안 됐다는 사실 자체는 정확하다 — 거절이라 아예 나가지 않았다).
      if (e instanceof DeviceApiError && e.code === "PUMP_COOLDOWN") {
        const leftSec = Math.ceil((e.waitMs ?? BOARD_PUMP_COOLDOWN_MS) / 1000);
        setPumpMsg(
          pick(
            lang,
            `보드가 물넘침을 막으려고 쉬는 중이에요(다른 화면에서 방금 눌렀을 수 있어요). ${leftSec}초 뒤에 다시 눌러 주세요.`,
            `The board is resting to prevent overflow (another screen may have just triggered it). Try again in ${leftSec} seconds.`
          )
        );
      } else {
        setPumpMsg(
          teacherOnlyText(e, lang) ??
            pumpRefusalText(e, lang) ??
            (pumpColumnAvailable()
              ? pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
              : pick(
                  lang,
                  "데이터베이스에 아직 펌프 준비가 안 됐어요. 선생님께 알려주세요. (migration-002 실행 필요)",
                  "The database isn't set up for the pump yet. Please tell your teacher. (Run migration-002.)"
                ))
        );
      }
    } finally {
      setPumpPending(false);
    }
  };

  // 급수 완료 감지: pump_on true → (보드가 pumpSec 초 뒤 스스로 끔) → 폴링에서 false로 복귀
  useEffect(() => {
    if (pumpOn) {
      // 이 탭이 보낸 게 아니라(새로고침·다른 탭에서 이미 true였던 값을 지금 처음
      // 보는 경우도) 타이머가 아직 없으면 여기서도 같은 최대 대기를 건다. 명령이 이미 기다린 시간(명령 시각 cmd_at, 칸이 없는
      // DB 면 updated_at 나이)은 빼서, 오래 남은 명령을 「급수 중」으로 30초 더 보이거나 2분 안내를 3분 30초 더 보이지 않는다.
      // updated_at 은 LED·팬 명령에도 찍혀 실제보다 짧게 잴 수는 있다
      if (!pumpRunningRef.current && !pumpTimer.current) {
        const age = serverNow() - Date.parse(device?.cmd_at ?? device?.updated_at ?? "");
        armPumpTimer(Number.isFinite(age) ? Math.max(0, age) : 0);
      }
      pumpRunningRef.current = true;
    } else if (pumpRunningRef.current) {
      pumpRunningRef.current = false;
      if (pumpTimer.current) {
        clearTimeout(pumpTimer.current);
        pumpTimer.current = null;
      }
      // 되돌린 주체가 보드가 아닐 수 있다: migration-010 매분 정리(명령 시각부터 2분 넘게 안 가져간 명령)와 선생님 초기화도
      // 지운다(물은 안 나왔다). 둘 다 명령 시각(cmd_at)까지 비우고 보드는 pump_on 만 되돌리므로, cmd_at 이 비었으면 언제든
      // 보드가 아니다(초기화는 누르고 30초 안에도 올 수 있어 onTime 보다 먼저 본다). 그다음 이 탭이 보낸 명령이
      // PUMP_MAX_LOCK_MS 안에 풀렸으면 보드다. 응답 없음이었거나 이 탭이 보낸 명령이 아니면(새로고침·다른 화면), 칸이 없는
      // DB(migration-010 전)면 바로는 알 수 없다. 펌웨어는 급수하고 pump_on 을 되돌린 **다음에** 측정값을 보내므로
      // (firmware/src/main.cpp loop), 그 뒤 새 측정값이 PUMP_CHECK_MS 안에 오는지 본다(아래 확인 효과).
      // 측정값과 pump_on 은 한 폴링에서 따로 읽으므로 측정값이 한 폴링 먼저 보였을 수 있어, 한 폴링 앞부터 센다.
      const mine = pumpMineRef.current;
      pumpMineRef.current = false;
      const noResponse = pumpNoResponse;
      setPumpNoResponse(false);
      const now = Date.now();
      const from = now - POLL_MS - 1000;
      const onTime = mine && !noResponse;
      if (device?.cmd_at === null) {
        // 물은 안 나왔으니 확인 창 없이 끝내고 가드도 찍지 않는다. 확인 창을 열면 정리 뒤 막 켜진 보드의 첫 측정값을 급수 뒤
        // 측정값으로 잘못 본다. ponytail: 정리가 꺼졌던 보드의 4초 급수와 겹치면 물이 나왔는데도 여기로 온다(보드가 완료를
        // 남기지 않아 앱만으로는 못 가른다, 펌웨어 후속 과제). 강사 가이드는 이 문구 직후 1분 기다렸다 누르게 한다
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 폴링으로 pump_on 이 풀린 순간 한 번 내리는 판정이다(아래 분기들과 같다)
        setPumpMsg(pumpClearedText(lang));
      } else if (onTime || (lastArrivalAt != null && lastArrivalAt >= from)) {
        // 늦게 급수했거나 이 탭이 보내지 않은 명령이면 첫 누름 기준(또는 기록 없음)이던 95초 가드를 지금부터 다시 센다.
        // 보드 쿨다운 55초는 급수를 시작한 순간부터라, 그대로 두면 곧바로 누른 급수·23번·캡스톤을 보드가 조용히 건너뛴다
        if (!onTime) markPumpSent(room);
        setPumpMsg(pumpDoneText(lang));
      } else {
        pumpCheckFromRef.current = from;
        pumpCheckUntilRef.current = now + PUMP_CHECK_MS;
        // 확인하는 동안에도 보드가 방금 급수했을 수 있다(55초 쿨다운 중). 23번 탐구·캡스톤 연동 가드가 열려 있으면 그 사이 보낸
        // 신호를 보드가 조용히 건너뛰므로 지금 찍어 두고, 취소로 끝나면 되돌린다
        pumpPrevAtRef.current = markPumpSent(room);
        setPumpChecking(true);
        setPumpMsg(pick(lang, "보드가 급수했는지 확인하는 중이에요. 길면 50초쯤 걸려요.", "Checking whether the board watered. This can take up to about 50 seconds."));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- armPumpTimer는 이 렌더의 최신 lang을 이미 캡처한다(재실행 대상 아님)
  }, [pumpOn, lang]);

  // 확인 중: 새 측정값이 오면 급수를 마친 것, PUMP_CHECK_MS 안에 안 오면 매분 정리가 지운 것으로 본다.
  // 가드는 확인을 시작할 때(pump_on false 관측) 이미 찍었다. 보드는 급수를 마친 뒤에야 되돌리므로 그 시각이 급수 시작보다
  // 늦어 충분하고, 측정값 도착 시각으로 다시 찍으면 늦게 온 만큼 23번·캡스톤 가드만 늘어난다
  useEffect(() => {
    if (!pumpChecking) return;
    if (lastArrivalAt != null && lastArrivalAt >= pumpCheckFromRef.current) {
      setPumpChecking(false);
      setPumpMsg(pumpDoneText(lang));
      return;
    }
    const t = setTimeout(() => {
      undoPumpSent(room, pumpPrevAtRef.current);
      setPumpChecking(false);
      setPumpMsg(pumpCancelledText(lang));
    }, Math.max(0, pumpCheckUntilRef.current - Date.now()));
    return () => clearTimeout(t);
  }, [pumpChecking, lastArrivalAt, lang, room]);

  // ━━━ ② LCD에 내 이름 — SQL 직접 타이핑 → 검사 통과 시 devices.lcd_name PATCH ━━━
  const exploreSupported = exploreColumnsAvailable(); // false면 DB에 migration-003 미적용

  const runLcd = async () => {
    if (lcdPending) return;
    const res = checkEduSql(lcdSql, "lcd_name", deviceId, lang);
    recordSqlAttempt(room, res.ok);
    recordTry("sensor", res.ok ? null : `sql_${sqlFailCode(res.error)}`, "lcd-sql-input");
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
        applyPatched(updated);
        setLcdOk(pick(lang, "UPDATE 1: 1개 행이 바뀌었어요", "UPDATE 1: 1 row changed"));
        setLcdDone(true);
        setLcdMsg(
          res.value === null
            ? withStaleNote(
                "값을 NULL로 되돌렸어요. 보드가 10초쯤 뒤에 기본 화면으로 돌아가요.",
                "Reset the value to NULL. The board returns to its default screen in about 10 seconds."
              )
            : withStaleNote(
                "10초쯤 뒤에 내 보드의 LCD가 바뀌어요.",
                "Your board's LCD changes in about 10 seconds."
              )
        );
      } else {
        setLcdMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
      }
    } catch (e) {
      setLcdMsg(
        teacherOnlyText(e, lang) ??
          pumpRefusalText(e, lang) ??
          (exploreColumnsAvailable()
            ? pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
            : pick(
                lang,
                "데이터베이스에 아직 이 실습 준비가 안 됐어요. 선생님께 알려주세요. (migration-003 실행 필요)",
                "The database isn't set up for this activity yet. Please tell your teacher. (Run migration-003.)"
              ))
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
        applyPatched(updated);
        setLcdMsg(
          withStaleNote(
            "값을 NULL로 되돌렸어요. 보드가 10초쯤 뒤에 기본 화면으로 돌아가요.",
            "Reset the value to NULL. The board returns to its default screen in about 10 seconds."
          )
        );
      } else {
        setLcdMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
      }
    } catch (e) {
      setLcdMsg(
        teacherOnlyText(e, lang) ?? pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
      );
    } finally {
      setLcdPending(false);
    }
  };

  // ━━━ ③ GPIO 탐구 — SQL 직접 타이핑 → 검사 통과 시 devices.probe_pin PATCH ━━━
  const runProbeSql = async () => {
    if (probeCooling) return;
    const res = checkEduSql(probeSql, "probe_pin", deviceId, lang);
    recordSqlAttempt(room, res.ok);
    recordTry("sensor", res.ok ? null : `sql_${sqlFailCode(res.error)}`, "probe-sql-input");
    if (!res.ok) {
      setProbeErr(res.error);
      setProbeOk(null);
      return;
    }
    const n = Number(res.value);
    setProbeErr(null);
    setProbeOk(null);
    setProbeMsg(null);
    // 23번은 쿨다운 중이면 보드가 조용히 건너뛴다 → 보내기 전에 막고 이유를 말한다.
    // ③ 채점 전이라 문구에 물·펌프를 드러내지 않는다(⑤ 물 주기도 23번을 움직이므로 「신호를 받은 뒤」는 그때도 맞다)
    let prevPumpAt: string | null | undefined; // 23번이면 찍기 전 급수 시각(서버가 거절하면 되돌린다)
    if (n === 23) {
      const left = pumpWaitLeftMs(room, PUMP_COOLDOWN_GUARD_MS);
      if (left > 0) {
        const leftSec = Math.ceil(left / 1000);
        setProbeMsg(
          pick(
            lang,
            `23번은 방금 신호를 받은 뒤라 보드가 쉬는 중이에요. ${leftSec}초 뒤에 다시 시험해 주세요.`,
            `Pin 23 just got a signal, so the board is resting. Try again in ${leftSec} seconds.`
          )
        );
        return;
      }
      prevPumpAt = markPumpSent(room);
    }
    // 보낸 시각은 잠그기 **전에** 찍는다 — 아래 해제 효과가 이 값으로 "아직 이른 해제"를
    // 걸러내는데, PATCH 응답을 기다린 뒤에 찍으면 그 사이에 효과가 먼저 돌아
    // (0 기준이라 경과가 무한대로 보여) 잠금이 그 자리에서 풀린다.
    // eslint-disable-next-line react-hooks/purity -- runProbeSql 은 onRun 으로 넘기는 이벤트 핸들러라 렌더가 아니다; 시각은 PATCH 전에 찍어야 한다
    probeSentAt.current = Date.now();
    setProbeCooling(true);
    try {
      const updated = await sendProbePin(deviceId, n);
      if (updated) {
        applyPatched(updated);
        setTriedPins((s) => new Set(s).add(n));
        setProbeOk(pick(lang, "UPDATE 1: 1개 행이 바뀌었어요", "UPDATE 1: 1 row changed"));
        setProbeMsg(
          withStaleNote(
            `GPIO ${n}에 신호를 보냈어요. 보드가 처리하면 probe_pin 값은 스스로 NULL로 돌아가요.`,
            `Sent a signal to GPIO ${n}. Once the board handles it, probe_pin resets to NULL by itself.`
          )
        );
        // 실패 안전장치 — 보드가 끝내 리셋하지 않아도 이만큼 지나면 잠금을 푼다.
        // 보통은 아래 효과가 probe_pin=null 을 보고 더 일찍 푼다.
        probeTimer.current = setTimeout(() => setProbeCooling(false), PROBE_MAX_LOCK_MS);
      } else {
        setProbeMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
        if (prevPumpAt !== undefined) undoPumpSent(room, prevPumpAt); // 바뀐 행이 없다 = 보드가 받은 명령도 없다
        setProbeCooling(false);
      }
    } catch (e) {
      // 서버가 보내기 전에 거절했으면(보드 꺼짐·잠금·서버 쿨다운 등) 물이 안 나왔으니 찍어 둔 급수 시각을 되돌린다.
      // 시간 초과·네트워크 오류는 나갔는지 모르므로 남긴다
      if (prevPumpAt !== undefined && refusedBeforeSend(e)) undoPumpSent(room, prevPumpAt);
      const cooldownSec =
        e instanceof DeviceApiError && e.code === "PUMP_COOLDOWN" ? Math.ceil((e.waitMs ?? BOARD_PUMP_COOLDOWN_MS) / 1000) : 0;
      setProbeMsg(
        teacherOnlyText(e, lang) ??
          pumpRefusalText(e, lang, "probe") ??
          (cooldownSec > 0
            ? pick(
                lang,
                `보드가 방금 다른 화면의 명령을 처리해 쉬는 중이에요. ${cooldownSec}초 뒤에 다시 시험해 주세요.`,
                `The board just handled a command from another screen and is resting. Try again in ${cooldownSec} seconds.`
              )
            : null) ??
          (exploreColumnsAvailable()
            ? pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
            : pick(
                lang,
                "데이터베이스에 아직 이 실습 준비가 안 됐어요. 선생님께 알려주세요. (migration-003 실행 필요)",
                "The database isn't set up for this activity yet. Please tell your teacher. (Run migration-003.)"
              ))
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
  // LED·환기팬·LCD·GPIO 조작은 DB PATCH가 성공하면 곧장 "명령 전송 완료!"처럼 확정적으로
  // 말한다 — 그런데 이 mode="real" 판정은 페이지 진입 시 딱 1회만 보고 그 뒤로는 다시
  // 안 본다. 보드가 세션 도중 조용해져도(오늘 esp32-01처럼 몇 시간씩 끊기는 사례가 실제로
  // 있다) 화면은 계속 "성공"만 말하고 실물이 왜 안 움직이는지는 어디에도 안내가 없다.
  // 예전 캡스톤 실물 연동(2026-10-21 삭제)이 똑같은 실패 유형을 겪고
  // hasFreshReading 재검사로 고쳤다 — 여기서는 위 stale(이미
  // 매 폴링마다 다시 계산됨)을 그대로 재사용해, 막지는 않되(체험 모드로 강제 전환하면
  // 이미 진행한 SQL·GPIO 기록이 흐트러진다) 명령을 보낼 때 보드가 조용하다는 사실만
  // 덧붙인다.
  const withStaleNote = (ko: string, en: string) =>
    stale
      ? pick(
          lang,
          `${ko} (보드가 ${STALE_SEC}초 넘게 조용해요. 실물은 아직 안 움직였을 수 있어요. 전원·WiFi를 확인해 보세요.)`,
          `${en} (The board has been quiet for over ${STALE_SEC}s. The real board may not have moved yet. Check its power and WiFi.)`
        )
      : pick(lang, ko, en);
  // 5회 = 폴링 2초 × 5 ≈ 10초. 타임아웃(5초)이 겹쳐 한 번에 두세 개가 함께 실패하므로
  //   실제로는 그보다 빨리 뜬다 — 상류가 죽은 자리에서 교사가 빨리 알아채는 편이 낫다.
  const troubled = failCount >= 5; // 연속 실패 → 네트워크 문제 안내

  const chart = toChartRows(readings, 60, lang);

  // ── 여러 단계에서 재사용하는 조각들 ──
  const statCards = last ? <SensorStatCards last={last} lang={lang} /> : null;
  const chartCard = (
    <SensorTrendChart
      chart={chart}
      title={pick(lang, "실시간 측정 추이 (실물)", "Live reading trend (real)")}
      lang={lang}
    />
  );
  // 진짜 Supabase의 최근 행을 그대로 보여준다 (id·device_id·temp·hum·soil·created_at)
  const tablePanel = (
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
      rows={readings}
      format={(k, v) => (k === "created_at" ? fmtTime(v, lang) : v == null ? "-" : String(v))}
      emptyHint={pick(
        lang,
        "아직 도착한 측정값이 없어요. 보드가 켜져 있는지 확인해 보세요.",
        "No readings have arrived yet. Check whether the board is powered on."
      )}
      source="cloud"
      // 보드 연결 상태를 표 머리에 늘 둔다 — 예전에는 ① 에만 있어서 ④⑤ 에서 보드가 80초
      //   조용해도 표는 초록 「live」였다 (2026-10-16 화면 점검 D2). 기준은 ① 배지와 같은 값.
      status={
        troubled
          ? { tone: "down", text: pick(lang, "연결 끊김", "Connection lost") }
          : stale
          ? {
              tone: "warn",
              text:
                ageSec == null
                  ? pick(lang, "수신 기록 없음", "No readings yet")
                  : pick(lang, `보드 조용함 · ${ageSec}초`, `Board quiet · ${ageSec}s`),
            }
          : { tone: "ok", text: pick(lang, `마지막 수신 ${ageSec}초 전`, `Last received ${ageSec}s ago`) }
      }
      // 보드는 실측 3초 안팎에 한 줄을 보내고(운영 DB 중앙값 3.0초, 설정 2초), 화면은 2초마다 묻는다
      footer={
        `${deviceId} · rows: ${readings.length} · ` +
        pick(lang, "화면은 2초마다 확인 · 보드는 보통 3초 안팎마다 보냄", "screen checks every 2s · board usually sends about every 3s")
      }
      showInsert={false}
    />
  );

  // ━━━ 세부 단계 구성 — 한 화면에 하나씩 (StepWizard) ━━━
  const steps: WizardSubStep[] = [
    // ── ① 내 보드 확인 ──
    {
      key: "board",
      label: pick(lang, "내 보드", "My board"),
      title: pick(lang, "내 보드 확인하기", "Check your board"),
      sub: pick(lang, "내 자리의 진짜 보드가 살아서 값을 보내고 있는지 확인해요", "Check whether the real board at your seat is alive and sending readings"),
      ready: readings.length > 0,
      readyHint: pick(lang, "내 보드의 첫 측정값이 도착하면 다음으로 갈 수 있어요.", "Once your board's first reading arrives, you can move on."),
      content: (
        // 넓은 화면에서 한 단(max-w-3xl)이면 오른쪽 절반이 비었다 — 다른 세부 단계처럼 두 단(개념 | 보드)
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <ConceptCard
              emoji={<RadioTower className="w-5 h-5 text-label-normal" />}
              title={pick(lang, "지금 보는 값은 진짜예요", "What you're seeing right now is real")}
            >
              {lang === "en" ? (
                <>
                  Your{" "}
                  <b>
                    <Term
                      word="ESP32"
                      desc="The small computer in this activity that sends sensor readings over the internet."
                    />
                  </b>{" "}
                  board at your seat sends temperature, humidity, and soil moisture to{" "}
                  <b>
                    <Term
                      word="Supabase"
                      desc="A service that lends you a database holding several tables over the internet."
                    />
                    (database)
                  </b>{" "}
                  about <b>every 3 seconds</b>, and this screen checks for a new row every 2
                  seconds (polling).
                </>
              ) : (
                <>
                  내 자리의{" "}
                  <b>
                    <Term
                      word="ESP32"
                      desc="센서 값을 인터넷으로 보내는 역할을 하는 이 실습의 작은 컴퓨터예요."
                    />
                  </b>{" "}
                  보드가 온도·습도·토양수분을 <b>보통 3초 안팎마다</b>{" "}
                  <b>
                    <Term
                      word="Supabase"
                      desc="표 여러 개를 담은 데이터베이스를 인터넷에서 빌려 쓰는 서비스예요."
                    />
                    (데이터베이스)
                  </b>
                  에 보내고, 이 화면은 2초마다 새 줄을 확인해요(폴링).
                </>
              )}
            </ConceptCard>
            {statCards}
          </div>

          <aside className="space-y-4 min-w-0">
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <div
                className={`rounded-xl p-4 border-2 transition ${
                  stale ? "border-[#F0C36D] bg-[#FFF8E7]" : "border-line bg-sub-normal"
                }`}
                style={!stale ? { animation: "simPulse 2s ease-in-out infinite" } : undefined}
              >
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3">
                    <Cpu className={`w-6 h-6 shrink-0 ${stale ? "text-[#B45309]" : "text-label-normal"}`} />
                    <div>
                      <p className="text-sm font-bold">
                        {pick(lang, "간이 스마트팜 보드 (실물)", "Simple smart farm board (real)")}{" "}
                        <span className="text-[10px] font-bold text-dark-accent-light bg-inverse-bg rounded-full px-2 py-0.5 align-middle">
                          {pick(lang, "실물 모드", "Real mode")}
                        </span>
                      </p>
                      <p className="text-xs font-mono text-label-alternative">device_id: {deviceId}</p>
                    </div>
                  </div>
                  {/* 신선도 배지 */}
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full ${
                      stale ? "bg-[#B45309] text-white" : "bg-primary-normal text-label-on-primary"
                    }`}
                  >
                    {stale ? (
                      <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Wifi className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {ageSec == null || ageSec === Infinity
                      ? pick(lang, "수신 기록 없음", "No readings received")
                      : pick(lang, `마지막 수신 ${ageSec}초 전`, `Last received ${ageSec}s ago`)}
                  </span>
                </div>
                {stale && (
                  <p className="mt-2 text-sm text-[#B45309] font-bold leading-[1.4]">
                    {pick(
                      lang,
                      `${STALE_SEC}초 넘게 새 값이 없어요. 보드의 전원과 화면(LCD)을 확인해 보세요.`,
                      `No new value for over ${STALE_SEC} seconds. Check the board's power and screen (LCD).`
                    )}
                  </p>
                )}
                {troubled && (
                  <p className="mt-2 text-sm text-red font-bold leading-[1.4]">
                    {lang === "en" ? (
                      <>
                        The database connection keeps failing. Check your internet, or use
                        &lsquo;Switch to practice mode&rsquo; below to keep going.
                      </>
                    ) : (
                      <>
                        데이터베이스 연결이 계속 실패하고 있어요. 인터넷 상태를 확인하거나, 아래의
                        &lsquo;체험 모드로 전환&rsquo;으로 실습을 이어가세요.
                      </>
                    )}
                  </p>
                )}
              </div>
              <div className="mt-3">
                <FlowDiagram
                  from={
                    <span className="inline-flex items-center gap-1">
                      <Thermometer className="w-3.5 h-3.5 shrink-0" />
                      {pick(lang, "실물 센서 → ESP32", "Real sensor → ESP32")}
                    </span>
                  }
                  pingKey={ping}
                />
              </div>
              <p className="mt-2 text-[11px] text-label-alternative leading-[1.4]">
                {lang === "en" ? (
                  <>
                    Each green dot is <b>one real reading arriving</b>.
                  </>
                ) : (
                  <>
                    초록 점이 지나가면 <b>진짜 측정값 하나가 도착</b>한 거예요.
                  </>
                )}
              </p>
            </div>
          </aside>
        </div>
      ),
    },

    // ── ② LCD에 내 이름 띄우기 (NEW — SQL 편집기) ──
    {
      key: "lcd",
      label: pick(lang, "LCD 이름", "LCD name"),
      title: pick(lang, "LCD에 내 이름 띄우기", "Show your name on the LCD"),
      sub: pick(
        lang,
        "SQL 한 문장을 직접 타이핑해서 내 보드의 LCD 화면 글자를 바꿔요",
        "Type one SQL statement yourself to change the text on your board's LCD screen"
      ),
      // migration-003 미적용이면 활동 자체가 닫혀 있으므로 잠그지 않는다(수업이 멈춘다)
      ready: !exploreSupported || lcdDone || device?.lcd_name != null,
      readyHint: pick(lang, "SQL을 실행해 LCD에 이름을 한 번 띄우면 다음으로 갈 수 있어요.", "Run the SQL to show your name on the LCD once, and you can move on."),
      content: (
        // 코드 칸이 있는 스텝은 SELECT 스텝(위 SqlSelectStep)과 같은 결정으로 컨테이너 폭을 그대로 쓴다.
        <div className="space-y-5">
          {!exploreSupported ? (
            <ExploreLockedNotice />
          ) : (
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <h3 className={styles.taskTitle}>{pick(lang, "SQL 문장을 직접 타이핑하기", "Type the SQL statement yourself")}</h3>
              <p className="text-sm text-label-neutral mb-3">
                {lang === "en" ? (
                  <>
                    Change <span className="font-mono text-xs">devices.lcd_name</span> and your board{" "}
                    <b>shows it on LCD line 1</b>. Write your name in <b>16 letters/digits</b> or
                    fewer.
                  </>
                ) : (
                  <>
                    <span className="font-mono text-xs">devices.lcd_name</span> 값을 바꾸면 내 보드가
                    그 값을 <b>LCD 1행에 표시</b>해요. 이름은 <b>영문·숫자 16자</b> 안으로 적어요.
                  </>
                )}
              </p>

              <SqlGrammarCard />
              <SqlCell
                id="lcd-sql-input"
                ghost={LCD_GHOST}
                label={pick(lang, "LCD 이름 변경 SQL 입력", "LCD name-change SQL input")}
                filename="farm.sql"
                value={lcdSql}
                onChange={(v) => {
                  setLcdSql(v);
                  setLcdErr(null);
                }}
                onRun={runLcd}
                inputDisabled={lcdPending}
                runDisabled={lcdPending}
                error={lcdErr}
                success={lcdOk}
                runLabel={pick(lang, "실행", "Run")}
                statusText={lcdPending ? pick(lang, "실행 중…", "Running…") : sqlIdleText(lang)}
                extraButtons={
                  <button
                    onClick={clearLcd}
                    disabled={lcdPending}
                    className="text-sm font-semibold text-label-neutral border border-line rounded-lg px-3 py-2.5 min-h-10 hover:text-label-normal hover:bg-fill-normal disabled:opacity-40 shrink-0"
                  >
                    {pick(lang, "이름 지우기 (버튼)", "Clear the name (button)")}
                  </button>
                }
              />

              {lcdMsg && (
                <p
                  className="mt-2 text-sm font-bold text-label-neutral leading-[1.4]"
                  style={{ animation: "fadeIn 0.3s ease-out" }}
                >
                  {lcdMsg}
                </p>
              )}
              <p className="mt-3 text-xs text-label-neutral">
                {pick(lang, "지금 데이터베이스에 저장된 값:", "Value currently stored in the database:")}{" "}
                <span className="font-mono font-bold text-label-normal">
                  {device?.lcd_name ? `'${device.lcd_name}'` : pick(lang, "NULL (기본 화면)", "NULL (default screen)")}
                </span>
              </p>
            </div>
          )}
        </div>
      ),
    },

    // ── ③ GPIO 탐구 (NEW — SQL 편집기) ──
    {
      key: "gpio",
      label: pick(lang, "GPIO 탐구", "GPIO explore"),
      title: pick(lang, "GPIO 탐구", "GPIO explore"),
      sub: pick(lang, "핀에 신호를 보내 보드에서 무슨 일이 생기는지 직접 알아내요", "Send a signal to a pin and find out for yourself what happens on the board"),
      ready: !exploreSupported || graded,
      readyHint: pick(lang, "다섯 핀을 기록하고 채점하면 다음으로 갈 수 있어요.", "Record all five pins and grade them, and you can move on."),
      content: (
        // 코드 칸이 있는 스텝은 SELECT 스텝(위 SqlSelectStep)과 같은 결정으로 컨테이너 폭을 그대로 쓴다.
        <div className="space-y-5">
          {!exploreSupported ? (
            <ExploreLockedNotice />
          ) : (
            <>
              <ConceptCard emoji={<Zap className="w-5 h-5 text-label-normal" />} title={pick(lang, "핀 번호의 비밀", "The secret of pin numbers")}>
                {lang === "en" ? (
                  <>
                    The ESP32 has several{" "}
                    <Term
                      word="GPIO"
                      desc="General Purpose Input/Output. A pin that a program can set to receive or send signals."
                    />{" "}
                    pins, and only <b>whoever wired the board</b> knows what’s connected to each
                    one.
                  </>
                ) : (
                  <>
                    ESP32에는{" "}
                    <Term
                      word="GPIO"
                      desc="General Purpose Input/Output. 프로그램으로 신호를 받거나 내보내게 정해 쓰는 핀이에요."
                    />{" "}
                    핀이 여러 개 있고, 각 핀에 무엇이 연결돼 있는지는 <b>배선한 사람만</b>{" "}
                    알아요.
                  </>
                )}
              </ConceptCard>

              <div className="bg-surface rounded-xl p-5 shadow-none">
                <h3 className={styles.taskTitle}>{pick(lang, "핀 번호를 넣은 SQL을 직접 타이핑하기", "Type the SQL with a pin number yourself")}</h3>
                <p className="text-sm text-label-neutral mb-2">
                  {lang === "en" ? (
                    <>
                      Try the five pins below one by one. Put a pin number in the SQL and run it,
                      and the board gives that pin <b>a brief signal</b>. A little water may come
                      out, so keep an eye on the pot too. This time write the whole UPDATE yourself: the
                      column is <span className="font-mono text-xs">probe_pin</span> in{" "}
                      <span className="font-mono text-xs">public.devices</span>, and the pin number is a number, so no quotes.
                    </>
                  ) : (
                    <>
                      아래 다섯 핀을 하나씩 시험해요. SQL에 핀 번호를 넣어 실행하면 보드가 그 핀에{" "}
                      <b>잠깐 신호를 줘요</b>. 물이 살짝 나올 수 있으니 화분 쪽도 지켜보세요. 이번에는 UPDATE 문장을
                      처음부터 써요. 바꿀 칸은 <span className="font-mono text-xs">public.devices</span> 표의{" "}
                      <span className="font-mono text-xs">probe_pin</span>, 핀 번호는 숫자라 따옴표 없이 써요.
                    </>
                  )}
                </p>
                {/* 후보 핀 목록 (방마다 순서만 다르게 섞임) — 역할은 비밀, 시험한 핀만 ✓ */}
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <span className="text-xs font-bold text-label-alternative">{pick(lang, "시험할 수 있는 핀:", "Pins you can try:")}</span>
                  {pinOrder.map((p) => (
                    <span
                      key={p}
                      className={`px-3.5 py-1.5 rounded-full text-sm font-bold border-2 inline-flex items-center gap-1 ${
                        triedPins.has(p)
                          ? "bg-sub-normal border-line text-label-normal"
                          : "bg-bg-alt border-line text-label-neutral"
                      }`}
                    >
                      {triedPins.has(p) && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                      {p}
                    </span>
                  ))}
                </div>

                <SqlCell
                  id="probe-sql-input"
                  label={pick(lang, "GPIO 신호 보내기 SQL 입력", "GPIO signal SQL input")}
                  filename="farm.sql"
                  value={probeSql}
                  onChange={(v) => {
                    setProbeSql(v);
                    setProbeErr(null);
                  }}
                  onRun={runProbeSql}
                  inputDisabled={probeCooling}
                  runDisabled={probeCooling}
                  error={probeErr}
                  success={probeOk}
                  runLabel={pick(lang, "실행", "Run")}
                  statusText={
                    probeCooling
                      ? pick(
                          lang,
                          "보드가 신호를 처리하는 중… 보드를 지켜보세요. 다 되면 잠금이 풀려요.",
                          "The board is handling the signal… watch the board. It unlocks when done."
                        )
                      : sqlIdleText(lang)
                  }
                />

                {/* 펌프 핀(23)은 보드측 급수 쿨다운(55초)을 공유한다 — 쿨다운 중에는
                    펄스가 생략되어 "무반응"으로 보이므로, 오답 기록을 막는 안내. 채점 전이라 어떤 기기인지 밝히지 않는다. */}
                <div className="mt-3 rounded-xl bg-[#FFF8E7] px-4 py-3 flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  <p className="text-sm text-label-neutral leading-[1.4]">
                    {pick(
                      lang,
                      "어떤 핀은 한 번 움직이고 나면 1분 35초쯤 쉬어요. 화면이 알려주는 초만큼 기다렸다 다시 시험해요.",
                      "Some pins rest for about 1 minute 35 seconds after moving once. Wait the seconds the screen shows, then try again."
                    )}
                  </p>
                </div>
                {probeMsg && (
                  <p
                    className="mt-2 text-sm font-bold text-label-neutral leading-[1.4]"
                    style={{ animation: "fadeIn 0.3s ease-out" }}
                  >
                    {probeMsg}
                  </p>
                )}
              </div>

              {/* 관찰 기록 — 핀마다 무슨 일이 있었는지 추측을 남긴다 */}
              <div className="bg-surface rounded-xl p-5 shadow-none">
                <StepTitle n={2}>{pick(lang, "관찰한 것 기록하기", "Record what you observed")}</StepTitle>
                <p className="text-sm text-label-neutral mb-3">
                  {pick(
                    lang,
                    "핀마다 보드에서 무슨 일이 생겼는지 골라요. 다섯 핀을 모두 고르면 채점할 수 있어요.",
                    "For each pin, choose what happened on the board. Once all five are chosen, you can grade them."
                  )}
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
                              ? "border-line bg-sub-normal"
                              : "border-[#F5C6C6] bg-[#FEF3F2]"
                            : "border-line bg-bg-alt"
                        }`}
                      >
                        <span className="font-mono text-sm font-bold text-label-neutral w-[72px]">
                          GPIO {p}
                        </span>
                        <select
                          aria-label={pick(lang, `GPIO ${p} 관찰 결과`, `GPIO ${p} observation`)}
                          value={g}
                          disabled={graded}
                          onChange={(e) => setGpioGuess(room, p, e.target.value)}
                          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-bold text-label-neutral focus:border-inverse-bg focus:outline-none disabled:opacity-70"
                        >
                          {GUESS_OPTIONS[lang].map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        {graded && (
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-bold ${
                              correct ? "text-label-normal" : "text-red"
                            }`}
                          >
                            {correct ? (
                              <Check className="w-4 h-4" strokeWidth={3} />
                            ) : (
                              <X className="w-4 h-4" strokeWidth={3} />
                            )}
                            {correct
                              ? pick(lang, "정답", "Correct")
                              : pick(lang, `정답은 ${GUESS_LABELS.ko[GPIO_ANSWERS[p]]}`, `Correct answer: ${GUESS_LABELS.en[GPIO_ANSWERS[p]]}`)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {!graded ? (
                  <button
                    onClick={() => {
                      safeSet(gradedKey, "1");
                      setGraded(true);
                    }}
                    disabled={!allGuessed}
                    className="mt-4 bg-primary-normal text-label-on-primary font-bold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40"
                  >
                    {pick(lang, "채점하기", "Grade it")}
                  </button>
                ) : (
                  <div className="mt-4 space-y-3" style={{ animation: "fadeIn 0.3s ease-out" }}>
                    <p className="text-base font-bold text-label-normal">
                      {pick(lang, `${score} / ${GPIO_PINS.length} 맞혔어요`, `You got ${score} / ${GPIO_PINS.length} correct`)}
                    </p>
                    <p className="text-sm text-label-neutral leading-[1.4]">
                      {lang === "en" ? (
                        <>
                          What a pin does is decided by <b>what is connected to it (the wiring)</b> and{" "}
                          <b>how the program uses it</b>. Some pins, like 35, can only read signals, so
                          the chip sets limits too.
                        </>
                      ) : (
                        <>
                          핀이 하는 일은 <b>무엇을 연결했는지(배선)</b>와 <b>프로그램이 그 핀을 어떻게
                          쓰는지</b>가 정해요. 다만 35번처럼 읽기만 할 수 있는 핀도 있어 칩이 정해 둔
                          한계도 있어요.
                        </>
                      )}
                    </p>
                    <button
                      onClick={() => {
                        clearGpioGuesses(room);
                        // 채점 플래그도 함께 지운다 — 안 지우면 새로고침 뒤에 빈 표가
                        //   「0 / 5 맞혔어요」와 정답 공개를 달고 돌아온다(기록만 사라진 채로).
                        safeRemove(gradedKey);
                        setGraded(false);
                      }}
                      className="text-xs font-bold text-label-alternative border border-line rounded-xl px-4 py-2 inline-flex items-center gap-1.5 hover:border-line"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      {pick(lang, "기록 지우고 다시 하기", "Clear and try again")}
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
      label: pick(lang, "센서 실험", "Sensor experiment"),
      title: pick(lang, "센서 실험", "Sensor experiment"),
      sub: pick(
        lang,
        "입김과 물로 진짜 센서 값을 움직여 보고, 데이터베이스에 쌓이는 걸 봐요",
        "Move the real sensor readings with your breath and water, and watch them pile up in the database"
      ),
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <StepTitle n={1}>{pick(lang, "값을 직접 움직여 보기", "Move the values yourself")}</StepTitle>
              <div className="mb-3">
                <FlowDiagram
                  from={
                    <span className="inline-flex items-center gap-1">
                      <Thermometer className="w-3.5 h-3.5 shrink-0" />
                      {pick(lang, "실물 센서 → ESP32", "Real sensor → ESP32")}
                    </span>
                  }
                  pingKey={ping}
                />
              </div>
              <ul className="text-sm text-label-neutral space-y-1.5">
                <li className="flex items-start gap-1.5">
                  <Wind className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{pick(lang, "온습도 센서에 입김을 2~3초 불어요 → 습도 곡선이 올라가요.", "Breathe on the temp/humidity sensor for 2–3 seconds → the humidity curve rises.")}</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <Droplets className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{pick(lang, "토양수분 센서 쪽 흙에 물을 조금 줘요 → 토양수분 곡선이 올라가요.", "Water the soil near the soil moisture sensor a little → the soil moisture curve rises.")}</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <Eye className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{pick(lang, "변화가 그래프에 잡히기까지 10초쯤 걸려요.", "The change takes about 10 seconds to show on the graph.")}</span>
                </li>
              </ul>
            </div>
            {statCards}
          </div>
          <aside className="space-y-4 min-w-0">
            {chartCard}
            {tablePanel}
          </aside>
        </div>
      ),
    },

    // ── ⑤ 원격 제어 3종 ──
    {
      key: "control",
      label: pick(lang, "원격 제어", "Remote control"),
      title: pick(lang, "실물 기계 움직여보기", "Move the real machines"),
      sub: pick(lang, "데이터베이스 값을 바꾸면 실제 LED·환기팬·워터펌프가 움직여요", "Change a database value and the real LED, vent fan, and water pump move"),
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <StepTitle n={1}>
                {pick(lang, "원격 제어 3종", "Three remote controls")}
              </StepTitle>
              <p className="text-sm text-label-neutral leading-[1.4] mb-3">
                {lang === "en" ? (
                  <>
                    Each button changes{" "}
                    <span className="font-mono text-xs">led_on·fan_on·pump_on</span>, and the board
                    reads it and moves the real LED, vent fan, and water pump.
                  </>
                ) : (
                  <>
                    버튼을 누르면{" "}
                    <span className="font-mono text-xs">led_on·fan_on·pump_on</span> 값이 바뀌고,
                    보드가 그 값을 읽어 실제 LED·환기팬·워터펌프를 움직여요.
                  </>
                )}
              </p>

              {/* LED 토글 */}
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  onClick={toggleLed}
                  disabled={ledPending}
                  className={`font-bold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 ${
                    device?.led_on ? "bg-bg-alt border-2 border-line text-label-neutral" : "bg-primary-normal text-label-on-primary"
                  }`}
                >
                  {device?.led_on ? (
                    <>
                      <LightbulbOff className="w-4 h-4 shrink-0" />
                      {pick(lang, "LED 끄기", "Turn LED off")}
                    </>
                  ) : (
                    <>
                      <Lightbulb className="w-4 h-4 shrink-0" />
                      {pick(lang, "LED 켜기", "Turn LED on")}
                    </>
                  )}
                </button>
                <span
                  className={`text-xs font-bold px-3 py-1.5 rounded-full ${
                    device?.led_on ? "bg-[#FFF3C4] text-[#B45309]" : "bg-fill-normal text-label-alternative"
                  }`}
                >
                  {ledPending
                    ? pick(lang, "전송 중…", "Sending…")
                    : device?.led_on
                      ? pick(lang, "● LED 켜짐", "● LED on")
                      : pick(lang, "○ LED 꺼짐", "○ LED off")}
                </span>
              </div>
              {ledMsg && (
                <p
                  className="mt-2 text-sm font-bold text-label-neutral leading-[1.4]"
                  style={{ animation: "fadeIn 0.3s ease-out" }}
                >
                  {ledMsg}
                </p>
              )}

              {/* 환기팬 토글 */}
              <div className="mt-4 pt-4 border-t border-line flex items-center gap-3 flex-wrap">
                <button
                  onClick={toggleFan}
                  disabled={fanPending}
                  className={`font-bold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 ${
                    device?.fan_on ? "bg-bg-alt border-2 border-line text-label-neutral" : "bg-primary-normal text-label-on-primary"
                  }`}
                >
                  <Fan
                    className="w-4 h-4 shrink-0"
                    style={device?.fan_on ? { animation: "spin 1.2s linear infinite" } : undefined}
                  />
                  {device?.fan_on ? pick(lang, "환기팬 끄기", "Turn fan off") : pick(lang, "환기팬 켜기", "Turn fan on")}
                </button>
                <span
                  className={`text-xs font-bold px-3 py-1.5 rounded-full ${
                    device?.fan_on ? "bg-sub-normal text-primary-readable" : "bg-fill-normal text-label-alternative"
                  }`}
                >
                  {fanPending
                    ? pick(lang, "전송 중…", "Sending…")
                    : device?.fan_on
                      ? pick(lang, "● 환기팬 켜짐", "● Fan on")
                      : pick(lang, "○ 환기팬 꺼짐", "○ Fan off")}
                </span>
              </div>
              {fanMsg && (
                <p
                  className="mt-2 text-sm font-bold text-label-neutral leading-[1.4]"
                  style={{ animation: "fadeIn 0.3s ease-out" }}
                >
                  {fanMsg}
                </p>
              )}

              {/* 워터펌프 — 1회 급수 (pumpSec 초 후 보드가 스스로 멈춤) */}
              <div className="mt-4 pt-4 border-t border-line flex items-center gap-3 flex-wrap">
                <button
                  onClick={runPump}
                  disabled={pumpPending || pumpOn || pumpChecking || !pumpSupported}
                  className="bg-primary-normal text-label-on-primary font-bold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  <Droplets className="w-4 h-4 shrink-0" />
                  {pumpOn && pumpNoResponse
                    ? pick(lang, "보드 응답 기다리는 중", "Waiting for the board")
                    : pumpOn
                      ? pick(lang, `급수 중… (${pumpSec}초)`, `Watering… (${pumpSec}s)`)
                      : pick(lang, `물 주기 (펌프 ${pumpSec}초)`, `Water (pump ${pumpSec}s)`)}
                </button>
                <span
                  className={`text-xs font-bold px-3 py-1.5 rounded-full ${
                    pumpOn && !pumpNoResponse ? "bg-sub-normal text-primary-readable" : pumpOn ? "bg-[#FFF8E7] text-[#B45309]" : "bg-fill-normal text-label-alternative"
                  }`}
                >
                  {pumpPending
                    ? pick(lang, "전송 중…", "Sending…")
                    : pumpOn && pumpNoResponse
                      ? pick(lang, "△ 보드 응답 없음", "△ No response from board")
                      : pumpOn
                        ? pick(lang, "● 급수 중: 곧 스스로 멈춰요", "● Watering: will stop by itself soon")
                        : pumpChecking
                          ? pick(lang, "확인 중…", "Checking…")
                          : pick(lang, "○ 펌프 대기", "○ Pump idle")}
                </span>
              </div>
              {pumpMsg && (
                <p
                  role="status"
                  className="mt-2 text-sm font-bold text-label-neutral leading-[1.4]"
                  style={{ animation: "fadeIn 0.3s ease-out" }}
                >
                  {pumpMsg}
                </p>
              )}
              {!pumpSupported && (
                <p className="mt-2 text-sm font-bold text-[#B45309] leading-[1.4]">
                  {pick(
                    lang,
                    "펌프는 데이터베이스 준비(migration-002) 후에 쓸 수 있어요. 선생님께 알려주세요.",
                    "The pump becomes usable once the database is set up (migration-002). Please tell your teacher."
                  )}
                </p>
              )}

              <p className="mt-3 text-[11px] text-label-alternative leading-[1.4]">
                {lang === "en" ? (
                  <>
                    The pump waters for <b>only {pumpSec} seconds at a time</b> and stops on its own. The
                    button locks while watering.
                  </>
                ) : (
                  <>
                    펌프는 <b>한 번에 {pumpSec}초만</b> 물을 주고 스스로 멈춰요. 급수 중에는 버튼이 잠겨요.
                  </>
                )}
              </p>
            </div>
          </div>
          <aside className="space-y-4 min-w-0">
            {tablePanel}
            {/* ⑥ SQL 조회가 남아 있다 — 예전 「실습실로 돌아가기」 배너가 ⑥을 건너뛰게 했다.
                실물 모드에는 "연결 해제" 버튼이 없다. 폴링이 곧바로 다시 연결해
                버튼이 무의미하고 학생을 혼란스럽게 하기 때문 (체험 모드는 그대로) */}
            {active && (
              <DoneNote>
                {pick(
                  lang,
                  "실물 보드가 연결됐어요. 이어서 ⑥ SQL 조회까지 해요.",
                  "Your real board is connected. Next, finish step 6: the SQL query."
                )}
              </DoneNote>
            )}
          </aside>
        </div>
      ),
    },

    // ── ⑥ 내 데이터 SQL로 조회하기 (NEW — U3-1/U3-3, 마지막 단계 뒤 게이트 없음) ──
    {
      key: "sql",
      label: sqlDone
        ? pick(lang, "SQL 조회 ✓", "SQL query ✓")
        : pick(lang, "SQL 조회", "SQL query"),
      title: pick(lang, "내 데이터 SQL로 조회하기", "Query your own data with SQL"),
      sub: pick(
        lang,
        "온습도 센서에 입김을 한 번 불고 10초쯤 뒤에 실행해 보세요. 맨 윗줄의 습도가 뛰어 있어요.",
        "Breathe once on the temp/humidity sensor, wait about 10 seconds, then run it. The humidity in the top row will have jumped."
      ),
      content: (
        <SqlSelectStep
          room={room}
          deviceId={deviceId}
          sql={selectSql}
          setSql={setSelectSql}
          rows={readings}
          getCount={() => fetchDeviceReadingCount(deviceId)}
          onSuccess={() => {
            safeSet(sqlDoneKey, "1");
            setSqlDone(true);
          }}
        />
      ),
    },
  ];

  return (
    <StationShell room={room} state={state} pageHeader={
      <StationTitle
        step={3}
        emoji={<Thermometer className="w-8 h-8 text-label-normal" />}
        title={pick(lang, "IoT 센서 연결: 실물 보드", "Connect an IoT sensor: real board")}
        sub={pick(lang, "내 자리의 진짜 스마트팜 보드가 보내는 값이에요", "Readings sent by the real smart farm board at your seat")}
        active={active}
      />
    }>

      {/* 세부 단계 위저드 — 한 화면에 한 단계씩 (위치는 방별 저장, 폴링은 계속 돈다)
          ⑥ SQL 조회를 건너뛰지 않게 출구는 마지막 단계의 끝 버튼 하나뿐이다 */}
      <div className={`mt-5 ${styles.wizard}`}>
        <StepWizard
          storageKey={wizardKey("sensor", room, "real")}
          steps={steps}
          finish={{
            href: "/control",
            label: pick(lang, "STEP 3 끝 · 실습실로 ›", "STEP 3 done · Back to the lab ›"),
            ready: active,
            hint: pick(lang, "보드에서 첫 측정값이 오면 열려요", "Opens once the first reading arrives from your board"),
          }}
        />
      </div>

      {/* 안전망: 언제든 체험 모드로 (어느 세부 단계에서든 보이게 위저드 밖에 둔다) */}
      <div className="mt-8">
        <button
          onClick={onSwitchVirtual}
          className="text-xs font-bold text-label-alternative border border-line rounded-xl px-4 py-2 inline-flex items-center gap-1.5 hover:border-line"
        >
          <FlaskConical className="w-3.5 h-3.5 shrink-0" />
          {pick(lang, "체험 모드로 전환 (시뮬레이션 실습)", "Switch to practice mode (simulation practice)")}
        </button>
      </div>
    </StationShell>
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
  const lang = useLang();
  const state = useRoomState(room);
  const active = state.stations.sensor.active;

  const [power, setPower] = useState(active);
  const [temp, setTemp] = useState(24);
  const [hum, setHum] = useState(60);
  const [soil, setSoil] = useState(55); // 토양수분(%) — 물 주기(관수) 판단 기준
  const [auto, setAuto] = useState(false);
  const [ping, setPing] = useState(0);

  // ── ④ SQL 조회 — 성공 여부(잠금 아님, 칩·헤더의 부드러운 완료/미완 표시용) ──
  // 이 방이 실물 보드로 LCD·GPIO 를 이미 끝냈는가 — 끝냈으면 "연결되면 할 수 있어요"가 거짓이다
  const didRealWork = safeGet(`dg_gpiograded:${room}`) === "1";
  const sqlDoneKey = `dg_sqldone:${room}:virtual`;
  const [selectSql, setSelectSql] = useState(""); // 단계를 오가도 SQL 칸 글 유지
  const [sqlDone, setSqlDone] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 그 방의 저장분을 다시 읽어 오는 의도된 1회 실행
    setSqlDone(safeGet(sqlDoneKey) === "1");
  }, [sqlDoneKey]);

  // ━━━ 🔎 이상치 탐정 게임 (로컬 상태, 영구저장 X) ━━━
  const DET_TOTAL = 16; // 이번 라운드에 보낼 측정 횟수
  type DetPhase = "idle" | "running" | "choosing";
  const [detPhase, setDetPhase] = useState<DetPhase>("idle");
  const [detSamples, setDetSamples] = useState<{ seq: number; time: string; row: SensorRow }[]>([]);
  const [spikeSeq, setSpikeSeq] = useState<number | null>(null); // 정답 순번(1-based)
  const [guess, setGuess] = useState<number | null>(null); // 학생이 고른 순번
  const detTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearDetTimers = () => {
    detTimers.current.forEach(clearTimeout);
    detTimers.current = [];
  };

  // 언마운트 시 타이머 정리(누수 방지)
  useEffect(() => () => clearDetTimers(), []);

  // ② 게이트는 「이 화면에서 학생이 직접 보낸 값」으로 잰다.
  //   state.sensor_readings 만 보면, 실물 폴링이 실습 스토어에 미러링해 둔 행(sensor/page.tsx
  //   실물 경로) 때문에 **모드를 왕복한 학생만** 슬라이더를 만지지도 않고 통과한다.
  //   이 단계의 목표가 「내가 값을 만들어 보낸다」이므로 그 손동작을 건너뛰게 두면 안 된다.
  //   근거는 위저드 위치와 **같은 수명**이어야 한다 — 컴포넌트 상태로만 두면 위치는 복원되는데
  //   근거만 사라져, ② 에서 새로고침한 학생이 방금 보내고도 다시 잠긴다. 방 이름표가 붙은
  //   키라 「이 방 초기화」 스윕에 그대로 걸린다(lib/sim roomScopedKeys).
  const sentKey = `dg_sent:${room}:virtual`;
  const [sentByStudent, setSentByStudent] = useState(0);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 그 방의 저장분을 다시 읽어 오는 의도된 1회 실행
    setSentByStudent(safeGet(sentKey) === "1" ? 1 : 0);
  }, [sentKey]);

  const send = useCallback(
    (water = false) => {
      const t = +(temp + (Math.random() * 1.2 - 0.6)).toFixed(1);
      // 습도를 올리는 「입김」은 실물 센서에 사람이 직접 한다(체험 모드는 슬라이더로 바꾼다, 2026-10-22 운영자)
      const h = +Math.max(0, Math.min(100, hum + (Math.random() * 3 - 1.5))).toFixed(1);
      // 토양수분: ±1 노이즈, '물 주기'를 누르면 +25 튄다 (정수)
      const sm = Math.round(
        Math.max(0, Math.min(100, soil + (Math.random() * 2 - 1) + (water ? 25 : 0)))
      );
      insertSensor(room, { device_id: deviceId, temp: t, hum: h, soil: sm });
      // 첫 전송 성공 순간에 스테이션 연결(완료) 처리 — 전원만 켠 상태로는 미완료
      if (!active) activateStation(room, "sensor", { device_id: deviceId });
      setSentByStudent((n) => n + 1);
      safeSet(sentKey, "1");
      setPing((p) => p + 1);
    },
    [temp, hum, soil, room, deviceId, active, sentKey]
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
    const id = setInterval(() => sendRef.current(), 1500);
    return () => clearInterval(id);
  }, [auto, power]);

  // 탐정 시작: 자동측정을 멈추고, DET_TOTAL회 측정값을 ~600ms 간격으로 순차 전송.
  // 처음/끝을 제외한 임의의 1회에서 습도에 +22~26을 더해 스파이크를 만든다.
  const startDetective = () => {
    clearDetTimers();
    setAuto(false); // 자동측정과 동시 진행 방지
    // 습도 기준이 끝값이면 튄 값이 0·100 에 눌려 보이지 않는다(2026-10-22 태윤: 100%) — 중간값으로 되돌린다
    const baseHum = hum >= 90 || hum <= 10 ? 60 : hum;
    if (baseHum !== hum) setHum(baseHum);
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
        let h = baseHum + (Math.random() * 3 - 1.5);
        if (seq === spike) h += 22 + Math.random() * 4; // +22~26 스파이크
        h = +Math.max(0, Math.min(100, h)).toFixed(1);
        const sm = Math.round(Math.max(0, Math.min(100, soil + (Math.random() * 2 - 1))));
        const row = insertSensor(room, { device_id: deviceId, temp: t, hum: h, soil: sm });
        setPing((p) => p + 1);
        setDetSamples((prev) => [...prev, { seq, time: fmtTime(row.created_at, lang), row }]);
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
  const chart = toChartRows(rows, 30, lang);
  const last = rows[rows.length - 1];
  // 탐정이 도는 동안(시작~결과)은 이번 판 측정값만, x축은 1~16 순번. 최근 30개를 그리면 ②에서 보낸
  // 값(습도를 올려 보낸 값 포함)이 섞이고 시각만 보여 「몇 번째」를 셀 수 없었다(2026-10-22 H1).
  const detChart = toChartRows(detSamples.map((d) => d.row), DET_TOTAL, lang).map((c, k) => {
    const seq = detSamples[k].seq;
    return { ...c, time: String(seq), tip: pick(lang, `${seq}번째 · ${c.time}`, `#${seq} · ${c.time}`) };
  });

  // ── 여러 단계에서 재사용하는 조각들 ──
  const statCards = last ? <SensorStatCards last={last} lang={lang} /> : null;
  const chartCard = (
    <SensorTrendChart
      chart={chart}
      title={pick(lang, "실시간 측정 추이", "Live reading trend")}
      lang={lang}
    />
  );

  // 전원이 꺼진 채 뒤 단계에 오면(새로고침·연결 해제 뒤) 보여줄 빈 상태 안내
  const powerGuard = (
    <div className="bg-surface rounded-xl p-5 sm:p-6 shadow-none">
      <p className="text-sm sm:text-base text-label-alternative">
        {pick(lang, "먼저 이전 단계에서 센서 보드 전원을 켜야 해요.", "First, turn on the sensor board's power in the previous step.")}
      </p>
    </div>
  );

  // ━━━ 세부 단계 구성 — 한 화면에 하나씩 (StepWizard) ━━━
  const steps: WizardSubStep[] = [
    // ── ① 전원 ──
    {
      key: "power",
      label: pick(lang, "전원", "Power"),
      title: pick(lang, "센서 보드 전원 켜기", "Turn on the sensor board"),
      sub: pick(lang, "시뮬레이션 보드의 전원을 켜서 실습을 준비해요", "Turn on the simulated board's power to get ready"),
      ready: power,
      readyHint: pick(lang, "전원을 켜면 다음으로 갈 수 있어요.", "Turn on the power, and you can move on."),
      content: (
        // 넓은 화면에서 한 단(max-w-3xl)이면 오른쪽 절반이 비었다 — 다른 세부 단계처럼 두 단(개념 | 보드)
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <ConceptCard
              emoji={<RadioTower className="w-5 h-5 text-label-normal" />}
              title={pick(lang, "센서 값은 어떻게 앱까지 올까요?", "How does a sensor reading reach the app?")}
            >
              {lang === "en" ? (
                <>
                  In an{" "}
                  <Term
                    word="IoT"
                    desc="Internet of Things. Sensors and machines connect to the internet to send readings and receive commands."
                  />{" "}
                  device, the small computer{" "}
                  <b>
                    <Term
                      word="ESP32"
                      desc="The small computer in this activity that sends sensor readings over the internet."
                    />
                  </b>{" "}
                  sends the sensor reading over the internet to{" "}
                  <b>
                    <Term
                      word="Supabase"
                      desc="A service that lends you a database holding several tables over the internet."
                    />
                    (database)
                  </b>
                  , and the app receives that data <b>in real time</b> and draws it as a graph.
                </>
              ) : (
                <>
                  <Term
                    word="IoT"
                    desc="사물인터넷. 센서와 기계가 인터넷에 연결돼 값을 보내고 명령을 받는 방식이에요."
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
                      desc="표 여러 개를 담은 데이터베이스를 인터넷에서 빌려 쓰는 서비스예요."
                    />
                    (데이터베이스)
                  </b>
                  에 보내고, 앱은 그 데이터를 <b>실시간</b>으로 받아 그래프로 그려요.
                </>
              )}
            </ConceptCard>
          </div>

          <aside className="space-y-4 min-w-0">
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <div
                className={`rounded-xl p-4 border-2 transition ${
                  power ? "border-line bg-sub-normal" : "border-line bg-bg-alt"
                }`}
                style={power ? { animation: "simPulse 2s ease-in-out infinite" } : undefined}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {power ? (
                      <Power className="w-6 h-6 text-label-normal shrink-0" />
                    ) : (
                      <PowerOff className="w-6 h-6 text-label-alternative shrink-0" />
                    )}
                    <div>
                      <p className="text-sm font-bold">{pick(lang, "ESP32 보드", "ESP32 board")}</p>
                      <p className="text-xs font-mono text-label-alternative">device_id: {deviceId}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => powerOn(!power)}
                    className={`px-4 py-2 rounded-xl text-sm font-bold transition ${
                      power ? "bg-surface border border-line text-label-neutral" : "bg-primary-normal text-label-on-primary"
                    }`}
                  >
                    {power ? pick(lang, "전원 끄기", "Turn power off") : pick(lang, "전원 켜기", "Turn power on")}
                  </button>
                </div>
              </div>
            </div>

            {/* 실물 전용 활동 안내 — 체험 모드에서는 잠겨 있다 */}
            <div className="rounded-xl bg-bg-alt border border-dashed border-line p-4 flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-label-alternative shrink-0 mt-0.5" />
              <p className="text-xs text-label-neutral leading-[1.4]">
                {didRealWork ? (
                  lang === "en" ? (
                    <>
                      You already did <b>LCD name</b> and <b>GPIO explore</b>{" "}
                      on the real board.
                    </>
                  ) : (
                    <>
                      <b>LCD에 내 이름 띄우기</b>와 <b>GPIO 탐구</b>는 이미 실물 보드로 했어요.
                    </>
                  )
                ) : lang === "en" ? (
                  <>
                    <b>Show your name on the LCD</b> and <b>GPIO explore</b> become available once a
                    real board is connected.
                  </>
                ) : (
                  <>
                    <b>LCD에 내 이름 띄우기</b>와 <b>GPIO 탐구</b>는 실물 보드가 연결되면 할 수
                    있어요.
                  </>
                )}
              </p>
            </div>

            {active && (
              <TroubleFold>
                <button
                  onClick={() => {
                    deactivateStation(room, "sensor");
                    setPower(false);
                    setAuto(false);
                    resetDetective();
                  }}
                  className="text-xs font-bold text-label-alternative border border-line rounded-xl px-4 py-2"
                >
                  {pick(lang, "연결 해제", "Disconnect")}
                </button>
              </TroubleFold>
            )}
          </aside>
        </div>
      ),
    },

    // ── ② 측정 실험 ──
    {
      key: "measure",
      label: pick(lang, "측정 실험", "Measurement"),
      title: pick(lang, "측정값 보내기", "Send a reading"),
      sub: pick(
        lang,
        "센서가 재는 값을 조절해서 전송하고, 데이터베이스에 쌓이는 걸 봐요",
        "Adjust what the sensor measures, send it, and watch it pile up in the database"
      ),
      ready: sentByStudent > 0,
      readyHint: pick(lang, "측정값을 한 번 보내면 다음으로 갈 수 있어요.", "Send a reading once, and you can move on."),
      content: !power ? (
        powerGuard
      ) : (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {/* 슬라이더 */}
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <StepTitle n={1}>{pick(lang, "센서가 재는 값 (직접 조절)", "What the sensor measures (adjust it yourself)")}</StepTitle>
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-sm font-bold mb-1">
                    <span className="inline-flex items-center gap-1">
                      <Thermometer className="w-4 h-4 text-orange shrink-0" />
                      {pick(lang, "온도", "Temp")}
                    </span>
                    <span className="text-orange">{temp}°C</span>
                  </div>
                  <input
                    type="range" min={0} max={40} step={0.5} value={temp}
                    aria-label={pick(lang, "온도 (0~40도)", "Temperature (0-40 degrees)")}
                    onChange={(e) => setTemp(+e.target.value)}
                    className="w-full accent-orange"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-sm font-bold mb-1">
                    <span className="inline-flex items-center gap-1">
                      <Droplet className="w-4 h-4 text-primary-readable shrink-0" />
                      {pick(lang, "습도", "Humidity")}
                    </span>
                    <span className="text-primary-readable">{hum}%</span>
                  </div>
                  <input
                    type="range" min={0} max={100} step={1} value={hum}
                    aria-label={pick(lang, "습도 (0~100퍼센트)", "Humidity (0-100 percent)")}
                    onChange={(e) => setHum(+e.target.value)}
                    className="w-full accent-primary-normal"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-sm font-bold mb-1">
                    <span className="inline-flex items-center gap-1">
                      <Droplets className="w-4 h-4 text-label-normal shrink-0" />
                      {pick(lang, "토양수분", "Soil moisture")}
                    </span>
                    <span className="text-label-normal">{soil}%</span>
                  </div>
                  <input
                    type="range" min={0} max={100} step={1} value={soil}
                    aria-label={pick(lang, "토양수분 (0~100퍼센트)", "Soil moisture (0-100 percent)")}
                    onChange={(e) => setSoil(+e.target.value)}
                    className="w-full accent-inverse-bg"
                  />
                </div>
              </div>
              <p className="mt-3 text-[11px] text-label-alternative leading-[1.4]">
                {lang === "en" ? (
                  <>
                    Soil moisture measures how wet the soil is (not the air) and is the{" "}
                    <b>basis for deciding when to water</b>. The kit percentage is a relative sensor index, not volumetric soil water content. Practice readings here are simulated.
                  </>
                ) : (
                  <>
                    토양수분은 공기가 아니라 흙이 얼마나 젖었는지를 재는 값으로,{" "}
                    <b>물 주기(관수)를 판단하는 기준</b>이에요. 키트의 %는 센서 상대 지수이며 토양의 부피 수분 함량이 아니에요. 여기 체험값은 시뮬레이션이에요.
                  </>
                )}
              </p>
            </div>

            {/* 전송 */}
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <StepTitle n={2}>{pick(lang, "측정값 전송하기", "Send the reading")}</StepTitle>
              <div className="mb-3">
                <FlowDiagram
                  from={
                    <span className="inline-flex items-center gap-1">
                      <Thermometer className="w-3.5 h-3.5 shrink-0" />
                      {pick(lang, "센서 → ESP32", "Sensor → ESP32")}
                    </span>
                  }
                  pingKey={ping}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => send()}
                  disabled={detBusy}
                  className="bg-primary-normal text-label-on-primary font-bold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  {pick(lang, "측정값 1회 전송", "Send one reading")}
                </button>
                <button
                  onClick={() => setAuto((a) => !a)}
                  disabled={detBusy}
                  className={`font-bold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed ${
                    auto ? "bg-red text-white" : "bg-primary-normal text-label-on-primary"
                  }`}
                >
                  {auto ? (
                    <>
                      <Pause className="inline w-4 h-4 mr-1 align-[-0.15em]" aria-hidden="true" />
                      {pick(lang, "자동측정 정지", "Stop auto-measure")}
                    </>
                  ) : (
                    <>
                      <Play className="inline w-4 h-4 mr-1 align-[-0.15em]" aria-hidden="true" />
                      {pick(lang, "자동측정 시작", "Start auto-measure")}
                    </>
                  )}
                </button>
                <button
                  onClick={() => send(true)}
                  disabled={detBusy}
                  className="bg-bg-alt border-2 border-line text-label-neutral font-bold text-sm px-5 py-2.5 rounded-xl hover:border-line disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  <Droplets className="w-4 h-4 shrink-0" />
                  {pick(lang, "물 주기 (토양수분 ↑)", "Water it (soil moisture ↑)")}
                </button>
              </div>
              {detBusy && (
                <p className="mt-2 text-[11px] text-label-alternative">
                  {pick(lang, "탐정 게임이 끝나면 다시 쓸 수 있어요.", "Usable again once the detective game ends.")}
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
              emptyHint={pick(lang, "'측정값 1회 전송'을 누르면 행이 쌓여요.", "Press 'Send one reading' and rows start piling up.")}
              format={(k, v) => (k === "created_at" ? fmtTime(v, lang) : String(v ?? "-"))}
            />
            {active && (
              // ③ 이상치 탐정·④ SQL 조회가 남아 있다 — 예전 배너는 여기서 허브로 내보냈다
              <DoneNote>
                {pick(
                  lang,
                  `센서 데이터가 연결됐어요. (${rows.length}개 측정값 전송됨) 이어서 ③ 이상치 탐정과 ④ SQL 조회까지 해요.`,
                  `Sensor data is connected. (${rows.length} readings sent) Next, do step 3 (outlier detective) and step 4 (SQL query).`
                )}
              </DoneNote>
            )}
          </aside>
        </div>
      ),
    },

    // ── ③ 이상치 탐정 ──
    {
      key: "detective",
      label: pick(lang, "이상치 탐정", "Outlier detective"),
      title: pick(lang, "이상치 탐정", "Outlier detective"),
      sub: pick(
        lang,
        "여러 측정값 중 갑자기 튄 한 번(이상치)을 그래프에서 찾아내요",
        "Find the one reading that suddenly spiked (an outlier) among many, on the graph"
      ),
      content: !power ? (
        powerGuard
      ) : (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <p className="text-sm text-label-neutral leading-[1.4] mb-3">
                {lang === "en" ? (
                  <>
                    The app sends several readings automatically. Find on the graph on the right
                    which one made humidity spike.
                  </>
                ) : (
                  <>
                    앱이 측정값을 자동으로 여러 번 보내요. 오른쪽 그래프에서 습도가 튄 순번을
                    찾아보세요.
                  </>
                )}
              </p>

              {detPhase === "idle" && (
                <button
                  onClick={startDetective}
                  className="bg-primary-normal text-label-on-primary font-bold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                >
                  <Search className="w-4 h-4 shrink-0" />
                  {pick(lang, "탐정 시작", "Start detective")}
                </button>
              )}

              {detPhase === "running" && (
                <div className="rounded-xl border-2 border-line bg-sub-normal p-4">
                  <p className="text-sm font-bold text-label-normal">
                    {pick(lang, `측정값을 보내는 중… (${detSamples.length}/${DET_TOTAL})`, `Sending readings… (${detSamples.length}/${DET_TOTAL})`)}
                  </p>
                </div>
              )}

              {detPhase === "choosing" && guess === null && (
                <>
                  <p className="text-sm font-bold mb-2">
                    {pick(
                      lang,
                      "습도가 튄 건 몇 번째였나요?",
                      "Which reading made humidity spike?"
                    )}
                  </p>
                  <div className="grid grid-cols-8 gap-1.5">
                    {detSamples.map((s) => (
                      <button
                        key={s.seq}
                        onClick={() => pickGuess(s.seq)}
                        title={s.time}
                        className="py-2 rounded-lg text-sm font-bold bg-bg-alt border-2 border-line text-label-neutral hover:border-line hover:text-label-normal transition active:scale-[0.97]"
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
                        ? "border-line bg-sub-normal text-label-normal"
                        : "border-red bg-[#FDECEC] text-red"
                    }`}
                    style={{ animation: "fadeIn 0.3s ease-out" }}
                  >
                    <p className="text-sm font-bold flex items-center gap-1.5">
                      {detExact ? (
                        pick(lang, `정답: ${spikeSeq}번째에서 습도가 확 튀었어요`, `Correct: humidity spiked on reading #${spikeSeq}`)
                      ) : detCorrect ? (
                        pick(
                          lang,
                          `거의 정답: 실제로 튄 건 ${spikeSeq}번째예요. 한 칸 차이는 맞은 것으로 봐요`,
                          `Almost: it actually spiked on #${spikeSeq}. Being off by one counts as correct`
                        )
                      ) : (
                        pick(lang, `오답: 실제로 튄 건 ${spikeSeq}번째예요`, `Wrong: it actually spiked on #${spikeSeq}`)
                      )}
                    </p>
                    <p className="text-xs mt-1 text-label-neutral">
                      {pick(lang, `내가 고른 순번: ${guess}번째`, `Your pick: #${guess}`)}
                    </p>
                  </div>
                  <button
                    onClick={startDetective}
                    className="mt-3 bg-primary-normal text-label-on-primary font-bold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    {pick(lang, "다시 하기", "Try again")}
                  </button>
                </>
              )}

              <p className="mt-3 text-[11px] text-label-alternative leading-[1.4]">
                {pick(
                  lang,
                  "실제 농장에서 이상치는 고장·이상의 신호예요.",
                  "On a real farm, an outlier is a sign of a malfunction or something abnormal."
                )}
              </p>
            </div>
          </div>
          <aside className="space-y-4 min-w-0">
            {detPhase === "idle" ? (
              chartCard
            ) : (
              <SensorTrendChart
                chart={detChart}
                title={pick(lang, "이번 판 측정값 (가로축: 순번)", "This round's readings (x-axis: reading #)")}
                lang={lang}
                everyTick
              />
            )}
            {statCards}
          </aside>
        </div>
      ),
    },

    // ── ④ 내 데이터 SQL로 조회하기 (NEW — U3-1/U3-3, 마지막 단계 뒤 게이트 없음) ──
    {
      key: "sql",
      label: sqlDone
        ? pick(lang, "SQL 조회 ✓", "SQL query ✓")
        : pick(lang, "SQL 조회", "SQL query"),
      title: pick(lang, "내 데이터 SQL로 조회하기", "Query your own data with SQL"),
      sub: pick(
        lang,
        "SELECT 문장으로 시뮬레이터가 쌓아 둔 측정값을 최신순으로 읽어 봐요.",
        "Use a SELECT statement to read the simulator's stored readings, newest first."
      ),
      content: !power ? (
        powerGuard
      ) : (
        <SqlSelectStep
          room={room}
          deviceId={deviceId}
          sql={selectSql}
          setSql={setSelectSql}
          rows={rows}
          getCount={() => Promise.resolve(rows.filter((r) => r.device_id === deviceId).length)}
          onSuccess={() => {
            safeSet(sqlDoneKey, "1");
            setSqlDone(true);
          }}
          real={false}
        />
      ),
    },
  ];

  return (
    <StationShell room={room} state={state} pageHeader={
      <StationTitle
        step={3}
        emoji={<Thermometer className="w-8 h-8 text-label-normal" />}
        title={pick(lang, "IoT 센서 연결", "Connect an IoT sensor")}
        sub={pick(lang, "온도·습도·토양수분 센서 값을 실시간으로 전송해요", "Send temperature, humidity, and soil moisture readings in real time")}
        active={active}
      />
    }>

      {banner && <div className="mt-4 mb-1">{banner}</div>}

      {/* 세부 단계 위저드 — 한 화면에 한 단계씩, 이전/다음으로 이동 (위치는 방별 저장) */}
      <div className={`mt-5 ${styles.wizard}`}>
        <StepWizard
          storageKey={wizardKey("sensor", room, "virtual")}
          steps={steps}
          // ②에서 켠 자동측정은 ②를 떠나면 끈다 — 켤 수 있는 곳이 ②뿐이라 단계가 바뀔 때 끄면 된다(2026-10-22 하은 M6)
          onStepChange={() => setAuto(false)}
          finish={{
            href: "/control",
            label: pick(lang, "STEP 3 끝 · 실습실로 ›", "STEP 3 done · Back to the lab ›"),
            ready: active,
            hint: pick(lang, "② 측정값을 보내면 열려요", "Opens once you send readings in step 2"),
          }}
        />
      </div>
    </StationShell>
  );
}
