import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import { AREA_HOME, areaOf } from "./lib/site";

// 이용자 접속기록(makenew.kr/privacy 제5·9조, 통신비밀보호법 시행령 제41조 3개월).
// Supabase(smartfarm-lab-v2) private.access_logs 에 쌓이고 3개월 뒤 pg_cron 이 지운다. makenew-site/proxy.ts 와 같은 구조.
// LOG_TOKEN 은 Vercel 서버 환경변수에만 둔다. 기록만 할 수 있고 읽을 수는 없는 토큰이다.
const LOG_URL = "https://ibgicmtqraiavqauapmm.supabase.co/rest/v1/rpc/log_access";
const PUBLISHABLE_KEY = "sb_publishable_Uw3jgsvlvmi7jYiM7upnNw_k92qTNgZ";

export function proxy(req: NextRequest, event: NextFetchEvent) {
  const token = process.env.LOG_TOKEN;
  const h = req.headers;
  // 링크 미리 불러오기(prefetch)는 기록하지 않는다. 주소별 첫 화면 다시 쓰기는 prefetch 에도 해야 한다
  const prefetch = h.has("next-router-prefetch") || h.get("purpose") === "prefetch";
  if (token && !prefetch) {
    event.waitUntil(
      fetch(LOG_URL, {
        method: "POST",
        headers: { apikey: PUBLISHABLE_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          p_token: token,
          p_site: req.nextUrl.hostname,
          p_ip: h.get("x-real-ip") ?? h.get("x-forwarded-for"),
          p_method: req.method,
          p_path: req.nextUrl.pathname, // ?·# 뒤(방 코드 등)는 남기지 않는다
          p_ua: h.get("user-agent"),
        }),
      })
        .then((r) => { if (!r.ok) console.error("access log", r.status); })
        .catch((e) => console.error("access log", e)),
    );
  }
  // 주소별 갈래(lib/site.ts): student.smartfarm-lab.com/ → /k 처럼 그 주소의 첫 화면을 보여 준다. 주소창은 「/」 그대로
  const area = req.nextUrl.pathname === "/" ? areaOf(h.get("host") ?? "") : null;
  if (area && AREA_HOME[area] !== "/") {
    const url = req.nextUrl.clone();
    url.pathname = AREA_HOME[area];
    return NextResponse.rewrite(url);
  }
  return NextResponse.next();
}

// 화면(페이지) 요청만 거친다. /api 폴링, 정적 파일(둘러보기 영상 mp4 포함), 학습 사진·모델 폴더는 뺀다(prefetch 는 위에서 기록만 뺀다).
export const config = {
  matcher: [
    "/((?!api/|_next/static|_next/image|battle/|final-exam/|models/|personal-python-examples/|py/|pyodide/|train-samples/|tune/|.*\\.(?:png|jpg|jpeg|svg|webp|gif|ico|js|css|woff2?|txt|xml|map|json|bin|f32|md|py|mp4)$).*)",
  ],
};
