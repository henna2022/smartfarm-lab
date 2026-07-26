"use client";

// ━━━ STEP 1 — 공공데이터 날씨 연결 (진짜 기상청 API 호출, PC 레이아웃) ━━━
// 학생은 data.go.kr에서 인증키 발급 과정을 배우고 키를 붙여넣는다. 그 키는 화면의
// "잠금 해제" 연출에만 쓰이고(로컬 형식 검사만, 실제 KMA 검증 없음), 네트워크로
// 전송하지 않는다. 실제 기상청 호출은 서버 프록시 /api/kma가 서버 키로 수행한다.
// (호출은 CORS 때문에 서버 프록시를 거친다. 실습용 DB 연출은 기존 유지)
import { useEffect, useState } from "react";
import {
  CloudSun,
  Sun,
  Cloud,
  CloudRain,
  Snowflake,
  Thermometer,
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
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import {
  useRoom,
  useRoomState,
  insertWeather,
  activateStation,
  deactivateStation,
  safeGet,
  safeSet,
  wizardKey,
} from "@/lib/sim";
import {
  LabShell,
  RoomBadge,
  ProgressBadge,
  TeacherCheckButton,
  StationTitle,
  ConceptCard,
  StepTitle,
  CodeView,
  StepWizard,
  SupabasePanel,
  DoneBanner,
  fmtTime,
  Term,
  useRequireRoom,
  type WizardSubStep,
} from "../shared";

// 위치 권한이 없을 때 쓰는 대표 지역의 기상청 격자(nx, ny) + 체험 모드용 지역 편차
//   기준 기온을 여름값으로 박아두면 겨울에 이 수업을 다시 열었을 때 체험 모드가
//   26°C를 내놓는다. 달별 평년 기온에 지역 편차를 더해 만든다.
const REGIONS = [
  { name: "서울", nx: 60, ny: 127, offset: -1, skies: ["맑음", "구름"] },
  { name: "대전", nx: 67, ny: 100, offset: 1, skies: ["맑음", "구름", "비"] },
  { name: "광주", nx: 58, ny: 74, offset: 2, skies: ["구름", "비"] },
  { name: "부산", nx: 98, ny: 76, offset: -2, skies: ["맑음", "구름"] },
  { name: "제주", nx: 52, ny: 38, offset: 0, skies: ["비", "구름"] },
];
// 1~12월 대략적인 평년 기온 (체험 모드 전용 — 실제 값은 언제나 기상청에서 받아온다)
const MONTH_BASE_TEMP = [1, 3, 8, 15, 20, 24, 27, 28, 24, 17, 10, 3];
const simBaseTemp = (region: (typeof REGIONS)[number]) =>
  MONTH_BASE_TEMP[new Date().getMonth()] + region.offset;
// 하늘 상태 → lucide 아이콘 (맑음/구름/비/눈, 그 외엔 온도계로 대체)
const SKY_ICON: Record<string, LucideIcon> = {
  맑음: Sun,
  구름: Cloud,
  비: CloudRain,
  눈: Snowflake,
};

function SkyIcon({ sky, className }: { sky: string; className?: string }) {
  const Icon = SKY_ICON[sky] ?? Thermometer;
  return <Icon className={className} />;
}

const keyStorage = (room: string) => `dg_kma_key:${room}`;
const DATA_GO_KR_URL = "https://www.data.go.kr/data/15084084/openapi.do";

// 🪪 data.go.kr 인증키 발급 실제 절차 (승인이 즉시 나므로 간소화하지 않고 그대로 안내)
const KEY_STEPS: { title: string; desc: React.ReactNode }[] = [
  {
    title: "data.go.kr 접속 → 회원가입 / 로그인",
    desc: "공공데이터포털에 들어가 로그인해요. 계정이 없으면 회원가입부터 (이미 있으면 로그인만).",
  },
  {
    title: "‘기상청_단기예보 조회서비스’ 검색",
    desc: "상단 검색창에 그대로 붙여넣어 검색하면 목록 맨 위에 나와요.",
  },
  {
    title: "해당 오픈API 클릭 → [활용신청] 버튼",
    desc: "목록에서 오픈API를 눌러 들어간 뒤 [활용신청]을 눌러요. 신청하면 즉시 자동 승인돼요.",
  },
  {
    title: "마이페이지 → 오픈API → 개발계정 → 일반 인증키",
    desc: "활용신청 후 몇 초~1분이면 마이페이지에 키가 보여요. 두 종류 중 Decoding 키를 복사해요.",
  },
  {
    title: "복사한 키를 다음 화면의 코드 빈칸에 붙여넣기 → ▶ 실행",
    desc: "복사한 일반 인증키(Decoding)는 다음 단계 「인증키 넣고 실행하기」 화면의 코드 편집기에 붙여넣고 ▶ 실행을 눌러요.",
  },
];

// ━━━ ① VSCode풍 편집기 — 코드 한 줄 (줄 번호 + 구문 강조) ━━━
//   ▸ 외부 편집기 라이브러리 없이 마크업/Tailwind로만 구성.
//   ▸ 다크 배경(#0f172a) 위 텍스트 색은 전부 대비 4.5:1 이상을 쓴다.
function EditorLine({ n, children }: { n: number; children?: React.ReactNode }) {
  return (
    <div className="flex items-center min-w-max">
      <span
        aria-hidden="true"
        className="w-10 max-sm:w-7 shrink-0 pr-3 max-sm:pr-2 text-right text-[#94a3b8] select-none"
      >
        {n}
      </span>
      <div className="flex items-center whitespace-pre pr-4">{children ?? " "}</div>
    </div>
  );
}

type Phase = "idle" | "locating" | "fetching" | "sim";

export default function WeatherStationPage() {
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);
  const active = state.stations.weather.active;

  const [apiKey, setApiKey] = useState(""); // 저장된 인증키 (방별 localStorage, 네트워크 전송 안 함)
  const [keyDraft, setKeyDraft] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [keyChecking, setKeyChecking] = useState(false); // "인증키 확인 중…" 잠금 해제 연출
  const [keyError, setKeyError] = useState<string | null>(null); // 로컬 형식 검사 실패 안내
  const [phase, setPhase] = useState<Phase>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showRegions, setShowRegions] = useState(false);
  const [selRegion, setSelRegion] = useState(REGIONS[0]);
  const [lastGrid, setLastGrid] = useState<{ nx: number; ny: number } | null>(null);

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
  const keyMasked = apiKey ? `${apiKey.slice(0, 6)}…${apiKey.slice(-4)}` : null;

  // 🔑 인증키 저장 = 잠금 해제 연출.
  //   ▸ 로컬 형식 검사만 한다(공백 제거 후 길이 ≥ 16). 실제 기상청 검증은 하지 않으며,
  //     그럴듯한 키는 무엇이든 통과된다(학생 키가 아직 미활성이어도 수업이 막히지 않게).
  //   ▸ 키는 방별 localStorage에만 저장하고 네트워크로 전송하지 않는다.
  const saveKey = () => {
    const k = keyDraft.trim();
    if (!k) return;
    if (k.replace(/\s+/g, "").length < 16) {
      setKeyError(
        "인증키가 너무 짧아요. data.go.kr에서 복사한 일반 인증키(Decoding)를 그대로 붙여넣어 주세요."
      );
      return;
    }
    setKeyError(null);
    setKeyChecking(true);
    // 약 1초 "인증키 확인 중…" 연출 후 카드 ③이 살아난다.
    setTimeout(() => {
      safeSet(keyStorage(room), k);
      setApiKey(k);
      setKeyDraft("");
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
    try {
      // 학생 키는 보내지 않는다 — 실제 호출은 서버 프록시가 서버 키로 수행한다.
      const res = await fetch("/api/kma", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...params }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.error) {
        setErrorMsg(
          typeof data?.friendly === "string"
            ? data.friendly
            : "기상청 호출에 실패했어요. 잠시 후 다시 시도해 주세요."
        );
        setShowRegions(true);
        setPhase("idle");
        return;
      }
      setLastGrid({ nx: data.nx, ny: data.ny });

      // 위치 기반이면 역지오코딩으로 지역명 시도 (실패해도 "내 위치"로 진행)
      let region = regionName;
      if (!region && "lat" in params) {
        try {
          const g = await fetch(`/api/geocode?lat=${params.lat}&lon=${params.lon}`).then(
            (r) => r.json()
          );
          if (typeof g?.name === "string" && g.name) region = g.name;
        } catch {
          /* 아래 기본값 사용 */
        }
      }
      region ||= "내 위치";

      const temp = typeof data.temp === "number" ? data.temp : Number(data.temp);
      const sky = typeof data.sky === "string" && data.sky ? data.sky : "맑음";
      insertWeather(room, { region, temp, sky });
      activateStation(room, "weather", { region, temp, sky });
      setPhase("idle");
    } catch {
      setErrorMsg("네트워크 오류로 기상청에 닿지 못했어요. 인터넷 연결을 확인해 주세요.");
      setShowRegions(true);
      setPhase("idle");
    }
  };

  // 📍 내 위치 → 위경도 → 격자 변환(서버) → 실제 호출
  const fetchMyLocation = () => {
    setErrorMsg(null);
    if (!("geolocation" in navigator)) {
      setErrorMsg("이 브라우저는 위치 기능을 지원하지 않아요. 지역 버튼으로 골라 주세요.");
      setShowRegions(true);
      return;
    }
    setPhase("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => callKma({ lat: pos.coords.latitude, lon: pos.coords.longitude }, null),
      () => {
        setPhase("idle");
        setErrorMsg(
          "위치 권한을 얻지 못했어요. 지역 버튼으로 골라도 진짜 날씨를 받아올 수 있어요."
        );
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
      const temp = +(simBaseTemp(r) + (Math.random() * 4 - 2)).toFixed(1);
      insertWeather(room, { region: r.name, temp, sky });
      activateStation(room, "weather", { region: r.name, temp, sky });
      setPhase("idle");
    }, 1100);
  };

  const latest = state.weather_cache[state.weather_cache.length - 1];

  // ━━━ 세부 단계 구성 — 한 화면에 하나씩 (StepWizard) ━━━
  const steps: WizardSubStep[] = [
    // ── ① 인증키 발급 절차 ──
    {
      key: "guide",
      label: "발급 절차",
      title: "인증키 발급 받기",
      sub: "공공데이터포털(data.go.kr)에서 기상청 인증키를 발급받아요",
      content: (
        <div className="space-y-5 max-w-3xl">
          <ConceptCard emoji={<Landmark className="w-5 h-5 text-g1" />} title="이번엔 진짜 공공데이터예요!">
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
          </ConceptCard>

          {/* 🪪 발급 실제 절차 — 번호 배지 카드 */}
          <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
            <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-g1 mb-3">
              <KeyRound className="w-4 h-4 shrink-0" />
              인증키 발급 방법 (2분)
            </p>
            <ol className="space-y-3">
              {KEY_STEPS.map((s, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="shrink-0 mt-0.5 w-5 h-5 rounded-full bg-g1 text-white text-[11px] font-extrabold flex items-center justify-center">
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-txt leading-snug">{s.title}</p>
                    <p className="text-xs text-txt2 leading-relaxed mt-0.5">{s.desc}</p>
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
              data.go.kr 열기 (새 탭)
            </a>
          </div>

          <p className="text-sm text-txt3">
            신청과 키 발급은 즉시 끝나요. 다만 새로 받은 키가 기상청 서버에 반영되기까지
            최대 1시간이 걸릴 수 있어요. 오늘 실습은 수업용 서버 키로 호출하니 그동안에도
            그대로 진행돼요.
          </p>
        </div>
      ),
    },

    // ── ② 코드 편집기에서 키 입력·실행 (gate: 키 저장) ──
    {
      key: "editor",
      label: "키 입력",
      title: "인증키 넣고 실행하기",
      sub: "복사한 인증키를 코드의 빈칸에 붙여넣고 실행해요",
      ready: !!apiKey,
      readyHint: "인증키를 붙여넣고 실행하면 다음으로 갈 수 있어요.",
      content: (
        <div className="space-y-5 max-w-3xl">
          <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
            <StepTitle n={1}>인증키 붙여넣기</StepTitle>
            <p className="text-sm text-txt2 mb-3">
              공공데이터포털(
              <a
                href={DATA_GO_KR_URL}
                target="_blank"
                rel="noreferrer"
                className="font-bold text-g1 underline underline-offset-2"
              >
                data.go.kr ↗
              </a>
              )에서 <b>‘기상청_단기예보 조회서비스’</b> 활용신청 후, 마이페이지의{" "}
              <b>
                일반 인증키(
                <Term
                  word="Decoding"
                  desc="발급 페이지에는 Encoding/Decoding 두 가지 키가 있어요. 여기엔 Decoding 키를 붙여넣어요."
                />
                )
              </b>
              를 복사해 붙여넣어 주세요.
            </p>

            {apiKey && !editingKey ? (
                <div className="bg-g5 rounded-xl p-3.5 flex items-center gap-2.5">
                  <CircleCheckBig className="w-5 h-5 text-g1 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] text-txt3">저장된 인증키 · {room}번 방</p>
                    <p className="text-[13px] font-mono font-bold text-g1 truncate">
                      {keyMasked}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setEditingKey(true);
                      setKeyDraft("");
                      setKeyError(null);
                    }}
                    className="text-xs font-bold text-txt3 border border-brd rounded-lg px-3 py-1.5 hover:border-g3 shrink-0"
                  >
                    키 변경
                  </button>
                </div>
              ) : (
                /* VSCode풍 편집기 — serviceKey 빈칸에 인증키를 붙여넣고 ▶ 실행 */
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
                        weather.js
                      </span>
                    </div>

                    {/* 코드 영역 — 줄 번호 + 구문 강조, serviceKey 문자열이 입력칸 */}
                    {/* < sm: 코드 글자를 한 단계 줄여 가로 스크롤 거리를 줄인다 (컨테이너 안에서만 스크롤) */}
                    <div className="font-mono text-[12.5px] max-sm:text-[11px] leading-relaxed py-3 overflow-x-auto thin-scroll">
                      <EditorLine n={1}>
                        <span className="text-[#94a3b8]">
                          {"// 기상청 날씨 요청 — serviceKey에 인증키를 넣고 실행해요"}
                        </span>
                      </EditorLine>
                      <EditorLine n={2}>
                        <span className="text-[#c792ea]">const</span>
                        <span className="text-[#e2e8f0]"> serviceKey = </span>
                        <span className="text-[#7ee2b8]">&quot;</span>
                        <label htmlFor="kma-key-input" className="sr-only">
                          기상청 인증키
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
                          placeholder="여기에 인증키 붙여넣기"
                          autoComplete="off"
                          spellCheck={false}
                          className="w-[30ch] max-sm:w-[21ch] bg-transparent font-mono text-[12.5px] max-sm:text-[11px] text-[#fde68a] placeholder:text-[#94a3b8] border-b border-dashed border-[#94a3b8] focus:border-[#7ee2b8] focus:outline-none disabled:opacity-60 px-1"
                        />
                        <span className="text-[#7ee2b8]">&quot;</span>
                        <span className="text-[#e2e8f0]">;</span>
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
                        <span className="text-[#94a3b8]">{"// 기상청에 요청"}</span>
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
                        실행
                      </button>
                      {apiKey && editingKey && (
                        /* 저장된 키가 있을 때만 — 새 키 입력을 취소하고 저장된 키 카드로 복귀 */
                        <button
                          onClick={() => {
                            setEditingKey(false);
                            setKeyDraft("");
                            setKeyError(null);
                          }}
                          disabled={keyChecking}
                          className="text-xs font-bold text-[#94a3b8] border border-[#334155] rounded-lg px-3 py-1.5 hover:text-[#e2e8f0] disabled:opacity-40 shrink-0"
                        >
                          취소
                        </button>
                      )}
                      <span className="text-[11px] font-mono text-[#94a3b8]" role="status">
                        {keyChecking
                          ? "인증키를 저장하는 중…"
                          : "빈칸에 인증키를 붙여넣고 실행을 눌러요 (키는 이 PC에만 저장돼요)"}
                      </span>
                    </div>
                  </div>
                  {keyError && (
                    <p className="flex items-start gap-1.5 text-xs font-bold text-[#C0392B] mt-2">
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
      label: "실황 확인",
      title: "진짜 날씨 받아오기",
      sub: "내 위치의 지금 날씨를 기상청에서 받아와 데이터베이스에 쌓아요",
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {/* 코드에 키가 들어가는 모습 */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>내 키를 넣으면 이런 요청이 돼요</StepTitle>
              <p className="text-sm text-txt2 mb-3">
                붙여넣은 키가{" "}
                <b>
                  <Term
                    word="serviceKey"
                    desc="코드에서 인증키(출입증)를 넣는 자리 이름이에요. 여기에 내 키가 자동으로 채워져요."
                  />{" "}
                  자리
                </b>
                에, 내 위치는 기상청 격자 좌표(nx, ny)로 바뀌어 들어가요. 기상청에 보내는
                요청은 이렇게 생겼어요.
              </p>
              <CodeView
                parts={[
                  "// 내 키로 만든 기상청 요청\n",
                  'const url =\n  "https://apis.data.go.kr/1360000/"\n  + "VilageFcstInfoService_2.0/getUltraSrtNcst"\n  + "?serviceKey=',
                  { slot: "인증키", value: keyMasked },
                  '"\n  + "&base_date=오늘&base_time=지금&dataType=JSON"\n  + "&nx=',
                  { slot: "nx", value: lastGrid ? String(lastGrid.nx) : null },
                  '&ny=',
                  { slot: "ny", value: lastGrid ? String(lastGrid.ny) : null },
                  '";\nconst res = await fetch(url); // 기상청에 진짜 요청!',
                ]}
              />
              {/* 학생 키는 화면 밖으로 나가지 않는다 — 실제 호출은 서버 키로 한다.
                  이 사실을 감추면 "아무 문자열이나 넣어도 되네"를 발견한 순간
                  STEP 1이 통째로 무너지므로, 이유까지 그대로 밝힌다. */}
              <p className="mt-2.5 text-[11px] text-txt3 leading-relaxed">
                아래 버튼이 보내는 호출은 <b className="text-txt2">수업용 서버 키</b>로
                나가요. 내 키는 이 PC에만 두고 밖으로 보내지 않아요 — 인증키는 남에게
                알려주면 안 되니까요. 집에서 같은 코드를 실행할 때 내 키를 넣으면 똑같이
                동작해요.
              </p>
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
                <StepTitle n={2}>내 위치 실황 확인</StepTitle>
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
                      켜짐
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      잠김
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
                    아직 인증키가 없어서 날씨 기능이 잠겨 있어요
                  </p>
                  <p className="text-xs text-txt3 mt-1">
                    이전 단계(키 입력)에서 인증키를 저장하면 이 버튼이 살아나요.
                  </p>
                  <button
                    disabled
                    className="mt-3 bg-bg-card border border-brd text-txt3 font-extrabold text-sm px-5 py-2.5 rounded-xl opacity-60 cursor-not-allowed"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Lock className="w-4 h-4" />
                      내 위치 날씨 가져오기
                    </span>
                  </button>
                </div>
              ) : (
                /* 잠금 해제 — 인증키를 저장하면 실제 호출 버튼이 살아난다 */
                <>
                  <p className="text-sm text-txt2 mb-3">
                    기상청{" "}
                    <Term
                      word="초단기실황"
                      desc="기상청이 매시간 발표하는 '지금 실제로 관측된 날씨'예요. 기온(T1H)·습도(REH)·강수형태(PTY) 등이 들어 있어요."
                    />
                    에서 지금 이 순간의 날씨를 받아와요.
                  </p>
                  <button
                    onClick={fetchMyLocation}
                    disabled={busy}
                    className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40"
                  >
                    {phase === "locating" ? (
                      "내 위치 확인 중…"
                    ) : phase === "fetching" ? (
                      "기상청에서 받아오는 중…"
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-4 h-4" />
                        내 위치 날씨 가져오기
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => setShowRegions((v) => !v)}
                    className="block mt-3 text-xs font-bold text-txt3 underline underline-offset-2 hover:text-g1"
                  >
                    위치 권한이 어려우면 지역을 골라 호출하기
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
                          {r.name}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* 네트워크/서버 오류 시에만 체험 모드 안내 (학생 키 검증 에러는 발생하지 않음) */}
                  {errorMsg && (
                    <div className="mt-4 rounded-xl p-4 bg-[#FEF3F2] border border-[#F5C6C6]">
                      <p className="flex items-start gap-1.5 text-sm font-bold text-[#C0392B] mb-2.5">
                        <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </p>
                      <button
                        onClick={runSim}
                        disabled={busy}
                        className="bg-bg-card border-2 border-brd text-txt2 font-bold text-sm px-4 py-2 rounded-xl hover:border-g3 disabled:opacity-50"
                      >
                        {phase === "sim" ? (
                          "체험 데이터 만드는 중…"
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <FlaskConical className="w-4 h-4" />
                            체험 모드로 진행 (시뮬레이션 날씨)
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
                    {latest.region} {latest.temp}°C · {latest.sky}
                  </p>
                  <p className="text-xs text-txt3">가장 최근에 받아온 날씨</p>
                </div>
              </div>
            )}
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
              emptyHint="아직 호출 전이에요. '내 위치 날씨 가져오기'를 눌러보세요."
              format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
            />
            {active && (
              <>
                <DoneBanner
                  href="/control/app"
                  cta={
                    <span className="inline-flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4" />
                      내 앱에서 확인
                    </span>
                  }
                >
                  홈 화면의 날씨 기능이 켜졌어요!
                </DoneBanner>
                <button
                  onClick={() => deactivateStation(room, "weather")}
                  className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2"
                >
                  연결 해제
                </button>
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
        step={1}
        emoji={<CloudSun className="w-8 h-8 text-g1" />}
        title="공공데이터 날씨 연결"
        sub="진짜 기상청 공공 API를 호출해 지금 날씨를 받아와요"
        active={active}
      />

      {/* 세부 단계 위저드 — 한 화면에 한 단계씩, 이전/다음으로 이동 (위치는 방별 저장) */}
      <div className="mt-5">
        <StepWizard storageKey={wizardKey("weather", room)} steps={steps} />
      </div>
    </LabShell>
  );
}
