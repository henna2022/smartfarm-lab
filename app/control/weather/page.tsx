"use client";

// ━━━ STEP 1 — 공공데이터 날씨 연결 (진짜 기상청 API 호출, PC 레이아웃) ━━━
// 학생은 data.go.kr에서 인증키를 발급받고, .env.local 파일을 직접 만들어 변수 이름과
// 값을 손으로 타이핑한다(checkEnvLine이 대문자·밑줄·등호·따옴표까지 엄격히 본다).
// 그 값은 이 PC(방별 localStorage)에만 저장되고 네트워크로 전송하지 않는다.
// 실제 기상청 호출은 서버 프록시 /api/kma가 수행한다(CORS 우회).
// ⚠ 학생 화면 문구 원칙: '연습이라', '진짜 값은 따로 있다' 류의 김 빼는 표현을 쓰지 않는다.
//    교사가 질문을 받으면 사실대로 답하도록 교사용 자료(교안·강사 가이드)에만 적어 둔다.
import { useEffect, useRef, useState } from "react";
import {
  CloudSun,
  Landmark,
  KeyRound,
  Link2,
  CircleCheckBig,
  TriangleAlert,
  Lock,
  LockOpen,
  MapPin,
  FlaskConical,
  Play,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  useRoom,
  useRoomState,
  insertWeather,
  activateStation,
  deactivateStation,
  safeGet,
  safeSet,
  safeRemove,
  wizardKey,
} from "@/lib/sim";
import {
  StationTitle,
  ConceptCard,
  StepTitle,
  CodeView,
  SupabasePanel,
  DoneNote,
  TroubleFold,
  Term,
  useRequireRoom,
  SkipNote,
} from "../shared";
import { StepWizard, type WizardSubStep } from "../stepWizard";
import { StationShell } from "../stationShell";
import { REGION_EN, SKY_EN, SkyIcon } from "../displayMaps";
import { type Lang, pick, useLang, fmtTime } from "@/lib/lang";
import { checkEnvLine, ENV_VAR_NAME } from "./checkEnvLine";
import { URL_PARTS, checkUrlPart, type UrlPartKey } from "./urlAnatomy";
import { useTestAnswers, useTestFill } from "@/lib/testMode";

// 위치 권한이 없을 때 쓰는 대표 지역의 기상청 격자(nx, ny) + 체험 모드용 지역 편차
//   기준 기온을 여름값으로 박아두면 겨울에 이 수업을 다시 열었을 때 체험 모드가
//   26°C를 내놓는다. 달별 평년 기온에 지역 편차를 더해 만든다.
const REGIONS = [
  { name: "서울", nx: 60, ny: 127, offset: -1, skies: ["맑음", "구름"] },
  // 양평 — 양평교육청 협업 지역. 격자는 양평군청(37.4917, 127.4875)을 위 dfs_xy_conv 로 변환한 값.
  //   서울 바로 옆이라 "가까운 두 곳도 기온이 다르다"를 보여 주는 짝이 된다.
  { name: "양평", nx: 69, ny: 125, offset: -2, skies: ["맑음", "구름"] },
  { name: "광주", nx: 58, ny: 74, offset: 2, skies: ["구름", "비"] },
  { name: "부산", nx: 98, ny: 76, offset: -2, skies: ["맑음", "구름"] },
  { name: "제주", nx: 52, ny: 38, offset: 0, skies: ["비", "구름"] },
];
// 1~12월 대략적인 평년 기온 (체험 모드 전용 — 실제 값은 언제나 기상청에서 받아온다)
const MONTH_BASE_TEMP = [1, 3, 8, 15, 20, 24, 27, 28, 24, 17, 10, 3];
const simBaseTemp = (region: (typeof REGIONS)[number]) =>
  MONTH_BASE_TEMP[new Date().getMonth()] + region.offset;

const keyStorage = (room: string) => `dg_kma_key:${room}`;
const DATA_GO_KR_URL = "https://www.data.go.kr/data/15084084/openapi.do";

// 🪪 data.go.kr 인증키 발급 실제 절차 ('26-09 개편 화면 기준. 승인이 즉시 나므로 간소화하지 않고 그대로 안내)
//   같은 순서의 화면 캡처는 덱 보강 슬라이드 7-a(deck/assets/img/datago-*.png)에 있다.
const KEY_STEPS: { title: Record<Lang, string>; desc: Record<Lang, string> }[] = [
  {
    title: {
      ko: "data.go.kr 접속 → 오른쪽 위 [로그인] (계정이 없으면 [회원가입])",
      en: "Go to data.go.kr → [Log in] at the top right (or [Sign up] first)",
    },
    desc: {
      ko: "로그인 방식은 간편인증(네이버·카카오 등)이 가장 빨라요. 회원가입 때 쓴 방식으로 들어가요.",
      en: "Simple auth (Naver, Kakao, etc.) is the fastest way in. Use whatever method you signed up with.",
    },
  },
  {
    title: {
      ko: "첫 화면 검색창에 ‘기상청_단기예보 조회서비스’ 붙여넣기",
      en: "Paste “기상청_단기예보 조회서비스” into the search box on the home page",
    },
    desc: {
      ko: "결과 화면에서 [오픈 API] 탭을 보면 맨 위에 「기상청_단기예보 조회서비스」가 있어요.",
      en: "On the results page, open the [Open API] tab. “기상청_단기예보 조회서비스” is the first item.",
    },
  },
  {
    title: {
      ko: "[활용신청] → 활용목적 고르고 라이선스 동의 → 신청",
      en: "[Apply to use] → pick a purpose, agree to the license → apply",
    },
    desc: {
      ko: "목록의 [활용신청] 버튼이나, 이름을 눌러 들어간 상세 화면 아래 [활용신청]을 눌러요. 활용목적은 ‘웹 사이트 개발’이면 돼요. 신청하면 즉시 자동 승인이에요.",
      en: "Use the [Apply to use] button in the list, or the one under the summary on the detail page. “Website development” is fine as the purpose. Approval is automatic and instant.",
    },
  },
  {
    title: {
      ko: "마이페이지 → 데이터활용 → Open API → 활용신청 현황 → 일반 인증키(Decoding) 복사",
      en: "My Page → Data Use → Open API → My applications → copy the general key (Decoding)",
    },
    desc: {
      ko: "신청 뒤 몇 초~1분이면 보여요. 방금 신청한 서비스를 누르면 일반 인증키가 Encoding·Decoding 두 줄로 나와요. Decoding 줄을 복사해요.",
      en: "It shows up a few seconds to a minute after applying. Open the service you just applied for: the general key has two lines, Encoding and Decoding. Copy the Decoding one.",
    },
  },
  {
    title: {
      ko: "다음 화면에서 .env.local 파일을 만들고 이름·값 쓰기",
      en: "Create the .env.local file on the next screen and write the name and value",
    },
    desc: {
      ko: "다음 단계 「.env.local 파일 만들기」에서 변수 이름을 직접 타이핑하고, 복사한 일반 인증키(Decoding)를 값으로 넣어요.",
      en: "On the next step, “Create the .env.local file,” type the variable name yourself and put the general API key (Decoding) you copied as its value.",
    },
  },
];

