import { fullwidthHint } from "@/lib/typedCode";
// ━━━ STEP 1 — .env.local 한 줄 검사기 ━━━
//   학생이 변수 이름과 값을 모두 직접 타이핑한다. 정답 형태는 딱 하나:
//       KMA_SERVICE_KEY=<인증키>
//   ▸ SQL 판서 검사기(checkEduSql)와 같은 엄격성 — 대문자·밑줄·등호 양옆 공백·따옴표·
//     세미콜론까지 본다. 처음 어긋난 지점을 한국어로 짚어 학생이 스스로 고치게 한다.
//     등호 양옆 빈칸·따옴표는 .env 파서가 걷어 내 오류는 아니고 가장 안전한 습관이라(수업 표기 약속)
//     그 안내 앞에는 「표기 약속: 」(en "Class style: ")을 붙인다. 세미콜론은 값에 그대로 섞여 들어가 막는다.
//   ▸ 값은 이 PC(localStorage)에만 저장되고 네트워크로 나가지 않는다.

export const ENV_VAR_NAME = "KMA_SERVICE_KEY";
/** 인증키로 인정하는 최소 길이 (공백 제거 후) */
const ENV_MIN_VALUE_LEN = 16;
/** 수업용 견본 키 — 인증키를 바로 못 받을 때 칠판에 적는 값. 길이 검사만 예외(대소문자 무시) */
const ENV_SAMPLE_KEYS = ["smartfarmlab", "makenew2026", "raimsmartfarm"];
/** 한글 음절·자모 — 한/영 키를 안 누르고 친 글자 */
const HANGUL = /[가-힣ㄱ-ㅎㅏ-ㅣ]/;

type EnvCheck =
  | { ok: true; value: string }
  | { ok: false; ko: string; en: string };

const m = (ko: string, en: string): EnvCheck => ({ ok: false, ko, en });

/** 화면에 그대로 보여줄 수 있게 입력 조각을 짧게 자른다 */
const clip = (s: string, n = 24) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * .env.local 파일에 학생이 친 한 줄을 검사한다.
 * 통과하면 값(인증키)을 돌려주고, 아니면 처음 어긋난 지점을 짚는 문구를 돌려준다.
 */
