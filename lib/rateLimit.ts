// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 요청자 식별 + 요청 제한 (API 라우트 공용)
//
//   ▸ 라우트 네 곳이 같은 코드를 각자 복사해 두고 있었다. 요청자 IP를 잘못
//     읽으면 네 곳이 한꺼번에 뚫리므로, 그 판단을 이 파일 한 곳에 모은다.
//   ▸ 서버리스라 인스턴스마다 카운터가 따로 산다 — 최선 노력 방어다. 그래도
//     "한 브라우저가 초당 수십 번"이라는 현실적인 공격 모양은 끊는다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// ━━━ 요청자 IP ━━━
//   x-forwarded-for 의 맨 왼쪽 값을 쓰면 안 된다. 그 자리는 클라이언트가 직접
//   써서 보낼 수 있는 칸이라, 요청마다 다른 값을 넣으면 IP별 카운터가 매번 새로
//   잡혀 요청 제한이 통째로 사라진다. 실제로 한 줄짜리 스크립트로 우회된다.
//
//   신뢰할 수 있는 값은 우리 앞단(Vercel)이 직접 채우는 헤더뿐이다:
//     ① x-vercel-forwarded-for — Vercel 이 들어오는 요청에서 x-vercel-* 헤더를
//        떼어내고 자기가 다시 채운다. 위조가 도달하지 않는다.
//     ② x-real-ip             — 같은 앞단이 채우는 단일 값.
//     ③ x-forwarded-for 의 맨 **오른쪽** — 목록은 프록시가 거쳐온 순서대로
//        덧붙는다. 클라이언트가 앞부분을 위조해도 마지막 칸은 우리 앞단이
//        직접 덧붙인 값이라 그쪽이 진짜에 가깝다.
//   셋 다 없으면(로컬 개발) "unknown" 한 바구니로 묶인다 — 기존과 같다.
//   이 셋을 믿는 근거는 공개 요청이 모두 Vercel 엣지를 거친다는 가정 하나다. 오리진 직접 접근·다른 프록시·자체 호스팅처럼
//   엣지를 거치지 않으면 셋 다 클라이언트가 쓴 값이라, 요청마다 바꾸면 이 파일의 요청 제한이 전부 풀린다(테스트 모드 PIN 대입 포함).
//   그런 배포를 하게 되면 앞단이 채운 헤더만 받도록(신뢰 프록시 확인) 여기를 먼저 고친다.
export function clientIp(req: Request): string {
  const first = (v: string | null) => v?.split(",")[0]?.trim() || "";
  const last = (v: string | null) => v?.split(",").pop()?.trim() || "";
  return (
    first(req.headers.get("x-vercel-forwarded-for")) ||
    first(req.headers.get("x-real-ip")) ||
    last(req.headers.get("x-forwarded-for")) ||
    "unknown"
  );
}

// ━━━ 창(window) 단위 요청 제한 ━━━
export interface RateLimiter {
  /** 이번 요청까지 세었을 때 상한을 넘었는가 (넘었어도 기록은 남는다) */
  over(key: string): boolean;
  /** 세지 않고 지금 상한에 걸려 있는지만 본다 — PIN 처럼 「틀린 시도만 세되, 걸린 동안은
   *  맞는 값도 거절」해야 할 때 쓴다(맞는 값만 통과시키면 429/성공 차이로 무차별 대입이 된다) */
  blocked(key: string): boolean;
}

export function createRateLimiter(opts: {
  windowMs: number;
  max: number;
  /** 맵이 이 크기를 넘으면 창을 벗어난 키를 청소한다 (오래 사는 인스턴스 대비) */
  maxKeys?: number;
}): RateLimiter {
  const { windowMs, max, maxKeys = 1000 } = opts;
  const hits = new Map<string, number[]>();

  return {
    over(key: string): boolean {
      const now = Date.now();
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      recent.push(now);
      hits.set(key, recent);
      if (hits.size > maxKeys) {
        for (const [k, v] of hits) {
          if (v.every((t) => now - t >= windowMs)) hits.delete(k);
        }
      }
      return recent.length > max;
    },
    blocked(key: string): boolean {
      const now = Date.now();
      return (hits.get(key) ?? []).filter((t) => now - t < windowMs).length >= max;
    },
  };
}

// ━━━ 쿨다운 게이트(한 번 통과시키면 그 시각부터 정확히 windowMs 뒤에 풀림) ━━━
//   createRateLimiter의 슬라이딩 윈도우는 "막힌 시도까지도 창을 늘리는" 동작이라
//   남용 방지(PIN 무차별 대입·요청 폭주 차단)에는 맞지만, "물리 장치 하나가 실제로
//   동작한 시각부터 정확히 N초 뒤에 다시 열리는" 쿨다운에는 맞지 않는다 — 막힌
//   요청이 계속 들어오면(예: 학생이 실패 안내를 보고 바로 다시 누름) 창이 계속
//   밀려 영원히 안 풀리는 라이브락이 된다. 이 게이트는 키마다 "마지막으로 동작을
//   실제로 시작시킨 시각" 하나만 기억한다: remaining()은 그 시각을 절대 갱신하지
//   않는 읽기 전용 조회이고, start()를 직접 부를 때만 그 시각이 새로 찍힌다. 그래서
//   ① 막힌 재시도를 아무리 반복해도 첫 통과 시각+windowMs에 정확히 풀리고, ② 상류가
//   실패해 실제로는 동작이 안 나갔다면 cancel()로 그 슬롯을 돌려준다(start()로 먼저
//   자리를 잡아 두어야 확인과 기록 사이의 await 동안 동시 요청이 함께 통과하지 않는다).
export interface CooldownGate {
  /** 지금 쿨다운 중이면 남은 ms(>0)를, 아니면 0을 돌려준다. 호출만으로는 기록을 남기지 않는다. */
  remaining(key: string): number;
  /** 쿨다운을 지금 이 시각부터 새로 시작한다. 동작이 실패하면 cancel() 로 되돌린다. */
  start(key: string): void;
  /** start() 로 미리 잡아 둔 자리를 되돌린다. 상류가 실패해 동작이 안 나갔을 때 쓴다 */
  cancel(key: string): void;
}

