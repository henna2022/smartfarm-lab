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
import { useLang, pick, type Lang } from "@/lib/lang";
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
type SqlCheck = { ok: true; value: string | null } | { ok: false; error: string };

function checkEduSql(
  input: string,
  column: "lcd_name" | "probe_pin",
  deviceId: string,
  lang: Lang = "ko"
): SqlCheck {
  const err = (error: string): SqlCheck => ({ ok: false, error });
  // ko 메시지는 글자 그대로 보존 — en은 병렬로 추가한 안내문
  const m = (ko: string, en: string): SqlCheck => err(pick(lang, ko, en));
  // PPT에서 복사할 때 섞일 수 있는 줄바꿈 없는 공백(nbsp)만 일반 공백으로 (검사 완화 아님)
  const s = input.replace(/ /g, " ").trim();
  if (!s)
    return m(
      "선생님 화면의 SQL을 그대로 입력한 뒤 실행을 눌러요.",
      "Type the SQL from the teacher's screen exactly, then press Run."
    );
  if (s.includes("\n"))
    return m(
      "문장은 줄바꿈 없이 한 줄로 이어 써요.",
      "Write the statement on one line, with no line breaks."
    );

  let i = 0;
  const word = () => (/^[^\s]+/.exec(s.slice(i)) ?? [""])[0];
  // 다음 글자가 "정확히 한 칸"인지 — 문장이 끊겼으면 마저 쓰라고 안내
  const spaceAfter = (label: string, labelEn: string = label): string | null => {
    if (i >= s.length)
      return pick(
        lang,
        "문장이 아직 끝나지 않았어요 — 세미콜론(;)까지 마저 써요.",
        "The statement isn't finished yet — write all the way to the semicolon (;)."
      );
    if (s[i] !== " ")
      return pick(lang, `「${label}」 뒤에 빈칸 한 칸이 필요해요.`, `Add one space after "${labelEn}".`);
    i += 1;
    if (s[i] === " ")
      return pick(
        lang,
        `띄어쓰기는 한 칸만 써요 — 「${label}」 뒤에 빈칸이 두 개 이상이에요.`,
        `Use just one space — there are two or more spaces after "${labelEn}".`
      );
    return null;
  };

  // 1) update
  {
    const w = word();
    if (w !== "update") {
      if (w.toLowerCase() === "update")
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      return m(
        `「${w}」는 알 수 없는 명령이에요. update로 시작해야 해요.`,
        `"${w}" isn't a command we know. It should start with update.`
      );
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
        return m(
          `테이블 이름은 소문자로 써요. 지금 입력: 「${w}」`,
          `Write the table name in lowercase. You typed: "${w}"`
        );
      if (w.toLowerCase() === "devices")
        return m(
          `테이블은 public.devices라고 정확히 써요. 지금 입력: 「${w}」`,
          `Write the table exactly as public.devices. You typed: "${w}"`
        );
      return m(
        `devices 테이블이 아니에요. 지금 입력: 「${w}」`,
        `That's not the devices table. You typed: "${w}"`
      );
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
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      return m(
        `public.devices 다음에는 set이 와야 해요. 지금 입력: 「${w}」`,
        `set should come after public.devices. You typed: "${w}"`
      );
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
        return m(
          `등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${w}」`,
          `Put one space on each side of the equals sign (=). You typed: "${w}"`
        );
      return m(
        `이 실습에서는 ${column}만 바꿀 수 있어요. 지금 입력: 「${bare || w}」`,
        `In this activity you can only change ${column}. You typed: "${bare || w}"`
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
    return m(
      `${column} 다음에는 등호(=)가 와야 해요. 지금 입력: 「${word()}」`,
      `An equals sign (=) should come after ${column}. You typed: "${word()}"`
    );
  i += 1;
  {
    const e = spaceAfter("=");
    if (e) return err(e);
  }

  // 6) 값 — lcd_name은 'NAME' 외에 따옴표 없는 null(U3-2)도 정답으로 허용
  let value: string | null = "";
  if (column === "lcd_name") {
    if (s[i] !== "'") {
      const w = word();
      if (w === "null") {
        value = null;
        i += w.length;
      } else if (w.toLowerCase() === "null") {
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      } else {
        return m(
          `이름은 작은따옴표로 감싸요: 'HANA'. 지금 입력: 「${w}」`,
          `Wrap the name in single quotes: 'HANA'. You typed: "${w}"`
        );
      }
    } else {
      i += 1;
      const close = s.indexOf("'", i);
      if (close < 0) return m("작은따옴표(')를 닫아야 해요.", "Close the single quote (').");
      const raw = s.slice(i, close);
      if (raw === "null")
        return m(
          "null은 값이 없다는 뜻이라 따옴표를 쓰지 않아요.",
          "null means \"no value\", so don't wrap it in quotes."
        );
      if (!raw.trim())
        return m("이름을 한 글자 이상 적어요.", "Type at least one character for the name.");
      const bad = /[^A-Za-z0-9 ]/.exec(raw);
      if (bad)
        return m(
          `이름은 영문·숫자만 쓸 수 있어요 (LCD가 영어만 표시해요). 지금 입력: 「${bad[0]}」`,
          `Names can only use letters and numbers (the LCD only shows English). You typed: "${bad[0]}"`
        );
      if (raw.length > 16)
        return m(
          `이름은 16자까지만 쓸 수 있어요. 지금 ${raw.length}자예요.`,
          `Names can be up to 16 characters. Yours is ${raw.length} characters.`
        );
      value = raw;
      i = close + 1;
    }
  } else {
    if (s[i] === "'")
      return m(
        "핀 번호는 숫자라서 따옴표 없이 써요. 예: probe_pin = 18",
        "Pin numbers are numbers, so write them without quotes. Example: probe_pin = 18"
      );
    const w = word();
    if (!/^\d+$/.test(w))
      return m(`핀 번호는 숫자로 써요. 지금 입력: 「${w}」`, `Write the pin number as digits. You typed: "${w}"`);
    if (!GPIO_PINS.includes(Number(w) as (typeof GPIO_PINS)[number]))
      return m(
        `이 실습에서는 ${[...GPIO_PINS].join("·")} 핀만 시험할 수 있어요. 지금 입력: 「${w}」`,
        `In this activity you can only try pins ${[...GPIO_PINS].join("·")}. You typed: "${w}"`
      );
    value = w;
    i += w.length;
  }
  {
    const e = spaceAfter("값", "value");
    if (e) return err(e);
  }

  // 7) where
  {
    const w = word();
    if (w !== "where") {
      if (w.toLowerCase() === "where")
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      return m(
        `값 다음에는 where가 와야 해요. 지금 입력: 「${w}」`,
        `where should come after the value. You typed: "${w}"`
      );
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
        return m(
          `등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${w}」`,
          `Put one space on each side of the equals sign (=). You typed: "${w}"`
        );
      return m(
        `where 다음에는 id가 와야 해요. 지금 입력: 「${bare || w}」`,
        `id should come after where. You typed: "${bare || w}"`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter("id");
    if (e) return err(e);
  }

  // 9) =
  if (s[i] !== "=")
    return m(
      `id 다음에는 등호(=)가 와야 해요. 지금 입력: 「${word()}」`,
      `An equals sign (=) should come after id. You typed: "${word()}"`
    );
  i += 1;
  {
    const e = spaceAfter("=");
    if (e) return err(e);
  }

  // 10) '내 보드 id'
  {
    if (s[i] !== "'")
      return m(
        `보드 이름은 작은따옴표로 감싸요: '${deviceId}'. 지금 입력: 「${word()}」`,
        `Wrap the board name in single quotes: '${deviceId}'. You typed: "${word()}"`
      );
    i += 1;
    const close = s.indexOf("'", i);
    if (close < 0) return m("작은따옴표(')를 닫아야 해요.", "Close the single quote (').");
    const idv = s.slice(i, close);
    if (idv !== deviceId)
      return m(
        `내 보드(${deviceId})만 바꿀 수 있어요. 지금 입력: 「${idv}」 — 다른 방 보드를 건드리면 안 되니까요.`,
        `You can only change your own board (${deviceId}). You typed: "${idv}" — you shouldn't touch another room's board.`
      );
    i = close + 1;
  }

  // 11) 세미콜론으로 끝
  if (i >= s.length)
    return m("문장은 세미콜론(;)으로 끝나야 해요.", "The statement must end with a semicolon (;).");
  if (s[i] !== ";") {
    if (s[i] === " ")
      return m(
        "세미콜론(;)은 띄지 않고 따옴표 바로 뒤에 붙여 써요.",
        "Don't add a space before the semicolon (;) — put it right after the quote."
      );
    return m(
      `마지막은 세미콜론(;)이어야 해요. 지금 입력: 「${s.slice(i, i + 8)}」`,
      `The statement must end with a semicolon (;). You typed: "${s.slice(i, i + 8)}"`
    );
  }
  i += 1;
  if (i < s.length)
    return m(
      `세미콜론 뒤에는 아무것도 쓰지 않아요. 지금 입력: 「${s.slice(i).trim()}」`,
      `Don't write anything after the semicolon. You typed: "${s.slice(i).trim()}"`
    );

  return { ok: true, value };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SELECT 검사기 (U3-1, 심화 U3-3) — checkEduSql과 같은 엄격성으로 새 분기.
//   ▸ 정답 형태(방 07 예시, 컬럼 조합·limit 숫자만 달라도 됨):
//       select hum, soil, created_at from public.sensor_readings where device_id = 'esp32-07' order by created_at desc limit 5;
//   ▸ (심화) count(*) 변형:
//       select count(*) from public.sensor_readings where device_id = 'esp32-07';
//   ▸ 허용 변형: 컬럼은 temp·hum·soil·created_at 중 1개 이상 조합(콤마 뒤 한 칸, 순서 무관),
//     limit은 1~20, device_id는 내 보드(esp32-NN)만.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const SELECT_COLUMNS = ["temp", "hum", "soil", "created_at"] as const;
type SelectColumn = (typeof SELECT_COLUMNS)[number];

type SelectCheck =
  | { ok: true; kind: "select"; columns: SelectColumn[]; limit: number }
  | { ok: true; kind: "count" }
  | { ok: false; error: string };

function checkEduSelectSql(input: string, deviceId: string, lang: Lang = "ko"): SelectCheck {
  const err = (error: string): SelectCheck => ({ ok: false, error });
  const m = (ko: string, en: string): SelectCheck => err(pick(lang, ko, en));
  const s = input.replace(/ /g, " ").trim();
  if (!s)
    return m(
      "선생님 화면의 SQL을 그대로 입력한 뒤 실행을 눌러요.",
      "Type the SQL from the teacher's screen exactly, then press Run."
    );
  if (s.includes("\n"))
    return m(
      "문장은 줄바꿈 없이 한 줄로 이어 써요.",
      "Write the statement on one line, with no line breaks."
    );

  let i = 0;
  const word = () => (/^[^\s]+/.exec(s.slice(i)) ?? [""])[0];
  const spaceAfter = (label: string, labelEn: string = label): string | null => {
    if (i >= s.length)
      return pick(
        lang,
        "문장이 아직 끝나지 않았어요 — 세미콜론(;)까지 마저 써요.",
        "The statement isn't finished yet — write all the way to the semicolon (;)."
      );
    if (s[i] !== " ")
      return pick(lang, `「${label}」 뒤에 빈칸 한 칸이 필요해요.`, `Add one space after "${labelEn}".`);
    i += 1;
    if (s[i] === " ")
      return pick(
        lang,
        `띄어쓰기는 한 칸만 써요 — 「${label}」 뒤에 빈칸이 두 개 이상이에요.`,
        `Use just one space — there are two or more spaces after "${labelEn}".`
      );
    return null;
  };

  // 1) select
  {
    const w = word();
    if (w !== "select") {
      if (w.toLowerCase() === "select")
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      return m(
        `「${w}」는 알 수 없는 명령이에요. select로 시작해야 해요.`,
        `"${w}" isn't a command we know. It should start with select.`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter("select");
    if (e) return err(e);
  }

  // 2) count(*) 또는 컬럼 목록
  let kind: "select" | "count" = "select";
  const columns: string[] = [];
  {
    const w0 = word();
    if (w0.toLowerCase() === "count(*)") {
      if (w0 !== "count(*)")
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w0}」`,
          `Write SQL keywords in lowercase. You typed: "${w0}"`
        );
      kind = "count";
      i += w0.length;
    } else if (w0.toLowerCase().startsWith("count")) {
      return m(
        `개수를 셀 때는 count(*) 형태로 써요. 지금 입력: 「${w0}」`,
        `To count rows, write it as count(*). You typed: "${w0}"`
      );
    } else {
      for (;;) {
        const raw = word();
        if (!raw)
          return m(
            "조회할 컬럼을 적어요 (temp·hum·soil·created_at 중에서).",
            "Write the columns to select (from temp, hum, soil, created_at)."
          );
        const hasComma = raw.endsWith(",");
        const name = hasComma ? raw.slice(0, -1) : raw;
        if (!name)
          return m(
            `콤마(,) 앞에 컬럼 이름이 있어야 해요. 지금 입력: 「${raw}」`,
            `There should be a column name before the comma. You typed: "${raw}"`
          );
        if (!(SELECT_COLUMNS as readonly string[]).includes(name)) {
          // 콤마 뒤에 공백 없이 다음 컬럼이 바로 붙은 경우(예: temp,soil) — word()가 콤마를
          // 토큰 끝이 아니라 중간에서 만나 name 전체가 통째로 무효 컬럼처럼 보인다.
          // 콤마 앞부분이 유효 컬럼이면 "무효 컬럼" 대신 진짜 원인(빈칸 누락)을 짚어준다.
          const mid = name.split(",");
          if (mid.length > 1 && (SELECT_COLUMNS as readonly string[]).includes(mid[0]))
            return m(
              `콤마(,) 뒤에 빈칸 한 칸이 필요해요. 지금 입력: 「${name}」`,
              `Add one space after the comma (,). You typed: "${name}"`
            );
          return m(
            `조회할 수 있는 컬럼은 temp·hum·soil·created_at뿐이에요. 지금 입력: 「${name}」`,
            `The only columns you can select are temp, hum, soil, and created_at. You typed: "${name}"`
          );
        }
        if (columns.includes(name))
          return m(
            `같은 컬럼을 두 번 쓰지 않아도 돼요: 「${name}」`,
            `You don't need to write the same column twice: "${name}"`
          );
        columns.push(name);
        i += raw.length;
        if (hasComma) {
          const e = spaceAfter(",", ",");
          if (e) return err(e);
          continue;
        }
        break;
      }
    }
  }
  {
    const label = kind === "count" ? "count(*)" : columns[columns.length - 1];
    const e = spaceAfter(label);
    if (e) return err(e);
  }

  // 3) from
  {
    const w = word();
    if (w !== "from") {
      if (w.toLowerCase() === "from")
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      return m(
        `${kind === "count" ? "count(*)" : "컬럼"} 다음에는 from이 와야 해요. 지금 입력: 「${w}」`,
        `from should come after ${kind === "count" ? "count(*)" : "the columns"}. You typed: "${w}"`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter("from");
    if (e) return err(e);
  }

  // 4) public.sensor_readings
  {
    const w = word();
    if (w !== "public.sensor_readings") {
      if (w.toLowerCase() === "public.sensor_readings")
        return m(
          `테이블 이름은 소문자로 써요. 지금 입력: 「${w}」`,
          `Write the table name in lowercase. You typed: "${w}"`
        );
      if (w.toLowerCase() === "sensor_readings")
        return m(
          `테이블은 public.sensor_readings라고 정확히 써요. 지금 입력: 「${w}」`,
          `Write the table exactly as public.sensor_readings. You typed: "${w}"`
        );
      return m(
        `sensor_readings 테이블이 아니에요. 지금 입력: 「${w}」`,
        `That's not the sensor_readings table. You typed: "${w}"`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter("public.sensor_readings");
    if (e) return err(e);
  }

  // 5) where
  {
    const w = word();
    if (w !== "where") {
      if (w.toLowerCase() === "where")
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      return m(
        `public.sensor_readings 다음에는 where가 와야 해요. 지금 입력: 「${w}」`,
        `where should come after public.sensor_readings. You typed: "${w}"`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter("where");
    if (e) return err(e);
  }

  // 6) device_id
  {
    const w = word();
    if (w !== "device_id") {
      const bare = w.split("=")[0];
      if (bare === "device_id" && w.length > "device_id".length)
        return m(
          `등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${w}」`,
          `Put one space on each side of the equals sign (=). You typed: "${w}"`
        );
      return m(
        `where 다음에는 device_id가 와야 해요. 지금 입력: 「${bare || w}」`,
        `device_id should come after where. You typed: "${bare || w}"`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter("device_id");
    if (e) return err(e);
  }

  // 7) =
  if (s[i] !== "=")
    return m(
      `device_id 다음에는 등호(=)가 와야 해요. 지금 입력: 「${word()}」`,
      `An equals sign (=) should come after device_id. You typed: "${word()}"`
    );
  i += 1;
  {
    const e = spaceAfter("=");
    if (e) return err(e);
  }

  // 8) '내 보드 id'
  {
    if (s[i] !== "'")
      return m(
        `보드 이름은 작은따옴표로 감싸요: '${deviceId}'. 지금 입력: 「${word()}」`,
        `Wrap the board name in single quotes: '${deviceId}'. You typed: "${word()}"`
      );
    i += 1;
    const close = s.indexOf("'", i);
    if (close < 0) return m("작은따옴표(')를 닫아야 해요.", "Close the single quote (').");
    const idv = s.slice(i, close);
    if (idv !== deviceId)
      return m(
        `내 보드(${deviceId})만 조회할 수 있어요. 지금 입력: 「${idv}」 — 다른 방 보드는 조회하면 안 되니까요.`,
        `You can only query your own board (${deviceId}). You typed: "${idv}" — you shouldn't query another room's board.`
      );
    i = close + 1;
  }

  if (kind === "count") {
    // count(*) — 따옴표 바로 뒤 세미콜론으로 끝 (컬럼 목록의 order by/limit 없음)
    if (i >= s.length)
      return m("문장은 세미콜론(;)으로 끝나야 해요.", "The statement must end with a semicolon (;).");
    if (s[i] !== ";") {
      if (s[i] === " ")
        return m(
          "세미콜론(;)은 띄지 않고 따옴표 바로 뒤에 붙여 써요.",
          "Don't add a space before the semicolon (;) — put it right after the quote."
        );
      return m(
        `마지막은 세미콜론(;)이어야 해요. 지금 입력: 「${s.slice(i, i + 8)}」`,
        `The statement must end with a semicolon (;). You typed: "${s.slice(i, i + 8)}"`
      );
    }
    i += 1;
    if (i < s.length)
      return m(
        `세미콜론 뒤에는 아무것도 쓰지 않아요. 지금 입력: 「${s.slice(i).trim()}」`,
        `Don't write anything after the semicolon. You typed: "${s.slice(i).trim()}"`
      );
    return { ok: true, kind: "count" };
  }

  // 9) order by created_at desc limit N (컬럼 목록일 때만)
  {
    const e = spaceAfter(deviceId, deviceId);
    if (e) return err(e);
  }
  {
    const w = word();
    if (w !== "order") {
      if (w.toLowerCase() === "order")
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      return m(
        `'${deviceId}' 다음에는 order by가 와야 해요. 지금 입력: 「${w}」`,
        `order by should come after '${deviceId}'. You typed: "${w}"`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter("order");
    if (e) return err(e);
  }
  {
    const w = word();
    if (w !== "by") {
      if (w.toLowerCase() === "by")
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      return m(`order 다음에는 by가 와야 해요. 지금 입력: 「${w}」`, `by should come after order. You typed: "${w}"`);
    }
    i += w.length;
  }
  {
    const e = spaceAfter("order by");
    if (e) return err(e);
  }
  {
    const w = word();
    if (w !== "created_at") {
      if (w.toLowerCase() === "created_at")
        return m(
          `컬럼 이름은 소문자로 써요. 지금 입력: 「${w}」`,
          `Write the column name in lowercase. You typed: "${w}"`
        );
      return m(
        `order by 다음에는 created_at이 와야 해요. 지금 입력: 「${w}」`,
        `created_at should come after order by. You typed: "${w}"`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter("created_at");
    if (e) return err(e);
  }
  {
    const w = word();
    if (w !== "desc") {
      if (w.toLowerCase() === "desc")
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      return m(
        `created_at 다음에는 desc가 와야 해요 (최신 순). 지금 입력: 「${w}」`,
        `desc should come after created_at (newest first). You typed: "${w}"`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter("desc");
    if (e) return err(e);
  }
  {
    const w = word();
    if (w !== "limit") {
      if (w.toLowerCase() === "limit")
        return m(
          `SQL 키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write SQL keywords in lowercase. You typed: "${w}"`
        );
      return m(`desc 다음에는 limit이 와야 해요. 지금 입력: 「${w}」`, `limit should come after desc. You typed: "${w}"`);
    }
    i += w.length;
  }
  {
    const e = spaceAfter("limit");
    if (e) return err(e);
  }

  let limit = 0;
  {
    // word()는 공백에서만 끊기므로, 바로 붙는 세미콜론(limit 5;)은 떼어내고 검사한다
    const raw = word();
    const w = raw.endsWith(";") ? raw.slice(0, -1) : raw;
    if (!/^\d+$/.test(w))
      return m(`limit은 숫자로 써요. 지금 입력: 「${w}」`, `Write limit as digits. You typed: "${w}"`);
    const n = Number(w);
    if (n < 1 || n > 20)
      return m(
        `limit은 1~20 사이 숫자로 써요. 지금 입력: 「${w}」`,
        `Write limit as a number from 1 to 20. You typed: "${w}"`
      );
    limit = n;
    i += w.length;
  }

  // 10) 세미콜론으로 끝
  if (i >= s.length)
    return m("문장은 세미콜론(;)으로 끝나야 해요.", "The statement must end with a semicolon (;).");
  if (s[i] !== ";") {
    if (s[i] === " ")
      return m(
        "세미콜론(;)은 띄지 않고 숫자 바로 뒤에 붙여 써요.",
        "Don't add a space before the semicolon (;) — put it right after the number."
      );
    return m(
      `마지막은 세미콜론(;)이어야 해요. 지금 입력: 「${s.slice(i, i + 8)}」`,
      `The statement must end with a semicolon (;). You typed: "${s.slice(i, i + 8)}"`
    );
  }
  i += 1;
  if (i < s.length)
    return m(
      `세미콜론 뒤에는 아무것도 쓰지 않아요. 지금 입력: 「${s.slice(i).trim()}」`,
      `Don't write anything after the semicolon. You typed: "${s.slice(i).trim()}"`
    );

  return { ok: true, kind: "select", columns: columns as SelectColumn[], limit };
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
  const lang = useLang();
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
          placeholder={pick(lang, "선생님 화면의 SQL을 그대로 입력해요", "Type the SQL from the teacher's screen")}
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
          {pick(lang, "실행", "Run")}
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
  const lang = useLang();
  return (
    <div className="rounded-2xl bg-[#FFF8E7] p-5 flex items-start gap-3">
      <Lock className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
      <div>
        <p className="text-sm font-extrabold text-[#B45309]">
          {pick(lang, "이 활동은 선생님 준비 후 열려요", "This activity opens once the teacher sets it up")}
        </p>
        <p className="text-xs text-txt2 leading-relaxed mt-1">
          {pick(
            lang,
            "데이터베이스에 아직 이 실습용 항목이 없어요. 준비가 끝나면 이 자리에서 바로 할 수 있어요. (선생님용: migration-003 실행 필요)",
            "The database doesn't have this activity's items yet. Once it's set up, you can do it right here. (For teachers: run migration-003.)"
          )}
        </p>
      </div>
    </div>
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
    <div className="rounded-2xl overflow-hidden bg-bg-card shadow-sm">
      <div className="flex items-center gap-2 px-4 py-3 bg-[#1f2933]">
        <Database className="w-4 h-4 text-white shrink-0" />
        <span className="text-[13px] font-bold text-white">{pick(lang, "SELECT 결과", "SELECT result")}</span>
        <span className="ml-auto text-[11px] font-bold text-g3">
          {rows.length} {pick(lang, "행", "row(s)")}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-10 text-sm text-txt3 text-center">
          {pick(lang, "조건에 맞는 행이 아직 없어요.", "No rows match yet.")}
        </p>
      ) : (
        <div className="overflow-x-auto thin-scroll">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-txt3 bg-[#F7F7F4]">
                {columns.map((c) => (
                  <th key={c} className="text-left font-semibold px-3 py-2 whitespace-nowrap">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={idx} className="border-t border-brd">
                  {columns.map((c) => (
                    <td key={c} className="px-3 py-2 font-mono text-txt2 whitespace-nowrap">
                      {c === "created_at" ? fmtTime(String(r[c])) : String(r[c] ?? "—")}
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

// ━━━ SELECT 콘솔 심화(F7, count(*)) 전용 — 실물 모드의 진짜 개수 조회 ━━━
//   폴링 캐시(readings)는 최근 60개로 잘려 있어(fetchRecentReadings limit), 그걸로 세면
//   실제 총 행 수보다 작게 나올 수 있다 — count(*)의 취지(2초마다 쌓이는 증거)를 지키려면
//   진짜 총 개수를 다시 물어봐야 한다. 기존 eduSupabase.ts의 rest() 와 같은 anon-key REST
//   방식(같은 두 NEXT_PUBLIC_* 환경변수)을 그대로 따른다 — 쓰기가 아니라 읽기라 서버를
//   거칠 필요가 없다.
const SELECT_EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const SELECT_EDU_KEY = process.env.NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY;

async function fetchDeviceReadingCount(deviceId: string): Promise<number> {
  if (!SELECT_EDU_URL || !SELECT_EDU_KEY) {
    throw new Error("교육용 Supabase 환경변수가 설정되지 않았어요.");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `${SELECT_EDU_URL}/rest/v1/sensor_readings?device_id=eq.${encodeURIComponent(deviceId)}` +
        `&select=id&limit=1`,
      {
        signal: controller.signal,
        headers: {
          apikey: SELECT_EDU_KEY,
          Authorization: `Bearer ${SELECT_EDU_KEY}`,
          Prefer: "count=exact",
        },
      }
    );
    if (!res.ok) throw new Error(`교육용 Supabase 응답 오류: HTTP ${res.status}`);
    const range = res.headers.get("content-range"); // 형식: "0-0/137"
    const total = range ? Number(range.split("/")[1]) : NaN;
    return Number.isFinite(total) ? total : 0;
  } finally {
    clearTimeout(timer);
  }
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
  rows,
  getCount,
  onSuccess,
}: {
  room: string;
  deviceId: string;
  rows: SelectableRow[];
  getCount: () => Promise<number>;
  /** SELECT가 최소 1회 성공(select 결과 또는 count 결과를 실제로 받음)했을 때 호출 —
   *  ⑥ 단계 칩·헤더의 "완료" 표시에 쓰인다 (잠금은 아니다, 그냥 안내) */
  onSuccess?: () => void;
}) {
  const lang = useLang();
  const [sql, setSql] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<
    | { kind: "select"; columns: SelectColumn[]; rows: Record<string, string | number | null>[] }
    | { kind: "count"; value: number }
    | null
  >(null);

  const countExample = `select count(*) from public.sensor_readings where device_id = '${deviceId}';`;

  const run = async () => {
    if (pending) return;
    const res = checkEduSelectSql(sql, deviceId, lang);
    recordSqlAttempt(room, res.ok);
    if (!res.ok) {
      setError(res.error);
      setOkMsg(null);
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
          `SELECT ${outRows.length} — ${outRows.length}개 행을 찾았어요`,
          `SELECT ${outRows.length} — found ${outRows.length} row(s)`
        )
      );
      onSuccess?.();
    } else {
      setPending(true);
      try {
        const total = await getCount();
        setResult({ kind: "count", value: total });
        setOkMsg(pick(lang, `SELECT 1 — count는 ${total}이에요`, `SELECT 1 — count is ${total}`));
        onSuccess?.();
      } catch {
        setNote(
          pick(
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
    <div className="space-y-5 max-w-3xl">
      <ConceptCard
        emoji={<Database className="w-5 h-5 text-g1" />}
        title={pick(lang, "이번엔 바꾸지 않고 읽기만 해요", "This time, only read — nothing changes")}
      >
        {lang === "en" ? (
          <>
            So far <b>UPDATE</b> changed a value. <b>SELECT</b> only <b>reads</b> rows already in
            the database — nothing changes. Look at the SQL on the teacher&apos;s screen and type
            it completely yourself, from start to finish: pick columns from{" "}
            <span className="font-mono text-xs">temp · hum · soil · created_at</span>, join them
            with a comma and one space, and write <span className="font-mono text-xs">limit</span>{" "}
            as a number from 1 to 20.
          </>
        ) : (
          <>
            지금까지는 <b>UPDATE</b>로 값을 바꿨다면, 이번엔 <b>SELECT</b>로 데이터베이스에 이미
            있는 값을 <b>읽기만</b> 해요 — 아무것도 바뀌지 않아요. 선생님 화면의 SQL을 보고{" "}
            <b>처음부터 끝까지 직접</b> 입력해요 — 컬럼은{" "}
            <span className="font-mono text-xs">temp · hum · soil · created_at</span> 중에서 골라
            콤마 뒤 한 칸으로 잇고, <span className="font-mono text-xs">limit</span>은 1~20 사이
            숫자로 써요.
          </>
        )}
      </ConceptCard>

      <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
        <StepTitle n={1}>{pick(lang, "SQL 문장을 직접 타이핑하기", "Type the SQL statement yourself")}</StepTitle>
        <p className="text-sm text-txt2 mb-3">
          {pick(
            lang,
            "실행 직전에 온습도 센서에 입김을 한 번 불고, 3초 뒤 실행해 보세요. 맨 윗줄(방금 시각)의 습도가 뛴 것을 눈으로 확인할 수 있어요.",
            "Right before you run it, breathe once on the temp/humidity sensor and wait 3 seconds. You'll see the humidity in the top row (the most recent timestamp) jump."
          )}
        </p>

        <SqlConsole
          inputId="select-sql-input"
          label={pick(lang, "SELECT 조회 SQL 입력", "SELECT query SQL input")}
          value={sql}
          onChange={(v) => {
            setSql(v);
            setError(null);
          }}
          onRun={run}
          disabled={pending}
          error={error}
          success={okMsg}
          statusText={pick(
            lang,
            pending ? "실행 중…" : "문장을 다 쓰고 실행을 눌러요",
            pending ? "Running…" : "Finish the statement, then press Run"
          )}
        />

        <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
          {pick(
            lang,
            "실행을 누르면 이 SQL이 데이터베이스에서 실제로 조회돼요. 결과는 최대 20행까지 표로 보여요.",
            "Press Run and this SQL actually queries the database. Results show as a table, up to 20 rows."
          )}
        </p>
        {note && (
          <p
            className="mt-2 text-[11px] font-bold text-txt2 leading-relaxed"
            style={{ animation: "fadeIn 0.3s ease-out" }}
          >
            {note}
          </p>
        )}
      </div>

      {result?.kind === "select" && <SelectResultTable columns={result.columns} rows={result.rows} />}
      {result?.kind === "count" && (
        <div className="bg-g5 rounded-2xl p-5 text-center" style={{ animation: "fadeIn 0.3s ease-out" }}>
          <p className="text-xs text-txt3">count(*)</p>
          <p className="text-3xl font-extrabold text-g1">{result.value}</p>
        </div>
      )}

      <div className="rounded-2xl bg-[#FFF8E7] p-4 flex items-start gap-3">
        <FlaskConical className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-extrabold text-[#B45309]">
            {pick(lang, "빨리 끝났다면 (심화)", "If you finish early (advanced)")}
          </p>
          <p className="text-xs text-txt2 leading-relaxed mt-1">
            {lang === "en" ? (
              <>
                Try <span className="font-mono">{countExample}</span> — it counts rows instead of
                listing them. Run it again in 30 seconds and count how many more rows appeared —
                proof of an INSERT every 2 seconds.
              </>
            ) : (
              <>
                <span className="font-mono">{countExample}</span> 도 써 보세요 — 행을 나열하는
                대신 개수만 세요. 30초 뒤 다시 실행해 행이 몇 개 늘었는지 세어 보세요. 2초마다
                INSERT의 증거예요.
              </>
            )}
          </p>
        </div>
      </div>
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
          <p className="text-base font-extrabold">
            {pick(lang, "실물 보드를 찾는 중…", "Looking for your real board…")}
          </p>
          <p className="text-sm text-txt3 mt-1 font-mono">{deviceId}</p>
          <p className="text-xs text-txt3 mt-2">
            {pick(
              lang,
              "보드가 응답하지 않으면 체험 모드로 자동 전환돼요.",
              "If the board doesn't answer, we'll switch to virtual mode automatically."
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
              {lang === "en" ? (
                <>
                  <b className="text-[#B45309]">Running in virtual mode</b> — your board (
                  <span className="font-mono">{deviceId}</span>) has no recent data. Check the
                  board’s power and WiFi, then look again. Meanwhile the activity continues as a
                  simulation.
                </>
              ) : (
                <>
                  <b className="text-[#B45309]">체험 모드로 진행 중</b> — 내 보드(
                  <span className="font-mono">{deviceId}</span>)의 최근 데이터가 없어요. 보드
                  전원과 WiFi를 확인하고 다시 찾아보세요. 그동안 실습은 시뮬레이션으로 계속돼요.
                </>
              )}
            </p>
            <button
              onClick={probe}
              className="shrink-0 bg-[#B45309] text-white font-extrabold text-xs px-4 py-2 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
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

  // ── ⑥ SQL 조회 — 성공 여부(잠금 아님, 칩·헤더의 부드러운 완료/미완 표시용) ──
  const [sqlDone, setSqlDone] = useState(false);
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
            ? pick(
                lang,
                "명령 전송 완료! 실제 보드의 LED가 켜집니다 (보드가 명령을 받아 가는 데 보통 10초쯤 걸려요)",
                "Command sent! The real board's LED turns on (it usually takes about 10 seconds for the board to pick up the command)"
              )
            : pick(lang, "명령 전송 완료! 실제 보드의 LED가 꺼집니다", "Command sent! The real board's LED turns off")
        );
      } else {
        setLedMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
      }
    } catch {
      setLedMsg(
        pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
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
        setDevice(updated);
        setFanMsg(
          want
            ? pick(
                lang,
                "명령 전송 완료! 실제 보드의 환기팬이 돌아가요 (보드가 명령을 받아 가는 데 보통 10초쯤 걸려요)",
                "Command sent! The real board's vent fan starts spinning (it usually takes about 10 seconds for the board to pick up the command)"
              )
            : pick(lang, "명령 전송 완료! 실제 보드의 환기팬이 멈춰요", "Command sent! The real board's vent fan stops")
        );
      } else {
        setFanMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
      }
    } catch {
      setFanMsg(
        pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
      );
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
        setPumpMsg(pick(lang, "급수 명령 전송! 보드가 4초 동안 물을 주고 스스로 멈춰요…", "Watering command sent! The board waters for 4 seconds, then stops on its own…"));
      } else {
        setPumpMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
      }
    } catch {
      setPumpMsg(
        pumpColumnAvailable()
          ? pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
          : pick(
              lang,
              "데이터베이스에 아직 펌프 준비가 안 됐어요. 선생님께 알려주세요. (migration-002 실행 필요)",
              "The database isn't set up for the pump yet. Please tell your teacher. (Run migration-002.)"
            )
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
      setPumpMsg(pick(lang, "급수 완료! 보드가 4초 급수를 마치고 스스로 펌프를 껐어요.", "Watering done! The board finished the 4-second watering and turned the pump off by itself."));
    }
  }, [pumpOn, lang]);

  // ━━━ ② LCD에 내 이름 — SQL 직접 타이핑 → 검사 통과 시 devices.lcd_name PATCH ━━━
  const exploreSupported = exploreColumnsAvailable(); // false면 DB에 migration-003 미적용

  const runLcd = async () => {
    if (lcdPending) return;
    const res = checkEduSql(lcdSql, "lcd_name", deviceId, lang);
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
        setLcdOk(pick(lang, "UPDATE 1 — 1개 행이 바뀌었어요", "UPDATE 1 — 1 row changed"));
        setLcdDone(true);
        setLcdMsg(
          res.value === null
            ? pick(
                lang,
                "값을 null로 되돌렸어요 — 보드가 10초쯤 뒤에 기본 화면으로 돌아가요.",
                "Reset the value to null — the board returns to its default screen in about 10 seconds."
              )
            : pick(
                lang,
                "보드가 명령을 받아 갈 때까지 10초쯤 걸려요. 내 보드 화면을 지켜보세요.",
                "It takes about 10 seconds for the board to pick up the command. Watch your board's screen."
              )
        );
      } else {
        setLcdMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
      }
    } catch {
      setLcdMsg(
        exploreColumnsAvailable()
          ? pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
          : pick(
              lang,
              "데이터베이스에 아직 이 실습 준비가 안 됐어요. 선생님께 알려주세요. (migration-003 실행 필요)",
              "The database isn't set up for this activity yet. Please tell your teacher. (Run migration-003.)"
            )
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
        setLcdMsg(
          pick(
            lang,
            "값을 null로 되돌렸어요 — 보드가 10초쯤 뒤에 기본 화면으로 돌아가요.",
            "Reset the value to null — the board returns to its default screen in about 10 seconds."
          )
        );
      } else {
        setLcdMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
      }
    } catch {
      setLcdMsg(
        pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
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
        const leftSec = Math.ceil(left / 1000);
        setProbeMsg(
          pick(
            lang,
            `23번은 방금 물이 나온 뒤라 보드가 쉬는 중이에요 — 지금 보내면 아무 일도 일어나지 않아요. ${leftSec}초 뒤에 다시 시험해 주세요.`,
            `Pin 23 just watered, so the board is resting — sending now won't do anything. Try again in ${leftSec} seconds.`
          )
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
        setProbeOk(pick(lang, "UPDATE 1 — 1개 행이 바뀌었어요", "UPDATE 1 — 1 row changed"));
        setProbeMsg(
          pick(
            lang,
            `GPIO ${n}에 신호를 보냈어요 — 보드에서 무슨 일이 생기는지 잘 지켜보세요. 보드가 처리한 뒤 probe_pin 값은 스스로 null로 돌아가요.`,
            `Sent a signal to GPIO ${n} — watch closely to see what happens on the board. After the board handles it, probe_pin resets to null by itself.`
          )
        );
        // 실패 안전장치 — 보드가 끝내 리셋하지 않아도 이만큼 지나면 잠금을 푼다.
        // 보통은 아래 효과가 probe_pin=null 을 보고 더 일찍 푼다.
        probeTimer.current = setTimeout(() => setProbeCooling(false), PROBE_MAX_LOCK_MS);
      } else {
        setProbeMsg(pick(lang, "보드 정보를 찾지 못했어요. 선생님께 알려주세요.", "Couldn't find the board's info. Please tell your teacher."));
        setProbeCooling(false);
      }
    } catch {
      setProbeMsg(
        exploreColumnsAvailable()
          ? pick(lang, "명령 전송에 실패했어요. 인터넷을 확인하고 다시 눌러보세요.", "Failed to send the command. Check your internet and try again.")
          : pick(
              lang,
              "데이터베이스에 아직 이 실습 준비가 안 됐어요. 선생님께 알려주세요. (migration-003 실행 필요)",
              "The database isn't set up for this activity yet. Please tell your teacher. (Run migration-003.)"
            )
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
        <p className="text-xs text-txt3">{pick(lang, "실시간 온도", "Live temperature")}</p>
        <p className="text-3xl font-extrabold text-orange">
          {last.temp != null ? `${last.temp}°C` : "—"}
        </p>
      </div>
      <div className="flex-1 bg-[#E9F2FC] rounded-2xl p-4 text-center">
        <p className="text-xs text-txt3">{pick(lang, "실시간 습도", "Live humidity")}</p>
        <p className="text-3xl font-extrabold text-blue">
          {last.hum != null ? `${last.hum}%` : "—"}
        </p>
      </div>
      <div className="flex-1 bg-g5 rounded-2xl p-4 text-center">
        <p className="text-xs text-txt3">{pick(lang, "실시간 토양수분", "Live soil moisture")}</p>
        <p className="text-3xl font-extrabold text-g1">
          {last.soil != null ? `${last.soil}%` : "—"}
        </p>
      </div>
    </div>
  ) : null;

  const chartCard =
    chart.length > 0 ? (
      <div className="bg-bg-card rounded-2xl p-4 shadow-sm">
        <p className="text-xs font-bold text-txt2 mb-1">
          {pick(lang, "실시간 측정 추이 (실물)", "Live reading trend (real)")}
        </p>
        <p className="text-[11px] text-txt3 mb-1">
          <span className="text-orange font-bold">{pick(lang, "온도(실선)", "Temp (solid)")}</span> ·{" "}
          <span className="text-blue font-bold">{pick(lang, "습도(실선)", "Humidity (solid)")}</span> ·{" "}
          <span className="font-bold" style={{ color: "#8B5A2B" }}>
            {pick(lang, "토양수분(점선)", "Soil moisture (dashed)")}
          </span>
        </p>
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={chart}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="time" tick={{ fontSize: 10 }} interval="preserveEnd" />
            <YAxis tick={{ fontSize: 10 }} domain={[0, 100]} />
            <Tooltip />
            <Line type="monotone" dataKey="온도" name={pick(lang, "온도", "Temp")} stroke="#FFA500" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="습도" name={pick(lang, "습도", "Humidity")} stroke="#4A90E2" strokeWidth={2} dot={false} isAnimationActive={false} />
            {/* 색약 대응: 토양수분은 점선 — 색이 없어도 다른 두 실선과 구분된다 */}
            <Line type="monotone" dataKey="토양수분" name={pick(lang, "토양수분", "Soil moisture")} stroke="#8B5A2B" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    ) : null;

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
        <div className="space-y-5 max-w-3xl">
          <ConceptCard
            emoji={<RadioTower className="w-5 h-5 text-g1" />}
            title={pick(lang, "지금 보는 값은 진짜예요!", "What you're seeing right now is real!")}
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
                board at your seat measures temperature, humidity, and soil moisture, and sends
                them over the internet to{" "}
                <b>
                  <Term
                    word="Supabase"
                    desc="A big table (a warehouse) that stores sensor readings and diagnosis results neatly."
                  />
                  (database)
                </b>{" "}
                every <b>2 seconds</b>. This screen asks for that data every 2 seconds (polling)
                and draws it as a graph.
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
                보드가 온도·습도·토양수분을 재서 <b>2초마다</b> 인터넷으로{" "}
                <b>
                  <Term
                    word="Supabase"
                    desc="센서 값이나 진단 결과 같은 정보를 차곡차곡 저장해두는 큰 표(창고)예요."
                  />
                  (데이터베이스)
                </b>
                에 보내고 있어요. 이 화면은 그 데이터를 2초마다 물어봐서(폴링) 그래프로 그려요.
              </>
            )}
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
                      {pick(lang, "간이 스마트팜 보드 (실물)", "Simple smart farm board (real)")}{" "}
                      <span className="text-[10px] font-extrabold text-white bg-g1 rounded-full px-2 py-0.5 align-middle">
                        {pick(lang, "실물 모드", "Real mode")}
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
                    ? pick(lang, "수신 기록 없음", "No readings received")
                    : pick(lang, `마지막 수신 ${ageSec}초 전`, `Last received ${ageSec}s ago`)}
                </span>
              </div>
              {stale && (
                <p className="mt-2 text-[11px] text-[#B45309] font-bold leading-relaxed">
                  {pick(
                    lang,
                    `${STALE_SEC}초 넘게 새 값이 없어요 — 보드가 꺼졌거나 WiFi가 끊겼을 수 있어요. 보드의 전원과 화면(LCD)을 확인해 보세요.`,
                    `There's been no new value for over ${STALE_SEC} seconds — the board may be off or its WiFi may have dropped. Check the board's power and screen (LCD).`
                  )}
                </p>
              )}
              {troubled && (
                <p className="mt-2 text-[11px] text-red font-bold leading-relaxed">
                  {lang === "en" ? (
                    <>
                      The database connection keeps failing. Check your internet, or use
                      &lsquo;Switch to virtual mode&rsquo; below to keep going.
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
            <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
              {lang === "en" ? (
                <>
                  Every time a green dot passes by, <b>one real reading just arrived</b>. The
                  moment the first value arrives, the station connects.
                </>
              ) : (
                <>
                  초록 점이 지나갈 때마다 <b>진짜 측정값 하나가 방금 도착</b>한 거예요. 첫 값이
                  도착하는 순간 스테이션이 연결돼요.
                </>
              )}
            </p>
          </div>

          {statCards}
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
        <div className="space-y-5 max-w-3xl">
          {!exploreSupported ? (
            <ExploreLockedNotice />
          ) : (
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>{pick(lang, "SQL 문장을 직접 타이핑하기", "Type the SQL statement yourself")}</StepTitle>
              <p className="text-sm text-txt2 mb-3">
                {lang === "en" ? (
                  <>
                    Change the database’s <span className="font-mono text-xs">devices.lcd_name</span>{" "}
                    value, and your board reads it and <b>shows it on LCD line 1</b>. Look at the SQL
                    on the teacher’s screen and type it <b>completely yourself, from start to
                    finish</b> — for the name, write your name within <b>16 letters/digits</b>. If
                    you get it wrong, the error message tells you exactly where.
                  </>
                ) : (
                  <>
                    데이터베이스의{" "}
                    <span className="font-mono text-xs">devices.lcd_name</span> 값을 바꾸면, 내
                    보드가 그 값을 읽어 <b>LCD 1행에 표시</b>해요. 선생님 화면의 SQL을 보고{" "}
                    <b>처음부터 끝까지 직접</b> 입력해요 — 이름 자리에는 내 이름을{" "}
                    <b>영문·숫자 16자</b> 안으로 적어요. 틀리면 오류 메시지가 어디가
                    틀렸는지 알려줘요.
                  </>
                )}
              </p>

              <SqlConsole
                inputId="lcd-sql-input"
                label={pick(lang, "LCD 이름 변경 SQL 입력", "LCD name-change SQL input")}
                value={lcdSql}
                onChange={(v) => {
                  setLcdSql(v);
                  setLcdErr(null);
                }}
                onRun={runLcd}
                disabled={lcdPending}
                error={lcdErr}
                success={lcdOk}
                statusText={pick(lang, lcdPending ? "실행 중…" : "문장을 다 쓰고 실행을 눌러요", lcdPending ? "Running…" : "Finish the statement, then press Run")}
                extraButtons={
                  <button
                    onClick={clearLcd}
                    disabled={lcdPending}
                    className="text-xs font-bold text-[#94a3b8] border border-[#334155] rounded-lg px-3 py-1.5 hover:text-[#e2e8f0] disabled:opacity-40 shrink-0"
                  >
                    {pick(lang, "SQL이 어려우면 버튼으로 지우기", "If SQL feels hard, clear with this button")}
                  </button>
                }
              />

              <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
                {pick(
                  lang,
                  "실행을 누르면 이 SQL이 데이터베이스에서 실제로 실행돼요. (앱이 Supabase REST로 요청을 보내면, 서버가 같은 내용의 UPDATE를 실행해요)",
                  "Press Run and this SQL actually runs on the database. (The app sends a Supabase REST request, and the server runs the same UPDATE.)"
                )}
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
                {pick(lang, "지금 데이터베이스에 저장된 값:", "Value currently stored in the database:")}{" "}
                <span className="font-mono font-bold text-g1">
                  {device?.lcd_name ? `'${device.lcd_name}'` : pick(lang, "null (기본 화면)", "null (default screen)")}
                </span>
              </p>
              <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
                {lang === "en" ? (
                  <>
                    It usually takes about 10 seconds for the board to pick up the command — run it
                    and wait, and your board’s LCD will change. &lsquo;Clear&rsquo; resets the value
                    to null, returning it to the default screen.
                  </>
                ) : (
                  <>
                    보드는 명령을 받아 가는 데 보통 10초쯤 걸려요 — 실행하고 기다리면 내 보드의 LCD가
                    바뀌어요. &lsquo;지우기&rsquo;는 값을 null로 되돌려 기본 화면으로 돌아가요.
                  </>
                )}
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
        <div className="space-y-5 max-w-3xl">
          {!exploreSupported ? (
            <ExploreLockedNotice />
          ) : (
            <>
              <ConceptCard emoji={<Zap className="w-5 h-5 text-g1" />} title={pick(lang, "핀 번호의 비밀", "The secret of pin numbers")}>
                {lang === "en" ? (
                  <>
                    The ESP32 has several{" "}
                    <Term
                      word="GPIO"
                      desc="A number attached to each leg (pin) of the board. It can send or receive electrical signals."
                    />{" "}
                    pins, and only <b>whoever wired the board</b> knows what’s connected to each
                    one. Send a signal to each pin and watch the board to find out for yourself
                    what’s connected where.
                  </>
                ) : (
                  <>
                    ESP32에는{" "}
                    <Term
                      word="GPIO"
                      desc="보드의 다리(핀)마다 붙은 번호예요. 전기 신호를 내보내거나 받아들일 수 있어요."
                    />{" "}
                    핀이 여러 개 있고, 각 핀에 무엇이 연결돼 있는지는 <b>배선한 사람만</b>{" "}
                    알아요. 핀마다 신호를 보내 보드를 관찰하면서, 어떤 핀에 무엇이 연결돼
                    있는지 직접 알아내 보세요.
                  </>
                )}
              </ConceptCard>

              <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                <StepTitle n={1}>{pick(lang, "핀 번호를 넣은 SQL을 직접 타이핑하기", "Type the SQL with a pin number yourself")}</StepTitle>
                <p className="text-sm text-txt2 mb-2">
                  {lang === "en" ? (
                    <>
                      Try each of the five pins below, one by one. Look at the SQL on the teacher’s
                      screen, change only the pin number, type it <b>completely yourself, from
                      start to finish</b>, and run it — the board gives that pin{" "}
                      <b>a brief signal</b>. Depending on the pin, a little water may come out —
                      keep an eye on the pot too.
                    </>
                  ) : (
                    <>
                      아래 다섯 핀을 하나씩 시험해요. 선생님 화면의 SQL을 보고 핀 번호만 바꿔
                      <b> 처음부터 끝까지 직접</b> 입력하고 실행하면, 보드가 그 핀에{" "}
                      <b>잠깐 신호를 줘요</b>. 핀에 따라 물이 살짝 나올 수 있어요 — 화분
                      쪽도 함께 지켜보세요.
                    </>
                  )}
                </p>
                {/* 후보 핀 목록 (방마다 순서만 다르게 섞임) — 역할은 비밀, 시험한 핀만 ✓ */}
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <span className="text-xs font-bold text-txt3">{pick(lang, "시험할 수 있는 핀:", "Pins you can try:")}</span>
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
                  label={pick(lang, "GPIO 신호 보내기 SQL 입력", "GPIO signal SQL input")}
                  value={probeSql}
                  onChange={(v) => {
                    setProbeSql(v);
                    setProbeErr(null);
                  }}
                  onRun={runProbeSql}
                  disabled={probeCooling}
                  error={probeErr}
                  success={probeOk}
                  statusText={pick(
                    lang,
                    probeCooling
                      ? "보드가 신호를 처리하는 중… 보드를 지켜보세요 (다 되면 잠금이 풀려요). 신호는 이 표시가 사라지기 전에 나타나요. 보드에서 눈을 떼지 마세요."
                      : "문장을 다 쓰고 실행을 눌러요",
                    probeCooling
                      ? "The board is handling the signal… watch the board (unlocks when it's done). The signal appears before this message disappears — don't take your eyes off the board."
                      : "Finish the statement, then press Run"
                  )}
                />

                <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
                  {lang === "en" ? (
                    <>
                      Press Run and this SQL actually runs on the database. (The app sends a
                      Supabase REST request, and the server runs the same UPDATE.) After the board
                      handles it, <span className="font-mono">probe_pin</span> resets to null by
                      itself — so you can try the same pin again.
                    </>
                  ) : (
                    <>
                      실행을 누르면 이 SQL이 데이터베이스에서 실제로 실행돼요. (앱이 Supabase
                      REST로 요청을 보내면, 서버가 같은 내용의 UPDATE를 실행해요) 보드가
                      처리하고 나면 <span className="font-mono">probe_pin</span> 값은 스스로
                      null로 돌아가요 — 그래서 같은 핀도 다시 시험할 수 있어요.
                    </>
                  )}
                </p>

                {/* 펌프 핀(23)은 보드측 급수 쿨다운(55초)을 공유한다 — 쿨다운 중에는
                    펄스가 생략되어 "무반응"으로 보이므로, 오답 기록을 막는 안내. */}
                <div className="mt-3 rounded-xl bg-[#FFF8E7] px-4 py-3 flex items-start gap-2.5">
                  <Droplets className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  <p className="text-[11px] text-txt2 leading-relaxed">
                    {pick(
                      lang,
                      "물 펌프가 연결된 핀은 물넘침을 막으려고 한 번 돌고 나면 1분 넘게 쉬어요. 방금 물을 줬거나 같은 핀을 막 시험했다면, 반응이 없어도 잠시 뒤 다시 시험해 보세요.",
                      "The pin connected to the water pump rests for over a minute after running once, to prevent overflow. If you just watered or just tried this pin, try again in a bit even if there's no reaction."
                    )}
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
                <StepTitle n={2}>{pick(lang, "관찰한 것 기록하기", "Record what you observed")}</StepTitle>
                <p className="text-sm text-txt2 mb-3">
                  {pick(
                    lang,
                    "핀마다 신호를 보내고 나서, 보드에서 무슨 일이 생겼는지 골라 두세요. 다섯 핀을 모두 기록하면 채점할 수 있어요.",
                    "After sending a signal to each pin, choose what happened on the board. Once you've recorded all five pins, you can grade them."
                  )}
                </p>
                <p className="text-xs font-bold text-[#B45309] bg-[#FFF8E7] rounded-xl px-3 py-2 mb-3">
                  {pick(
                    lang,
                    "변화가 없어 보이는 것도 관찰 결과예요. 그대로 기록하세요.",
                    "Even 'nothing happened' is an observation. Record it exactly as it is."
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
                              ? "border-g3 bg-g5"
                              : "border-[#F5C6C6] bg-[#FEF3F2]"
                            : "border-brd bg-bg-main"
                        }`}
                      >
                        <span className="font-mono text-sm font-extrabold text-txt2 w-[72px]">
                          GPIO {p}
                        </span>
                        <select
                          aria-label={pick(lang, `GPIO ${p} 관찰 결과`, `GPIO ${p} observation`)}
                          value={g}
                          disabled={graded}
                          onChange={(e) => setGpioGuess(room, p, e.target.value)}
                          className="rounded-lg border border-brd bg-bg-card px-3 py-1.5 text-sm font-bold text-txt2 focus:border-g1 focus:outline-none disabled:opacity-70"
                        >
                          {GUESS_OPTIONS[lang].map((o) => (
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
                    onClick={() => setGraded(true)}
                    disabled={!allGuessed}
                    className="mt-4 bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40"
                  >
                    {pick(lang, "채점하기", "Grade it")}
                  </button>
                ) : (
                  <div className="mt-4 space-y-3" style={{ animation: "fadeIn 0.3s ease-out" }}>
                    <p className="text-base font-extrabold text-g1">
                      {pick(lang, `${score} / ${GPIO_PINS.length} 맞혔어요`, `You got ${score} / ${GPIO_PINS.length} correct`)}
                    </p>
                    <p className="text-sm text-txt2 leading-relaxed">
                      {lang === "en" ? (
                        <>
                          Answer: <b>pin 18 LED light · pin 19 vent fan · pin 23 water pump</b>, and{" "}
                          <b>pins 26 and 27 have nothing connected</b>. What a pin does isn’t decided
                          by its number, but by <b>how the board was wired</b>. So without a wiring
                          diagram, nobody can tell just by looking at the pins — sending a signal and
                          observing, like we just did, is exploration.
                        </>
                      ) : (
                        <>
                          정답: <b>18번 LED 조명 · 19번 환기팬 · 23번 물 펌프</b>, 그리고{" "}
                          <b>26번과 27번에는 아무 것도 연결돼 있지 않아요</b>. 핀이 무슨 일을
                          하는지는 번호가 정하는 게 아니라, 보드를 <b>어떻게 배선했는지</b>가
                          정해요. 그래서 배선도 없이 핀만 보면 아무도 몰라요 — 방금 우리가 한
                          것처럼 신호를 보내 관찰하는 게 탐구예요.
                        </>
                      )}
                    </p>
                    <button
                      onClick={() => {
                        clearGpioGuesses(room);
                        setGraded(false);
                      }}
                      className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2 inline-flex items-center gap-1.5 hover:border-g3"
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
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>{pick(lang, "값을 직접 움직여 보기", "Move the values yourself")}</StepTitle>
              <p className="text-sm text-txt2 leading-relaxed mb-3">
                {lang === "en" ? (
                  <>
                    <b>Breathe on the sensor</b> and humidity really changes; <b>water the
                    soil a little</b> and soil moisture really changes. Watch the values move in
                    the graph and table on the right.
                  </>
                ) : (
                  <>
                    센서에 <b>입김을 불면 습도</b>가, 흙에 <b>물을 조금 주면 토양수분</b>이
                    정말로 변해요. 오른쪽 그래프와 테이블에서 값이 움직이는 걸 확인해 보세요.
                  </>
                )}
              </p>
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
              <ul className="text-sm text-txt2 space-y-1.5">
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
                  <span>{pick(lang, "2초마다 새 값이 오니까, 변화가 그래프에 잡히기까지 잠깐 걸려요.", "New values arrive every 2 seconds, so it takes a moment for the change to show on the graph.")}</span>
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
      label: pick(lang, "원격 제어", "Remote control"),
      title: pick(lang, "실물 기계 움직여보기", "Move the real machines"),
      sub: pick(
        lang,
        "데이터베이스 값을 바꾸면 실제 LED·환기팬·워터펌프가 움직여요",
        "Change a database value and the real LED, vent fan, and water pump move"
      ),
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>{pick(lang, "원격 제어 3종", "Three remote controls")}</StepTitle>
              <p className="text-sm text-txt2 leading-relaxed mb-3">
                {lang === "en" ? (
                  <>
                    Press a button and the database’s{" "}
                    <span className="font-mono text-xs">led_on·fan_on·pump_on</span> value
                    changes, the board reads that value, and{" "}
                    <b className="text-g1">the real LED, vent fan, and water pump move</b>. The
                    moment the app you made moves a real machine!
                  </>
                ) : (
                  <>
                    버튼을 누르면 데이터베이스의{" "}
                    <span className="font-mono text-xs">led_on·fan_on·pump_on</span> 값이 바뀌고,
                    보드가 그 값을 읽어 <b className="text-g1">실제 LED·환기팬·워터펌프가 움직여요</b>.
                    내가 만든 앱이 진짜 기계를 움직이는 순간!
                  </>
                )}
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
                  className={`text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    device?.led_on ? "bg-[#FFF3C4] text-[#B45309]" : "bg-[#F2F2EE] text-txt3"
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
                  {device?.fan_on ? pick(lang, "환기팬 끄기", "Turn fan off") : pick(lang, "환기팬 켜기", "Turn fan on")}
                </button>
                <span
                  className={`text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    device?.fan_on ? "bg-[#E9F2FC] text-[#2B6CB0]" : "bg-[#F2F2EE] text-txt3"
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
                  {pumpOn ? pick(lang, "급수 중… (4초)", "Watering… (4s)") : pick(lang, "물 주기 (펌프 4초)", "Water (pump 4s)")}
                </button>
                <span
                  className={`text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    pumpOn ? "bg-[#E9F2FC] text-[#2B6CB0]" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  {pumpPending
                    ? pick(lang, "전송 중…", "Sending…")
                    : pumpOn
                      ? pick(lang, "● 급수 중 — 곧 스스로 멈춰요", "● Watering — will stop by itself soon")
                      : pick(lang, "○ 펌프 대기", "○ Pump idle")}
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
                  {pick(
                    lang,
                    "펌프는 데이터베이스 준비(migration-002) 후에 쓸 수 있어요 — 선생님께 알려주세요.",
                    "The pump becomes usable once the database is set up (migration-002) — please tell your teacher."
                  )}
                </p>
              )}

              <p className="mt-3 text-[11px] text-txt3 leading-relaxed">
                {lang === "en" ? (
                  <>
                    It usually takes about 10 seconds for the board to pick up the command —
                    press it and wait, and the real thing responds. The pump is a safe design
                    that waters for <b>only 4 seconds at a time</b> then stops on its own, so the
                    button locks while watering.
                  </>
                ) : (
                  <>
                    보드는 명령을 받아 가는 데 보통 10초쯤 걸려요 — 누르고 기다리면 실물이 반응해요.
                    펌프는 <b>한 번에 4초만</b> 물을 주고 스스로 멈추는 안전 방식이라, 급수 중에는
                    버튼이 잠겨요.
                  </>
                )}
              </p>
            </div>
          </div>
          <aside className="space-y-4 min-w-0">
            <RealTablePanel deviceId={deviceId} rows={readings} />
            {active && (
              <>
                <DoneBanner
                  href="/control/app"
                  cta={
                    <span className="inline-flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4" />
                      {pick(lang, "내 앱에서 확인", "Check in my app")}
                    </span>
                  }
                >
                  {pick(lang, "실물 보드가 연결됐어요! 실시간 분석 기능이 켜졌어요.", "Your real board is connected! Live analysis is now on.")}
                </DoneBanner>
                {/* 실물 모드에는 "연결 해제" 버튼이 없다 — 폴링이 곧바로 다시 연결해
                    버튼이 무의미하고 학생을 혼란스럽게 하기 때문 (체험 모드는 그대로) */}
                <p className="text-xs text-txt3 leading-relaxed">
                  {pick(
                    lang,
                    "실물 모드에서는 연결을 끊을 필요가 없어요 — 보드가 살아있는 동안 자동으로 연결돼요.",
                    "In real mode you don't need to disconnect — it connects automatically as long as the board is alive."
                  )}
                </p>
              </>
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
        "실행 직전에 온습도 센서에 입김을 한 번 불고, 3초 뒤 실행해 보세요. 맨 윗줄(방금 시각)의 습도가 뛴 것을 눈으로 확인할 수 있어요.",
        "Right before you run it, breathe once on the temp/humidity sensor and wait 3 seconds. You'll see the humidity in the top row (the most recent timestamp) jump."
      ),
      content: (
        <SqlSelectStep
          room={room}
          deviceId={deviceId}
          rows={readings}
          getCount={() => fetchDeviceReadingCount(deviceId)}
          onSuccess={() => setSqlDone(true)}
        />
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
        title={pick(lang, "IoT 센서 연결 — 실물 보드", "Connect an IoT sensor — real board")}
        sub={
          sqlDone
            ? pick(lang, "내 자리의 진짜 스마트팜 보드가 보내는 값이에요", "Readings sent by the real smart farm board at your seat")
            : pick(
                lang,
                "내 자리의 진짜 스마트팜 보드가 보내는 값이에요 · ⑥ SQL 조회를 아직 안 해봤어요",
                "Readings sent by the real smart farm board at your seat · Step 6: you haven't tried the SQL query yet"
              )
        }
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
          {pick(lang, "체험 모드로 전환 (시뮬레이션 실습)", "Switch to virtual mode (simulation practice)")}
        </button>
      </div>
    </LabShell>
  );
}

// ━━━ 실물 모드용 테이블 패널 — 진짜 Supabase의 최근 행을 그대로 보여준다 ━━━
//   (shared.tsx의 SupabasePanel은 "실습용 Supabase" 라벨이라 실물용을 따로 둔다)
function RealTablePanel({ deviceId, rows }: { deviceId: string; rows: EduReading[] }) {
  const lang = useLang();
  const view = [...rows].reverse().slice(0, 8);
  return (
    <div className="rounded-2xl overflow-hidden bg-bg-card shadow-sm">
      <div className="flex items-center gap-2 px-4 py-3 bg-[#1f2933]">
        <Database className="w-4 h-4 text-white shrink-0" />
        <span className="text-[13px] font-bold text-white">{pick(lang, "교육용 Supabase (실제)", "Class Supabase (real)")}</span>
        <span className="text-xs font-mono text-[#9aa5b1] truncate">public.sensor_readings</span>
        <span className="ml-auto flex items-center gap-1 text-[11px] font-bold text-g3">
          <span className="w-1.5 h-1.5 rounded-full bg-g3 inline-block" /> live
        </span>
      </div>
      {view.length === 0 ? (
        <p className="px-4 py-10 text-sm text-txt3 text-center">
          {pick(
            lang,
            "아직 도착한 측정값이 없어요. 보드가 켜져 있는지 확인해 보세요.",
            "No readings have arrived yet. Check whether the board is powered on."
          )}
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
        {deviceId} · rows: {rows.length} · {pick(lang, "2초마다 새로 가져옴", "refreshed every 2s")}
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
  const [sqlDone, setSqlDone] = useState(false);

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
        <p className="text-xs text-txt3">{pick(lang, "실시간 온도", "Live temperature")}</p>
        <p className="text-3xl font-extrabold text-orange">{last.temp}°C</p>
      </div>
      <div className="flex-1 bg-[#E9F2FC] rounded-2xl p-4 text-center">
        <p className="text-xs text-txt3">{pick(lang, "실시간 습도", "Live humidity")}</p>
        <p className="text-3xl font-extrabold text-blue">{last.hum}%</p>
      </div>
      <div className="flex-1 bg-g5 rounded-2xl p-4 text-center">
        <p className="text-xs text-txt3">{pick(lang, "실시간 토양수분", "Live soil moisture")}</p>
        <p className="text-3xl font-extrabold text-g1">
          {last.soil != null ? `${last.soil}%` : "—"}
        </p>
      </div>
    </div>
  ) : null;

  const chartCard =
    chart.length > 0 ? (
      <div className="bg-bg-card rounded-2xl p-4 shadow-sm">
        <p className="text-xs font-bold text-txt2 mb-1">{pick(lang, "실시간 측정 추이", "Live reading trend")}</p>
        <p className="text-[11px] text-txt3 mb-1">
          <span className="text-orange font-bold">{pick(lang, "온도(실선)", "Temp (solid)")}</span> ·{" "}
          <span className="text-blue font-bold">{pick(lang, "습도(실선)", "Humidity (solid)")}</span> ·{" "}
          <span className="font-bold" style={{ color: "#8B5A2B" }}>
            {pick(lang, "토양수분(점선)", "Soil moisture (dashed)")}
          </span>
        </p>
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={chart}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="time" tick={{ fontSize: 10 }} interval="preserveEnd" />
            <YAxis tick={{ fontSize: 10 }} domain={[0, 100]} />
            <Tooltip />
            <Line type="monotone" dataKey="온도" name={pick(lang, "온도", "Temp")} stroke="#FFA500" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="습도" name={pick(lang, "습도", "Humidity")} stroke="#4A90E2" strokeWidth={2} dot={false} isAnimationActive={false} />
            {/* 색약 대응: 토양수분은 점선 — 색이 없어도 다른 두 실선과 구분된다 */}
            <Line type="monotone" dataKey="토양수분" name={pick(lang, "토양수분", "Soil moisture")} stroke="#8B5A2B" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    ) : null;

  // 전원이 꺼진 채 뒤 단계에 오면(새로고침·연결 해제 뒤) 보여줄 빈 상태 안내
  const powerGuard = (
    <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
      <p className="text-sm sm:text-base text-txt3">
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
        <div className="space-y-5 max-w-3xl">
          <ConceptCard
            emoji={<RadioTower className="w-5 h-5 text-g1" />}
            title={pick(lang, "센서 값은 어떻게 앱까지 올까요?", "How does a sensor reading reach the app?")}
          >
            {lang === "en" ? (
              <>
                A small{" "}
                <Term
                  word="IoT"
                  desc="Short for Internet of Things — a small device that measures its surroundings and reports them over the internet."
                />{" "}
                device measures temperature and humidity and reports them online. The small
                computer{" "}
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
                    desc="A big table (a warehouse) that stores sensor readings and diagnosis results neatly."
                  />
                  (database)
                </b>
                , and the app receives that data <b>in real time</b> and draws it as a graph.
              </>
            ) : (
              <>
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
              </>
            )}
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
                    <p className="text-sm font-extrabold">{pick(lang, "ESP32 보드", "ESP32 board")}</p>
                    <p className="text-xs font-mono text-txt3">device_id: {deviceId}</p>
                  </div>
                </div>
                <button
                  onClick={() => powerOn(!power)}
                  className={`px-4 py-2 rounded-xl text-sm font-extrabold transition ${
                    power ? "bg-bg-card border border-brd text-txt2" : "bg-g1 text-white"
                  }`}
                >
                  {power ? pick(lang, "전원 끄기", "Turn power off") : pick(lang, "전원 켜기", "Turn power on")}
                </button>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-txt3 leading-relaxed">
              {pick(
                lang,
                "전원은 준비 단계예요. 측정값이 처음 전송되는 순간 스테이션이 연결돼요.",
                "Power is just the setup step. The station connects the moment the first reading is sent."
              )}
            </p>
          </div>

          {/* 실물 전용 활동 안내 — 체험 모드에서는 잠겨 있다 */}
          <div className="rounded-2xl bg-bg-main border border-dashed border-brd p-4 flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-txt3 shrink-0 mt-0.5" />
            <p className="text-xs text-txt2 leading-relaxed">
              {lang === "en" ? (
                <>
                  <b>Show your name on the LCD</b> and <b>GPIO explore</b> become available once a
                  real board is connected. For now, keep going with the sensor activity as a
                  simulation.
                </>
              ) : (
                <>
                  <b>LCD에 내 이름 띄우기</b>와 <b>GPIO 탐구</b>는 실물 보드가 연결되면 할 수
                  있어요. 지금은 시뮬레이션으로 센서 실습을 이어가요.
                </>
              )}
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
              {pick(lang, "연결 해제", "Disconnect")}
            </button>
          )}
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
      ready: rows.length > 0,
      readyHint: pick(lang, "측정값을 한 번 보내면 다음으로 갈 수 있어요.", "Send a reading once, and you can move on."),
      content: !power ? (
        powerGuard
      ) : (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {/* 슬라이더 */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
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
                      <Droplet className="w-4 h-4 text-blue shrink-0" />
                      {pick(lang, "습도", "Humidity")}
                    </span>
                    <span className="text-blue">{hum}%</span>
                  </div>
                  <input
                    type="range" min={0} max={100} step={1} value={hum}
                    aria-label={pick(lang, "습도 (0~100퍼센트)", "Humidity (0-100 percent)")}
                    onChange={(e) => setHum(+e.target.value)}
                    className="w-full accent-blue"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-sm font-bold mb-1">
                    <span className="inline-flex items-center gap-1">
                      <Droplets className="w-4 h-4 text-g1 shrink-0" />
                      {pick(lang, "토양수분", "Soil moisture")}
                    </span>
                    <span className="text-g1">{soil}%</span>
                  </div>
                  <input
                    type="range" min={0} max={100} step={1} value={soil}
                    aria-label={pick(lang, "토양수분 (0~100퍼센트)", "Soil moisture (0-100 percent)")}
                    onChange={(e) => setSoil(+e.target.value)}
                    className="w-full accent-g1"
                  />
                </div>
              </div>
              <p className="mt-3 text-[11px] text-txt3 leading-relaxed">
                {lang === "en" ? (
                  <>
                    Soil moisture is also on the real sensor board. It measures how wet the soil
                    is, not air humidity, and becomes the <b>basis for deciding when to water</b>.
                  </>
                ) : (
                  <>
                    토양수분은 실물 센서 보드에도 있는 항목이에요. 공기 습도가 아니라 흙이 얼마나
                    젖어 있는지를 재서, <b>물 주기(관수)를 판단하는 기준</b>이 돼요.
                  </>
                )}
              </p>
            </div>

            {/* 전송 */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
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
                  onClick={() => send(false)}
                  disabled={detBusy}
                  className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  {pick(lang, "측정값 1회 전송", "Send one reading")}
                </button>
                <button
                  onClick={() => setAuto((a) => !a)}
                  disabled={detBusy}
                  className={`font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed ${
                    auto ? "bg-red text-white" : "bg-g3 text-g1"
                  }`}
                >
                  {auto ? pick(lang, "⏸ 자동측정 정지", "⏸ Stop auto-measure") : pick(lang, "▶ 자동측정 시작", "▶ Start auto-measure")}
                </button>
                <button
                  onClick={() => send(true)}
                  disabled={detBusy}
                  className="bg-bg-main border-2 border-brd text-txt2 font-bold text-sm px-5 py-2.5 rounded-xl hover:border-g3 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  <Wind className="w-4 h-4 shrink-0" />
                  {pick(lang, "입김 불기 (습도 ↑)", "Breathe on it (humidity ↑)")}
                </button>
                <button
                  onClick={() => send(false, true)}
                  disabled={detBusy}
                  className="bg-bg-main border-2 border-brd text-txt2 font-bold text-sm px-5 py-2.5 rounded-xl hover:border-g3 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  <Droplets className="w-4 h-4 shrink-0" />
                  {pick(lang, "물 주기 (토양수분 ↑)", "Water it (soil moisture ↑)")}
                </button>
              </div>
              {detBusy && (
                <p className="mt-2 text-[11px] text-txt3">
                  {pick(lang, "탐정 게임이 진행 중이에요. 끝나면 다시 사용할 수 있어요.", "The detective game is running. You can use this again once it's done.")}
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
              format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
            />
            {active && (
              <DoneBanner
                href="/control/app"
                cta={
                  <span className="inline-flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4" />
                    {pick(lang, "내 앱에서 확인", "Check in my app")}
                  </span>
                }
              >
                {pick(lang, `실시간 분석 기능이 켜졌어요! (${rows.length}개 측정값 전송됨)`, `Live analysis is now on! (${rows.length} readings sent)`)}
              </DoneBanner>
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
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <p className="text-sm text-txt2 leading-relaxed mb-3">
                {lang === "en" ? (
                  <>
                    The app automatically sends several readings, and{" "}
                    <b>exactly once, humidity suddenly spikes (an outlier).</b> Watch the graph
                    on the right closely and find which reading it happened on!
                  </>
                ) : (
                  <>
                    앱이 자동으로 측정값을 여러 번 보내는데,{" "}
                    <b>딱 한 번 습도가 갑자기 튀어요(이상치).</b> 오른쪽 그래프를 잘 보고,
                    몇 번째 측정에서 튀었는지 찾아보세요!
                  </>
                )}
              </p>

              {detPhase === "idle" && (
                <button
                  onClick={startDetective}
                  className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                >
                  <Search className="w-4 h-4 shrink-0" />
                  {pick(lang, "탐정 시작", "Start detective")}
                </button>
              )}

              {detPhase === "running" && (
                <div className="rounded-xl border-2 border-g3 bg-g5 p-4">
                  <p className="text-sm font-bold text-g1">
                    {pick(lang, `측정값을 보내는 중… (${detSamples.length}/${DET_TOTAL})`, `Sending readings… (${detSamples.length}/${DET_TOTAL})`)}
                  </p>
                  <p className="text-xs text-txt2 mt-1">
                    {lang === "en" ? (
                      <>
                        Watch the &lsquo;live reading trend&rsquo; graph on the right{" "}
                        <Eye className="w-4 h-4 inline-block align-text-bottom" />
                      </>
                    ) : (
                      <>
                        오른쪽 &lsquo;실시간 측정 추이&rsquo; 그래프를 지켜보세요{" "}
                        <Eye className="w-4 h-4 inline-block align-text-bottom" />
                      </>
                    )}
                  </p>
                </div>
              )}

              {detPhase === "choosing" && guess === null && (
                <>
                  <p className="text-sm font-bold mb-2">
                    {pick(
                      lang,
                      "그래프에서 습도가 갑자기 튄 지점이 몇 번째였을까요? 아래에서 골라보세요.",
                      "Which reading was it, where humidity suddenly spiked on the graph? Choose below."
                    )}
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
                          {pick(lang, `정답! ${spikeSeq}번째에서 습도가 확 튀었어요`, `Correct! Humidity spiked on reading #${spikeSeq}`)}
                        </>
                      ) : detCorrect ? (
                        <>
                          <PartyPopper className="w-4 h-4 shrink-0" />
                          {pick(
                            lang,
                            `거의 정답! 실제로 튄 건 ${spikeSeq}번째예요 — 한 칸 차이는 맞은 것으로 봐요`,
                            `Almost! It actually spiked on #${spikeSeq} — being off by one counts as correct`
                          )}
                        </>
                      ) : (
                        pick(lang, `아쉬워요. 실제로는 ${spikeSeq}번째였어요`, `Not quite. It actually happened on #${spikeSeq}`)
                      )}
                    </p>
                    <p className="text-xs mt-1 text-txt2">
                      {pick(lang, `내가 고른 순번: ${guess}번째`, `Your pick: #${guess}`)}
                    </p>
                  </div>
                  <button
                    onClick={resetDetective}
                    className="mt-3 bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    {pick(lang, "다시 하기", "Try again")}
                  </button>
                </>
              )}

              <p className="mt-3 text-[11px] text-txt3 leading-relaxed">
                {lang === "en" ? (
                  <>
                    On real farms too, quickly spotting &lsquo;a value that’s different from
                    usual&rsquo; matters — it’s a sign of a malfunction or something abnormal.
                  </>
                ) : (
                  <>
                    실제 농장에서도 &lsquo;평소와 다른 값&rsquo;을 빨리 찾아내는 게 중요해요. 그게
                    고장·이상의 신호거든요.
                  </>
                )}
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

    // ── ④ 내 데이터 SQL로 조회하기 (NEW — U3-1/U3-3, 마지막 단계 뒤 게이트 없음) ──
    {
      key: "sql",
      label: sqlDone
        ? pick(lang, "SQL 조회 ✓", "SQL query ✓")
        : pick(lang, "SQL 조회", "SQL query"),
      title: pick(lang, "내 데이터 SQL로 조회하기", "Query your own data with SQL"),
      sub: pick(
        lang,
        "실행 직전에 온습도 센서에 입김을 한 번 불고, 3초 뒤 실행해 보세요. 맨 윗줄(방금 시각)의 습도가 뛴 것을 눈으로 확인할 수 있어요.",
        "Right before you run it, breathe once on the temp/humidity sensor and wait 3 seconds. You'll see the humidity in the top row (the most recent timestamp) jump."
      ),
      content: !power ? (
        powerGuard
      ) : (
        <SqlSelectStep
          room={room}
          deviceId={deviceId}
          rows={rows}
          getCount={() => Promise.resolve(rows.filter((r) => r.device_id === deviceId).length)}
          onSuccess={() => setSqlDone(true)}
        />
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
        title={pick(lang, "IoT 센서 연결", "Connect an IoT sensor")}
        sub={
          sqlDone
            ? pick(lang, "온도·습도·토양수분 센서 값을 실시간으로 전송해요", "Send temperature, humidity, and soil moisture readings in real time")
            : pick(
                lang,
                "온도·습도·토양수분 센서 값을 실시간으로 전송해요 · ④ SQL 조회를 아직 안 해봤어요",
                "Send temperature, humidity, and soil moisture readings in real time · Step 4: you haven't tried the SQL query yet"
              )
        }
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
