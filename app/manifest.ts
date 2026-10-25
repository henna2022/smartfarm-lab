import type { MetadataRoute } from "next";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 설치형 실행 (PWA manifest)
//
//   ▸ 왜 넣나: 과학관 PC 에서 크롬을 열고 주소를 찾아 들어가는 과정이 수업 시작의
//     마찰이다. 이 파일이 있으면 크롬 메뉴의 "페이지를 앱으로 설치"로 바탕화면·독에
//     아이콘이 생기고, 주소창 없는 독립 창으로 뜬다. 선생님·학생 체감은 설치형 앱과
//     같아진다. 배포 방식은 그대로다(vercel --prod 한 번, 15대 즉시 반영).
//
//   ▸ 서비스워커는 일부러 두지 않는다. 크롬 112(데스크톱)부터 메뉴 설치 조건에서
//     빠져서 없어도 설치된다. 넣으면 캐시가 낡아 수업 당일 옛날 화면이 뜨는 사고가
//     생기는데, 이 앱은 실물 보드·기상청을 실시간으로 타므로 오프라인 캐시로 얻을
//     것이 없다. (주소창의 자동 설치 아이콘만 fetch 핸들러를 보는데, 그건 메뉴로
//     대체된다.)
//
//   ▸ id 를 고정한다. 적지 않으면 크롬이 start_url 에서 앱 정체성을 유도하는데,
//     나중에 시작 경로를 바꾸면 "다른 앱"이 되어 설치된 아이콘이 끊긴다.
//     인쇄된 QR 과 같은 이유로 한 번 정하면 바꾸지 않는 값이다.
//
//   ▸ scope 는 루트다. /control 뿐 아니라 /teacher 도 같은 창 안에서 열려야
//     선생님이 초기화·리더보드를 쓰려고 브라우저로 튕겨 나가지 않는다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/control",
    name: "스마트팜 실습실",
    short_name: "스마트팜",
    description:
      "AI 비전·IoT 센서·공공데이터를 직접 연결해 스마트팜 앱을 완성하는 교육용 실습실",
    lang: "ko",
    // 루트(/)는 /control 로 리다이렉트된다(app/page.tsx). 설치 아이콘은 그 한 번을 건너뛴다.
    start_url: "/control",
    scope: "/",
    display: "standalone",
    // app/layout.tsx 의 viewport.themeColor · globals.css 의 --color-bg-main 과 같은 값
    theme_color: "#1B5E4B",
    background_color: "#FAFAF7",
    // app/icon.svg 를 rsvg-convert 로 뽑은 것 — 원본이 바뀌면 둘 다 다시 만든다
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
