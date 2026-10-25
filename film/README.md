# 스마트팜 실습실 소개 필름

앱 화면 녹화 + 실물 촬영본 + 캡션을 HTML 한 장(`film.html`)으로 편집하고, 그 페이지를 프레임 단위로 찍어 mp4로 굽는다. 영상 편집 툴 없이 저장소 안에서 전부 재생성할 수 있다.

화면 구성: 왼쪽 1400×972 프레임에 클립(녹화 뷰포트 1440×1000), 오른쪽 360px 세로 칸에 로고·챕터·캡션. 캡션이 클립 위에 겹치지 않으므로 그래프나 사진이 가려질 일이 없다. 대신 핵심 내용은 녹화 때 `scrollToEl`로 화면 안에 들여놓아야 한다.

```
film/
  film.html      필름 본체. SHOTS 배열이 컷 목록(순서·길이·캡션·줌)
  record.mjs     로컬 dev(3000)에서 앱 화면을 조작하며 녹화 → clips/*.webm
  render.mjs     film.html을 30fps 프레임으로 찍어 ffmpeg로 mp4 → out/film.mp4
  clips/         앱 화면 녹화본(재생성 가능). transfer-state.json은 transfer 씬이 학습한 모델(IndexedDB)·메타 스냅샷, webcam.mjpeg는 카메라 씬의 가짜 웹캠 피드(견본 잎 사진, 녹화 때마다 다시 만든다)
  footage/       실물 촬영본을 여기에 넣는다 (파일명은 촬영_리스트.md 참고)
  out/           결과물 (git 제외)
```

## 실행

```bash
npm run dev                     # 앱 dev 서버(3000)를 먼저 띄운다
node film/record.mjs            # 앱 화면 전부 녹화 (씬 이름을 주면 그것만: node film/record.mjs sensor)
                                # camera 씬은 clips/transfer-state.json(transfer 씬이 남긴 학습 모델)을 물려받아 진짜 판정을 찍는다 → transfer를 먼저(또는 같이) 녹화
node film/render.mjs check      # 컷마다 한 장씩 컨택트 시트 → out/check.png (빠른 검수)
node film/render.mjs mp4        # 전체 렌더 → out/film.mp4 (약 3분 영상에 15~20분)
```

`ffmpeg`가 PATH에 있어야 한다(`brew install ffmpeg`). 프레임 렌더는 Playwright 크로미움을 쓴다(저장소 devDependency).

## 실물 촬영본 끼우기

`footage/`에 [촬영_리스트.md](촬영_리스트.md)의 파일명 그대로 넣으면 다음 렌더부터 자리표시 카드 대신 그 영상이 나온다. 파일이 없으면 "실물 촬영 자리" 카드가 그대로 렌더되므로 촬영 전에도 전체 흐름을 볼 수 있다.

- 가로 16:9, 1080p 이상, mp4(H.264). 다른 포맷이면 `ffmpeg -i in.mov -c:v libx264 -crf 18 -an out.mp4`로 바꾼다.
- 컷 길이(4~5초)보다 긴 파일은 앞부분만 쓴다. 시작 지점을 옮기려면 `film.html`의 해당 컷에 `in: 초` 를 준다.
- 필름은 소리가 없다. 배경음악을 얹으려면 `ffmpeg -i out/film.mp4 -i bgm.mp3 -shortest -c:v copy out/film_bgm.mp4`.

## 녹화 규칙

- **스크롤은 정수 픽셀로만** (`scrollBy` 헬퍼가 `Math.round`로 `window.scrollTo`). 휠로 소수점 픽셀을 굴리면 크로미움 스크롤 오프셋이 반픽셀에 걸려 정지 화면인데도 매 프레임 1px씩 위아래로 흔들린다. 1차본 떨림의 원인이었다.
- 동작이 끝난 지점마다 `p.mark('이름')`을 남긴다. 컷은 이 표식 사이로만 자른다.
- 결과가 접힌 곳에 뜨는 단계(견본 썸네일, 학습 그래프, 홀드아웃 결과, SELECT 결과 표, 카메라 판정 카드)는 결과가 다 뜬 뒤 `scrollToEl`로 가운데에 놓고 표식을 찍는다.
- 씬마다 새 컨텍스트라 브라우저 저장소는 이어지지 않는다. STEP 2 모델처럼 다른 씬의 결과가 필요하면 `context.storageState({ indexedDB: true })`로 저장해 넘긴다(camera 씬이 이 방식).
- 가짜 웹캠은 크로미움 기본 피드(초록 원판)라 모델이 판단보류로 떨어뜨린다. camera 씬만 견본 잎 사진 mjpeg를 피드로 쓰는 별도 브라우저에서 녹화한다. transfer 씬은 기본 피드 그대로 둔다(캡처 게이트가 클래스당 2장이라 같은 잎이 두 클래스에 들어가면 그 사진의 판정이 흐려진다).
- 스크립트 경로는 `fileURLToPath(import.meta.url)`로만 구한다. `URL.pathname`은 한글·공백 경로를 `%EA…`로 남겨 결과물이 엉뚱한 폴더에 쌓인다.

## 컷 고치기

`film.html`의 `SHOTS` 배열 한 줄이 컷 하나다.

| 키 | 뜻 |
|---|---|
| `kind` | `clip`(앱 녹화) · `footage`(실물) · `title` · `stats` · `credits` |
| `dur` | 컷 길이(초) |
| `from`, `to` | `[씬, 표식, 보정초]`. record.mjs가 남긴 시각 표식(`clips/marks.js`) 사이를 컷으로 쓴다. 길이가 표식에서 나오므로 동작이 중간에 잘리지 않는다 |
| `rate` | 재생 배속. 정수(2)만 쓴다. 소수 배속은 프레임이 불규칙하게 건너뛰어 덜컥거린다 |
| `zoom` | `{s, x, y, from}` 배율 s로 원점(x,y 0~1)을 향해 컷 동안 서서히 확대 |
| `caps` | `[{at, k, l, s}]` at초부터 키커·제목·부제 |

앱 화면이 바뀌면 `record.mjs`로 해당 씬만 다시 녹화한다. 표식(`p.mark('이름')`)이 같이 갱신되므로 컷 시각은 손댈 것이 없다. 표식 사이 임의 지점이 필요할 때는 `ffmpeg -i clips/x.webm -vf "fps=0.5,scale=384:-1,tile=5x8" -frames:v 1 strip.png` 으로 2초 간격 띠를 뽑아 보면 빠르다.
