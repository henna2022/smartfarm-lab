// ━━━ STEP 1 심화(E-1 ②) — 요청 URL 해부 검사기 ━━━
//   화면 위 코드 뷰에 떠 있는 진짜 요청 주소를 학생이 네 부위로 잘라 직접 타이핑한다.
//   판서·활동지에서 끝내지 않고 앱에서 확인받게 하려는 장치라, 다른 검사기와 같은 원칙을 쓴다:
//   처음 어긋난 곳 하나만 짚고, 정답은 절대 알려주지 않는다.
//
//   https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst?serviceKey=…&nx=…&ny=…
//   └프로토콜┘  └────호스트────┘└──────────────경로──────────────┘└─쿼리스트링─
import { type Lang, pick } from "@/lib/lang";
import { normalizeSpaces, fullwidthHint } from "@/lib/typedCode";

export type UrlPartKey = "protocol" | "host" | "path" | "query";

export const URL_PARTS: {
  key: UrlPartKey;
  answer: string;
  label: { ko: string; en: string };
  hint: { ko: string; en: string };
}[] = [
  {
    key: "protocol",
    answer: "https",
    label: { ko: "① 프로토콜", en: "① Protocol" },
    hint: {
      ko: "주소 맨 앞, :// 앞까지의 이름",
      en: "The name at the very front, before ://",
    },
  },
  {
    key: "host",
    answer: "apis.data.go.kr",
    label: { ko: "② 호스트", en: "② Host" },
    hint: {
      ko: ":// 다음부터 첫 / 앞까지 — 어느 컴퓨터에 묻는지",
      en: "From :// up to the first / — which computer you're asking",
    },
  },
  {
    key: "path",
    answer: "getUltraSrtNcst",
    label: { ko: "③ 경로의 마지막 조각", en: "③ Last piece of the path" },
    hint: {
      ko: "그 컴퓨터에게 '무엇을' 요청하는지가 적힌 조각",
      en: "The piece that says what you're asking that computer for",
    },
  },
  {
    key: "query",
    answer: "?",
    label: { ko: "④ 쿼리스트링을 여는 글자", en: "④ The character that opens the query string" },
    hint: {
      ko: "여기서부터가 주문서 — 값과 값은 & 로 잇는다",
      en: "The order form starts here — values are joined with &",
    },
  },
];

export type UrlPartCheck = { ok: true } | { ok: false; ko: string; en: string };

export function checkUrlPart(key: UrlPartKey, raw: string, lang: Lang): UrlPartCheck {
  const bad = (ko: string, en: string): UrlPartCheck => ({ ok: false, ko: pick(lang, ko, en), en });
  const s = normalizeSpaces(raw).trim();
  const spec = URL_PARTS.find((p) => p.key === key);
  if (!spec) return bad("알 수 없는 부위예요.", "Unknown part.");
  if (!s)
    return bad("위 코드 뷰의 주소를 보고 이 칸을 채워요.", "Look at the URL in the code view above and fill this in.");
  { const fw = fullwidthHint(s); if (fw) return bad(fw[0], fw[1]); }
  if (s === spec.answer) return { ok: true };

  // 코드 뷰에는 주소가 문자열 리터럴로 떠 있어(따옴표 포함) 그대로 옮겨 적는 학생이 많다.
  // 그러면 "그대로 옮겨 써요"라는, 학생이 방금 한 일을 다시 시키는 자기부정 안내가 나간다.
  const unquoted = s.replace(/^["'`]+/, "").replace(/["'`]+$/, "");
  if (unquoted !== s && unquoted === spec.answer)
    return bad(
      "따옴표는 코드가 글자를 감싸는 표시예요 — 주소에는 들어가지 않아요. 따옴표를 빼고 안쪽만 써요.",
      "The quotes are how code wraps text — they aren't part of the address. Drop them and write just what's inside."
    );

  const lower = s.toLowerCase();
  const ans = spec.answer;

  if (key === "protocol") {
    if (lower === "http")
      return bad(
        "s 한 글자가 빠졌어요 — 이 주소는 암호화된 쪽이에요.",
        "One letter is missing — this address is the encrypted one."
      );
    if (lower.startsWith("http") && s.includes("/"))
      return bad(
        "이름만 써요 — :// 는 프로토콜 이름에 들어가지 않아요.",
        "Write just the name — :// isn't part of the protocol name."
      );
    if (s.endsWith(":"))
      return bad("콜론(:)은 빼고 이름만 써요.", "Leave out the colon (:) — just the name.");
    if (lower === ans)
      return bad("주소는 전부 소문자로 써요.", "Web addresses are written all in lowercase.");
    return bad(
      "주소 맨 앞, :// 앞까지를 그대로 옮겨 써요.",
      "Copy exactly what's at the very front, before ://."
    );
  }

  if (key === "host") {
    if (s.includes("://"))
      return bad(
        "호스트는 :// 다음부터예요 — 프로토콜은 빼고 써요.",
        "The host starts after :// — leave the protocol out."
      );
    if (s.includes("/"))
      return bad(
        "호스트는 첫 슬래시(/) 앞까지예요 — 그 뒤는 경로예요.",
        "The host ends at the first slash (/) — what follows is the path."
      );
    if (lower === ans)
      return bad("주소는 전부 소문자로 써요.", "Web addresses are written all in lowercase.");
    if (s.endsWith("."))
      return bad("마지막 점(.)은 주소에 들어가지 않아요.", "The trailing dot (.) isn't part of the address.");
    return bad(
      ":// 다음부터 첫 / 앞까지를 그대로 옮겨 써요.",
      "Copy exactly what runs from :// to the first /."
    );
  }

  if (key === "path") {
    if (s.includes("?"))
      return bad(
        "물음표(?)부터는 쿼리스트링이에요 — 경로가 아니에요.",
        "Everything from the question mark (?) is the query string — not the path."
      );
    if (s.includes("/"))
      return bad(
        "마지막 조각 하나만 써요 — 마지막 슬래시(/) 뒤의 글자예요.",
        "Write only the last piece — what comes after the final slash (/)."
      );
    if (lower === ans.toLowerCase()) {
      if (s === ans.toLowerCase() || s === ans.toUpperCase())
        return bad(
          "이 조각은 앞의 프로토콜·호스트와 달리 대소문자를 구분해요 — 위 코드 뷰의 글자 그대로(대문자도 그대로) 옮겨 써요.",
          "Unlike the protocol and host, this piece is case-sensitive — copy it exactly as shown in the code view, capital letters included."
        );
      return bad(
        "대문자와 소문자 위치가 코드 뷰와 달라요 — 위 코드 뷰의 글자 그대로 옮겨 써요.",
        "The upper/lower case doesn't match the code view — copy it exactly as it appears there."
      );
    }
    return bad(
      "경로의 마지막 슬래시(/) 뒤 글자를 그대로 옮겨 써요.",
      "Copy exactly what comes after the final slash (/) in the path."
    );
  }

  // query
  if (s === "&")
    return bad(
      "&는 값과 값을 잇는 글자예요 — 쿼리스트링을 여는 글자는 따로 있어요.",
      "& joins one value to the next — a different character opens the query string."
    );
  if (s.startsWith("?"))
    return bad(
      "여는 글자 한 개만 써요.",
      "Write just the single opening character."
    );
  return bad(
    "경로가 끝나고 주문서가 시작되는 자리의 글자 한 개예요.",
    "It's the single character where the path ends and the order form begins."
  );
}
