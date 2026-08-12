import { NextRequest, NextResponse } from "next/server";
import { fetchUpstream, UpstreamError } from "@/lib/upstream";
import { clientIp, createRateLimiter } from "@/lib/rateLimit";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 기상청 초단기실황 프록시 (STEP 1 실습용)
//   ▸ 실제 기상청 호출은 서버에 미리 넣어둔 KMA_SERVICE_KEY(.env.local)로 수행한다.
//   ▸ 학생이 붙여넣는 인증키는 화면에서 "잠금 해제" 연출에만 쓰이고, 이 라우트로
//     전송되지도(요청 body에 serviceKey 없음), 실제 호출에 사용되지도 않는다.
//   ▸ 브라우저에서 기상청 API를 직접 부르면 CORS로 막히므로 서버가 대신 호출.
//   ▸ 서버 키가 없거나 상류(기상청) 호출이 실패하면 명확한 에러 코드를 돌려주고,
//     클라이언트가 친절한 한국어 안내 + 🧪 체험 모드(시뮬레이션 날씨)로 폴백한다.
//   ▸ 격자 변환·시각 계산은 메인 앱 doctor_green/app/api/kma/route.ts에서 이식.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const KMA_BASE = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0";

// 실제 호출에 쓰는 서버 키(운영자가 .env.local에 넣어둔 일반 인증키 Decoding).
// 학생 키가 아니다. 값은 로그·응답 어디에도 노출하지 않는다.
const KMA_SERVICE_KEY = process.env.KMA_SERVICE_KEY;

// 서버 키 문제·상류 오류는 모두 학생에게 "체험 모드로 진행" 안내로 수렴시킨다.
const UPSTREAM_FRIENDLY =
  "지금 기상청에서 실제 날씨를 받아오지 못했어요. 잠시 후 다시 시도하거나 🧪 체험 모드로 진행해 주세요.";

// 위경도 → 기상청 격자(nx, ny) 변환 (dfs_xy_conv)
function latLonToKmaGrid(lat: number, lon: number) {
  const RE = 6371.00877, GRID = 5.0;
  const SLAT1 = 30.0, SLAT2 = 60.0, OLON = 126.0, OLAT = 38.0;
  const XO = 43, YO = 136, DEGRAD = Math.PI / 180.0;
  const re = RE / GRID;
  const slat1 = SLAT1 * DEGRAD, slat2 = SLAT2 * DEGRAD;
  const olon = OLON * DEGRAD, olat = OLAT * DEGRAD;
  let sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);
  let sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sf = Math.pow(sf, sn) * Math.cos(slat1) / sn;
  let ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
  ro = re * sf / Math.pow(ro, sn);
  let ra = Math.tan(Math.PI * 0.25 + lat * DEGRAD * 0.5);
  ra = re * sf / Math.pow(ra, sn);
  let theta = lon * DEGRAD - olon;
  if (theta > Math.PI) theta -= 2.0 * Math.PI;
  if (theta < -Math.PI) theta += 2.0 * Math.PI;
  theta *= sn;
  return {
    nx: Math.floor(ra * Math.sin(theta) + XO + 0.5),
    ny: Math.floor(ro - ra * Math.cos(theta) + YO + 0.5),
  };
}

// KST 현재 시각 — 서버 타임존에 의존하지 않도록 UTC 게터 + 9시간 오프셋
const kstNow = () => new Date(Date.now() + 9 * 3600 * 1000);
const pad2 = (n: number) => String(n).padStart(2, "0");
const fmtDate = (d: Date) =>
  `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}`;

// 초단기실황: 매시 정각 관측 → 약 10분 뒤 제공. 정시+10분 전이면 한 시간 전 자료 사용.
function getNcstBase() {
  const d = kstNow();
  if (d.getUTCMinutes() < 10) d.setUTCHours(d.getUTCHours() - 1);
  return { base_date: fmtDate(d), base_time: `${pad2(d.getUTCHours())}00` };
}

