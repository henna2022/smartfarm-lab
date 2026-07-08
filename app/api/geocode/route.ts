import { NextRequest, NextResponse } from "next/server";
import { fetchUpstream } from "@/lib/upstream";

// ━━━ 위경도 → 동네 이름 (역지오코딩) — 메인 앱 app/api/geocode/route.ts 이식 ━━━
// STEP 1에서 "내 위치" 대신 실제 지역명을 보여주기 위한 보조 라우트.
// 실패해도 화면 흐름에는 지장이 없도록 항상 200 + name을 돌려준다.
export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const lat = parseFloat(searchParams.get("lat") || "");
  const lon = parseFloat(searchParams.get("lon") || "");

  if (isNaN(lat) || isNaN(lon)) {
    return NextResponse.json({ name: "내 위치" });
  }

  // 캐시 적중률을 위해 좌표를 소수 2자리(약 1.1km 격자)로 반올림해 요청 URL을 만든다.
  const latRounded = Math.round(lat * 100) / 100;
  const lonRounded = Math.round(lon * 100) / 100;

  try {
    const url =
      `https://nominatim.openstreetmap.org/reverse` +
      `?lat=${latRounded}&lon=${lonRounded}&format=json&accept-language=ko`;
    const res = await fetchUpstream(url, {
      headers: { "User-Agent": "doctor-green-edu/1.0" },
      next: { revalidate: 3600 },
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
