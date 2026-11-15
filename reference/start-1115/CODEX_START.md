# smartfarm-lab.com 첫 화면 디자인 (2026-11-15)

## 품목
smartfarm-lab.com 첫 화면(`/start`) 하나의 배치와 모양을 디자인한다. 지금은 동작만 있는 뼈대다(`skeleton-1440.png`, `skeleton-375.png`).
화면 구성은 두 덩어리다.
1. 네 갈래 고르기: 개인·기관·학생·선생님 카드 4장. 누르면 각자 주소(personal/org/student/teacher.smartfarm-lab.com)로 간다.
2. 둘러보기 영상: 예전 팝업에 있던 설명 영상 5편을 팝업 없이 화면 안에 보여 준다. 위에 1~5 장면 고르기, 가운데 영상(16:10), 아래 제목·설명 두 줄, 맨 끝 「도입 문의」 링크.

## 쓰는 곳 (이 세 파일만 고친다)
- `app/start/page.tsx`: 마크업·클래스만. `CHOICES` 의 글·순서, `areaUrl(host, c.area)` 링크, `headers()` 로 host 읽는 부분은 그대로 둔다.
- `app/start/TourSection.tsx`: 마크업·클래스만. 동작은 그대로 둔다(IntersectionObserver 로 보일 때만 재생, `onEnded` 로 다음 장면, 움직임 줄이기면 webp 사진, `aria-pressed`·`aria-live`·`aria-labelledby`, `COPY` 글).
- `app/start/start.module.css`: 자유롭게 다시 써도 된다.
그 밖의 파일은 읽기만 한다. **다른 파일은 지우지 말 것.** git commit 하지 말 것.

## 규칙
- 디자인 카드: `/Users/henna/.claude/projects/-Users-henna-Desktop/memory/cards/디자인.md` 를 먼저 읽는다.
- 기준 시안: 스마트팜 실습실 3차 시안(`sfl3-dashboard.png`, `sfl3-color-system.png`). 연회색 바탕 #F7F7F8 위 흰 카드(모서리 12, 안쪽 20, 선·그림자 없음), 작고 조용한 왼쪽 정렬 글자.
- 같은 사이트의 개인 입장 화면(`personal-entry-1440.png`, `app/learn/learning.css` 의 `.entry-gate*`)과 한 식구로 보여야 한다.
- 색은 `app/globals.css` 의 토큰(`var(--color-…)`)만 쓴다. 새 색을 만들지 않는다. 진한 색(primary-deep 계열) 면은 한 곳에만.
- 채운 강조 버튼은 화면에 하나 이하. 네 갈래 카드는 채운 버튼이 아니라 흰 카드다.
- 위계: 큰 제목 하나(「스마트팜 실습실」) → 보조(「어떻게 들어오셨나요?」) → 카드 이름 → 카드 설명. 크기·굵기가 위에서 아래로만 줄어든다.
- 여백: 바깥 48px 이상(모바일 20px 이상), 묶음 위아래 32px 이상. 넓은 화면(1440·1920)에서 한쪽이 비지 않게. 가운데 정렬 큰 글자 금지.
- 한글: `word-break: keep-all`, 어절 중간 줄바꿈 금지. 한두 글자 꼬리는 자간 -0.02~-0.05em.
- 영상 장면 고르기 버튼은 375 폭에서 넘치지 않게(가로 넘침 0). 영상 칸은 16:10 유지.
- 아이콘이 필요하면 이미 쓰는 `lucide-react` 만. 이모지 금지. 엠대시(—) 금지.
- 둘러보기 영상 칸 위아래로 제목·설명이 영상과 같은 폭에서 왼쪽 정렬로 읽히게.

## 입력
- 지금 뼈대: `reference/start-1115/skeleton-1440.png`, `skeleton-375.png` (영상 자리는 첫 장면 사진으로 찍힘)
- 시안: `reference/start-1115/sfl3-dashboard.png`, `sfl3-color-system.png`
- 개인 입장 화면: `reference/start-1115/personal-entry-1440.png`
- 토큰: `app/globals.css`

## 상한
20분, 도구 호출 50회. 넘으면 둔 가정을 적고 마감한다.

## 보고
3줄 요약 + 고친 파일 절대 경로. 끝내기 전 스스로 확인: `npx tsc --noEmit -p .` 와 `npx eslint app/start` 가 오류 0인지 실제로 돌려 보고 결과를 적는다(브라우저 확인은 Claude가 한다).