// 초단기예보(하늘상태 SKY용): 매시 30분 발표 → 약 45분 이후 제공.
function getFcstBase() {
  const d = kstNow();
  if (d.getUTCMinutes() < 45) d.setUTCHours(d.getUTCHours() - 1);
  return { base_date: fmtDate(d), base_time: `${pad2(d.getUTCHours())}30` };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 상류 호출 절약 + 남용 방지
//   ▸ 배포 URL이 공개라 외부에서 이 라우트를 반복 호출하면 운영자 계정의 일일
//     트래픽이 소진되고, 그 순간 수업 전원이 체험 모드로 떨어진다.
//   ▸ 초단기실황은 매시 정각 관측이라 60초 캐시로도 "지금 날씨"가 흐려지지 않는다.
//     한 교실 15명이 같은 지역 버튼을 누르면 상류 호출은 1회로 접힌다.
//   ▸ 서버리스라 인스턴스가 여러 개일 수 있어 둘 다 최선 노력 방어다. 그래도
//     한 인스턴스에 몰리는 실제 수업 패턴(같은 공인 IP·같은 격자)은 대부분 흡수한다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 200;
const RATE_WINDOW_MS = 60_000;
// 분당 IP별 요청 수. 교실 15명이 하나의 공인 IP(NAT)로 나가므로 넉넉해야 한다 —
// 전원이 동시에 눌러 재시도까지 해도 분당 40~50이고, 이 값에 걸리면 막으려던 것
// (수업이 멈추는 상황)을 스스로 만들게 된다. 상류 호출을 실제로 줄이는 건 위 캐시이고,
// 이 제한은 스크립트로 긁는 외부 남용만 끊는 상한이다.
//   ⚠️ 아래 UPSTREAM_BUDGET_MAX(전역 상류 예산) 보다 커서는 안 된다 — 크면 단일 발신자
//   혼자서도(자기 IP 상한에는 한 번도 안 걸리면서) 전역 예산을 매 분 통째로 써 버릴 수
//   있어, IP별 상한이 사실상 아무것도 못 끊는다. 좌표만 바꿔가며 계속 부르면(캐시가
//   매번 빗나간다) 이 값 하나로 전역 예산 소진 여부가 갈린다.
const RATE_MAX = 55;

const gridCache = new Map<string, { at: number; body: unknown }>();
const rateLimit = createRateLimiter({ windowMs: RATE_WINDOW_MS, max: RATE_MAX });

// ━━━ 상류 호출 총량 상한 (IP 와 무관) ━━━
//   IP별 상한만으로는 **운영자 계정의 일일 쿼터**를 지키지 못한다. 캐시는 격자별이라
//   격자를 바꿔 가며 부르면(유효 격자가 37,697칸이다) 적중률이 0이 되고, 응답 한 건이
//   상류 두 건(실황 + 초단기예보)이라 한 브라우저가 분당 수백 건을 낼 수 있다. 쿼터가
//   타면 그 뒤의 모든 수업이 STEP 1 실호출을 잃고, 교사가 앱에서 되돌릴 방법이 없다.
//   한 교실이 실제로 쓰는 양은 분당 10건 안팎(지역 8곳 + 내 위치, 60초 캐시)이므로
//   60이면 정상 사용에 넉넉하고 남용은 끊는다. 서버리스라 인스턴스별 최선 노력이다.
//   ⚠️ 위 RATE_MAX(IP별 상한) 은 이 값보다 커서는 안 된다(위 주석 참고).
const UPSTREAM_BUDGET_MAX = 60;
const upstreamBudget = createRateLimiter({ windowMs: 60_000, max: UPSTREAM_BUDGET_MAX, maxKeys: 4 });
const BUDGET_KEY = "kma-upstream";

// ━━━ 같은 격자 동시 요청 합치기 (single flight) ━━━
//   교실에서는 전원이 같은 지역 버튼을 동시에 누른다. 캐시는 첫 응답이 돌아온 뒤에야
//   채워지므로, 그 사이에 도착한 요청은 전부 캐시를 비껴가 각자 상류를 불렀다.
//   같은 격자가 이미 날아가 있으면 그 결과를 함께 받는다 — 상류 호출이 1회로 접힌다.
const inflight = new Map<string, Promise<{ status: number; body: unknown }>>();

function cacheGet(key: string): unknown | null {
  const hit = gridCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at >= CACHE_TTL_MS) {
    gridCache.delete(key);
    return null;
  }
  return hit.body;
}