export function checkEnvLine(raw: string): EnvCheck {
  // 줄 끝 공백·개행만 정리한다. 줄 안쪽 공백은 오류로 짚어야 하므로 건드리지 않는다.
  // 화면에 안 그려지는 제로폭 문자만 지운다(normalizeSpaces와 같은 이유, 값 원문은 그대로).
  const line = raw.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").replace(/^[\r\n]+|[\r\n]+$/g, "").trim();

  if (!line)
    return m(
      `변수 이름 ${ENV_VAR_NAME}부터 써요.`,
      `Start with the variable name: ${ENV_VAR_NAME}`
    );
  { const fw = fullwidthHint(line); if (fw) return m(fw[0], fw[1]); }

  if (line.startsWith("#"))
    return m(
      "#로 시작하는 줄은 주석이라 읽히지 않아요. 변수 이름부터 써요.",
      "A line starting with # is a comment and isn't read. Start with the variable name."
    );

  if (line.includes("\n"))
    return m("줄바꿈 없이 한 줄로 써요.", "Write it on one line, no line breaks.");

  // ── 1) 등호(=) ──
  //   data.go.kr 의 일반 인증키(Decoding)는 base64라 끝에 '=' 패딩이 붙는 경우가 많다.
  //   그래서 구분자 등호를 빠뜨린 줄에서 indexOf("=")가 **키 안쪽의 패딩**을 구분자로
  //   집어, 이름 자리에 키가 통째로 들어가고 "이름은 대문자로 써요" 같은 엉뚱한 곳을
  //   짚게 된다. 이름이 맞는지부터 보고, 그 뒤가 등호가 아니면 여기서 바로 짚는다.
  //   빈칸으로 띄운 경우(`이름 = 값`)는 아래 전용 안내가 이유까지 설명하므로 그대로 넘긴다 —
  //   여기서 잡는 것은 구분자가 아예 없는 줄이다.
  //   이름 뒤가 대문자·숫자·밑줄로만 이어지면 이름을 길게 쓴 오타다(KMA_SERVICE_KEYS) —
  //   그건 아래 이름 비교가 더 정확히 짚는다. 소문자가 섞여 있으면 이름 뒤에 키가 붙은 것이다.
  const afterName = line[ENV_VAR_NAME.length];
  if (line.startsWith(ENV_VAR_NAME) && afterName !== undefined && afterName !== "=" && !/\s/.test(afterName)) {
    const tail = line.slice(ENV_VAR_NAME.length).split("=")[0];
    if (!/^[A-Z0-9_]*$/.test(tail))
      return m(
        `이름과 값 사이에 등호(=)가 빠졌어요. ${ENV_VAR_NAME}=여기에인증키`,
        `The equals sign (=) between the name and the value is missing: ${ENV_VAR_NAME}=yourkeyhere`
      );
  }
  const eq = line.indexOf("=");
  if (eq < 0)
    return m(
      `이름과 값 사이에는 등호(=)를 써요. 예: ${ENV_VAR_NAME}=여기에인증키`,
      `Put an equals sign (=) between the name and the value. Example: ${ENV_VAR_NAME}=yourkeyhere`
    );

  const name = line.slice(0, eq);
  const value = line.slice(eq + 1);

  // ── 2) 변수 이름 ──
  if (!name)
    return m(
      `등호(=) 앞에 변수 이름을 써요. ${ENV_VAR_NAME}`,
      `Write the variable name before the equals sign (=): ${ENV_VAR_NAME}`
    );

  if (/\s$/.test(name))
    return m(
      "표기 약속: 변수 이름과 등호(=) 사이는 붙여 써요.",
      "Class style: Don't put a space between the variable name and the equals sign."
    );

  // 셸 습관대로 export 를 붙이는 학생이 있다 — 그냥 두면 이름 안 빈칸/대소문자로 잡혀
  // "이름에 빈칸을 넣지 마세요" 같은 엉뚱한 곳을 짚는다.
  if (/^export\s/i.test(name))
    return m(
      "export 는 빼고 이름부터 써요.",
      "Leave out export and start with the variable name."
    );

  // (줄 맨 앞 들여쓰기는 위 trim() 이 이미 걷어낸다 — 실제 .env 파서도 같으므로
  //  통과시키는 게 맞다. 여기서 다시 짚으면 도달할 수 없는 죽은 가지가 된다.)
  if (/\s/.test(name))
    return m(
      `이름 안의 빈칸은 밑줄(_)로 바꿔요. ${ENV_VAR_NAME}`,
      `Replace spaces in the name with underscores (_): ${ENV_VAR_NAME}`
    );

  if (name.includes("-"))
    return m(
      `단어는 붙임표(-)가 아니라 밑줄(_)로 이어요. ${ENV_VAR_NAME}`,
      `Join words with an underscore (_), not a hyphen (-): ${ENV_VAR_NAME}`
    );

  // 이름 없이 **인증키만** 붙여넣은 줄 — base64 키 안의 '=' 패딩이 구분자로 잡히는 바람에
  // 키가 통째로 이름 자리에 들어간다. 그대로 두면 "이름을 전부 대문자로 쓰라"며 학생의
  // 인증키를 가리키게 되어, 학생은 키를 대문자로 고치려 든다.
  //   ▸ 진짜 이름 오타(kma_service_key·KMA_SERVICE_KEYS 등)는 아래 문구들이 맡는다 —
  //     이름 길이가 KMA_SERVICE_KEY 보다 길면서 그 이름으로 시작하지도 않고,
  //     대소문자가 섞여 있으면 이름이 아니라 키로 본다.
  //     이름 오타(KMA_SERVICEe_KEY)는 길이가 한두 글자 차이라, 인증키(보통 40자 이상)와
  //     길이로 가른다 — 그래야 오타는 아래 "한 글자라도 다르면" 문구가 맡는다.
  if (
    name.length >= ENV_VAR_NAME.length + 8 &&
    !name.startsWith(ENV_VAR_NAME) &&
    !name.includes("_") && // 표준 base64 키에는 밑줄이 없다 — 밑줄이 있으면 이름 오타다
    /[a-z]/.test(name) &&
    /[A-Z]/.test(name)
  )
    return m(
      `이름이 빠졌어요. 인증키 앞에 ${ENV_VAR_NAME}= 를 먼저 써요.`,
      `The name is missing. Put ${ENV_VAR_NAME}= in front of the key.`
    );

  // 대소문자만 다른 줄(kma_service_key)은 "전부 대문자로" 가 맞는 안내다.
  //   그러나 **글자 자체가 다른 오타**(KMA_SERVICEe_KEY)는 대문자로 고쳐도 여전히 못 찾으므로,
  //   이름 비교를 먼저 둬서 "한 글자라도 다르면 값을 못 찾아요" 쪽이 나오게 한다.
  //   (전에는 소문자 검사가 먼저라, 오타에 소문자가 하나만 섞여도 엉뚱한 안내가 나갔다)
  // 한글 자판 그대로 친 이름(ㅏㅡㅁ_ㄴㄷㄱ퍋ㄷ_ㅏ됴)은 같은 문구 뒤에 한/영 키 안내를 붙인다.
  if (name.toUpperCase() !== ENV_VAR_NAME) {
    const ko = HANGUL.test(name) ? " 한/영 키를 누르고 다시 써요." : "";
    const en = ko ? " Switch your keyboard to English and type it again." : "";
    return m(
      `weather.js가 찾는 이름은 ${ENV_VAR_NAME}예요. 이름이 한 글자라도 다르면 값을 못 찾아요. 잘못된 부분: 「${clip(name)}」${ko}`,
      `weather.js looks for ${ENV_VAR_NAME}. If even one character differs it can't find the value. Wrong part: "${clip(name)}"${en}`
    );
  }

  if (/[a-z]/.test(name))
    return m(
      `환경변수 이름은 전부 대문자로 써요. 잘못된 부분: 「${clip(name)}」`,
      `Environment variable names are written in all caps. Wrong part: "${clip(name)}"`
    );

  if (name !== ENV_VAR_NAME)
    return m(
      `weather.js가 찾는 이름은 ${ENV_VAR_NAME}예요. 이름이 한 글자라도 다르면 값을 못 찾아요. 잘못된 부분: 「${clip(name)}」`,
      `weather.js looks for ${ENV_VAR_NAME}. If even one character differs it can't find the value. Wrong part: "${clip(name)}"`
    );

  // ── 3) 값 ──
  if (/^\s/.test(value))
    return m(
      "표기 약속: 등호(=) 뒤도 붙여 써요.",
      "Class style: No space after the equals sign either."
    );

  const v = value.trim();

  if (!v)
    return m(
      "등호(=) 뒤에 인증키를 붙여넣어요.",
      "Paste your API key after the equals sign (=)."
    );

  // 한글 자판으로 친 값(ㅋㅋ…·한글)은 인증키가 아니다. 전각 문자는 맨 위 fullwidthHint 가 먼저 막는다.
  if (HANGUL.test(v))
    return m(
      "인증키에 한글이 섞였어요. 한/영 키를 누르고 다시 써요.",
      "The key has Korean characters. Switch your keyboard to English and type it again."
    );

  // 세미콜론·따옴표는 **어디에 있든** 막는다. 짝이 맞을 때만 보면(따옴표) 또는 끝만 보면
  //   (세미콜론) 「"Xk9p…yz==」·「;Xk9p…yz==」 같은 반쪽짜리가 그대로 통과해, 방금 가르친
  //   규칙과 정반대인 줄이 저장 카드에 남는다. 인증키(base64)에는 둘 다 들어가지 않는다.
  if (v.includes(";"))
    return m(
      ".env 파일에는 세미콜론(;)을 붙이지 않아요. 붙이면 값에 그대로 섞여 들어가요.",
      ".env files don't use a semicolon (;). It would become part of the value."
    );

  if (/["']/.test(v))
    return m(
      "표기 약속: 따옴표를 빼고 인증키만 남겨요.",
      "Class style: Remove the quotes and leave just the key."
    );

  if (/\s/.test(v))
    return m(
      "인증키 안에 빈칸이 들어갔어요. 다시 복사해 붙여넣어요.",
      "There's a space inside the key. Copy and paste it again."
    );

  // 값 안에 **또 다른 「이름=」** 이 들어 있으면 막는다.
  //   앞선 안내("이름이 빠졌어요 — 인증키 앞에 KMA_SERVICE_KEY= 를 먼저 써요")를 그대로 따랐는데
  //   원래 줄에 이미 이름(또는 그 오타형)이 있었으면 `KMA_SERVICE_KEY=KMA_SERVICEe_KEY=<키>` 가 된다.
  //   길이·형식 검사만으로는 이게 전부 통과해, **시킨 대로 고쳤더니 통과하며 깨진 값이 저장**됐다.
  //   base64 인증키에도 '=' 가 있지만 그것은 끝의 패딩뿐이라, "영문·숫자·밑줄 뒤에 '='" 형태만 잡는다.
  //   base64 인증키에도 '=' 가 있지만 그것은 **끝의 패딩뿐**이다(표준 base64: A–Z a–z 0–9 + / =).
  //   그래서 "= 뒤에 = 아닌 글자가 오는 자리"만 잡으면 정답 키(…Xyz==)는 건드리지 않는다.
  const eqAt = v.search(/=[^=]/);
  if (eqAt >= 0) {
    const head = v.slice(0, eqAt);
    // "이름을 한 번 더 썼다"는, head가 식별자 문법에 맞다고만 해서 확정할 수 없다 —
    //   base64 인증키(밑줄 없음, A–Z a–z 0–9 + /)도 대부분 이 식별자 검사를 그대로 통과한다.
    //   표준 이름(KMA_SERVICE_KEY)은 반드시 밑줄(_)을 포함하고, 표준 base64에는 밑줄이 없으므로
    //   head에 밑줄이 있을 때만 "이름이 또 들어갔다"로 본다. 그렇지 않고 자리가 값 끝(패딩
    //   자리) 가까이면, 패딩 앞뒤에 낯선 글자 하나가 낀 흔한 오타로 본다 — 이때 head(=학생의
    //   진짜 키 대부분)를 지우라고 하면 안 된다.
    //   ▸ 밑줄만으로는 학생이 이름을 밑줄 없이(KMASERVICEKEY) 그대로 한 번 더 붙여 넣은 경우를
    //     놓친다 — head를 밑줄 없이 대문자로 맞췄을 때 이름과 정확히 같으면(우연히 같은 base64
    //     문자열일 가능성은 사실상 없다) 그것도 "이름을 또 썼다"로 본다.
    const looksLikeDuplicateName =
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(head) &&
      (head.includes("_") || head.toUpperCase() === ENV_VAR_NAME.replace(/_/g, ""));
    if (looksLikeDuplicateName)
      return m(
        `값 자리에 이름이 한 번 더 들어갔어요. 등호(=) 뒤에는 인증키만 남겨요. 잘못된 부분: 「${clip(head)}=…」`,
        `The name appears again in the value. Leave only the key after the equals sign (=). Wrong part: "${clip(head)}=…"`
      );
    const nearPadding = v.length - eqAt <= 4;
    if (nearPadding)
      return m(
        `인증키 끝에 낯선 글자가 있어요. data.go.kr 인증키는 보통 '=='로 끝나요. 잘못된 부분(끝): 「…${clip(v.slice(Math.max(0, v.length - 12)), 12)}」`,
        `There's an unexpected character at the end of the key. Data.go.kr keys usually end in '=='. End of what you typed: "…${clip(v.slice(Math.max(0, v.length - 12)), 12)}"`
      );
    return m(
      "인증키 안에 등호(=)가 들어갔어요. 등호는 이름과 값 사이에 하나만 써요.",
      "There's an equals sign (=) inside the key. Use only one =, between the name and the value."
    );
  }

  if (v.length < ENV_MIN_VALUE_LEN && !ENV_SAMPLE_KEYS.includes(v.toLowerCase()))
    return m(
      `인증키가 너무 짧아요. 일반 인증키(Decoding) 전체를 붙여넣어요.`,
      `That key is too short. Paste the whole general API key (Decoding).`
    );

  return { ok: true, value: v };
}
