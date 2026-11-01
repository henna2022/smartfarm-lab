# docs 폴더 안내

수업 배부 정본과 운영 문서는 이 폴더 바로 아래에 두고, 이력·설계·백업은 하위 폴더에 둔다.

## 바로 아래: 배부 정본과 운영 문서

| 파일 | 용도 | 원본·생성 방법 |
|---|---|---|
| `스마트팜실습실_수업_가이드라인.docx` / `.pdf` | 교안(교사용 운영 매뉴얼) | `python3 scripts/make_guideline.py --pdf` |
| `스마트팜실습실_활동지.docx` / `.pdf` | 학생 활동지 | `python3 scripts/make_worksheet.py --pdf` (답지와 한 소스) |
| `스마트팜실습실_활동지_답지.docx` / `.pdf` | 교사용 답지 | 위와 같음 |
| `worksheet-img/` | 활동지에 실리는 그림(빈 좌표축 · URL 해부 · 아이콘). 덱과 같은 Paperlogy 서체 | `node scripts/make_worksheet_figs.mjs` (활동지를 다시 만들기 전에) |
| `스마트팜실습실_사용설명서.pdf` | 강사용 수업 진행·사용 설명서 | `manual/사용설명서.html` → `node scripts/make_manual.mjs` |
| `guide-img/*.png` | 교안·설명서·활동지가 함께 쓰는 그림 13장(수업 흐름 · 데이터 길 · 책상 위 구성 · 방 배정 · AI 학습 흐름 · 전이학습 · 과적합 · 혼동행렬 · 판단보류 · 준비 순서 · 문제 해결 · SQL 여러 줄 · STEP 4 규칙 세 줄) | `node scripts/make_guide_figs.mjs` |
| `guide-img/cap/` | 교안·설명서에 실리는 앱 화면 캡처(허브 · STEP 2 두 모델 · 카메라 판정 · STEP 3 SQL · STEP 4 자동화 · AI 성능 대결 · 선생님 화면 · 전자칠판 · 자리 코드표) | 개발 서버를 띄운 뒤 `E2E_BASE_URL=… node scripts/make_guide_captures.mjs [묶음 이름]`(쓰기 차단, 점수·코드·측정값은 화면 예시) |
| `스마트팜실습실_방배정표_인쇄용.pdf` | 좌석·방(보드) 배정표(1쪽) | 교안 부록 C와 같은 본문을 장 번호 없는 한 쪽 문서로: `python3 scripts/make_roomsheet.py` |
| `스마트팜실습실_딸기익음_사진.pdf` | 꾸러미 09: 딸기 익음 사진 예비용 A4 한 장(모종에 없는 익음 단계, 자리마다 컬러 인쇄) | `print/딸기익음_사진.html` → `node scripts/make_ripe_sheet.mjs` (사진은 `public/train-samples/{unripe,half,ripe}`) |
| `스마트팜실습실_바뀐점_한눈에.pdf` | 꾸러미 10: 강사님용 9월판 대비 바뀐 점(A4 가로 2쪽) | `delivery/10_바뀐 점 한눈에(9월판 대비).html` → `node scripts/make_manual.mjs "docs/delivery/10_바뀐 점 한눈에(9월판 대비).html" docs/스마트팜실습실_바뀐점_한눈에.pdf` (넘치면 실패) |
| `스마트팜실습실_웹페이지_지도.pdf` | 꾸러미 11: 앱 페이지 주소와 할 수 있는 일(A4 가로 1쪽) | `delivery/11_웹 페이지 지도.html` → `node scripts/make_manual.mjs "docs/delivery/11_웹 페이지 지도.html" docs/스마트팜실습실_웹페이지_지도.pdf` (넘치면 실패) |
| `스마트팜실습실_수업대본.md` | 읽고 진행하는 줄글 대본 | `python3 scripts/make_daebon_docx.py --out <경로>.docx`로 docx 변환(꾸러미 07은 아래 make_bundle.sh가 만듦) |
| `delivery/*.md` → PDF | 꾸러미 00 안내문·08 문제해결 카드 PDF(사용설명서와 같은 디자인) | `node scripts/make_docpdf.mjs <입력.md> <출력.pdf> ["문서 제목"]` (make_bundle.sh가 00·08에 씀) |
| 배포 꾸러미 00~11(저장소 밖 폴더) | 경기공유학교에 보내는 묶음. 꾸러미 이름과 원본의 짝은 스크립트 머리말에 있음 | `scripts/make_bundle.sh <꾸러미 폴더>` (docs PDF를 먼저 다시 만들어 커밋한 뒤. 덮어쓰기 전 상위 폴더 `_백업/`에 백업하고, 끝에 원본과 같은지 검사하며, 통과하면 폴더 이름 끝 날짜를 오늘로 바꿈. docs·deck에 커밋 안 된 변경이나 꾸러미 이름이 아닌 파일이 있으면 덮기 전에 멈춤) |
| `instructor-guide.md` | 강사용 운영 가이드(앱 운영 관점 요약) | |
| `quick-troubleshooting.md` | 1분 문제해결 카드 내부판 안내(비밀번호를 부르는 말만) | 카드 정본은 `delivery/08_수업중_1분_문제해결카드.md` 하나다. 카드는 08만 고친다 |
| `student-help.md` | 막혔을 때 볼 14가지(학생용) | |
| `beta-test-checklist.md` | 수업 전 점검 체크리스트 | |

