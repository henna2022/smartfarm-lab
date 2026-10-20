// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 캡스톤 · farm_data.py — 변수 이름 붙이기 (판서 「파이썬 미니 강의 ①」과 1:1)
//   오늘 STEP 1~4에서 학생이 직접 만든 값 아홉 개에 학생이 이름을 붙인다.
//   규칙 코드 셀(farm_rules.py)에서 쓸 이름이 바로 이 아홉 개라, 여기서 손으로 한 번
//   써 본 이름이 다음 셀의 조건이 된다.
//   ▸ 검사는 checkEduSql·parseRuleCell과 같은 엄격성 — 소문자·밑줄·뜻이 보이는 이름.
//     처음 어긋난 지점을 한국어로 짚어 학생이 스스로 고치게 한다.
//   ▸ 참/거짓 값은 화면이 대신 보여준다. 학생이 타이핑하는 것은 '이름'뿐이라
//     판서의 "전부 소문자" 규칙과 파이썬의 True/False 대문자가 충돌하지 않는다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
import { type Lang, pick } from "@/lib/lang";

export type FarmVarKind = "number" | "bool";

export interface FarmVarSpec {
  /** 학생이 타이핑해야 하는 이름 */
  name: string;
  kind: FarmVarKind;
  /** 뜻 (이 줄이 무엇인지) */
  meaning: Record<Lang, string>;
  /** 이 값이 어느 STEP에서 왔는지 */
  origin: Record<Lang, string>;
}

/** 판서(파이썬 미니 강의 ①)의 표와 같은 순서 — 숫자 넷 먼저, 참/거짓 다섯 */
export const FARM_VARS: FarmVarSpec[] = [
  {
    name: "soil",
    kind: "number",
    meaning: { ko: "토양수분 (%)", en: "Soil moisture (%)" },
    origin: { ko: "STEP 3 · 내 보드가 잰 값", en: "STEP 3 · measured by my board" },
  },
  {
    name: "hum",
    kind: "number",
    meaning: { ko: "공기 습도 (%)", en: "Air humidity (%)" },
    origin: { ko: "STEP 3 · 내 보드가 잰 값", en: "STEP 3 · measured by my board" },
  },
  {
    name: "temp",
    kind: "number",
    meaning: { ko: "센서 온도 (°C)", en: "Sensor temperature (°C)" },
    origin: { ko: "STEP 3 · 내 보드가 잰 값", en: "STEP 3 · measured by my board" },
  },
  {
    name: "outside_temp",
    kind: "number",
    meaning: { ko: "바깥 기온 (°C)", en: "Outdoor temperature (°C)" },
    origin: { ko: "STEP 1 · 날씨(기상청)", en: "STEP 1 · weather (KMA)" },
  },
  {
    name: "rain_forecast",
    kind: "bool",
    meaning: { ko: "비 예보가 있는지 (참/거짓)", en: "Whether rain is forecast (true/false)" },
    origin: { ko: "STEP 1 · 날씨(기상청)", en: "STEP 1 · weather (KMA)" },
  },
  {
    name: "disease",
    kind: "bool",
    meaning: { ko: "병해가 의심되는지 (참/거짓)", en: "Whether disease is suspected (true/false)" },
    origin: { ko: "STEP 2 · 내가 가르친 모델", en: "STEP 2 · the model I trained" },
  },
  {
    name: "pest",
    kind: "bool",
    // 출처는 STEP 2 AI 라벨이다 — 화면 값도 CONDITIONS 의 source 도 yolo 로 판정한다.
    // (카메라 관찰이라고 적어 두면 '데이터 3종' 목표를 학생이 잘못 세게 된다)
    // 다만 학생 모델엔 해충 칸이 없어 참이 되는 건 시뮬레이터뿐이다. 그래서 「내가 가르친 모델」이라 쓰지 않는다
    // (괄호 안 「·」 앞은 줄바꿈 없는 공백: 꺾여도 다음 줄이 「·」로 시작하지 않게)
    meaning: { ko: "해충 흔적이 보이는지 (참/거짓)", en: "Whether pest signs appear (true/false)" },
    origin: {
      ko: "STEP 2 · AI 판정 라벨(내 모델엔 해충 칸 없음\u00a0· 시뮬레이터에서만)",
      en: "STEP 2 · AI judgement label (my model has no pest class\u00a0· simulator only)",
    },
  },
  {
    name: "fruit",
    kind: "bool",
    meaning: { ko: "열매가 감지됐는지 (참/거짓)", en: "Whether fruit was detected (true/false)" },
    origin: {
      ko: "STEP 4 · 카메라 관찰(시뮬레이터에서만\u00a0· 실물 연동에선 늘 거짓)",
      en: "STEP 4 · camera observation (simulator only\u00a0· always false in live link)",
    },
  },
  {
    name: "wilting",
    kind: "bool",
    meaning: { ko: "잎이 시들어 보이는지 (참/거짓)", en: "Whether leaves look wilted (true/false)" },
    origin: {
      ko: "STEP 4 · 카메라 관찰(시뮬레이터에서만\u00a0· 실물 연동에선 늘 거짓)",
      en: "STEP 4 · camera observation (simulator only\u00a0· always false in live link)",
    },
  },
];

/** farm_data.py 주석 한 줄(「# 뜻 · 출처」). 휴대폰 폭에서 「(참/ ⏎ 거짓)」「STEP ⏎ 3」로 꺾이거나 둘째 줄이
 *  「· STEP 1」로 시작하지 않게: 「/」 뒤는 이음(U+2060), 「STEP N」 사이와 「 · 」 앞은 줄바꿈 없는 공백 */
