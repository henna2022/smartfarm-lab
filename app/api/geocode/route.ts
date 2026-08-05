import { NextRequest, NextResponse } from "next/server";
import { fetchUpstream } from "@/lib/upstream";
import { clientIp, createRateLimiter } from "@/lib/rateLimit";

// ━━━ 위경도 → 동네 이름 (역지오코딩) — 메인 앱 app/api/geocode/route.ts 이식 ━━━
// STEP 1에서 "내 위치" 대신 실제 지역명을 보여주기 위한 보조 라우트.
// 실패해도 화면 흐름에는 지장이 없도록 항상 200 + name을 돌려준다.
//
// ━━━ 남용 방어 ━━━
//   ▸ 상류(OSM Nominatim)는 무료 공용 서비스이고 초당 1회를 넘기지 말라는 이용
//     정책이 있다. 이 라우트는 키가 없어 누구나 부를 수 있으므로, 제한이 없으면
//     우리 배포가 그 정책을 어기는 창구가 된다 — 그 끝은 우리 User-Agent 차단이고,
//     그러면 수업의 지역명 표시가 죽는다.
//   ▸ 좌표를 소수 2자리로 반올림해 캐시(revalidate 1시간)를 태우지만, 좌표를
//     조금씩 흔들면 캐시가 매번 빗나간다. 그래서 캐시와 별개로 횟수를 센다.
//   ▸ 지역 버튼·위치 기반 모두 한 번에 1회다. 교실 15명이 다 눌러도 분당 30을
//     넘지 않으므로 60이면 넉넉하다.
const rateLimit = createRateLimiter({ windowMs: 60_000, max: 60 });

// 남한을 넉넉히 감싸는 위경도 상자 — 그 밖은 상류를 부르지 않는다 (/api/kma 와 같은 상자)
const IN_KOREA = (lat: number, lon: number) =>
  lat >= 32 && lat <= 40 && lon >= 123 && lon <= 133;

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const lat = parseFloat(searchParams.get("lat") || "");
  const lon = parseFloat(searchParams.get("lon") || "");

  // 화면 흐름을 막지 않는 것이 이 라우트의 규약이라, 막을 때도 200 + 기본 이름이다
  if (isNaN(lat) || isNaN(lon) || !IN_KOREA(lat, lon)) {
    return NextResponse.json({ name: "내 위치" });
  }
  if (rateLimit.over(clientIp(req))) {
    return NextResponse.json({ name: "내 위치" });
  }

  // 캐시 적중률을 위해 좌표를 소수 2자리(약 1.1km 격자)로 반올림해 요청 URL을 만든다.
  const latRounded = Math.round(lat * 100) / 100;
  const lonRounded = Math.round(lon * 100) / 100;

  try {
    const url =
      `https://nominatim.openstreetmap.org/reverse` +
      `?lat=${latRounded}&lon=${lonRounded}&format=json&accept-language=ko`;
    // 지역명은 **있으면 좋은 값**이라 오래 기다릴 이유가 없다. 기본값(8초 × 재시도 1 = 16초)을
    //   그대로 쓰면, 이 호출이 느린 동안 STEP 1 화면이 통째로 잠긴 채(busy) 남는다 —
    //   기상청 호출은 이미 끝났는데도. 3초에 끊고 「내 위치」로 이어 간다.
    const res = await fetchUpstream(url, {
      headers: { "User-Agent": "doctor-green-edu/1.0" },
      next: { revalidate: 3600 },
      timeoutMs: 3000,
      retries: 0,
    });
    const data = await res.json();
    const a = data.address || {};
    const name =
      a.city || a.town || a.county || a.municipality || a.province || a.state || "내 위치";
    return NextResponse.json({ name });
  } catch {
    return NextResponse.json({ name: "내 위치" });
  }
}