// 서버(/api/kma)가 돌려주는 data.error 코드 → en 문구. ko는 서버가 준 data.friendly를
// 그대로 쓰고(혹은 클라이언트 전용 오류는 아래 ko 문구를 그대로), en만 이 표로 매핑한다.
const ERROR_EN: Record<string, string> = {
  NO_SERVER_KEY:
    "The server doesn't have a KMA API key set up right now. Please continue in 🧪 practice mode.",
  RATE_LIMITED: "Too many requests. Please wait a moment and try again.",
  NO_LOCATION: "A location (lat, lon) or grid (nx, ny) is required.",
  OUT_OF_RANGE:
    "KMA observations are only available inside Korea. Please pick a region below.",
  UPSTREAM_REJECTED:
    "Couldn't get real weather from KMA right now. Try again in a moment, or continue in 🧪 practice mode.",
  BAD_RESPONSE:
    "Couldn't get real weather from KMA right now. Try again in a moment, or continue in 🧪 practice mode.",
  UPSTREAM_ERROR:
    "Couldn't get real weather from KMA right now. Try again in a moment, or continue in 🧪 practice mode.",
  NO_DATA:
    "There's no live data for this location yet. Try again shortly, or continue in 🧪 practice mode.",
  FETCH_FAILED:
    "Couldn't get real weather from KMA right now. Try again in a moment, or continue in 🧪 practice mode.",
  GEO_UNSUPPORTED: "This browser doesn't support location. Pick a region button instead.",
  GEO_DENIED:
    "Couldn't get location permission. You can still get real weather by picking a region.",
  NETWORK_ERROR:
    "A network error kept us from reaching KMA. Please check your internet connection.",
  // 응답이 오지 않아 클라이언트가 끊은 자리 — 네트워크가 죽은 것과는 할 일이 다르다
  TIMEOUT:
    "KMA is taking too long to answer. Try a region button, and if that doesn't work either, continue in practice mode below.",
  DEFAULT: "The KMA call failed. Please try again in a moment.",
};

// 오류 상태 — ko는 서버 friendly(혹은 클라이언트 문구)를 그대로 보관하고, en은 code로
// ERROR_EN에서 찾는다(없으면 DEFAULT).
type ErrorInfo = { code: string; ko: string };
function errorText(err: ErrorInfo, lang: Lang): string {
  return lang === "en" ? ERROR_EN[err.code] ?? ERROR_EN.DEFAULT : err.ko;
}

// ━━━ ① VSCode풍 편집기 — 코드 한 줄 (줄 번호 + 구문 강조) ━━━
//   ▸ 외부 편집기 라이브러리 없이 마크업/Tailwind로만 구성.
//   ▸ 다크 배경(#0f172a) 위 텍스트 색은 전부 대비 4.5:1 이상을 쓴다.
function EditorLine({ n, children }: { n: number; children?: React.ReactNode }) {
  return (
    <div className="flex items-start min-w-max max-sm:min-w-0">
      <span
        aria-hidden="true"
        className="w-10 max-sm:w-7 shrink-0 pr-3 max-sm:pr-2 text-right text-[#94a3b8] select-none"
      >
        {n}
      </span>
      {/* 좁은 화면에서는 줄을 감싼다 — 이 화면의 과제가 「노란 글자(변수 이름)를 찾아
          읽는 것」인데, 가로로 흘리면 그 이름의 꼬리가 잘려 나간다 */}
      <div className="flex items-center whitespace-pre pr-4 max-sm:flex-wrap max-sm:whitespace-pre-wrap max-sm:break-all">
        {children ?? " "}
      </div>
    </div>
  );
}

