import { NextRequest, NextResponse } from "next/server";
import { fetchUpstream, UpstreamError } from "@/lib/upstream";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 기상청 초단기실황 프록시 (STEP 1 실습용)
//   ▸ 브라우저에서 기상청 API를 직접 부르면 CORS로 막히므로 서버가 대신 호출.
//   ▸ 학생이 발급받은 serviceKey는 요청 body로만 받아 그대로 전달한다.
//     서버 어디에도 저장·로깅하지 않는다. (환경변수·하드코딩 키 없음)
//   ▸ 격자 변환·시각 계산은 메인 앱 doctor_green/app/api/kma/route.ts에서 이식.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const KMA_BASE = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0";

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

const PTY_TEXT: Record<string, string> = {
  "0": "없음", "1": "비", "2": "비/눈", "3": "눈",
  "5": "빗방울", "6": "빗방울눈날림", "7": "눈날림",
};

// 공공데이터포털 공통 에러코드 → 학생용 한국어 안내
const PORTAL_ERROR_FRIENDLY: Record<string, string> = {
  "20": "이 인증키로는 아직 서비스를 쓸 수 없어요. 공공데이터포털에서 '기상청_단기예보 조회서비스' 활용신청이 승인됐는지 확인해 주세요.",
  "21": "일시적으로 사용이 중지된 인증키예요. 공공데이터포털 마이페이지를 확인해 주세요.",
  "22": "오늘 호출 가능한 횟수를 모두 사용했어요. 내일 다시 시도하거나 체험 모드로 진행해 주세요.",
  "30": "공공데이터포털에 등록되지 않은 인증키예요. 일반 인증키(Decoding)를 다시 복사해 붙여넣어 주세요. 방금 활용신청을 했다면 키 등록까지 몇 분~1시간 걸릴 수 있어요.",
  "31": "인증키의 사용 기한이 지났어요. 공공데이터포털에서 연장 신청해 주세요.",
  "32": "등록되지 않은 IP에서의 호출이라 거절됐어요.",
};

interface NcstItem { category: string; obsrValue: string; }
interface FcstItem { category: string; fcstTime: string; fcstValue: string; }
interface KmaEnvelope {
  response?: {
    header?: { resultCode?: string; resultMsg?: string };
    body?: { items?: { item?: NcstItem[] & FcstItem[] } };
  };
}

