"use client";

// ━━━ STEP 1 — 공공데이터 날씨 연결 (PC 레이아웃) ━━━
import { useState } from "react";
import {
  useRoom,
  useRoomState,
  insertWeather,
  activateStation,
  deactivateStation,
} from "@/lib/sim";
import {
  LabShell,
  LabColumns,
  RoomBadge,
  StationTitle,
  ConceptCard,
  StepTitle,
  CodeView,
  SupabasePanel,
  DoneBanner,
  fmtTime,
  Term,
} from "../shared";

const REGIONS = [
  { name: "서울", base: 26, skies: ["맑음", "구름"] },
  { name: "대전", base: 28, skies: ["맑음", "구름", "비"] },
  { name: "광주", base: 29, skies: ["구름", "비"] },
  { name: "부산", base: 25, skies: ["맑음", "구름"] },
  { name: "제주", base: 27, skies: ["비", "구름"] },
];
const SKY_EMOJI: Record<string, string> = { 맑음: "☀️", 구름: "⛅", 비: "🌧️" };

function genKey() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
  let s = "";
  for (let i = 0; i < 32; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s + "%3D%3D";
}

type Phase = "idle" | "issuing" | "keyed" | "fetching";

export default function WeatherStationPage() {
  const [room] = useRoom();
  const state = useRoomState(room);
  const active = state.stations.weather.active;

  const [region, setRegion] = useState(REGIONS[0]);
  const [phase, setPhase] = useState<Phase>(active ? "keyed" : "idle");
  const [apiKey, setApiKey] = useState<string | null>(null);

  const issueKey = () => {
    setPhase("issuing");
    setTimeout(() => {
      setApiKey(genKey());
      setPhase("keyed");
    }, 900);
  };

  const fetchWeather = () => {
    setPhase("fetching");
    setTimeout(() => {
      const sky = region.skies[Math.floor(Math.random() * region.skies.length)];
      const temp = +(region.base + (Math.random() * 4 - 2)).toFixed(1);
      insertWeather(room, { region: region.name, temp, sky });
      activateStation(room, "weather", { region: region.name, temp, sky });
      setPhase("keyed");
    }, 1100);
  };

  const keyMasked = apiKey ? apiKey.slice(0, 8) + "…" + apiKey.slice(-4) : null;
  const latest = state.weather_cache[state.weather_cache.length - 1];

  return (
    <LabShell backHref="/control" right={<RoomBadge room={room} />}>
      <StationTitle
        step={1}
        emoji="🌤"
        title="공공데이터 날씨 연결"
        sub="기상청 공공 API를 연결해 날씨를 받아와요"
        active={active}
      />

      <LabColumns
        left={
          <>
            <ConceptCard emoji="🏛️" title="공공데이터가 뭐예요?">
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
              (출입증)가 필요해요. 우리 앱은 이 키로 기상청에 날씨를 물어봅니다.
            </ConceptCard>

            {/* ① 인증키 발급 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={1}>인증키 발급받기 (가상)</StepTitle>
              <p className="text-sm text-txt2 mb-3">
                실제 수업에선 data.go.kr에서 받지만, 여기선 버튼 한 번으로 발급돼요.
              </p>
              {phase === "idle" ? (
                <button
                  onClick={issueKey}
                  className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition"
                >
                  🔑 인증키 발급받기
                </button>
              ) : phase === "issuing" ? (
                <div className="inline-block bg-bg-main border border-brd text-txt3 font-bold text-sm px-5 py-2.5 rounded-xl">
                  발급 중…
                </div>
              ) : (
                <div className="bg-g5 border border-g4 rounded-xl p-3.5 flex items-center gap-2.5">
                  <span>✅</span>
                  <div className="min-w-0">
                    <p className="text-[11px] text-txt3">발급된 인증키</p>
                    <p className="text-[13px] font-mono font-bold text-g1 truncate">
                      {keyMasked}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* ② 코드에 키 자동 끼우기 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={2}>이 키가 실제 코드에 들어가요</StepTitle>
              <p className="text-sm text-txt2 mb-3">
                직접 타이핑하지 않아도 돼요. 발급되면{" "}
                <b>
                  <Term
                    word="serviceKey"
                    desc="코드에서 인증키(출입증)를 넣는 자리 이름이에요. 여기에 발급받은 키가 자동으로 채워져요."
                  />{" "}
                  자리
                </b>
                에 자동으로 채워집니다.
              </p>
              <CodeView
                parts={[
                  "// app/api/kma/route.ts (실제 앱 코드)\n",
                  "const url =\n  `...getVilageFcst?serviceKey=",
                  {
                    slot: "인증키",
                    value: phase === "idle" || phase === "issuing" ? null : keyMasked,
                  },
                  "`\n  + `&nx=${nx}&ny=${ny}`;\n",
                  "const res = await fetch(url); // 기상청에 날씨 요청",
                ]}
              />
            </div>

            {/* ③ 지역 선택 + 데이터 받아오기 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={3}>날씨 데이터 받아오기</StepTitle>
              <p className="text-sm text-txt2 mb-3">우리 동네를 고르고 호출해 보세요.</p>
              <div className="flex flex-wrap gap-2 mb-4">
                {REGIONS.map((r) => (
                  <button
                    key={r.name}
                    onClick={() => setRegion(r)}
                    disabled={phase === "issuing" || phase === "fetching"}
                    className={`px-4 py-2 rounded-xl text-sm font-bold transition ${
                      region.name === r.name
                        ? "bg-g1 text-white"
                        : "bg-bg-main border border-brd text-txt2 hover:border-g3"
                    }`}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
              <button
                onClick={fetchWeather}
                disabled={phase === "idle" || phase === "issuing" || phase === "fetching"}
                className="bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40"
              >
                {phase === "fetching"
                  ? "기상청에서 받아오는 중…"
                  : phase === "idle"
                  ? "먼저 인증키를 발급받아 주세요"
                  : "🌤 날씨 데이터 받아오기"}
              </button>
            </div>
          </>
        }
        right={
          <>
            {latest && (
              <div className="flex items-center gap-3 bg-bg-card border border-brd rounded-2xl p-4">
                <span className="text-4xl">{SKY_EMOJI[latest.sky] ?? "🌡"}</span>
                <div>
                  <p className="text-base font-extrabold">
                    {latest.region} {latest.temp}°C · {latest.sky}
                  </p>
                  <p className="text-xs text-txt3">방금 기상청에서 받아온 값</p>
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
              emptyHint="아직 호출 전이에요. ③에서 '날씨 데이터 받아오기'를 눌러보세요."
              format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
            />
            {active && (
              <>
                <DoneBanner href="/control/app" cta="📱 내 앱에서 확인">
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
          </>
        }
      />
    </LabShell>
  );
}