function cacheSet(key: string, body: unknown) {
  if (gridCache.size >= CACHE_MAX) {
    const oldest = gridCache.keys().next().value;
    if (oldest !== undefined) gridCache.delete(oldest);
  }
  gridCache.set(key, { at: Date.now(), body });
}

// ━━━ 격자 범위 검사 ━━━
//   ▸ 60초 캐시는 "같은 격자면 상류를 다시 부르지 않는다"로 상류 호출을 접는데,
//     격자 값을 검사하지 않으면 매 요청 다른 nx·ny 를 넣어 캐시를 헛돌게 할 수
//     있다. 캐시는 200칸에서 가장 오래된 것부터 버리므로, 무작위 격자를 흘려
//     넣으면 교실이 방금 채운 칸이 밀려나고 모든 요청이 상류로 나간다.
//     한 번 나갈 때마다 실황·예보 두 번이라 운영자 일일 쿼터가 그만큼 빨리 준다.
//   ▸ 기상청 5km 격자는 남한을 덮는 유한한 판이다. 그 밖 좌표는 상류에도 자료가
//     없어 어차피 NO_DATA 로 끝난다 — 나가기 전에 여기서 끊는다.
const GRID_NX_MAX = 149;
const GRID_NY_MAX = 253;
const inGrid = (nx: number, ny: number) =>
  Number.isInteger(nx) && nx >= 1 && nx <= GRID_NX_MAX &&
  Number.isInteger(ny) && ny >= 1 && ny <= GRID_NY_MAX;
// 남한을 넉넉히 감싸는 위경도 상자 (제주 남단·독도까지 포함)
const IN_KOREA = (lat: number, lon: number) =>
  lat >= 32 && lat <= 40 && lon >= 123 && lon <= 133;

const PTY_TEXT: Record<string, string> = {
  "0": "없음", "1": "비", "2": "비/눈", "3": "눈",
  "5": "빗방울", "6": "빗방울눈날림", "7": "눈날림",
};

interface NcstItem { category: string; obsrValue: string; }
interface FcstItem { category: string; fcstTime: string; fcstValue: string; }
interface KmaEnvelope {
  response?: {
    header?: { resultCode?: string; resultMsg?: string };
    body?: { items?: { item?: NcstItem[] & FcstItem[] } };
  };
}

// 키/서비스 오류 시 기상청은 JSON 대신 XML(OpenAPI_ServiceResponse)을 돌려준다.
// 서버 키 상태를 운영자가 파악할 수 있도록 코드만 뽑아 로깅한다(키 값은 절대 로깅 안 함).
function detectPortalError(text: string): { code: string } | null {
  if (!text.includes("OpenAPI_ServiceResponse")) return null;
  const code = /<returnReasonCode>\s*(\d+)\s*<\/returnReasonCode>/.exec(text)?.[1] ?? "99";
  return { code };
}

