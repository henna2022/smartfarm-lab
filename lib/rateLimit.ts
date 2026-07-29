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
  };
}

// ━━━ 비밀번호 환경변수 읽기 ━━━
//   `process.env.X ?? "기본값"` 은 값이 빈 문자열일 때를 놓친다. 배포판에서
//   변수를 만들고 값을 비워 두면 비밀번호가 "" 가 되고, 그때는 빈 입력이
//   정답이 되어 잠금이 통째로 열린다. 공백만 있는 값도 같은 취급을 한다.
export function pinFromEnv(raw: string | undefined, fallback: string): string {
  return (raw ?? "").trim() || fallback;
}
