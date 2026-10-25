import type { NextConfig } from "next";
import { LEGACY_TRAINING_ROUTE } from "./lib/transferLegacy";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 응답 보안 헤더
//
//   ▸ 배포 주소가 공개라 누구나 열 수 있다. 아래는 "깨질 여지가 없는" 축만 켠다 —
//     수업 당일에 화면이 안 뜨는 것이 제일 나쁜 결과이므로, script-src 같은
//     빡빡한 CSP 는 넣지 않는다 (Next 의 인라인 스크립트·tfjs 의 wasm 이 걸린다).
//   ▸ 이 앱이 실제로 쓰는 장치 권한은 카메라(STEP 2·4 웹캠)와 위치(STEP 1)뿐이다.
//     마이크는 어디서도 요청하지 않으므로 아예 닫는다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const securityHeaders = [
  // 선언된 타입을 브라우저가 제멋대로 추측하지 않게
  { key: "X-Content-Type-Options", value: "nosniff" },
  // 외부 사이트(data.go.kr 등)로 나갈 때 경로·쿼리를 흘리지 않게
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // 남의 페이지 안에 우리 화면을 겹쳐 놓고 클릭을 가로채는 것을 막는다
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  // 이 앱이 쓰지 않는 장치 권한은 닫고, 쓰는 둘만 같은 출처에 허용한다
  {
    key: "Permissions-Policy",
    value: "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()",
  },
  // 스크립트 정책은 건드리지 않고 깨질 일이 없는 축만 — <base> 주입·플러그인
  // 삽입·프레임 삽입 차단 (X-Frame-Options 의 현대식 대응이기도 하다)
  {
    key: "Content-Security-Policy",
    value: "base-uri 'self'; object-src 'none'; frame-ancestors 'self'",
  },
];

const nextConfig: NextConfig = {
  async redirects() {
    return [{ source: LEGACY_TRAINING_ROUTE, destination: "/control/transfer/:path*", permanent: true }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
