# 수업 모의 운영

선생님 1명과 성향이 다른 가상 학생 25명이 입장부터 골든벨까지 실제 화면을 눌러 수업을 마친다. 전부 이 PC 안에서 돌고 운영 DB·실물 키트·외부 사이트에는 닿지 않는다.

| 파일 | 하는 일 |
|---|---|
| `db.mjs` | 로컬 DB(PGlite에 `supabase/v2/schema.sql`), 이 앱이 쓰는 만큼의 PostgREST·로그인, 가짜 기상청 |
| `guard.cjs` | Next 서버가 이 PC 밖으로 여는 연결을 막고 `GUARD_LOG`에 `BLOCKED`로 적는다 |
| `kits.mjs` | 가짜 키트. 1~`KITS`번 방(기본 19) |
| `class.mjs` | 선생님과 학생. 결과는 `--out` 폴더의 `result.json`·`events.jsonl`·막힌 화면 사진 |
| `line.mjs` | 모든 학생이 나눠 쓰는 교실 회선 흉내(`MBPS`, `RTT`) |
| `net.mjs` | 25명이 그 회선으로 STEP별 파일을 동시에 받는 시간 |
| `burst.mjs` | 25명이 같은 순간에 입장·제출·저장할 때 서버 응답 시간과 실패 수(브라우저 없음, 빈 DB에서) |
| `up.sh` | DB, Next, 키트를 함께 띄우고 함께 내린다 |

## 돌리기

환경변수는 임의 값이면 된다. `.env.local`이 있는 폴더에서는 돌리지 않는다(운영 키가 섞인다).

```bash
export SFL_SUPABASE_URL=http://127.0.0.1:4311 NEXT_PUBLIC_SFL_SUPABASE_URL=http://127.0.0.1:4311
export SFL_SUPABASE_SERVICE_KEY=rehearsal-service NEXT_PUBLIC_SFL_SUPABASE_ANON_KEY=rehearsal-anon
export SFL_ROOM_SECRET=rehearsal-room-secret-0123456789abcdef KMA_SERVICE_KEY=rehearsal-kma
export GUARD_LOG=/tmp/rehearsal/guard.log && mkdir -p /tmp/rehearsal
npm run build
scripts/rehearsal/up.sh &
node scripts/rehearsal/class.mjs --hours=2 --out=/tmp/rehearsal/2h
```

- 판을 바꾸거나 다시 돌릴 때는 `up.sh`를 내렸다 올려 빈 DB로 시작한다.
- 방 토큰은 한국 시각 자정에 끝난다. 자정을 걸쳐 돌리지 않는다.
- `--rooms=1,10`은 그 방만, `--sync=0`은 STEP마다 기다리지 않고, `--patience=2`는 기다림 한도를 두 배로 한다.
- 학생은 1.5초 간격으로 입장하고, STEP은 선생님 신호에 맞춰 10초 안에 흩어져 누른다.
- `--heavy=6`(기본)은 STEP 2와 대결의 계산을 한 번에 6명까지만 하게 한다. 실제로는 1인 1PC인데 여기서는 한 PC를 나눠 쓰기 때문이다.
- PC가 바쁘면 화면이 멈춰 결과가 흐려진다. `uptime`의 부하가 70 아래일 때 돌린다.

느린 인터넷:

```bash
MBPS=20 RTT=60 node scripts/rehearsal/line.mjs &
node scripts/rehearsal/class.mjs --rooms=1,4,24 --browsers=3 --patience=4 --via=4320 --out=/tmp/rehearsal/slow &
node scripts/rehearsal/net.mjs --from=/tmp/rehearsal/2h/result.json --students=22
curl http://127.0.0.1:4321   # 회선으로 흐른 양. 학생이 정말 회선을 거쳤는지 이 값으로 본다
```

## 완료로 세는 조건

화면에서 골든벨까지 갔고, 서버에도 네 STEP 진행·사전과 사후·복습 4개·대결 점수가 남은 학생만 완료다. 켜진 키트가 있는 자리는 STEP 3과 STEP 4가 실물 모드여야 한다. 안내를 보고 다시 누른 일은 멈춘 일과 따로 센다.

## 가짜인 것

카메라 영상(저장소의 잎·딸기 사진), 키트, 기상청·주소 응답, DB 서버(스키마는 같고 PostgREST는 흉내), 로그인. 학습·판정·채점은 실제 코드가 돈다.