## 하위 폴더

| 폴더 | 내용 |
|---|---|
| `manual/` | 사용설명서 HTML 원본과 표지 로고(`img/museum-logo.png`). 설명서의 앱 화면 캡처는 `guide-img/cap/`, 그림은 `guide-img/` |
| `print/` | 따로 뽑는 인쇄물 HTML 원본(딸기 익음 사진) |
| `delivery/` | 배포 꾸러미(경기공유학교)용 안내문·문제해결 카드·바뀐 점 한눈에(HTML) |
| `design/` | 설계·결정 문서: ADR, 작성형 프로필 확정 스펙, 심화 사다리 설계 |
| `reports/` | 베타테스트 회차 리포트와 인수인계, 교차검증·클린코드·보안 점검 리포트, 수업 개선안 |

## 규칙

### AI 이론 검수와 전체 배포 ZIP (2026-10-25)

- 현재 검수 결과: `reports/2026-10-25-ai-distribution-audit.md`. 기존 이론 검수 보고서 이후 PDF·DOCX 배포본까지 반영한 기록이다.
- 대본의 AI 본문을 고친 뒤 `python3 scripts/sync_ai_speaker_notes.py`로 정규 슬라이드 11~25의 발표자 노트를 맞춘다. 보강 슬라이드의 별도 설명과 화면 본문은 직접 확인한다.
- 각 원본에서 PDF·DOCX를 다시 만들고 렌더링으로 확인한 뒤 `python3 scripts/check_ai_education.py`를 실행한다. 이 검사는 알려진 오류 문구, 필수 설명, DOCX→PDF 한글 문자 보존, 설명서 두 판의 본문 일치, 대본·발표자 노트 일치를 확인한다. 의미 검수와 화면 확인을 대체하지 않는다.
- `python3 scripts/package_ai_education.py`는 검사를 통과한 정본 PDF 12종·DOCX 4종과 현재 슬라이드를 `스마트팜_수업자료_수정본.zip`으로 묶는다. 임시 ZIP에서 무결성과 원본 대비 SHA-256을 검증한 뒤 기존 ZIP을 교체한다. 내부 `파일대조표.json`에 원본과 배포 이름의 대응을 기록한다.
- 위 Python 명령에는 `pypdf`·`python-docx`가 필요하다. 문서 생성 시 저장소의 Paperlogy 글꼴을 사용하며, `scripts/document_runtime.py`가 PDF 변환용 글꼴 경로를 설정한다.

- 배부 정본(docx·pdf)은 직접 고치지 않는다. 생성 스크립트나 HTML 원본을 고쳐 다시 만든다.
- 정본을 다시 만들기 전에 기존 파일을 `backup/`으로 옮기는 건 **생성 스크립트가 없는 문서에만** 한다. 스크립트로 되만들 수 있는 문서는 그냥 덮어쓴다(git이 이전 세대를 갖고 있다).
- 설계 문서와 리포트는 작성 시점의 기록이라 고치지 않고, 바뀐 사실은 새 문서나 `instructor-guide.md`에 적는다.