// ━━━ F2(심화 · E-1 ②) 요청 URL 해부 셀 ━━━
//   위 코드 뷰에 떠 있는 진짜 요청 주소를 네 부위로 잘라 학생이 직접 타이핑한다.
//   판서·활동지에서 끝내지 않고 여기서 확인받는다 — 검사 규칙은 urlAnatomy.ts 에 있다.
//   통과한 칸은 방별 localStorage 에 남아 새로고침해도 다시 치지 않는다.
function UrlAnatomyCell({ room, lang }: { room: string; lang: Lang }) {
  const storeKey = `dg_urlparts:${room}`;
  const [done, setDone] = useState<UrlPartKey[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState<Record<string, string | null>>({});
  const ta = useTestAnswers();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 그 방의 저장분을 다시 읽어 오는 의도된 1회 실행
    setDone(() => {
      try {
        const raw = safeGet(storeKey);
        const arr: unknown = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? (arr as UrlPartKey[]) : [];
      } catch {
        return [];
      }
    });
    setDraft({});
    setErr({});
  }, [storeKey]);

  // 테스트 모드 정답 채우기 — 네 칸을 한 번에 채운다. 위 방 전환 효과 뒤에 두어야
  // 한다(먼저면 방 전환 효과가 setDraft({})로 방금 채운 값을 지워 버린다).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 정답이 채워지거나 지워질 때만 반응한다(타이핑 중에는 발동하지 않는다)
    setDraft((d) =>
      Object.fromEntries(
        URL_PARTS.map((p) => {
          const a = ta?.[`weather.url.${p.key}`];
          const cur = d[p.key] ?? "";
          return [p.key, a !== undefined ? cur || a : cur === p.answer ? "" : cur];
        })
      )
    );
  }, [ta, storeKey]);

  const check = (key: UrlPartKey) => {
    const res = checkUrlPart(key, draft[key] ?? "", lang);
    if (!res.ok) {
      setErr((e) => ({ ...e, [key]: res.ko }));
      return;
    }
    setErr((e) => ({ ...e, [key]: null }));
    setDone((d) => {
      const next = d.includes(key) ? d : [...d, key];
      safeSet(storeKey, JSON.stringify(next));
      return next;
    });
  };

  const allDone = done.length === URL_PARTS.length;

  return (
    <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
      <h3 className="text-base font-extrabold mb-1 flex items-center gap-1.5">
        <FlaskConical className="w-4 h-4 text-g1 shrink-0" />
        {pick(lang, "한 걸음 더: 요청 URL 해부 (심화 · 전원)", "One step further: dissect the request URL (advanced · everyone)")}
      </h3>
      <SkipNote />
      <p className="text-sm text-txt2 mb-3 leading-relaxed">
        {pick(
          lang,
          "이 화면의 코드 뷰에 떠 있는 주소를 보고 네 부위를 직접 잘라 써요. 대학에서는 이 형식을 REST API라고 불러요.",
          "Look at the URL shown in this screen's code view and cut it into four parts yourself. In university this format is called a REST API."
        )}
      </p>
      <ul className="space-y-2.5">
        {URL_PARTS.map((p) => {
          const ok = done.includes(p.key);
          return (
            <li key={p.key} className="rounded-xl border border-brd bg-bg-main px-3.5 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="text-xs font-extrabold text-txt2 w-full sm:w-52 shrink-0">
                  {p.label[lang]}
                  <span className="block font-normal text-txt3 mt-0.5">{p.hint[lang]}</span>
                </span>
                {ok ? (
                  <span className="inline-flex items-center gap-1.5 text-sm font-mono font-bold text-g1">
                    <CircleCheckBig className="w-4 h-4 shrink-0" />
                    {p.answer}
                  </span>
                ) : (
                  <>
                    <label htmlFor={`urlpart-${p.key}`} className="sr-only">
                      {p.label[lang]}
                    </label>
                    <input
                      id={`urlpart-${p.key}`}
                      value={draft[p.key] ?? ""}
                      onChange={(e) => setDraft((d) => ({ ...d, [p.key]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") check(p.key);
                      }}
                      autoComplete="off"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      className="flex-1 min-w-40 text-sm font-mono bg-bg-card border border-brd rounded-lg px-3 py-2 focus:border-g3 focus:outline-none"
                    />
                    <button
                      onClick={() => check(p.key)}
                      className="text-xs font-extrabold rounded-lg px-3.5 py-2 bg-g1 text-white transition active:scale-[0.98] shrink-0"
                    >
                      {pick(lang, "확인", "Check")}
                    </button>
                  </>
                )}
              </div>
              {err[p.key] && (
                <p role="alert" className="text-xs font-bold text-red mt-2">
                  {err[p.key]}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs font-bold text-txt2 mt-3">
        {pick(lang, `찾은 부위 ${done.length}/4`, `Parts found ${done.length}/4`)}
        {allDone && (
          <span className="ml-2 font-normal text-g1">
            {pick(
              lang,
              "주소 하나가 이렇게 네 부위로 나뉘어요. 어디에, 무엇을, 어떤 조건으로.",
              "One address splits into four parts: where, what, and with which conditions."
            )}
          </span>
        )}
      </p>
    </div>
  );
}

type Phase = "idle" | "locating" | "fetching" | "sim";

// 기상청 호출 클라이언트 상한 — 서버 프록시가 응답하지 않는 구간까지 덮는다
const KMA_CLIENT_TIMEOUT_MS = 20_000;

export default function WeatherStationPage() {
  const lang = useLang();
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);
  const active = state.stations.weather.active;

  const ta = useTestAnswers();
  const [apiKey, setApiKey] = useState(""); // 저장된 인증키 (방별 localStorage, 네트워크 전송 안 함)
  const [keyDraft, setKeyDraft] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [keyChecking, setKeyChecking] = useState(false); // "인증키 확인 중…" 잠금 해제 연출
  const [keyError, setKeyError] = useState<string | null>(null); // 로컬 형식 검사 실패 안내
  // 저장 성공 시 입력칸이 사라지며 포커스가 body 로 떨어지지 않도록, 저장 카드의
  // 유일한 컨트롤(「다시 쓰기」)로 옮겨 준다. saveKey는 setTimeout 안에서 editingKey를
  // 바꾸므로(React 이벤트 핸들러 밖) 그 setState의 커밋이 requestAnimationFrame보다
  // 먼저 끝난다는 보장이 없다(실측으로 확인 — rAF가 먼저 돌면 버튼이 아직 없어 조용히
  // 실패하고 포커스가 body에 남는다). 커밋 이후 실행이 보장되는 useEffect에서 옮긴다.
  const rewriteBtnRef = useRef<HTMLButtonElement | null>(null);
  const justSavedKeyRef = useRef(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [errorMsg, setErrorMsg] = useState<ErrorInfo | null>(null);
  const [showRegions, setShowRegions] = useState(false);
  const [selRegion, setSelRegion] = useState(REGIONS[0]);
  const [lastGrid, setLastGrid] = useState<{ nx: number; ny: number } | null>(null);
  // F1: 응답 원문 보기 — 가장 최근 호출의 기상청 원문 item 배열(접기 토글로 표시)
  const [lastRawItems, setLastRawItems] = useState<{ category: string; obsrValue: string }[] | null>(
    null
  );
  const [showRaw, setShowRaw] = useState(false);
  // F1(심화 · E-1 ③) — 마지막 호출의 응답 상태 번호. 웹의 답장에는 번호가 붙는다는 것을
  //   말로만 하지 않고 학생이 자기 화면에서 실제 번호를 보게 한다.
  const [lastStatus, setLastStatus] = useState<number | null>(null);

  // 방이 바뀌면 그 방의 저장된 키를 불러온다 (새로고침해도 재입력 불필요)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 외부 저장소(localStorage/메모리 폴백)에서 키를 다시 읽어 동기화하는 의도된 1회 실행, 크로스탭 변경은 아래 storage 리스너가 처리
    setApiKey(safeGet(keyStorage(room)) ?? "");
    setKeyDraft("");
    setEditingKey(false);
    setKeyChecking(false);
    setKeyError(null);
    setErrorMsg(null);
  }, [room]);

  // 테스트 모드 정답 채우기 — 반드시 위 방 전환 효과 뒤에 둔다. 허브에서 테스트 모드를
  // 켠 뒤 Link로 이 화면에 들어오면(page.goto가 아니다) 정답이 이미 있는 채로 마운트되므로
  // 순서가 뒤바뀌면 방 전환 효과의 setKeyDraft("")가 방금 채운 값을 지워 버린다.
  useTestFill(keyDraft, setKeyDraft, ta?.["weather.envLine"]);

  // saveKey의 setTimeout은 클릭 시점 클로저의 ta를 그대로 쓰면 안 된다 — 그 1초 사이
  // 「채운 정답 지우기」・「테스트 모드 끄기」가 눌려 ta가 null이 돼도(useTestFill이
  // keyDraft를 이미 비웠어도) 타임아웃이 옛 ta로 답을 다시 채워 넣는다. ref로 항상
  // 지금 값을 읽는다.
  const taRef = useRef(ta);
  useEffect(() => {
    taRef.current = ta;
  }, [ta]);

  // 다른 탭에서 이 방의 키가 삭제/변경되면(예: 허브의 "이 방 초기화") 즉시 다시 읽어 잠금 상태로 복귀
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== keyStorage(room)) return;
      setApiKey(e.newValue ?? "");
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [room]);

  const busy = phase === "locating" || phase === "fetching" || phase === "sim";
  // 체험 데이터로 받아온 방인지 — 표식이 없으면 학생은 시뮬레이션 값을 실제 관측으로 읽고,
  //   활동지의 「창밖과 비교」·지역 비교 칸을 그 값으로 채운다.
  const simKey = `dg_wxsim:${room}`;
  const [usedSim, setUsedSim] = useState(false);
  // 하늘 상태가 예보 실패로 「맑음」으로 채워졌는가 (관측이 아니라 빈칸 메우기다)
  const [skyEstimated, setSkyEstimated] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 그 방의 저장분을 다시 읽어 오는 의도된 1회 실행
    setUsedSim(safeGet(simKey) === "1");
  }, [simKey]);
  const keyMasked = apiKey ? `${apiKey.slice(0, 6)}…${apiKey.slice(-4)}` : null;

  // editingKey가 실제로 false로 커밋된 뒤(=저장 카드가 렌더된 뒤)에만, 그리고 방금 저장이
  // 성공했을 때만(다른 경로로 editingKey가 false가 될 때는 건드리지 않도록) 포커스를 옮긴다.
  useEffect(() => {
    if (!justSavedKeyRef.current || editingKey) return;
    justSavedKeyRef.current = false;
    rewriteBtnRef.current?.focus();
  }, [editingKey]);

  // 🔑 .env.local 한 줄 저장 = 잠금 해제.
  //   ▸ checkEnvLine이 변수 이름(대문자·밑줄)·등호 양옆 공백·따옴표·세미콜론·값 길이를
  //     차례로 보고, 처음 어긋난 지점을 한국어로 짚는다. 학생이 스스로 고치는 루프.
  //   ▸ 통과한 값은 방별 localStorage에만 저장하고 네트워크로 전송하지 않는다.
  const saveKey = () => {
    const res = checkEnvLine(keyDraft);
    if (!res.ok) {
      setKeyError(pick(lang, res.ko, res.en));
      return;
    }
    setKeyError(null);
    setKeyChecking(true);
    // 약 1초 "저장하는 중…" 연출 후 카드 ③이 살아난다.
    setTimeout(() => {
      safeSet(keyStorage(room), res.value);
      setApiKey(res.value);
      setKeyDraft(taRef.current?.["weather.envLine"] ?? "");
      justSavedKeyRef.current = true; // 입력칸이 disabled→언마운트되며 잃은 포커스를 위 useEffect가 되돌려준다
      setEditingKey(false);
      setKeyChecking(false);
      setErrorMsg(null);
    }, 1000);
  };

  // 실제 기상청 호출 (서버 프록시 /api/kma 경유 — CORS 우회)
  const callKma = async (
    params: { lat: number; lon: number } | { nx: number; ny: number },
    regionName: string | null
  ) => {
    setPhase("fetching");
    setErrorMsg(null);
    // 브라우저↔서버 구간이 멈추면(캡티브 포털·프록시) 서버 쪽 상한이 소용없다 —
    //   기다리는 동안 지역 버튼·체험 모드 버튼까지 전부 잠기므로(busy) 여기서 끊어 준다.
    const ac = new AbortController();
    const killer = setTimeout(() => ac.abort(), KMA_CLIENT_TIMEOUT_MS);
    try {
      // 학생 키는 보내지 않는다 — 실제 호출은 서버 프록시가 서버 키로 수행한다.
      const res = await fetch("/api/kma", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...params }),
        signal: ac.signal,
      });
      const data = await res.json().catch(() => null);
      setLastStatus(res.status);
      if (!res.ok || !data || data.error) {
        const code = typeof data?.error === "string" ? data.error : "DEFAULT";
        const ko =
          typeof data?.friendly === "string"
            ? data.friendly
            : "기상청 호출에 실패했어요. 잠시 후 다시 시도해 주세요.";
        setErrorMsg({ code, ko });
        setShowRegions(true);
        setPhase("idle");
        return;
      }
      safeRemove(simKey); // 진짜 호출이 성공했다 — 체험 표식은 걷는다
      setUsedSim(false);
      setLastGrid({ nx: data.nx, ny: data.ny });
      setLastRawItems(Array.isArray(data.items) ? data.items : null);

      // 위치 기반이면 역지오코딩으로 지역명 시도 (실패해도 "내 위치"로 진행)
      let region = regionName;
      if (!region && "lat" in params) {
        // 지역명은 없어도 흐름이 이어지는 값이다 — 여기서 오래 기다리면 기상청 응답을
        //   이미 받아 둔 채로 화면만 잠겨 있게 된다. 4초에 끊고 「내 위치」로 진행한다.
        const nameAbort = new AbortController();
        const nameTimer = setTimeout(() => nameAbort.abort(), 4000);
        try {
          // 좌표는 **소수 2자리로 뭉개서** 보낸다(약 1.1km). 라우트가 상류에 보낼 때 어차피
          //   반올림하는 값이라 지역명은 그대로 나오고, 학생의 원좌표가 주소 쿼리와 접근
          //   기록에 그대로 남지 않는다.
          const q = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
          const g = await fetch(`/api/geocode?lat=${q(params.lat)}&lon=${q(params.lon)}`, {
            signal: nameAbort.signal,
          }).then((r) => r.json());
          if (typeof g?.name === "string" && g.name) region = g.name;
        } catch {
          /* 아래 기본값 사용 */
        } finally {
          clearTimeout(nameTimer);
        }
      }
      region ||= "내 위치";

      const temp = typeof data.temp === "number" ? data.temp : Number(data.temp);
      const sky = typeof data.sky === "string" && data.sky ? data.sky : "맑음";
      // 하늘 상태를 예보에서 못 받아 「비 안 옴」만 아는 경우 — 값은 그대로 쓰되 그 사실을 화면이 말한다
      setSkyEstimated(data.skyEstimated === true);
      insertWeather(room, { region, temp, sky });
      activateStation(room, "weather", { region, temp, sky });
      // 첫 호출이 끝나면 지역 버튼을 펼쳐 둔다 — 활동지·슬라이드·교사 대본이 전원에게
      // "다섯 지역을 눌러 비교하라"고 시키는데, 접혀 있으면 위치 호출에 성공한 학생은
      // 그 버튼을 끝내 못 본다(펼침이 실패 경로에서만 켜졌다).
      setShowRegions(true);
      setPhase("idle");
    } catch (e) {
      const timedOut = e instanceof DOMException && e.name === "AbortError";
      setErrorMsg({
        code: timedOut ? "TIMEOUT" : "NETWORK_ERROR",
        ko: timedOut
          ? "기상청 응답이 너무 오래 걸려요. 지역 버튼으로 다시 해 보고, 그래도 안 되면 아래 「체험 모드로 진행」으로 이어가세요."
          : "네트워크 오류로 기상청에 닿지 못했어요. 인터넷 연결을 확인해 주세요.",
      });
      setShowRegions(true);
      setPhase("idle");
    } finally {
      clearTimeout(killer);
    }
  };

  // 📍 내 위치 → 위경도 → 격자 변환(서버) → 실제 호출
  const fetchMyLocation = () => {
    setErrorMsg(null);
    if (!("geolocation" in navigator)) {
      setErrorMsg({
        code: "GEO_UNSUPPORTED",
        ko: "이 브라우저는 위치 기능을 지원하지 않아요. 지역 버튼으로 골라 주세요.",
      });
      setShowRegions(true);
      return;
    }
    setPhase("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => callKma({ lat: pos.coords.latitude, lon: pos.coords.longitude }, null),
      () => {
        setPhase("idle");
        setErrorMsg({
          code: "GEO_DENIED",
          ko: "위치 권한을 얻지 못했어요. 지역 버튼으로 골라도 진짜 날씨를 받아올 수 있어요.",
        });
        setShowRegions(true);
      },
      { timeout: 8000, maximumAge: 60000 }
    );
  };

  // 지역 버튼: 키가 있으면 그 지역 격자로 실제 호출, 없으면 체험 모드용 선택만
  const fetchByRegion = (r: (typeof REGIONS)[number]) => {
    setSelRegion(r);
    if (apiKey) callKma({ nx: r.nx, ny: r.ny }, r.name);
  };

  // 🧪 체험 모드 — 기존 시뮬레이션 로직 (키·네트워크 문제로 수업이 멈추지 않게)
  const runSim = () => {
    setPhase("sim");
    setErrorMsg(null);
    setTimeout(() => {
      const r = selRegion;
      const sky = r.skies[Math.floor(Math.random() * r.skies.length)];
      setSkyEstimated(false);
      const temp = +(simBaseTemp(r) + (Math.random() * 4 - 2)).toFixed(1);
      insertWeather(room, { region: r.name, temp, sky });
      activateStation(room, "weather", { region: r.name, temp, sky });
      safeSet(simKey, "1");
      setUsedSim(true);
      setPhase("idle");
    }, 1100);
  };

  const latest = state.weather_cache[state.weather_cache.length - 1];

  // ━━━ 세부 단계 구성 — 한 화면에 하나씩 (StepWizard) ━━━
  const steps: WizardSubStep[] = [
    // ── ① 인증키 발급 절차 ──
    {
      key: "guide",
      label: pick(lang, "발급 절차", "Get a key"),
      title: pick(lang, "인증키 발급받기", "Get your API key"),
      sub: pick(
        lang,
        "공공데이터포털(data.go.kr)에서 기상청 인증키를 발급받아요",
        "Get a KMA API key from the Public Data Portal (data.go.kr)"
      ),
      content: (
        <div className="space-y-5 max-w-3xl">
          <ConceptCard
            emoji={<Landmark className="w-5 h-5 text-g1" />}
            title={pick(lang, "이번엔 진짜 공공데이터예요!", "This time it's real public data!")}
          >
            {pick(
              lang,
              <>
                날씨·미세먼지 같은 정보는{" "}
                <Term
                  word="공공데이터"
                  desc="나라가 국민 누구나 쓸 수 있게 무료로 공개하는 정보예요. 날씨, 미세먼지가 대표적이에요."
                />
                로 <b>정부가 무료로 공개</b>해요(data.go.kr). 단, 누가 쓰는지 확인하려고{" "}
                <Term
                  word="인증키"
                  desc="공공데이터를 쓰려는 사람이 누구인지 확인하는 출입증 같은 거예요."
                />
                (출입증)가 필요해요. 이 화면은 시뮬레이션이 아니라{" "}
                <b>진짜 기상청 서버</b>에 지금 이 순간의 날씨를 물어봅니다.
              </>,
              <>
                Information like weather and fine dust is released by the{" "}
                <b>government for free</b> as{" "}
                <Term
                  word="public data"
                  desc="Information the government releases for free so any citizen can use it. Weather and fine dust are common examples."
                />{" "}
                (data.go.kr). But to check who&apos;s using it, you need an{" "}
                <Term
                  word="API key"
                  desc="Like an ID card that confirms who's using the public data."
                />{" "}
                (an ID card). This screen isn&apos;t a simulation. It asks the{" "}
                <b>real KMA server</b> for the weather right now, this very moment.
              </>
            )}
          </ConceptCard>

          {/* 🪪 발급 실제 절차 — 번호 배지 카드 */}
          <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
            <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-g1 mb-3">
              <KeyRound className="w-4 h-4 shrink-0" />
              {pick(lang, "인증키 발급 방법 (2분)", "How to get an API key (2 min)")}
            </p>
            <ol className="space-y-3">
              {KEY_STEPS.map((s, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="shrink-0 mt-0.5 w-5 h-5 rounded-full bg-g1 text-white text-[11px] font-extrabold flex items-center justify-center">
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-txt leading-snug">{s.title[lang]}</p>
                    <p className="text-xs text-txt2 leading-relaxed mt-0.5">{s.desc[lang]}</p>
                  </div>
                </li>
              ))}
            </ol>
            <a
              href={DATA_GO_KR_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 mt-4 bg-g1 text-white font-extrabold text-xs px-4 py-2 rounded-xl active:scale-[0.98] transition"
            >
              <Link2 className="w-4 h-4 shrink-0" />
              {pick(lang, "data.go.kr 열기 (새 탭)", "Open data.go.kr (new tab)")}
            </a>
          </div>

          <p className="text-sm text-txt3">
            {pick(
              lang,
              "신청과 키 발급은 즉시 끝나요. 다만 새로 받은 키가 기상청 서버에 반영되기까지 최대 1시간이 걸릴 수 있어요. 그동안에도 오늘 화면은 그대로 이어서 진행돼요.",
              "Applying and getting the key finishes instantly. However, it can take up to an hour for a newly issued key to take effect on KMA's servers. Today's screens keep working either way."
            )}
          </p>
        </div>
      ),
    },

    // ── ② .env.local 파일을 직접 만들어 이름과 값 쓰기 (gate: 저장 성공) ──
    {
      key: "editor",
      label: pick(lang, ".env 만들기", "Write .env"),
      title: pick(lang, ".env.local 파일 만들기", "Create the .env.local file"),
      sub: pick(
        lang,
        "weather.js가 찾는 이름을 그대로 .env.local에 쓰고, 발급받은 인증키를 값으로 넣어요",
        "Write the name weather.js looks for into .env.local, and put your API key as its value"
      ),
      ready: !!apiKey,
      readyHint: pick(
        lang,
        ".env.local에 한 줄을 완성해 저장하면 다음으로 갈 수 있어요.",
        "Finish the line in .env.local and save it to move on."
      ),
      content: (
        // 이 스텝의 .env 입력칸(아래 88ch)이 max-w-3xl(768px) 카드 안에서는 데스크톱에서도
        // 가로 스크롤부터 보였다 — 다른 코드 스텝처럼 컨테이너 폭을 그대로 쓴다.
        <div className="space-y-5">
          {/* ── 먼저 읽기: weather.js가 어떤 이름을 찾는지 코드에서 확인한다 ── */}
          <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
            <StepTitle n={1}>
              {pick(lang, "코드가 찾는 이름 확인하기", "Find the name the code looks for")}
            </StepTitle>
            <p className="text-sm text-txt2 mb-3">
              {pick(
                lang,
                <>
                  앱 코드에는 인증키가 적혀 있지 않아요. 대신{" "}
                  <Term
                    word="환경변수"
                    desc="코드 바깥의 파일에 이름과 값으로 적어 두고, 코드가 이름으로 찾아 쓰는 값이에요."
                  />
                  를 <b>이름으로 찾아 씁니다</b>. 아래 코드가 찾는 이름이 무엇인지 읽어 보세요.
                </>,
                <>
                  The app code doesn&apos;t contain the key. Instead it looks up an{" "}
                  <Term
                    word="environment variable"
                    desc="A name-and-value pair kept in a file outside the code, which the code looks up by name."
                  />{" "}
                  <b>by its name</b>. Read the code below and find that name.
                </>
              )}
            </p>
            <div className="rounded-xl overflow-hidden border border-[#334155] bg-[#0f172a]">
              <div className="flex items-center px-3.5 py-2 bg-[#1e293b] border-b border-[#334155]">
                <span aria-hidden="true" className="flex items-center gap-1.5 shrink-0">
                  <span className="w-3 h-3 rounded-full bg-[#f87171]" />
                  <span className="w-3 h-3 rounded-full bg-[#fbbf24]" />
                  <span className="w-3 h-3 rounded-full bg-[#34d399]" />
                </span>
                <span className="ml-3 bg-[#0f172a] text-[#e2e8f0] text-[11px] font-mono font-bold px-3 py-1.5 rounded-md">
                  weather.js
                </span>
                <span className="ml-auto text-[11px] font-bold text-[#94a3b8] shrink-0">
                  {pick(lang, "읽기 전용", "read only")}
                </span>
              </div>
              <div className="font-mono text-[12.5px] max-sm:text-[11px] leading-relaxed py-3 overflow-x-auto thin-scroll">
                <EditorLine n={1}>
                  <span className="text-[#c792ea]">const</span>
                  <span className="text-[#e2e8f0]"> serviceKey = process.env.</span>
                  <span className="text-[#fde68a] font-bold">{ENV_VAR_NAME}</span>
                  <span className="text-[#e2e8f0]">;</span>
                </EditorLine>
                <EditorLine n={2}>
                  <span className="text-[#94a3b8]">
                    {pick(
                      lang,
                      "// 노란 이름을 .env.local에서 찾아 와요",
                      "// looks up the yellow name in .env.local"
                    )}
                  </span>
                </EditorLine>
                <EditorLine n={3} />
                <EditorLine n={4}>
                  <span className="text-[#c792ea]">const</span>
                  <span className="text-[#e2e8f0]"> url = </span>
                  <span className="text-[#7ee2b8]">
                    &quot;https://apis.data.go.kr/1360000&quot;
                  </span>
                </EditorLine>
                <EditorLine n={5}>
                  <span className="text-[#e2e8f0]">{"  + "}</span>
                  <span className="text-[#7ee2b8]">
                    &quot;/VilageFcstInfoService_2.0/getUltraSrtNcst&quot;
                  </span>
                </EditorLine>
                <EditorLine n={6}>
                  <span className="text-[#e2e8f0]">{"  + "}</span>
                  <span className="text-[#7ee2b8]">&quot;?serviceKey=&quot;</span>
                  <span className="text-[#e2e8f0]"> + serviceKey</span>
                </EditorLine>
                <EditorLine n={7}>
                  <span className="text-[#e2e8f0]">{"  + "}</span>
                  <span className="text-[#7ee2b8]">
                    &quot;&amp;dataType=JSON&amp;nx=60&amp;ny=127&quot;
                  </span>
                  <span className="text-[#e2e8f0]">;</span>
                </EditorLine>
                <EditorLine n={8} />
                <EditorLine n={9}>
                  <span className="text-[#c792ea]">const</span>
                  <span className="text-[#e2e8f0]"> res = </span>
                  <span className="text-[#c792ea]">await</span>
                  <span className="text-[#e2e8f0]"> </span>
                  <span className="text-[#82aaff]">fetch</span>
                  <span className="text-[#e2e8f0]">(url); </span>
                  <span className="text-[#94a3b8]">
                    {pick(lang, "// 기상청에 요청", "// Request to KMA")}
                  </span>
                </EditorLine>
              </div>
            </div>
            <p className="text-xs text-txt3 mt-2.5">
              {pick(
                lang,
                <>
                  이름 짓는 규칙: <b>전부 대문자</b>, 단어 사이는 <b>밑줄(_)</b>로 이어요.
                  KMA(기상청) · SERVICE(서비스) · KEY(열쇠)를 이어 붙인 이름이에요.
                </>,
                <>
                  Naming rules: <b>all caps</b>, words joined with an <b>underscore (_)</b>. This
                  one joins KMA · SERVICE · KEY.
                </>
              )}
            </p>
          </div>

          {/* ── 따라 쓰기: .env.local 파일에 이름과 값을 직접 타이핑한다 ── */}
          <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
            <StepTitle n={2}>
              {pick(lang, ".env.local에 직접 쓰기", "Write it in .env.local")}
            </StepTitle>
            <p className="text-sm text-txt2 mb-3">
              {pick(
                lang,
                <>
                  인증키는 코드가 아니라 <b>.env.local</b> 파일에 둬요. 개발자들이 실제로 쓰는
                  방식이에요. <span className="whitespace-nowrap">공공데이터포털(
                  <a
                    href={DATA_GO_KR_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold text-g1 underline underline-offset-2"
                  >
                    data.go.kr ↗
                  </a>
                  )</span>에서 받은{" "}
                  <b>
                    일반 인증키(
                    <Term
                      word="Decoding"
                      desc="발급 페이지에는 Encoding/Decoding 두 가지 키가 있어요. 여기엔 Decoding 키를 써요."
                    />
                    )
                  </b>
                  를 값으로 넣고, <b>이름은 직접 타이핑</b>해요.
                  {" "}아직 키를 못 받았으면 <b>선생님이 알려주는 견본 키</b>를 넣고 계속해요. 오늘
                  수업은 그대로 이어지고, 내 키를 받으면 <span className="whitespace-nowrap">「다시 쓰기」로</span> 바꿔 넣으면 돼요.
                </>,
                <>
                  API keys live in a <b>.env.local</b>{" "}file, not in the code. That&apos;s how
                  developers actually do it. Put the{" "}
                  <b>
                    general API key (
                    <Term
                      word="Decoding"
                      desc="The key page shows two versions. Encoding and Decoding. Use the Decoding one here."
                    />
                    )
                  </b>{" "}
                  from data.go.kr as the value, and <b>type the name yourself</b>.
                  {" "}If your key hasn&apos;t arrived yet, use the <b>sample key your teacher gives
                  you</b>{" "}and carry on. Today&apos;s lesson runs the same, and you can swap in your
                  own key later with &ldquo;Rewrite&rdquo;.
                </>
              )}
            </p>

            {apiKey && !editingKey ? (
                <div className="bg-g5 rounded-xl p-3.5 flex items-center gap-2.5">
                  <CircleCheckBig className="w-5 h-5 text-g1 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] text-txt3">
                      {pick(
                        lang,
                        `.env.local 저장됨 · ${room}번 방`,
                        `.env.local saved · Room ${room}`
                      )}
                    </p>
                    <p className="text-[13px] font-mono font-bold text-g1 truncate">
                      {ENV_VAR_NAME}={keyMasked}
                    </p>
                  </div>
                  <button
                    ref={rewriteBtnRef}
                    onClick={() => {
                      setEditingKey(true);
                      setKeyDraft(ta?.["weather.envLine"] ?? "");
                      setKeyError(null);
                    }}
                    className="text-xs font-bold text-txt3 border border-brd rounded-lg px-3 py-1.5 hover:border-g3 shrink-0"
                  >
                    {pick(lang, "다시 쓰기", "Rewrite")}
                  </button>
                </div>
              ) : (
                /* .env.local 파일 편집기 — 학생이 「이름=값」 한 줄을 통째로 타이핑한다 */
                <>
                  <div className="rounded-xl overflow-hidden border border-[#334155] bg-[#0f172a]">
                    {/* 창 타이틀 바 */}
                    <div className="flex items-center px-3.5 py-2 bg-[#1e293b] border-b border-[#334155]">
                      <span aria-hidden="true" className="flex items-center gap-1.5 shrink-0">
                        <span className="w-3 h-3 rounded-full bg-[#f87171]" />
                        <span className="w-3 h-3 rounded-full bg-[#fbbf24]" />
                        <span className="w-3 h-3 rounded-full bg-[#34d399]" />
                      </span>
                      <span className="ml-3 bg-[#0f172a] text-[#e2e8f0] text-[11px] font-mono font-bold px-3 py-1.5 rounded-md">
                        .env.local
                      </span>
                      <span className="ml-auto text-[11px] font-bold text-[#fbbf24] shrink-0">
                        {pick(lang, "새 파일", "new file")}
                      </span>
                    </div>

                    {/* 파일 내용 — 1줄 주석 + 학생이 통째로 타이핑하는 2줄 */}
                    {/* < sm: 글자를 한 단계 줄여 가로 스크롤 거리를 줄인다 (컨테이너 안에서만 스크롤) */}
                    <div className="font-mono text-[12.5px] max-sm:text-[11px] leading-relaxed py-3 overflow-x-auto thin-scroll">
                      <EditorLine n={1}>
                        <span className="whitespace-nowrap text-[#94a3b8]">
                          {pick(
                            lang,
                            "# 이 파일은 나만 가지고 있어요. 코드와 함께 올리지 않아요",
                            "# This file stays with me. It's never uploaded with the code"
                          )}
                        </span>
                      </EditorLine>
                      <EditorLine n={2}>
                        <label htmlFor="kma-key-input" className="sr-only">
                          {pick(
                            lang,
                            ".env.local 한 줄: 변수 이름과 값",
                            ".env.local line: variable name and value"
                          )}
                        </label>
                        <input
                          id="kma-key-input"
                          value={keyDraft}
                          onChange={(e) => setKeyDraft(e.target.value)}
                          onKeyDown={(e) => {
                            // 한글 조합 중 Enter(조합 확정)에는 저장하지 않는다
                            if (e.key === "Enter" && !e.nativeEvent.isComposing) saveKey();
                          }}
                          disabled={keyChecking}
                          placeholder={pick(lang, "이름=값", "NAME=value")}
                          autoComplete="off"
                          spellCheck={false}
                          // 공공데이터 서비스 키가 보통 85자 안팎이라 46ch로는 절반도 안 보였다 —
                          // 데스크톱은 위 overflow-x-auto 컨테이너가 넘침을 받아 준다.
                          className="w-[88ch] max-sm:w-[26ch] bg-transparent font-mono text-[12.5px] max-sm:text-[11px] text-[#fde68a] placeholder:text-[#94a3b8] border-b border-dashed border-[#94a3b8] focus:border-[#7ee2b8] focus:outline-none disabled:opacity-60 px-1"
                        />
                      </EditorLine>
                    </div>

                    {/* 실행 바 */}
                    <div className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 bg-[#1e293b] border-t border-[#334155]">
                      <button
                        onClick={saveKey}
                        disabled={!keyDraft.trim() || keyChecking}
                        className="inline-flex items-center gap-1.5 bg-g1 text-white font-extrabold text-sm px-4 py-2 rounded-lg active:scale-[0.98] transition disabled:opacity-40 shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 shrink-0" />
                        {pick(lang, "저장", "Save")}
                      </button>
                      {apiKey && editingKey && (
                        /* 저장된 값이 있을 때만 — 새로 쓰기를 취소하고 저장된 카드로 복귀 */
                        <button
                          onClick={() => {
                            setEditingKey(false);
                            setKeyDraft(ta?.["weather.envLine"] ?? "");
                            setKeyError(null);
                          }}
                          disabled={keyChecking}
                          className="text-xs font-bold text-[#94a3b8] border border-[#334155] rounded-lg px-3 py-1.5 hover:text-[#e2e8f0] disabled:opacity-40 shrink-0"
                        >
                          {pick(lang, "취소", "Cancel")}
                        </button>
                      )}
                      <span className="text-[11px] font-mono text-[#94a3b8]" role="status">
                        {keyChecking
                          ? pick(lang, ".env.local을 저장하는 중…", "Saving .env.local…")
                          : pick(
                              lang,
                              "이름=값 사이에 빈칸을 두지 않아요 (이 파일은 이 PC에만 있어요)",
                              "No spaces around = (this file stays on this PC only)"
                            )}
                      </span>
                    </div>
                  </div>
                  {keyError && (
                    // 다른 코드 셀들의 오류 줄과 같이 role="alert" — 검사 결과가 화면 낭독에도 실린다
                    <p
                      role="alert"
                      className="flex items-start gap-1.5 text-xs font-bold text-[#C0392B] mt-2"
                    >
                      <TriangleAlert className="w-4 h-4 shrink-0 mt-px" />
                      <span>{keyError}</span>
                    </p>
                  )}
                </>
              )}
          </div>
        </div>
      ),
    },

    // ── ③ 내 위치 실황 확인 ──
    {
      key: "live",
      label: pick(lang, "실황 확인", "Live check"),
      title: pick(lang, "진짜 날씨 받아오기", "Fetch real weather"),
      sub: pick(
        lang,
        "내 위치의 지금 날씨를 기상청에서 받아와 데이터베이스에 쌓아요",
        "Fetch the current weather for your location from KMA and store it in the database"
      ),
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {/* 코드에 키가 들어가는 모습 */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>
                {pick(lang, "내 열쇠가 이 문을 열었어요", "My key opened this door")}
              </StepTitle>
              <p className="text-sm text-txt2 mb-3">
                {pick(
                  lang,
                  // KMA_SERVICE_KEY 는 '…키'로 읽혀 받침이 없다 — "이라는"이 아니라 "라는"
                  `코드에는 여전히 인증키가 적혀 있지 않아요. ${ENV_VAR_NAME}라는 이름만 있고, 값은 방금 내가 만든 .env.local에서 찾아 와요. 이름과 값을 떼어 두는 것: 이게 개발 현장의 열쇠 보관법이에요.`,
                  `The code still has no key written in it. It only has the name ${ENV_VAR_NAME}, and the value comes from the .env.local you just wrote. Keeping the name and the value apart. That's how keys are stored in real development.`
                )}
              </p>
              <CodeView
                parts={
                  lang === "en"
                    ? [
                        `// serviceKey = process.env.${ENV_VAR_NAME}\n`,
                        'const url =\n  "https://apis.data.go.kr/1360000/"\n  + "VilageFcstInfoService_2.0/getUltraSrtNcst"\n  + "?serviceKey=',
                        { slot: ENV_VAR_NAME, value: keyMasked },
                        '"\n  + "&base_date=today&base_time=now&dataType=JSON"\n  + "&nx=',
                        { slot: "…", value: lastGrid ? String(lastGrid.nx) : null, tone: "param" },
                        "&ny=",
                        { slot: "…", value: lastGrid ? String(lastGrid.ny) : null, tone: "param" },
                        '";\nconst res = await fetch(url); // Real request to KMA!',
                      ]
                    : [
                        `// serviceKey = process.env.${ENV_VAR_NAME}\n`,
                        'const url =\n  "https://apis.data.go.kr/1360000/"\n  + "VilageFcstInfoService_2.0/getUltraSrtNcst"\n  + "?serviceKey=',
                        { slot: ENV_VAR_NAME, value: keyMasked },
                        '"\n  + "&base_date=오늘&base_time=지금&dataType=JSON"\n  + "&nx=',
                        { slot: "…", value: lastGrid ? String(lastGrid.nx) : null, tone: "param" },
                        "&ny=",
                        { slot: "…", value: lastGrid ? String(lastGrid.ny) : null, tone: "param" },
                        '";\nconst res = await fetch(url); // 기상청에 진짜 요청!',
                      ]
                }
              />
              {/* 학생이 .env.local에 쓴 값은 이 PC 밖으로 나가지 않는다(실제 호출은 서버
                  프록시가 수행). 파란 강조는 nx·ny(내 위치가 바뀐 자리), 노란 강조는
                  process.env로 찾아 온 값 자리다. */}
            </div>

            {/* 실제 호출 — 인증키를 저장해야 잠금이 풀린다 (새로고침 후 키가 지워진 경우 대비) */}
            <div
              className={`rounded-2xl p-5 transition-colors ${
                apiKey
                  ? "bg-bg-card border border-brd"
                  : "bg-bg-main border border-dashed border-brd"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <StepTitle n={2}>
                  {pick(lang, "내 위치 실황 확인", "Check live weather for my location")}
                </StepTitle>
                <span
                  className={`shrink-0 text-[11px] font-bold rounded-full px-2.5 py-1 ${
                    apiKey
                      ? "text-g1 bg-g5 border border-g4"
                      : "text-txt3 bg-bg-card border border-brd"
                  }`}
                >
                  {apiKey ? (
                    <span className="inline-flex items-center gap-1">
                      <LockOpen className="w-3 h-3" />
                      {pick(lang, "켜짐", "On")}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      {pick(lang, "잠김", "Locked")}
                    </span>
                  )}
                </span>
              </div>

              {!apiKey ? (
                /* 잠금 상태 — 인증키가 없으면 날씨 기능이 명확히 "작동 안 함"으로 보인다 */
                <div className="text-center py-2">
                  <div className="mb-2 opacity-50 flex justify-center">
                    <Lock className="w-9 h-9" />
                  </div>
                  <p className="text-sm font-bold text-txt2">
                    {pick(
                      lang,
                      "아직 인증키가 없어서 날씨 기능이 잠겨 있어요",
                      "The weather feature is locked because there's no API key yet"
                    )}
                  </p>
                  <p className="text-xs text-txt3 mt-1">
                    {pick(
                      lang,
                      // 단계 이름은 위저드 라벨(613행)과 같아야 학생이 어디로 돌아갈지 안다.
                      // 예전 이름 "키 입력"은 사라졌고, en "Enter key"는 키보드 Enter 로도 읽힌다.
                      "이전 단계(.env 만들기)에서 인증키를 저장하면 이 버튼이 살아나요.",
                      "Save your key in the previous step (Write .env) to unlock this button."
                    )}
                  </p>
                  <button
                    disabled
                    className="mt-3 bg-bg-card border border-brd text-txt3 font-extrabold text-sm px-5 py-2.5 rounded-xl opacity-60 cursor-not-allowed"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Lock className="w-4 h-4" />
                      {pick(lang, "내 위치 날씨 가져오기", "Get weather for my location")}
                    </span>
                  </button>
                </div>
              ) : (
                /* 잠금 해제 — 인증키를 저장하면 실제 호출 버튼이 살아난다 */
                <>
                  <p className="text-sm text-txt2 mb-3">
                    {pick(
                      lang,
                      <>
                        기상청{" "}
                        <Term
                          word="초단기실황"
                          desc="기상청이 매시간 발표하는 '지금 실제로 관측된 날씨'예요. 기온(T1H)·습도(REH)·강수형태(PTY) 등이 들어 있어요."
                        />
                        에서 지금 이 순간의 날씨를 받아와요.
                      </>,
                      <>
                        Fetch the weather for right now from KMA&apos;s{" "}
                        <Term
                          word="ultra-short-term observation"
                          desc="The weather KMA actually measures and publishes every hour. It includes temperature (T1H), humidity (REH), precipitation type (PTY), and more."
                        />
                        .
                      </>
                    )}
                  </p>
                  <button
                    onClick={fetchMyLocation}
                    disabled={busy}
                    className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40"
                  >
                    {phase === "locating" ? (
                      pick(lang, "내 위치 확인 중…", "Checking my location…")
                    ) : phase === "fetching" ? (
                      pick(lang, "기상청에서 받아오는 중…", "Fetching from KMA…")
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-4 h-4" />
                        {pick(lang, "내 위치 날씨 가져오기", "Get weather for my location")}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => setShowRegions((v) => !v)}
                    className="block mt-3 text-xs font-bold text-txt3 underline underline-offset-2 hover:text-g1"
                  >
                    {pick(
                      lang,
                      "지역을 골라서 부르기 (서울·양평·광주·부산·제주)",
                      "Call by region (Seoul · Yangpyeong · Gwangju · Busan · Jeju)"
                    )}
                  </button>
                  {showRegions && (
                    <div className="flex flex-wrap gap-2 mt-3">
                      {REGIONS.map((r) => (
                        <button
                          key={r.name}
                          onClick={() => fetchByRegion(r)}
                          disabled={busy}
                          className={`px-4 py-2 rounded-xl text-sm font-bold transition disabled:opacity-40 ${
                            selRegion.name === r.name
                              ? "bg-g1 text-white"
                              : "bg-bg-main border border-brd text-txt2 hover:border-g3"
                          }`}
                        >
                          {pick(lang, r.name, REGION_EN[r.name] ?? r.name)}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* 네트워크/서버 오류 시에만 체험 모드 안내 (학생 키 검증 에러는 발생하지 않음) */}
                  {errorMsg && (
                    <div className="mt-4 rounded-xl p-4 bg-[#FEF3F2] border border-[#F5C6C6]">
                      <p className="flex items-start gap-1.5 text-sm font-bold text-[#C0392B] mb-2.5">
                        <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{errorText(errorMsg, lang)}</span>
                      </p>
                      <button
                        onClick={runSim}
                        disabled={busy}
                        className="bg-bg-card border-2 border-brd text-txt2 font-bold text-sm px-4 py-2 rounded-xl hover:border-g3 disabled:opacity-50"
                      >
                        {phase === "sim" ? (
                          pick(lang, "체험 데이터 만드는 중…", "Generating demo data…")
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <FlaskConical className="w-4 h-4" />
                            {pick(
                              lang,
                              "체험 모드로 진행 (시뮬레이션 날씨)",
                              "Continue in practice mode (simulated weather)"
                            )}
                          </span>
                        )}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <aside className="space-y-4 min-w-0">
            {latest && (
              <div className="flex items-center gap-3 bg-bg-card rounded-2xl p-4 shadow-sm">
                <SkyIcon sky={latest.sky} className="w-9 h-9 text-g1 shrink-0" />
                <div>
                  <p className="text-base font-extrabold">
                    {latest.region} {latest.temp}°C · {pick(lang, latest.sky, SKY_EN[latest.sky] ?? latest.sky)}
                  </p>
                  <p className="text-xs text-txt3">
                    {usedSim
                      ? pick(
                          lang,
                          "체험 데이터예요. 기상청 호출이 안 돼서 만든 값이라 창밖과 다를 수 있어요",
                          "Practice data: generated because the KMA call failed, so it may differ from outside"
                        )
                      : skyEstimated
                        ? pick(
                            lang,
                            "하늘 상태는 예보를 못 받아 비가 안 온다는 것만 확인했어요. 창밖과 다를 수 있어요",
                            "The sky reading is a guess. The forecast call failed, so we only know it isn't raining"
                          )
                        : pick(lang, "가장 최근에 받아온 날씨", "Most recently fetched weather")}
                  </p>
                </div>
              </div>
            )}

            {/* F1: 응답 원문 보기 — 화면의 예쁜 숫자가 나온 원천을 학생이 직접 확인 */}
            {lastRawItems && (
              <div className="bg-bg-card rounded-2xl p-4 shadow-sm">
                <button
                  onClick={() => setShowRaw((v) => !v)}
                  className="flex items-center gap-1.5 text-xs font-bold text-txt3 hover:text-g1"
                >
                  {showRaw ? (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  )}
                  {pick(
                    lang,
                    "응답 원문 보기 (기상청이 보낸 그대로)",
                    "View the raw response (exactly what KMA sent)"
                  )}
                </button>
                {showRaw && (
                  <>
                    {/* E-1 ③ — 웹의 답장에 붙는 상태 번호를 실제 값으로 보여 준다 */}
                    {lastStatus !== null && (
                      <p className="mt-3 font-mono text-xs font-bold text-g1">
                        {pick(lang, "응답 상태 번호", "Response status")}: {lastStatus}
                      </p>
                    )}
                    <pre className="mt-2 rounded-xl bg-bg-main border border-brd p-3 font-mono text-[11px] leading-relaxed text-txt2 overflow-x-auto thin-scroll">
                      {JSON.stringify(lastRawItems, null, 2)}
                    </pre>
                    <p className="mt-2 text-xs text-txt3 leading-relaxed">
                      {pick(
                        lang,
                        "화면의 기온은 이 원문에서 나왔어요. T1H = 기온(°C), REH = 습도(%). 원하는 값을 찾아 활동지에 옮겨 적어요.",
                        "The temperature on screen came from this raw data. T1H = temperature (°C), REH = humidity (%). Find the value you need and copy it onto your worksheet."
                      )}
                    </p>
                  </>
                )}
              </div>
            )}

            {/* F2(심화 · E-1 ②) — 요청 URL 해부: 위 코드 뷰의 진짜 주소를 네 부위로 잘라 직접 친다.
                호출 성공 여부와 무관하게 연다 — 주소는 코드 뷰에 이미 떠 있고, 기상청이
                잠시 응답하지 않는 날에도 이 실습만은 끊기지 않아야 한다. */}
            <UrlAnatomyCell room={room} lang={lang} />

            <SupabasePanel
              table="weather_cache"
              columns={[
                { key: "id", label: "id" },
                { key: "region", label: "region" },
                { key: "temp", label: "temp" },
                { key: "sky", label: "sky" },
                { key: "created_at", label: "created_at" },
              ]}
              rows={state.weather_cache}
              emptyHint={pick(
                lang,
                "아직 호출 전이에요. '내 위치 날씨 가져오기'를 눌러보세요.",
                "No data yet. Press 'Get weather for my location' on the left."
              )}
              format={(k, v) => {
                if (k === "created_at") return fmtTime(v, lang);
                if (k === "sky" && typeof v === "string") return pick(lang, v, SKY_EN[v] ?? v);
                return String(v ?? "—");
              }}
            />
            {active && (
              <>
                <DoneNote>{pick(lang, "날씨 데이터가 연결됐어요!", "Weather data is connected!")}</DoneNote>
                <TroubleFold>
                  <button
                    onClick={() => deactivateStation(room, "weather")}
                    className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2"
                  >
                    {pick(lang, "연결 해제", "Disconnect")}
                  </button>
                </TroubleFold>
              </>
            )}
          </aside>
        </div>
      ),
    },
  ];

  return (
    <StationShell room={room} state={state}>
      <StationTitle
        step={1}
        emoji={<CloudSun className="w-8 h-8 text-g1" />}
        title={pick(lang, "공공데이터 날씨 연결", "Connect public weather data")}
        sub={pick(
          lang,
          "진짜 기상청 공공 API를 호출해 지금 날씨를 받아와요",
          "Call the real KMA public API to fetch today's weather"
        )}
        active={active}
      />

      {/* 세부 단계 위저드 — 한 화면에 한 단계씩, 이전/다음으로 이동 (위치는 방별 저장) */}
      <div className="mt-5">
        <StepWizard
          storageKey={wizardKey("weather", room)}
          steps={steps}
          finish={{
            href: "/control",
            label: pick(lang, "STEP 1 끝 · 실습실로 ›", "STEP 1 done · Back to the lab ›"),
            ready: active,
            hint: pick(lang, "날씨를 한 번 받아오면 열려요", "Opens once you fetch the weather"),
          }}
        />
      </div>
    </StationShell>
  );
}