export const farmVarComment = (v: FarmVarSpec, lang: Lang) =>
  `# ${v.meaning[lang]} · ${v.origin[lang]}`.replace(/\//g, "/\u2060").replace(/STEP (\d)/g, "STEP\u00a0$1").replace(/ · /g, "\u00a0· ");

export const RIPENESS_FARM_VARS: FarmVarSpec[] = [...FARM_VARS, {
  name: "ripe",
  kind: "bool",
  meaning: { ko: "딸기가 다 익었는지 (참/거짓)", en: "Whether strawberries are ripe (true/false)" },
  origin: { ko: "STEP 2 · 내가 가르친 모델", en: "STEP 2 · the model I trained" },
}];

const ALL_NAMES = new Set(RIPENESS_FARM_VARS.map((v) => v.name));

export type VarNameCheck = { ok: true } | { ok: false; error: string };

const clip = (s: string, n = 20) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * 한 줄의 변수 이름을 검사한다.
 * @param spec  이 줄이 요구하는 변수
 * @param raw   학생이 친 이름
 */
export function checkVarName(spec: FarmVarSpec, raw: string, lang: Lang): VarNameCheck {
  const s = raw.trim();

  if (!s)
    return {
      ok: false,
      error: pick(lang, "아직 비어 있어요. 이 줄의 뜻에 맞는 이름을 써요.", "Still empty. Write the name that matches this line's meaning."),
    };

  if (s === spec.name) return { ok: true };

  if (/\s/.test(s))
    return {
      ok: false,
      error: pick(
        lang,
        "이름 안에는 빈칸을 넣지 않아요. 단어 사이는 밑줄(_)로 이어요.",
        "No spaces inside a name. Join two words with an underscore (_)."
      ),
    };

  if (s.includes("-"))
    return {
      ok: false,
      error: pick(
        lang,
        "두 단어는 붙임표(-)가 아니라 밑줄(_)로 이어요.",
        "Join words with an underscore (_), not a hyphen (-)."
      ),
    };

  if (/[^A-Za-z0-9_]/.test(s))
    return {
      ok: false,
      error: pick(
        lang,
        `이름에는 영어 소문자·숫자·밑줄(_)만 써요. 지금 입력: 「${clip(s)}」`,
        `Names use only lowercase letters, digits and underscores. You typed: "${clip(s)}"`
      ),
    };

  if (/^[0-9]/.test(s))
    return {
      ok: false,
      error: pick(
        lang,
        "이름은 숫자로 시작할 수 없어요.",
        "A name can't start with a digit."
      ),
    };

  if (s.toLowerCase() === spec.name)
    return {
      ok: false,
      error: pick(
        lang,
        `이 수업에서는 변수 이름을 소문자로 써요. 지금 입력: 「${clip(s)}」`,
        `In this class, write variable names in lowercase. You typed: "${clip(s)}"`
      ),
    };

  if (ALL_NAMES.has(s.toLowerCase()))
    return {
      ok: false,
      error: pick(
        lang,
        // 조사를 앞말에 붙이지 않는다 — 이름이 영어라 은/는을 맞추려면 읽는 소리를 알아야
        // 하는데(soil=소일→은, temp=템프→는) 이름 표가 늘어날 때마다 틀린다.
        `다른 줄에 쓰는 이름이에요. 이 줄의 뜻을 다시 읽어 봐요. 지금 입력: 「${clip(s)}」`,
        `"${clip(s)}" belongs to another line. Read this line's meaning again.`
      ),
    };

  // 이 줄의 이름에서 한 글자만 빠지거나 더해진 오타는 규칙 훈계가 아니라 오타로 짚는다
  //   (hum 줄에 um 을 치면 "뜻이 보이는 이름을 써요"가 뜨는 건 학생이 한 일과 다르다)
  //   조건(길이차 ≤1 && 한쪽이 다른 쪽을 포함)은 수학적으로 삽입·삭제만 잡는다 — 진짜
  //   치환 오타(soil→sail 같은)는 이 조건을 만족하지 못해 아래로 안 온다. 그래서 메시지도
  //   "글자가 다르다"(치환)가 아니라 "글자가 빠지거나 남는다"(삽입·삭제)로 정확히 말한다.
  const near =
    Math.abs(s.length - spec.name.length) <= 1 &&
    (spec.name.includes(s) || s.includes(spec.name));
  if (near)
    return {
      ok: false,
      error: pick(
        lang,
        `글자가 하나 빠지거나 남은 것 같아요. 지금 입력: 「${clip(s)}」`,
        `A character looks missing or extra. You typed: "${clip(s)}"`
      ),
    };

  // 뜻이 안 보이는 축약(s, t, h1 …)은 이름 짓기 규칙 자체를 짚어 준다
  if (s.length <= 2)
    return {
      ok: false,
      error: pick(
        lang,
        `뜻이 보이는 이름을 써요. s가 아니라 soil처럼요. 지금 입력: 「${clip(s)}」`,
        `Use a name that shows its meaning: soil, not s. You typed: "${clip(s)}"`
      ),
    };

  return {
    ok: false,
    error: pick(
      lang,
      `이 줄의 이름과 달라요. 지금 입력: 「${clip(s)}」`,
      `That's not this line's name. You typed: "${clip(s)}"`
    ),
  };
}
