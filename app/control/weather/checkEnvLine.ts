import { fullwidthHint } from "@/lib/typedCode";
// ━━━ STEP 1 — .env.local 한 줄 검사기 ━━━
//   학생이 변수 이름과 값을 모두 직접 타이핑한다. 정답 형태는 딱 하나:
//       KMA_SERVICE_KEY=<인증키>
//   ▸ SQL 판서 검사기(checkEduSql)와 같은 엄격성 — 대문자·밑줄·등호 양옆 공백·따옴표·
//     세미콜론까지 본다. 처음 어긋난 지점을 한국어로 짚어 학생이 스스로 고치게 한다.
//   ▸ 값은 이 PC(localStorage)에만 저장되고 네트워크로 나가지 않는다.

export const ENV_VAR_NAME = "KMA_SERVICE_KEY";
/** 인증키로 인정하는 최소 길이 (공백 제거 후) */
const ENV_MIN_VALUE_LEN = 16;

export type EnvCheck =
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
      `아직 비어 있어요. 변수 이름부터 써요 — ${ENV_VAR_NAME}`,
      `It's still empty. Start with the variable name — ${ENV_VAR_NAME}`
    );
  { const fw = fullwidthHint(line); if (fw) return m(fw[0], fw[1]); }

  if (line.startsWith("#"))
    return m(
      "#로 시작하는 줄은 설명(주석)이라 값으로 읽히지 않아요. 아래에 변수 이름부터 써요.",
      "A line starting with # is a comment, so it isn't read as a value. Write the variable name below."
    );

  if (line.includes("\n"))
    return m(
      "오늘은 한 줄만 써요. 줄바꿈 없이 이어서 써 주세요.",
      "Write just one line today — no line breaks."
    );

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
        `이름과 값 사이에 등호(=)가 빠졌어요 — ${ENV_VAR_NAME}=여기에인증키`,
        `The equals sign (=) between the name and the value is missing — ${ENV_VAR_NAME}=yourkeyhere`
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
      `등호(=) 앞에 변수 이름을 써요 — ${ENV_VAR_NAME}`,
      `Write the variable name before the equals sign (=) — ${ENV_VAR_NAME}`
    );

  if (/\s$/.test(name))
    return m(
      "변수 이름과 등호(=) 사이는 붙여 써요. .env 파일은 등호 양옆에 빈칸을 두지 않아요.",
      "Don't put a space between the variable name and the equals sign — .env files have no spaces around =."
    );

  // 셸 습관대로 export 를 붙이는 학생이 있다 — 그냥 두면 이름 안 빈칸/대소문자로 잡혀
  // "이름에 빈칸을 넣지 마세요" 같은 엉뚱한 곳을 짚는다.
  if (/^export\s/i.test(name))
    return m(
      ".env 파일에는 export 를 붙이지 않아요 — 이름부터 바로 써요.",
      ".env files don't use export — start right at the variable name."
    );

  // (줄 맨 앞 들여쓰기는 위 trim() 이 이미 걷어낸다 — 실제 .env 파서도 같으므로
  //  통과시키는 게 맞다. 여기서 다시 짚으면 도달할 수 없는 죽은 가지가 된다.)
  if (/\s/.test(name))
    return m(
      `변수 이름 안에는 빈칸을 넣지 않아요. 두 단어는 밑줄(_)로 이어요 — ${ENV_VAR_NAME}`,
      `No spaces inside a variable name. Join words with an underscore (_) — ${ENV_VAR_NAME}`
    );

  if (name.includes("-"))
    return m(
      `단어는 붙임표(-)가 아니라 밑줄(_)로 이어요 — ${ENV_VAR_NAME}`,
      `Join words with an underscore (_), not a hyphen (-) — ${ENV_VAR_NAME}`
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
      `이름이 빠졌어요 — 인증키 앞에 ${ENV_VAR_NAME}= 를 먼저 써요.`,
      `The name is missing — put ${ENV_VAR_NAME}= in front of the key.`
    );

  // 대소문자만 다른 줄(kma_service_key)은 "전부 대문자로" 가 맞는 안내다.
  //   그러나 **글자 자체가 다른 오타**(KMA_SERVICEe_KEY)는 대문자로 고쳐도 여전히 못 찾으므로,
  //   이름 비교를 먼저 둬서 "한 글자라도 다르면 값을 못 찾아요" 쪽이 나오게 한다.
  //   (전에는 소문자 검사가 먼저라, 오타에 소문자가 하나만 섞여도 엉뚱한 안내가 나갔다)
  if (name.toUpperCase() !== ENV_VAR_NAME)
    return m(
      `weather.js가 찾는 이름은 ${ENV_VAR_NAME}예요. 이름이 한 글자라도 다르면 값을 못 찾아요. 지금 입력: 「${clip(name)}」`,
      `weather.js looks for ${ENV_VAR_NAME}. If even one character differs it can't find the value. You typed: "${clip(name)}"`
    );

  if (/[a-z]/.test(name))
    return m(
      `환경변수 이름은 전부 대문자로 써요. 지금 입력: 「${clip(name)}」`,
      `Environment variable names are written in all caps. You typed: "${clip(name)}"`
    );

  if (name !== ENV_VAR_NAME)
    return m(
      `weather.js가 찾는 이름은 ${ENV_VAR_NAME}예요. 이름이 한 글자라도 다르면 값을 못 찾아요. 지금 입력: 「${clip(name)}」`,
      `weather.js looks for ${ENV_VAR_NAME}. If even one character differs it can't find the value. You typed: "${clip(name)}"`
    );

  // ── 3) 값 ──
  if (/^\s/.test(value))
    return m(
      "등호(=) 뒤도 붙여 써요. .env 파일은 등호 양옆에 빈칸을 두지 않아요.",
      "No space after the equals sign either — .env files have no spaces around =."
    );

  const v = value.trim();

  if (!v)
    return m(
      "등호(=) 뒤에 인증키를 붙여넣어요.",
      "Paste your API key after the equals sign (=)."
    );

  // 세미콜론·따옴표는 **어디에 있든** 막는다. 짝이 맞을 때만 보면(따옴표) 또는 끝만 보면
  //   (세미콜론) 「"Xk9p…yz==」·「;Xk9p…yz==」 같은 반쪽짜리가 그대로 통과해, 방금 가르친
  //   규칙과 정반대인 줄이 저장 카드에 남는다. 인증키(base64)에는 둘 다 들어가지 않는다.
  if (v.includes(";"))
    return m(
      ".env 파일에는 세미콜론(;)을 붙이지 않아요 — 한 줄이 곧 한 값이라 문장 끝 표시가 필요 없어요.",
      ".env files don't use a semicolon (;) — one line is one value, so there's no end-of-statement mark."
    );

  if (/["']/.test(v))
    return m(
      ".env 값에는 따옴표를 쓰지 않아요. 따옴표를 빼고 인증키만 남겨요.",
      "Don't use quotes in .env values. Remove them and leave just the key."
    );

  if (/\s/.test(v))
    return m(
      "인증키 안에 빈칸이 들어갔어요. 복사할 때 앞뒤가 잘렸는지 확인하고 다시 붙여넣어요.",
      "There's a space inside the key. Check that the copy didn't get cut, then paste again."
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
        `값 자리에 이름이 한 번 더 들어갔어요 — 등호(=) 뒤에는 인증키만 남겨요. 지금 입력: 「${clip(head)}=…」`,
        `The name appears again in the value — leave only the key after the equals sign (=). You typed: "${clip(head)}=…"`
      );
    const nearPadding = v.length - eqAt <= 4;
    if (nearPadding)
      return m(
        `인증키 끝(패딩 =) 자리에 낯선 글자가 있어요 — data.go.kr 인증키는 보통 '=='로 끝나요. 지금 입력 끝부분: 「…${clip(v.slice(Math.max(0, v.length - 12)), 12)}」`,
        `There's an unexpected character where the padding (=) should be — data.go.kr keys usually end in '=='. End of what you typed: "…${clip(v.slice(Math.max(0, v.length - 12)), 12)}"`
      );
    return m(
      "인증키 안에 등호(=)가 들어갔어요 — 등호는 이름과 값을 가르는 자리에 하나만 써요. 복사할 때 앞뒤가 섞였는지 확인해요.",
      "There's an equals sign (=) inside the key — the only = belongs between the name and the value. Check that the copy didn't get mixed up."
    );
  }

  if (v.length < ENV_MIN_VALUE_LEN)
    return m(
      `인증키가 너무 짧아요. data.go.kr에서 복사한 일반 인증키(Decoding)를 그대로 붙여넣어 주세요.`,
      `That key looks too short. Please paste the exact general API key (Decoding) you copied from data.go.kr.`
    );

  return { ok: true, value: v };
}