export function createCooldownGate(opts: { windowMs: number; maxKeys?: number }): CooldownGate {
  const { windowMs, maxKeys = 1000 } = opts;
  const startedAt = new Map<string, number>();
  return {
    remaining(key: string): number {
      const at = startedAt.get(key);
      if (at === undefined) return 0;
      const left = windowMs - (Date.now() - at);
      return left > 0 ? left : 0;
    },
    start(key: string): void {
      startedAt.set(key, Date.now());
      if (startedAt.size > maxKeys) {
        const now = Date.now();
        for (const [k, v] of startedAt) {
          if (now - v >= windowMs) startedAt.delete(k);
        }
      }
    },
    cancel(key: string): void {
      startedAt.delete(key);
    },
  };
}

// ━━━ 같은 출처인지(CSRF 최소 방어) ━━━
//   /api/device·/api/score 는 인증이 없는 공개 POST 다. text/plain 으로 보내면
//   브라우저가 프리플라이트(OPTIONS) 없이 곧바로 전송하는 "simple request"라,
//   Origin/Referer 를 안 보면 스마트팜 실습실을 열어 본 적도 없는 임의의
//   웹사이트 방문자의 브라우저에서 숨은 fetch 하나로 실제 보드를 조작하거나
//   리더보드를 오염시킬 수 있다. 브라우저는 이 두 헤더를 스크립트가 지우거나
//   위조하지 못하게 강제로 붙이므로(Fetch 표준), 여기서 검사하면 막을 수 있다.
//   ▸ Origin 이 있으면 그 값만 본다(가장 신뢰도 높음).
//   ▸ Origin 이 없으면(구형 브라우저 등) Referer 의 출처 부분으로 대신 본다.
//   ▸ 둘 다 없으면 브라우저의 정상 요청이 아니라고 보고 거절한다 — 이 앱은
//     이 라우트들을 오직 같은 페이지의 fetch() 로만 부른다.
export function sameOrigin(req: Request): boolean {
  const self = new URL(req.url).origin;
  const origin = req.headers.get("origin");
  if (origin) return origin === self;
  const referer = req.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).origin === self;
    } catch {
      return false;
    }
  }
  return false;
}

// ━━━ 비밀번호 환경변수 읽기 ━━━
//   `process.env.X ?? "기본값"` 은 값이 빈 문자열일 때를 놓친다. 배포판에서
//   변수를 만들고 값을 비워 두면 비밀번호가 "" 가 되고, 그때는 빈 입력이
//   정답이 되어 잠금이 통째로 열린다. 공백만 있는 값도 같은 취급을 한다.
export function pinFromEnv(raw: string | undefined, fallback: string): string {
  return (raw ?? "").trim() || fallback;
}

// ━━━ 수업 밖 보드 잠금(EDU_PUMP_LOCK) — /api/device 와 /api/test-mode 가 같이 쓴다 ━━━
//   비어 있거나 끄는 낱말(0·false·off·no)일 때만 꺼짐이다. 그 밖의 값("1"·"true"·"yes"·오타)은 모두 잠금으로 본다.
//   "1" 만 잠금으로 보면 EDU_PUMP_LOCK=true 로 넣은 운영자는 잠겼다고 믿는데 실제로는 열려 있다(fail-open).
//   시험이 켜고 끄므로 요청마다 읽는다.
export function pumpLocked(): boolean {
  const v = process.env.EDU_PUMP_LOCK?.trim().toLowerCase() ?? "";
  return v !== "" && !["0", "false", "off", "no"].includes(v);
}

// ━━━ 구버전 인증 없는 쓰기(/api/device·/api/score) 끄기 — 사이트 점검 H5 ━━━
//   두 라우트는 방 인증 없이 구버전 교육용 DB(esp32-NN, 방 1~15, 기관 없음)에 쓴다. 신버전 방 토큰으로 막지 않고 끈다:
//   ▸ v2 방 토큰은 「기관+방」을 서명한 값인데 구버전 DB 에는 기관이 없다. 아무 기관의 토큰이든 구버전 방에 쓸 수 있게 되므로
//     토큰을 확인해도 지키는 것이 없다(어느 기관의 15번 방이 esp32-15 인지 정할 수 없음).
//   ▸ FRD FR-R3-07·부록 8: 신버전에는 토큰 없이 받는 쓰기를 두지 않는다 → 신버전 DB(SFL_SUPABASE_URL)가 설정된 배포에서는 꺼진다(410).
//     학생 화면은 /api/v2/device·/api/v2/score 를 쓴다.
//   ▸ 부록 8: 구버전은 동결 → SFL 이 없는 구버전 배포(doctor-green-edu)는 수업이 돌고 있어 그대로 둔다.
//     수업이 끝나면 EDU_LEGACY_WRITES=off 로 거기서도 끈다(코드 수정·재빌드 없이 환경변수만).
//   시험이 켜고 끄므로 요청마다 읽는다.
export function legacyWritesOff(): boolean {
  return !!process.env.SFL_SUPABASE_URL?.trim() || process.env.EDU_LEGACY_WRITES?.trim().toLowerCase() === "off";
}