// 키 오류 시 기상청은 JSON 대신 XML(OpenAPI_ServiceResponse)을 돌려준다.
function detectPortalError(text: string): { code: string; msg: string } | null {
  if (!text.includes("OpenAPI_ServiceResponse")) return null;
  const code = /<returnReasonCode>\s*(\d+)\s*<\/returnReasonCode>/.exec(text)?.[1] ?? "99";
  const msg = /<returnAuthMsg>\s*([^<]+?)\s*<\/returnAuthMsg>/.exec(text)?.[1] ?? "UNKNOWN_ERROR";
  return { code, msg };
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
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  let serviceKey = typeof body.serviceKey === "string" ? body.serviceKey.trim() : "";
  if (!serviceKey) {
    return NextResponse.json(
      { error: "NO_KEY", friendly: "인증키를 먼저 입력해 주세요." },
      { status: 400 }
    );
  }
  // 인코딩(Encoding) 키를 붙여넣은 경우 자동으로 디코딩해서 사용
  if (/%[0-9A-Fa-f]{2}/.test(serviceKey)) {
    try {
      serviceKey = decodeURIComponent(serviceKey);
    } catch {
      /* 그대로 사용 */
    }
  }

  const lat = Number(body.lat);
  const lon = Number(body.lon);
  let nx = Number(body.nx);
  let ny = Number(body.ny);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    ({ nx, ny } = latLonToKmaGrid(lat, lon));
  }
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    return NextResponse.json(
      { error: "NO_LOCATION", friendly: "위치(lat, lon) 또는 격자(nx, ny)가 필요해요." },
      { status: 400 }
    );
  }

  const encodedKey = encodeURIComponent(serviceKey);
  const t = getNcstBase();

  try {
    const url =
      `${KMA_BASE}/getUltraSrtNcst?serviceKey=${encodedKey}` +
      `&pageNo=1&numOfRows=60&dataType=JSON` +
      `&base_date=${t.base_date}&base_time=${t.base_time}&nx=${nx}&ny=${ny}`;
    const res = await fetchUpstream(url, { timeoutMs: 8000, cache: "no-store" });
    const text = await res.text();

    const portalErr = detectPortalError(text);
    if (portalErr) {
      return NextResponse.json(
        {
          error: portalErr.msg,
          code: portalErr.code,
          friendly:
            PORTAL_ERROR_FRIENDLY[portalErr.code] ??
            `기상청이 호출을 거절했어요 (${portalErr.msg}).`,
        },
        { status: 502 }
      );
    }

    let raw: KmaEnvelope;
    try {
      raw = JSON.parse(text) as KmaEnvelope;
    } catch {
      return NextResponse.json(
        { error: "BAD_RESPONSE", friendly: "기상청 응답을 해석하지 못했어요. 잠시 후 다시 시도해 주세요." },
        { status: 502 }
      );
    }

    const header = raw.response?.header;
    if (header?.resultCode !== "00") {
      const code = header?.resultCode ?? "99";
      return NextResponse.json(
        {
          error: header?.resultMsg ?? "UNKNOWN_ERROR",
          code,
          friendly:
            PORTAL_ERROR_FRIENDLY[code] ??
            `기상청이 오류를 돌려줬어요 (${header?.resultMsg ?? code}).`,
        },
        { status: 502 }
      );
    }

    const items = (raw.response?.body?.items?.item ?? []) as NcstItem[];
    const obs: Record<string, string> = {};
    items.forEach((it) => {
      obs[it.category] = it.obsrValue;
    });

    const temp = obs.T1H != null ? parseFloat(obs.T1H) : NaN;
    const hum = obs.REH != null ? parseFloat(obs.REH) : null;
    const wind = obs.WSD != null ? parseFloat(obs.WSD) : null;
    const rain1h = obs.RN1 != null ? parseFloat(obs.RN1) || 0 : 0;
    const pty = obs.PTY != null ? parseInt(obs.PTY, 10) || 0 : 0;

    if (Number.isNaN(temp)) {
      return NextResponse.json(
        { error: "NO_DATA", friendly: "이 위치의 실황 자료가 아직 없어요. 잠시 후 다시 시도해 주세요." },
        { status: 502 }
      );
    }

    // 하늘 상태: 강수 중이면 PTY로 결정, 아니면 초단기예보 SKY(실패 시 맑음)
    let sky: string;
    if ([1, 2, 5, 6].includes(pty)) sky = "비";
    else if ([3, 7].includes(pty)) sky = "눈";
    else sky = (await fetchSky(encodedKey, nx, ny)) ?? "맑음";

    return NextResponse.json({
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
    });
  } catch (e) {
    // 주의: serviceKey가 들어간 URL·응답은 절대 로깅하지 않는다
    const status = e instanceof UpstreamError ? e.status : 502;
    console.error("KMA proxy error: upstream status", status);

    // 공공데이터포털 게이트웨이는 잘못된/미등록 키에 401(Unauthorized)을 돌려준다
    if (status === 401 || status === 403) {
      return NextResponse.json(
        {
          error: "SERVICE_KEY_IS_NOT_REGISTERED_ERROR",
          code: "30",
          friendly: PORTAL_ERROR_FRIENDLY["30"],
        },
        { status: 502 }
      );
    }
    if (status === 429) {
      return NextResponse.json(
        {
          error: "LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR",
          code: "22",
          friendly: PORTAL_ERROR_FRIENDLY["22"],
        },
        { status: 502 }
      );
    }
    return NextResponse.json(
      {
        error: "FETCH_FAILED",
        friendly: "기상청 서버에 연결하지 못했어요. 인터넷 연결을 확인하고 잠시 후 다시 시도해 주세요.",
      },
      { status: 502 }
    );
  }
}