// 하늘 상태: 초단기예보의 SKY(1 맑음 / 3 구름많음 / 4 흐림). 실패해도 null만 반환.
async function fetchSky(encodedKey: string, nx: number, ny: number): Promise<string | null> {
  try {
    const t = getFcstBase();
    const url =
      `${KMA_BASE}/getUltraSrtFcst?serviceKey=${encodedKey}` +
      `&pageNo=1&numOfRows=60&dataType=JSON` +
      `&base_date=${t.base_date}&base_time=${t.base_time}&nx=${nx}&ny=${ny}`;
    const res = await fetchUpstream(url, { timeoutMs: 6000, retries: 0, cache: "no-store" });
    const raw = (await res.json()) as KmaEnvelope;
    if (raw?.response?.header?.resultCode !== "00") return null;
    const items = (raw.response?.body?.items?.item ?? []) as FcstItem[];
    const sky = items
      .filter((it) => it.category === "SKY")
      .sort((a, b) => a.fcstTime.localeCompare(b.fcstTime))[0]?.fcstValue;
    if (sky === "1") return "맑음";
    if (sky === "3" || sky === "4") return "구름";
    return sky ? "맑음" : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  // 서버에 기상청 키가 없으면 실제 호출이 불가능 → 학생을 체험 모드로 유도
  if (!KMA_SERVICE_KEY) {
    console.error("KMA proxy: KMA_SERVICE_KEY 환경변수가 없습니다 (.env.local 확인)");
    return NextResponse.json(
      {
        error: "NO_SERVER_KEY",
        friendly: "지금 서버에 기상청 인증키가 준비되어 있지 않아요. 🧪 체험 모드로 진행해 주세요.",
      },
      { status: 503 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  // 위치(lat, lon) 또는 격자(nx, ny)만 받는다. 학생 키(serviceKey)는 받지 않는다.
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  let nx = Number(body.nx);
  let ny = Number(body.ny);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    if (!IN_KOREA(lat, lon)) {
      return NextResponse.json(
        {
          error: "OUT_OF_RANGE",
          friendly:
            "기상청 실황은 우리나라 안에서만 받아올 수 있어요. 아래에서 지역을 골라 주세요.",
        },
        { status: 400 }
      );
    }
    ({ nx, ny } = latLonToKmaGrid(lat, lon));
  }
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    return NextResponse.json(
      { error: "NO_LOCATION", friendly: "위치(lat, lon) 또는 격자(nx, ny)가 필요해요." },
      { status: 400 }
    );
  }
  if (!inGrid(nx, ny)) {
    return NextResponse.json(
      {
        error: "OUT_OF_RANGE",
        friendly:
          "기상청 실황은 우리나라 안에서만 받아올 수 있어요. 아래에서 지역을 골라 주세요.",
      },
      { status: 400 }
    );
  }

  const encodedKey = encodeURIComponent(KMA_SERVICE_KEY);
  const t = getNcstBase();

  // 같은 격자·같은 발표시각이면 60초 동안 상류를 다시 부르지 않는다
  const cacheKey = `${nx}:${ny}:${t.base_date}${t.base_time}`;
  const cached = cacheGet(cacheKey);
  if (cached) return NextResponse.json(cached);

  // 같은 격자가 이미 상류로 날아가 있으면 그 결과를 함께 받는다 — 캐시는 첫 응답이
  //   돌아온 뒤에야 채워지므로, 전원이 같은 지역 버튼을 동시에 누르는 교실에서는
  //   그 사이 도착분이 전부 캐시를 비껴가 각자 상류를 불렀다(상류 호출 1회로 접힌다).
  const joined = inflight.get(cacheKey);
  if (joined) {
    const r = await joined;
    return NextResponse.json(r.body, { status: r.status });
  }

  // 두 상한 모두 **상류에 실제로 나갈 요청만** 센다 — /api/device·/api/score 와 같은 원칙이다.
  //   앞에 두면 ① 규격을 벗어난 요청(격자 밖·본문 없음) ② 캐시 적중 ③ 위에서 합류한 요청까지
  //   한도를 깎는다. 교실은 NAT 로 공인 IP 하나를 공유하므로, 그러면 학생 한 명이 400·캐시
  //   적중만 반복해도 60초 동안 반 전체의 STEP 1 을 막을 수 있다 — 제한이 공격 도구가 된다.
  //   여기로 내리면 남는 것은 「상류를 실제로 부르는 횟수」뿐이고, 그게 지키려던 값이다.
  if (rateLimit.over(clientIp(req)) || upstreamBudget.over(BUDGET_KEY)) {
    return NextResponse.json(
      {
        error: "RATE_LIMITED",
        friendly: "요청이 너무 잦아요. 잠시 후 다시 눌러 주세요.",
      },
      { status: 429 }
    );
  }

  const work = (async (): Promise<{ status: number; body: unknown }> => {
  try {
    const url =
      `${KMA_BASE}/getUltraSrtNcst?serviceKey=${encodedKey}` +
      `&pageNo=1&numOfRows=60&dataType=JSON` +
      `&base_date=${t.base_date}&base_time=${t.base_time}&nx=${nx}&ny=${ny}`;
    const res = await fetchUpstream(url, { timeoutMs: 8000, cache: "no-store" });
    const text = await res.text();

    // 서버 키 문제(만료·미승인·미등록 IP 등)면 게이트웨이가 XML을 돌려준다.
    const portalErr = detectPortalError(text);
    if (portalErr) {
      console.error("KMA proxy: upstream portal error code", portalErr.code);
      return {
        status: 502,
        body: { error: "UPSTREAM_REJECTED", code: portalErr.code, friendly: UPSTREAM_FRIENDLY },
      };
    }

    let raw: KmaEnvelope;
    try {
      raw = JSON.parse(text) as KmaEnvelope;
    } catch {
      return { status: 502, body: { error: "BAD_RESPONSE", friendly: UPSTREAM_FRIENDLY } };
    }

    const header = raw.response?.header;
    if (header?.resultCode !== "00") {
      const code = header?.resultCode ?? "99";
      console.error("KMA proxy: upstream resultCode", code);
      return { status: 502, body: { error: "UPSTREAM_ERROR", code, friendly: UPSTREAM_FRIENDLY } };
    }

    const items = (raw.response?.body?.items?.item ?? []) as NcstItem[];
    const obs: Record<string, string> = {};
    items.forEach((it) => {
      obs[it.category] = it.obsrValue;
    });
    // F1: 응답 원문 보기 — 학생이 카드 ③에서 접어보는 원문. category·obsrValue만
    // 그대로 넘긴다(T1H·REH 포함, 그 외 카테고리도 그대로 — 기상청이 준 형태 그대로).
    const rawItems = items.map((it) => ({ category: it.category, obsrValue: it.obsrValue }));

    const temp = obs.T1H != null ? parseFloat(obs.T1H) : NaN;
    const hum = obs.REH != null ? parseFloat(obs.REH) : null;
    const wind = obs.WSD != null ? parseFloat(obs.WSD) : null;
    const rain1h = obs.RN1 != null ? parseFloat(obs.RN1) || 0 : 0;
    const pty = obs.PTY != null ? parseInt(obs.PTY, 10) || 0 : 0;

    if (Number.isNaN(temp)) {
      return {
        status: 502,
        body: {
          error: "NO_DATA",
          friendly:
            "이 위치의 실황 자료가 아직 없어요. 잠시 후 다시 시도하거나 🧪 체험 모드로 진행해 주세요.",
        },
      };
    }

    // 하늘 상태: 강수 중이면 PTY로 결정, 아니면 초단기예보 SKY.
    //   예보 조회가 실패하면 "맑음"으로 채우는데, 그건 **관측이 아니라 빈칸 메우기**다.
    //   값은 그대로 두되(저장 규격을 바꾸지 않는다) 그 사실을 화면이 말할 수 있게 표식을 함께 보낸다 —
    //   학생이 활동지에 「맑음」을 적으면서 창밖과 다르다고 헷갈리는 것을 막는다.
    let sky: string;
    let skyEstimated = false;
    if ([1, 2, 5, 6].includes(pty)) sky = "비";
    else if ([3, 7].includes(pty)) sky = "눈";
    else {
      const fromFcst = await fetchSky(encodedKey, nx, ny);
      if (fromFcst) sky = fromFcst;
      else {
        sky = "맑음";
        skyEstimated = true;
      }
    }

    const payload = {
      source: "KMA",
      nx,
      ny,
      baseDate: t.base_date,
      baseTime: t.base_time,
      temp,
      hum,
      wind,
      rain1h,
      pty,
      ptyText: PTY_TEXT[String(pty)] ?? "없음",
      sky,
      skyEstimated, // true = 예보를 못 받아 「비 안 옴」만 아는 상태
      items: rawItems,
    };
    cacheSet(cacheKey, payload); // 성공 응답만 캐시 — 오류는 다음 시도에서 다시 부른다
    return { status: 200, body: payload };
  } catch (e) {
    // 주의: 서버 키가 들어간 URL·응답은 절대 로깅하지 않는다
    const status = e instanceof UpstreamError ? e.status : 502;
    console.error("KMA proxy error: upstream status", status);
    return { status: 502, body: { error: "FETCH_FAILED", friendly: UPSTREAM_FRIENDLY } };
  }
  })();

  inflight.set(cacheKey, work);
  try {
    const r = await work;
    return NextResponse.json(r.body, { status: r.status });
  } finally {
    inflight.delete(cacheKey); // 다음 요청은 캐시(성공) 또는 새 호출(실패)로 간다
  }
}
